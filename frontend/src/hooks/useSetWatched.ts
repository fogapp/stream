import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { toast } from "@/components/ui/Toast";
import { refreshWatched } from "@/lib/watched";

/** What can be marked watched: a show marks every episode it has. */
interface Watchable {
  kind: "movie" | "show" | "episode" | "video" | "clip";
  id: string;
}

export interface SetWatched {
  item: Watchable;
  watched: boolean;
  /** Say so in a toast, by this name (a card's or a menu's mark; a page's own button shows it changed). */
  announce?: string;
}

/**
 * Marking a title watched or not, everywhere it's done: the request (a
 * show's for every episode), then everything it moves — Continue watching,
 * Next up, badges, counts, and the card where it is on an endless wall.
 * Lives on the mutation, so it completes after a menu that started it has
 * closed; a failure gets the shared toast.
 */
export function useSetWatched() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ item, watched }: SetWatched) =>
      item.kind === "show"
        ? api.post(`/shows/${item.id}/watched`, { watched })
        : api.post("/watch_states", { playable_type: item.kind, playable_id: item.id, watched }),
    onSuccess: (_data, { item, watched, announce }) => {
      refreshWatched(queryClient, { kind: item.kind, id: item.id, watched });
      if (announce) toast.info(`${announce}: marked ${watched ? "watched" : "unwatched"}`);
    },
  });
}
