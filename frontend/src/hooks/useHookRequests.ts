import { useCallback, useMemo, useSyncExternalStore } from "react";
import { useAuth } from "@/hooks/useAuth";
import { subscribeRequests, trackedRequests, trackRequest, type TrackedRequest } from "@/lib/hookRequests";

/** What the person signed in asked Hook for from this browser, and hasn't dismissed. */
export function useTrackedRequests(): TrackedRequest[] {
  const { user } = useAuth();
  const all = useSyncExternalStore(subscribeRequests, trackedRequests);
  const userId = user?.id;
  return useMemo(() => all.filter((request) => request.userId === userId), [all, userId]);
}

/** Follows something just asked for: its toast appears, and stays. */
export function useTrackRequest() {
  const { user } = useAuth();
  const userId = user?.id;
  return useCallback(
    (request: Omit<TrackedRequest, "key" | "userId">) => {
      if (userId) trackRequest({ ...request, userId });
    },
    [userId],
  );
}
