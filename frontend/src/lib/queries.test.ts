import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/api/client";
import { keys } from "@/lib/queryKeys";
import { defaultSeason, prefetchTitle } from "@/lib/queries";
import type { ShowDetail } from "@/types";

vi.mock("@/api/client", async (original) => ({
  ...(await original<typeof import("@/api/client")>()),
  api: { get: vi.fn(), post: vi.fn(), postForm: vi.fn(), delete: vi.fn() },
}));

const season = (season_number: number, available_count = 1) => ({ season_number, available_count }) as ShowDetail["seasons"][number];

describe("defaultSeason", () => {
  it("opens on the first regular season with something in it, else the specials", () => {
    expect(defaultSeason({ seasons: [season(0), season(1, 0), season(2)] })).toBe(2);
    expect(defaultSeason({ seasons: [season(0), season(1, 0)] })).toBe(0);
    expect(defaultSeason({ seasons: [] })).toBeUndefined();
  });
});

describe("prefetchTitle", () => {
  beforeEach(() => vi.mocked(api.get).mockReset());

  it("asks for a show and then the season its page opens on", async () => {
    const client = new QueryClient();
    vi.mocked(api.get).mockImplementation(async (path: string) => (path === "/shows/s" ? { id: "s", seasons: [season(0), season(1)] } : { episodes: [] }));

    await prefetchTitle(client, "show", "s");

    expect(vi.mocked(api.get).mock.calls.map(([path]) => path)).toEqual(["/shows/s", "/shows/s/seasons/1"]);
    expect(client.getQueryData(keys.shows.season("s", 1))).toEqual({ episodes: [] });
  });

  it("asks for a named season alongside the show, not after it", async () => {
    const client = new QueryClient();
    let resolveShow: (value: unknown) => void = () => undefined;
    vi.mocked(api.get).mockImplementation((path: string) =>
      path === "/shows/s" ? new Promise((resolve) => (resolveShow = resolve)) : Promise.resolve({ episodes: [] }),
    );

    const done = prefetchTitle(client, "show", "s", 3);
    expect(vi.mocked(api.get).mock.calls.map(([path]) => path)).toEqual(["/shows/s/seasons/3", "/shows/s"]);
    resolveShow({ id: "s", seasons: [season(1), season(3)] });
    await done;
    expect(api.get).toHaveBeenCalledTimes(2);
  });

  it("asks for a film once, and not again while it's fresh", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } });
    vi.mocked(api.get).mockResolvedValue({ id: "m" });

    await prefetchTitle(client, "movie", "m");
    await prefetchTitle(client, "movie", "m");

    expect(api.get).toHaveBeenCalledTimes(1);
    expect(client.getQueryData(keys.movies.detail("m"))).toEqual({ id: "m" });
  });
});
