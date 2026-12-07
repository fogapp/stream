import { afterEach, describe, expect, it } from "vitest";
import { dismissRequest, pollEvery, progressPath, trackedRequests, trackRequest } from "@/lib/hookRequests";

const film = (id: string) => ({ userId: "u", kind: "movie" as const, id, title: `Film ${id}`, seasons: [] });

describe("requests being followed", () => {
  afterEach(() => trackedRequests().forEach((request) => dismissRequest(request.key)));

  it("keeps each in the browser until it is dismissed", () => {
    trackRequest(film("w1"));
    expect(trackedRequests().map((request) => request.key)).toEqual(["u-movie-w1"]);
    expect(JSON.parse(localStorage.getItem("stream_hook_requests") ?? "[]")).toHaveLength(1);

    dismissRequest("u-movie-w1");
    expect(trackedRequests()).toEqual([]);
    expect(localStorage.getItem("stream_hook_requests")).toBe("[]");
  });

  it("follows a show asked for twice as one, with the seasons of both asks", () => {
    trackRequest({ userId: "u", kind: "show", id: "s1", title: "Severance", seasons: [2] });
    trackRequest({ userId: "u", kind: "show", id: "s1", title: "Severance", seasons: [1, 2] });

    expect(trackedRequests()).toHaveLength(1);
    expect(trackedRequests()[0]?.seasons).toEqual([1, 2]);
  });

  it("lets the oldest go when a fifth is asked for", () => {
    ["w1", "w2", "w3", "w4", "w5"].forEach((id) => trackRequest(film(id)));
    expect(trackedRequests().map((request) => request.id)).toEqual(["w2", "w3", "w4", "w5"]);
  });

  it("asks where a film's want stands, or a show's seasons", () => {
    expect(progressPath({ ...film("w1"), key: "k" })).toBe("/hook/movies/w1/progress");
    expect(progressPath({ key: "k", userId: "u", kind: "show", id: "s1", title: "Severance", seasons: [1, 2] })).toBe(
      "/hook/shows/s1/progress?season_numbers[]=1&season_numbers[]=2",
    );
  });

  it("asks often while it downloads, and not at all once it is here", () => {
    expect(pollEvery("downloading")).toBe(15_000);
    expect(pollEvery("looking")).toBe(30_000);
    expect(pollEvery(undefined)).toBe(30_000);
    expect(pollEvery("available")).toBe(false);
  });
});
