import { releaseSession } from "@/lib/playbackSession";
import { PLAYABLE_KINDS, type PlayableKind, type PlaybackSessionInfo } from "@/types";

/**
 * A playback session asked for ahead of time (PROPOSAL §7.3: the next
 * episode during the credits; a press, while the page changes), so the
 * transcoder is already warming it when the player gets there. Taken once.
 *
 * One that's never taken is let go — when it goes stale, when the player
 * closes, when Up next is dismissed — rather than left to the server's
 * idle sweep: until then a conversion counts against the server's slots,
 * and the next real play would be told it's busy.
 */
interface Entry {
  at: number;
  ttl: number;
  session: Promise<PlaybackSessionInfo>;
  timer: ReturnType<typeof setTimeout>;
}
const pending = new Map<string, Entry>();
/** How long one warmed for Up next stays good: it's put during the credits. */
export const FRESH_MS = 5 * 60_000;
/** A press's: the page it opens takes it at once, or never will. */
export const PRESS_FRESH_MS = 30_000;

function release(entry: Entry) {
  clearTimeout(entry.timer);
  entry.session.then(releaseSession, () => undefined);
}

function fresh(entry: Entry | undefined): entry is Entry {
  return Boolean(entry && Date.now() - entry.at < entry.ttl);
}

export const prefetchedSessions = {
  put(key: string, session: Promise<PlaybackSessionInfo>, ttl = FRESH_MS) {
    const previous = pending.get(key);
    if (previous) release(previous);
    const entry: Entry = {
      at: Date.now(),
      ttl,
      session,
      timer: setTimeout(() => prefetchedSessions.drop(key, entry), ttl),
    };
    session.catch(() => {
      if (pending.get(key) === entry) pending.delete(key);
    });
    pending.set(key, entry);
  },
  has(key: string): boolean {
    return fresh(pending.get(key));
  },
  take(key: string): Promise<PlaybackSessionInfo> | null {
    const entry = pending.get(key);
    if (!entry) return null;
    pending.delete(key);
    if (fresh(entry)) {
      clearTimeout(entry.timer);
      return entry.session;
    }
    release(entry);
    return null;
  },
  /** Let go of one not taken (only that one, when `only` is given: a newer put stays). */
  drop(key: string, only?: Entry) {
    const entry = pending.get(key);
    if (!entry || (only && entry !== only)) return;
    pending.delete(key);
    release(entry);
  },
  /** Let go of every one not taken: the player has closed. */
  dropAll() {
    for (const key of [...pending.keys()]) prefetchedSessions.drop(key);
  },
};

const PLAYABLE = new Set<string>(PLAYABLE_KINDS);

/**
 * The title a press would play: a link or button to /watch/… (a button
 * says where with data-watch). Only a plain start, perhaps from the top or
 * in a playlist: a particular version or a timestamp asks for its own
 * session when it gets there.
 */
export function pressedTitle(
  target: EventTarget | null,
): { kind: PlayableKind; id: string; playlistId: string | null; fromStart: boolean } | null {
  const element = target instanceof Element ? target.closest("[data-watch], a[href]") : null;
  const href = element?.getAttribute("data-watch") ?? element?.getAttribute("href");
  const match = href ? /^\/watch\/([a-z]+)\/([^/?#]+)(?:\?([^#]*))?$/.exec(href) : null;
  if (!match) return null;
  const kind = match[1] as PlayableKind;
  if (!PLAYABLE.has(kind)) return null;
  const query = new URLSearchParams(match[3] ?? "");
  if ([...query.keys()].some((key) => key !== "playlist" && key !== "from")) return null;
  return { kind, id: decodeURIComponent(match[2]!), playlistId: query.get("playlist"), fromStart: query.get("from") === "start" };
}
