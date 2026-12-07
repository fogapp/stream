import { useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys } from "@/lib/queryKeys";
import { invalidateSparingWalls } from "@/lib/watched";
import type { CatalogVersion } from "@/types";

/**
 * How often an open, visible tab asks whether the catalog moved. Arrivals
 * come from Sonarr, Radarr, Hook and YouTube on the scale of minutes, so
 * half a minute is prompt; a tab looked at again asks at once. It also caps
 * how often a burst of arrivals (a season imported file by file) refetches
 * the screen: once per poll, however many files landed in between.
 */
const CATALOG_POLL_MS = 30_000;

/** What a new or vanished file can change: every list of titles, search, and Hook's In Stream marks. */
export const CATALOG_KEYS = [
  keys.home.all,
  keys.search.all,
  keys.hook.all,
  keys.movies.all,
  keys.shows.all,
  keys.videos.all,
  keys.channels.all,
  keys.collections.all,
  keys.people.all,
] as const;

/**
 * Refreshes the catalog soon after something arrives or leaves — a film Hook
 * delivered, an episode Sonarr imported — without a reload. The version is one
 * count on the server; only a change to it refetches anything, and a hidden tab
 * doesn't ask (it asks the moment it's looked at again). A library's endless
 * wall isn't refetched page by page: it's marked stale and fetched afresh when
 * it's next opened.
 */
export function useCatalogVersion(): void {
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: keys.catalog.version(),
    queryFn: ({ signal }) => api.get<CatalogVersion>("/catalog_version", { signal }),
    select: (response) => response.version,
    refetchInterval: CATALOG_POLL_MS,
    staleTime: 0,
    refetchOnWindowFocus: "always",
  });
  const seen = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (data === undefined) return;
    const previous = seen.current;
    seen.current = data;
    if (previous === undefined || previous === data) return;
    invalidateSparingWalls(queryClient, CATALOG_KEYS);
  }, [data, queryClient]);
}
