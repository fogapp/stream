import { useSyncExternalStore } from "react";
import { offlineSnapshot, subscribeOfflineItems, type OfflineSnapshot } from "@/lib/offline/itemsStore";

/** What's saved in this browser, kept current as downloads move along. */
export function useOfflineItems(): OfflineSnapshot {
  return useSyncExternalStore(subscribeOfflineItems, offlineSnapshot, offlineSnapshot);
}
