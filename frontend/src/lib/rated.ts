import type { QueryClient } from "@tanstack/react-query";
import { keys } from "@/lib/queryKeys";

/**
 * An episode's rating shows on its season and its show's page; nothing
 * else under `shows` (the walls, More like this, other seasons) changes,
 * so nothing else is fetched again.
 */
export function refreshRatedEpisode(queryClient: QueryClient, showId: string, seasonNumber: number) {
  void queryClient.invalidateQueries({ queryKey: keys.shows.season(showId, seasonNumber) });
  void queryClient.invalidateQueries({ queryKey: keys.shows.detail(showId), exact: true });
}
