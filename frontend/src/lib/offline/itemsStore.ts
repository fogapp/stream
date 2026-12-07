import { onItemsChanged, type OfflineItem } from "@/lib/offline/store";
import { offlineSupported, visibleItems } from "@/lib/offline/downloads";

/** What's saved in this browser, as every component on the page sees it. */
export interface OfflineSnapshot {
  items: OfflineItem[];
  loaded: boolean;
}

const EMPTY: OfflineSnapshot = { items: [], loaded: false };

/**
 * One list for the whole page (a season's worth of Download buttons shares
 * it): one IndexedDB read when the first reader arrives and one per change,
 * one BroadcastChannel while anyone is listening — not one each.
 */
let snapshot: OfflineSnapshot = EMPTY;
const listeners = new Set<() => void>();
let stopListening: (() => void) | null = null;
let reading = 0;

function publish(next: OfflineSnapshot) {
  snapshot = next;
  for (const listener of listeners) listener();
}

function load() {
  if (!offlineSupported()) {
    publish({ items: [], loaded: true });
    return;
  }
  const read = ++reading;
  void visibleItems()
    .then((items) => {
      if (read === reading) publish({ items, loaded: true });
    })
    .catch(() => {
      if (read === reading) publish({ items: snapshot.items, loaded: true });
    });
}

export function subscribeOfflineItems(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) {
    if (offlineSupported()) stopListening = onItemsChanged(load);
    load();
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      stopListening?.();
      stopListening = null;
      // A later reader starts from a fresh read, not a list that may have
      // changed while nobody was listening.
      reading += 1;
      snapshot = EMPTY;
    }
  };
}

export function offlineSnapshot(): OfflineSnapshot {
  return snapshot;
}
