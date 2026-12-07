import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { releaseSession } from "@/lib/playbackSession";
import { FRESH_MS, prefetchedSessions, pressedTitle } from "@/lib/prefetch";
import type { PlaybackSessionInfo } from "@/types";

vi.mock("@/lib/playbackSession", () => ({ releaseSession: vi.fn() }));

function inside(markup: string): Element {
  const host = document.createElement("div");
  host.innerHTML = markup;
  return host.querySelector("[data-target]")!;
}

describe("pressedTitle", () => {
  it("reads a watch link, or a button that says where it goes", () => {
    expect(pressedTitle(inside('<a href="/watch/movie/abc"><img data-target></a>'))).toEqual({
      kind: "movie",
      id: "abc",
      playlistId: null,
      fromStart: false,
    });
    expect(pressedTitle(inside('<button data-watch="/watch/episode/e1?from=start"><span data-target></span></button>'))).toEqual({
      kind: "episode",
      id: "e1",
      playlistId: null,
      fromStart: true,
    });
    expect(pressedTitle(inside('<a data-target href="/watch/video/v1?playlist=p9"></a>'))).toEqual({
      kind: "video",
      id: "v1",
      playlistId: "p9",
      fromStart: false,
    });
  });

  it("leaves a version, a timestamp, or anything else to ask for its own session", () => {
    expect(pressedTitle(inside('<a data-target href="/watch/movie/abc?version=f2"></a>'))).toBeNull();
    expect(pressedTitle(inside('<a data-target href="/watch/episode/e1?t=90"></a>'))).toBeNull();
    expect(pressedTitle(inside('<a data-target href="/movie/abc"></a>'))).toBeNull();
    expect(pressedTitle(inside('<a data-target href="/watch/station/2"></a>'))).toBeNull();
  });
});

describe("prefetchedSessions", () => {
  const session = (id: string) => Promise.resolve({ id } as PlaybackSessionInfo);
  const release = vi.mocked(releaseSession);
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    release.mockClear();
  });
  afterEach(() => {
    prefetchedSessions.dropAll();
    vi.useRealTimers();
  });

  it("hands one over once, and doesn't let go of what it handed over", async () => {
    prefetchedSessions.put("movie:m1:", session("s1"));
    await expect(prefetchedSessions.take("movie:m1:")).resolves.toEqual({ id: "s1" });
    expect(prefetchedSessions.take("movie:m1:")).toBeNull();
    vi.advanceTimersByTime(FRESH_MS + 1);
    prefetchedSessions.dropAll();
    vi.useRealTimers();
    await settle();
    expect(release).not.toHaveBeenCalled();
  });

  it("lets go of one never taken once it goes stale", async () => {
    prefetchedSessions.put("movie:m1:", session("s1"), 30_000);
    vi.advanceTimersByTime(30_001);
    expect(prefetchedSessions.has("movie:m1:")).toBe(false);
    vi.useRealTimers();
    await settle();
    expect(release).toHaveBeenCalledWith({ id: "s1" });
  });

  it("lets go of what's dropped, and of one replaced by a newer ask", async () => {
    prefetchedSessions.put("episode:e2:", session("s2"));
    prefetchedSessions.put("episode:e2:", session("s3"));
    prefetchedSessions.drop("episode:e2:");
    prefetchedSessions.drop("episode:e2:");
    vi.useRealTimers();
    await settle();
    expect(release.mock.calls.map(([info]) => info.id)).toEqual(["s2", "s3"]);
  });
});
