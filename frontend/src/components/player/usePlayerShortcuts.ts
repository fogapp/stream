import { useEffect, useEffectEvent, type RefObject } from "react";
import { runPlayerKey, type PlayerKeyActions } from "@/components/player/playerKeymap";
import { notAShortcut } from "@/lib/keys";

/** Keys meant for a control on the page, not for a player playing in it. */
const PAGE_CONTROLS = "a, button, input, select, textarea, [contenteditable], [role=menuitem], [role=radio], [role=tab]";

/**
 * The player's keyboard shortcuts (playerKeymap), for a player with its
 * controls: a mini-player in the corner mustn't take the keys of the page
 * underneath it, nor one in a page those of the page's own buttons and
 * fields. `actions` is read when a key comes, with the player as it is then;
 * the listener itself is added once.
 */
export function usePlayerShortcuts({
  enabled,
  inline,
  frame,
  video,
  actions,
}: {
  enabled: boolean;
  /** Playing in a page: keys on the page's own controls are theirs. */
  inline: boolean;
  frame: RefObject<HTMLElement | null>;
  video: RefObject<HTMLVideoElement | null>;
  actions: () => Omit<PlayerKeyActions, "element">;
}) {
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (notAShortcut(event)) return;
    if (inline && event.target instanceof Element && !frame.current?.contains(event.target) && event.target.closest(PAGE_CONTROLS)) return;
    const element = video.current;
    if (!element) return;
    if (runPlayerKey(event.key, { element, ...actions() })) event.preventDefault();
  });
  useEffect(() => {
    if (!enabled) return;
    const listener = (event: KeyboardEvent) => onKey(event);
    document.addEventListener("keydown", listener);
    return () => document.removeEventListener("keydown", listener);
  }, [enabled]);
}
