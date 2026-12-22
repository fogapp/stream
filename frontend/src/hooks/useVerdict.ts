import { useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { plural } from "@/lib/format";
import { keys } from "@/lib/queryKeys";
import { useFormMutation } from "@/hooks/useFormMutation";
import { toast } from "@/components/ui/Toast";
import type { VerdictReason } from "@/types";

/** Everything a verdict moves: the lists, the page's numbers, and a file that's gone. */
function useRefresh(creatorId: string) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: keys.creators.results(creatorId) });
    void queryClient.invalidateQueries({ queryKey: keys.creators.detail(creatorId) });
    void queryClient.invalidateQueries({ queryKey: keys.creators.feed(creatorId) });
    void queryClient.invalidateQueries({ queryKey: keys.videos.all });
  };
}

/** Says what someone thinks of some found videos, with a way back. */
export function useVerdict(creatorId: string, onDone?: () => void) {
  const refresh = useRefresh(creatorId);
  return useFormMutation<{ ids: string[] }, { ids: string[]; reason: VerdictReason }>({
    fallback: "Couldn't save that.",
    mutationFn: (given) => api.post(`/creators/${creatorId}/verdicts`, given),
    onSuccess: ({ ids }, { reason }) => {
      refresh();
      onDone?.();
      if (reason === "good") return;
      toast.info(`${plural(ids.length, "bad match", "bad matches")} set aside`, {
        action: {
          label: "Undo",
          onClick: () => void api.post(`/creators/${creatorId}/verdicts/undo`, { ids }).then(refresh, () => toast.error("Couldn't undo that.")),
        },
      });
    },
  });
}

export function useUndoVerdict(creatorId: string) {
  const refresh = useRefresh(creatorId);
  return useFormMutation<unknown, string>({
    fallback: "Couldn't undo that.",
    mutationFn: (id) => api.post(`/creators/${creatorId}/verdicts/undo`, { ids: [id] }),
    onSuccess: refresh,
  });
}
