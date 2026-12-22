import { useQueryClient } from "@tanstack/react-query";
import { useFormMutation } from "@/hooks/useFormMutation";
import { keys } from "@/lib/queryKeys";
import type { CreatorDetail } from "@/types";

/** A change to a creator, whose answer is their whole page as it now stands. */
export function useCreatorChange<TVariables>(id: string, change: (given: TVariables) => Promise<CreatorDetail>, onDone?: () => void) {
  const queryClient = useQueryClient();
  return useFormMutation<CreatorDetail, TVariables>({
    fallback: "Couldn't save that.",
    mutationFn: change,
    onSuccess: (creator) => {
      queryClient.setQueryData(keys.creators.detail(id), creator);
      void queryClient.invalidateQueries({ queryKey: keys.creators.list() });
      onDone?.();
    },
  });
}
