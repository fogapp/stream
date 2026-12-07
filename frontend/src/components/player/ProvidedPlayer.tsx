import { useMemo, useState, type ComponentProps } from "react";
import { Player } from "@/components/player/Player";
import { useLatest } from "@/hooks/useLatest";

type PlayerProps = ComponentProps<typeof Player>;
type Handler = (...args: never[]) => unknown;

/**
 * The player as the playback provider puts it on screen, handed props that
 * keep their identity. (It stays in the first load: fetched apart, it cost a
 * play opened cold on /watch about a quarter of a second to start.)
 * The provider re-renders on every navigation and writes its callbacks
 * inline; each one reaches the player here as a wrapper made once that calls
 * the latest, so the memoized player only re-renders when what it shows
 * changes — never for a stale closure, since the wrapper reads the newest.
 */
export function ProvidedPlayer(props: PlayerProps) {
  const latest = useLatest(props);
  const [wrappers] = useState(() => new Map<string, Handler>());
  const stable = <T,>(path: string, value: T, read: (props: PlayerProps) => unknown): T => {
    if (typeof value !== "function") return value;
    let wrapper = wrappers.get(path);
    if (!wrapper) {
      wrapper = (...args: never[]) => (read(latest.current) as Handler | undefined)?.(...args);
      wrappers.set(path, wrapper);
    }
    return wrapper as T;
  };

  const handlers: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(props)) {
    handlers[key] = stable(key, value, (current) => current[key as keyof PlayerProps]);
  }

  const { kind, id } = props.item;
  const item = useMemo(() => ({ kind, id }), [kind, id]);
  const inset = props.inset;
  const insetAudio = inset?.audio;
  const insetArea = inset?.area;
  const onInsetAudio = stable("inset.onAudio", inset?.onAudio, (current) => current.inset?.onAudio);
  const onInsetSwap = stable("inset.onSwap", inset?.onSwap, (current) => current.inset?.onSwap);
  const stableInset = useMemo(
    () =>
      insetAudio !== undefined && insetArea !== undefined && onInsetAudio && onInsetSwap
        ? { audio: insetAudio, area: insetArea, onAudio: onInsetAudio, onSwap: onInsetSwap }
        : undefined,
    [insetAudio, insetArea, onInsetAudio, onInsetSwap],
  );

  return <Player {...(handlers as PlayerProps)} item={item} inset={stableInset} />;
}
