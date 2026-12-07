import type { HookPhase, HookRequestKind } from "@/types";

/**
 * What was asked of Hook from this browser and is still being followed
 * (PROPOSAL §7.9): one toast each, until it is dismissed. Kept in the
 * browser, so a download that takes an hour is still followed after a
 * reload; where it stands is always asked fresh.
 */
export interface TrackedRequest {
  key: string;
  /** Whose it is: another person signing in here doesn't see it. */
  userId: string;
  kind: HookRequestKind;
  /** Hook's want for a film, Hook's show for a show. */
  id: string;
  /** As it was called when asked for, until Hook answers. */
  title: string;
  /** A show's seasons asked for. */
  seasons: number[];
}

const KEY = "stream_hook_requests";
/** As many as the toast stack shows at once; a fifth lets the oldest go. */
const MAX = 4;

function isTracked(value: unknown): value is TrackedRequest {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.key === "string" &&
    typeof row.userId === "string" &&
    (row.kind === "movie" || row.kind === "show") &&
    typeof row.id === "string" &&
    typeof row.title === "string" &&
    Array.isArray(row.seasons) &&
    row.seasons.every((season) => typeof season === "number")
  );
}

function read(): TrackedRequest[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(stored) ? stored.filter(isTracked) : [];
  } catch {
    return [];
  }
}

let current = read();
const listeners = new Set<() => void>();

function announce(next: TrackedRequest[]) {
  current = next;
  listeners.forEach((listener) => listener());
}

function write(next: TrackedRequest[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Still followed until the page is closed.
  }
  announce(next);
}

/** For useSyncExternalStore. Another tab asking, or dismissing, is heard here too. */
export function subscribeRequests(listener: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === KEY) announce(read());
  };
  listeners.add(listener);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function trackedRequests(): TrackedRequest[] {
  return current;
}

/** A show asked for again follows the seasons of both asks, in its one toast. */
export function trackRequest(request: Omit<TrackedRequest, "key">) {
  const key = `${request.userId}-${request.kind}-${request.id}`;
  const before = current.find((each) => each.key === key);
  const seasons = [...new Set([...(before?.seasons ?? []), ...request.seasons])].sort((a, b) => a - b);
  write([...current.filter((each) => each.key !== key), { ...request, key, seasons }].slice(-MAX));
}

export function dismissRequest(key: string) {
  write(current.filter((each) => each.key !== key));
}

export function progressPath(request: TrackedRequest): string {
  if (request.kind === "movie") return `/hook/movies/${request.id}/progress`;
  const seasons = request.seasons.map((season) => `season_numbers[]=${season}`).join("&");
  return `/hook/shows/${request.id}/progress${seasons ? `?${seasons}` : ""}`;
}

/**
 * How often to ask again. Hook reads its download client once a minute, so
 * a download is asked after a few times in that; what is only being looked
 * for can take hours. Nothing is asked once it is here.
 */
export function pollEvery(phase: HookPhase | undefined): number | false {
  if (phase === "available") return false;
  return phase === "downloading" || phase === "finishing" ? 15_000 : 30_000;
}
