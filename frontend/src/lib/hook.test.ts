import { describe, expect, it } from "vitest";
import { arrivedEpisodes, arrivedLink, askedSummary, askLabel, hookFollow, posterAt, requestLine, seasonStanding, timeLeft } from "@/lib/hook";
import type { HookProgress, HookSeason, HookShow } from "@/types";

const season = (overrides: Partial<HookSeason>): HookSeason => ({
  number: 1, episodes: 8, aired: 8, in_stream: 0, requested: 0, next_air_date: null, ...overrides,
});
const show = {} as HookShow;

describe("seasonStanding", () => {
  it("settles a season Stream has whole, or Hook was already asked for", () => {
    expect(seasonStanding(season({ in_stream: 8 }))).toEqual({ label: "Season 1", hint: "In Stream", settled: true });
    expect(seasonStanding(season({ requested: 8 }))).toEqual({ label: "Season 1", hint: "Requested", settled: true });
  });

  it("says what is missing from a season Stream has part of", () => {
    expect(seasonStanding(season({ in_stream: 3 })).hint).toBe("3 of 8 in Stream");
    expect(seasonStanding(season({ requested: 2 })).hint).toBe("2 of 8 requested");
    expect(seasonStanding(season({})).hint).toBe("8 episodes");
  });

  it("names specials, and a season still to air", () => {
    expect(seasonStanding(season({ number: 0, episodes: 1, aired: 1 }))).toMatchObject({ label: "Specials", hint: "1 episode" });
    expect(seasonStanding(season({ aired: 0, next_air_date: null })).hint).toBe("Not aired yet");
    expect(seasonStanding(season({ aired: 0, next_air_date: "2026-11-06" })).hint).toMatch(/^Airs /);
  });
});

describe("asking", () => {
  it("labels the button by what it asks", () => {
    expect(askLabel([], false)).toBe("Request");
    expect(askLabel([], true)).toBe("Follow");
    expect(askLabel([2], false)).toBe("Request Season 2");
    expect(askLabel([0], true)).toBe("Request Specials and follow");
    expect(askLabel([1, 2], true)).toBe("Request 2 seasons and follow");
  });

  it("follows for new episodes only, or everything", () => {
    expect(hookFollow(false, true)).toBeUndefined();
    expect(hookFollow(true, true)).toBe("future");
    expect(hookFollow(true, false)).toBe("everything");
  });

  it("says what the ask did", () => {
    expect(askedSummary({ created: 9, already: 0, show }, false)).toBe("Hook is looking for 9 episodes.");
    expect(askedSummary({ created: 1, already: 0, show }, true)).toBe("Hook is looking for 1 episode and will keep the show coming.");
    expect(askedSummary({ created: 0, already: 4, show }, false)).toBe("Those episodes were already requested.");
    expect(askedSummary({ created: 0, already: 0, show }, true)).toBe("Hook will keep the show coming.");
  });
});

describe("posterAt", () => {
  it("asks TMDB for a poster the size it is drawn", () => {
    expect(posterAt("https://image.tmdb.org/t/p/w500/abc.jpg")).toBe("https://image.tmdb.org/t/p/w92/abc.jpg");
    expect(posterAt("https://image.tmdb.org/t/p/original/abc.jpg", 154)).toBe("https://image.tmdb.org/t/p/w154/abc.jpg");
    expect(posterAt("https://example.com/p.jpg")).toBe("https://example.com/p.jpg");
    expect(posterAt(null)).toBeNull();
  });
});

describe("a request on its way", () => {
  const film = (overrides: Partial<HookProgress>): HookProgress => ({
    kind: "movie", title: "Arrival", phase: "looking", detail: null, progress: null, eta_seconds: null, in_stream_id: null, episodes: null, arrived: null, hook_url: null,
    ...overrides,
  });
  const seasons = (overrides: Partial<HookProgress>): HookProgress =>
    film({ kind: "show", title: "Severance", progress: 0.375, episodes: { total: 8, in_stream: 3 }, ...overrides });

  it("words the time left as the estimate it is", () => {
    expect(timeLeft(20)).toBe("less than a minute left");
    expect(timeLeft(250)).toBe("about 4 min left");
    expect(timeLeft(3600)).toBe("about 1 hr left");
    expect(timeLeft(4800)).toBe("about 1 hr 20 min left");
  });

  it("says how far a film's download is, and how long is left once that is known", () => {
    expect(requestLine(film({ phase: "downloading", progress: 0.42, eta_seconds: 250 }))).toBe("Downloading · 42% · about 4 min left");
    expect(requestLine(film({ phase: "downloading", progress: 0 }))).toBe("Downloading · 0%");
    expect(requestLine(film({ phase: "finishing", progress: 1 }))).toBe("Downloaded · Stream is filing it");
    expect(requestLine(film({ phase: "available", progress: 1, in_stream_id: "m1" }))).toBe("Ready to watch");
  });

  it("passes on Hook's own sentence for what a film waits on", () => {
    expect(requestLine(film({ detail: "Round 2 of 6 · next search in 3 hours." }))).toBe("Round 2 of 6 · next search in 3 hours.");
    expect(requestLine(film({}))).toBe("Hook is looking for it.");
    expect(requestLine(film({ phase: "unreleased", detail: "Out 2026-12-04 — searching from then." }))).toBe("Out 2026-12-04 — searching from then.");
    expect(requestLine(film({ phase: "stalled" }))).toBe("This needs a look in Hook.");
  });

  it("counts a show's episodes against Stream", () => {
    expect(requestLine(seasons({ phase: "downloading", eta_seconds: 600 }))).toBe("3 of 8 episodes in Stream · about 10 min left");
    expect(requestLine(seasons({ phase: "downloading" }))).toBe("3 of 8 episodes in Stream · downloading");
    expect(requestLine(seasons({ phase: "looking" }))).toBe("3 of 8 episodes in Stream · Hook is looking for the rest");
    expect(requestLine(seasons({ phase: "stalled" }))).toBe("3 of 8 episodes in Stream · the rest needs a look in Hook");
  });
});

describe("arrivedLink", () => {
  const progress = (overrides: Partial<HookProgress>): HookProgress => ({
    kind: "show", title: "Severance", phase: "downloading", detail: null, progress: 0.5, eta_seconds: null, in_stream_id: "sh1",
    episodes: { total: 10, in_stream: 2 }, arrived: null, hook_url: null, ...overrides,
  });

  it("opens a show at the season Hook fetched, with its new episodes for the page", () => {
    expect(arrivedLink("show", progress({ arrived: { season_number: 3, episode_numbers: [4, 5] } }))).toEqual({
      to: "/show/sh1?season=3",
      state: { arrived: [4, 5] },
    });
  });

  it("opens the title's page when there is nothing more particular, and nothing before it is in Stream", () => {
    expect(arrivedLink("show", progress({}))).toEqual({ to: "/show/sh1" });
    expect(arrivedLink("movie", progress({ kind: "movie", in_stream_id: "m1" }))).toEqual({ to: "/movie/m1" });
    expect(arrivedLink("movie", progress({ in_stream_id: null }))).toBeNull();
  });

  it("reads the episodes back from a link's state, and nothing from any other", () => {
    expect(arrivedEpisodes({ arrived: [4, 5] })).toEqual([4, 5]);
    expect(arrivedEpisodes({ from: "/login" })).toEqual([]);
    expect(arrivedEpisodes(null)).toEqual([]);
  });
});
