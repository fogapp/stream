import { describe, expect, it } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { keys } from "@/lib/queryKeys";
import { refreshRatedEpisode } from "@/lib/rated";

describe("refreshRatedEpisode", () => {
  it("marks only the season and the show's page stale", () => {
    const client = new QueryClient();
    const seed = (key: readonly unknown[]) => client.setQueryData(key, {});
    seed(keys.shows.season("s1", 2));
    seed(keys.shows.season("s1", 1));
    seed(keys.shows.detail("s1"));
    seed(keys.shows.similar("s1"));
    seed(keys.shows.list({ library_id: "l" }));
    refreshRatedEpisode(client, "s1", 2);
    const stale = (key: readonly unknown[]) => client.getQueryState(key)?.isInvalidated;
    expect(stale(keys.shows.season("s1", 2))).toBe(true);
    expect(stale(keys.shows.detail("s1"))).toBe(true);
    expect(stale(keys.shows.season("s1", 1))).toBe(false);
    expect(stale(keys.shows.similar("s1"))).toBe(false);
    expect(stale(keys.shows.list({ library_id: "l" }))).toBe(false);
  });
});
