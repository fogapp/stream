import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, BellRing } from "lucide-react";
import { api } from "@/api/client";
import { creatorFeedQuery } from "@/lib/queries";
import { keys } from "@/lib/queryKeys";
import { Button } from "@/components/ui/Button";

/** Follow them: a row of their new videos on Home, and a notification when one arrives. */
export function FollowCreator({ creatorId, name }: { creatorId: string; name: string }) {
  const queryClient = useQueryClient();
  const feed = useQuery(creatorFeedQuery(creatorId));
  const followed = feed.data?.followed ?? false;
  const follow = useMutation({
    mutationFn: () => (followed ? api.delete(`/creator_feeds/${creatorId}/follow`) : api.post(`/creator_feeds/${creatorId}/follow`)),
    meta: { successMessage: followed ? `Unfollowed ${name}` : `Following ${name}. New videos show up on Home` },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: keys.creators.feeds() });
      void queryClient.invalidateQueries({ queryKey: keys.home.all });
    },
  });
  if (!feed.data) return null;
  return (
    <Button size="sm" variant={followed ? "secondary" : "primary"} aria-pressed={followed} disabled={follow.isPending} onClick={() => follow.mutate()}>
      {followed ? <BellRing className="h-3.5 w-3.5" aria-hidden /> : <Bell className="h-3.5 w-3.5" aria-hidden />}
      {followed ? "Following" : "Follow"}
    </Button>
  );
}
