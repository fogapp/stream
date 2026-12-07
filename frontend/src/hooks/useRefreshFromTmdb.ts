import type { QueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { useAuth } from "@/hooks/useAuth";
import { CATALOG_KEYS } from "@/hooks/useCatalogVersion";
import { useMenuAction } from "@/hooks/useMenuAction";
import { invalidateSparingWalls } from "@/lib/watched";

/** What TMDB knows about: a video or a clip has nothing there to ask for. */
export type TmdbKind = "movie" | "show" | "episode";

export const isTmdbKind = (kind: string): kind is TmdbKind => kind === "movie" || kind === "show" || kind === "episode";

/**
 * When to look again after asking. The refresh is a job, so the answer says
 * only that it was taken: details land within seconds, pictures after them.
 */
export const REFRESH_LOOKS_MS = [4_000, 15_000] as const;

function lookAgain(queryClient: QueryClient) {
  for (const delay of REFRESH_LOOKS_MS) {
    window.setTimeout(() => {
      invalidateSparingWalls(queryClient, CATALOG_KEYS);
    }, delay);
  }
}

/**
 * "Refresh from TMDB" for a "…" menu: asks TMDB again for a title's details
 * (a show's seasons with it; an episode's whole season), keeping the fields
 * an admin has locked. Null for anyone who isn't an admin — the menu leaves
 * the item out.
 */
export function useRefreshFromTmdb(): ((item: { kind: TmdbKind; id: string }, name: string) => void) | null {
  const { user } = useAuth();
  const run = useMenuAction();
  if (user?.role !== "admin") return null;
  return (item, name) =>
    run({
      work: () => api.post(`/metadata/${item.kind}/${item.id}/refresh`),
      done: `Refreshing ${name} from TMDB`,
      refresh: lookAgain,
    });
}
