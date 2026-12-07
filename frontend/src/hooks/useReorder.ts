import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { moveItem } from "@/lib/moveItem";

/**
 * Moving an entry of a page's list (a playlist's items, a collection's
 * titles) up or down: it moves on screen at once, the server is told the
 * new order, and a refusal puts it back. Before, nothing moved until the
 * round trip and the refetch after it.
 */
export function useReorder<D extends { items: readonly { id: string }[] }>({
  queryKey,
  save,
  refresh,
}: {
  /** The page's own query, which holds the list. */
  queryKey: QueryKey;
  save: (ids: string[]) => Promise<unknown>;
  /** What else to refresh once the server has answered. */
  refresh: () => void;
}) {
  const queryClient = useQueryClient();
  const reorder = useMutation({
    mutationFn: (items: D["items"]) => save(items.map((item) => item.id)),
    onMutate: async (items: D["items"]) => {
      await queryClient.cancelQueries({ queryKey, exact: true });
      const before = queryClient.getQueryData<D>(queryKey);
      if (before) queryClient.setQueryData<D>(queryKey, { ...before, items });
      return { before };
    },
    onError: (_error, _items, context) => {
      if (context?.before) queryClient.setQueryData<D>(queryKey, context.before);
    },
    onSettled: refresh,
  });
  return {
    move: (items: D["items"], index: number, by: -1 | 1) => {
      const next = moveItem(items, index, by);
      if (next) reorder.mutate(next);
    },
    pending: reorder.isPending,
  };
}
