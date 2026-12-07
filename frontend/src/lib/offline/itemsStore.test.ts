import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const visibleItems = vi.fn();
const offlineSupported = vi.fn(() => true);
const stop = vi.fn();
const onItemsChanged = vi.fn((_listener: () => void) => stop);

vi.mock("@/lib/offline/downloads", () => ({ visibleItems: () => visibleItems(), offlineSupported: () => offlineSupported() }));
vi.mock("@/lib/offline/store", () => ({ onItemsChanged: (listener: () => void) => onItemsChanged(listener) }));

const { offlineSnapshot, subscribeOfflineItems } = await import("@/lib/offline/itemsStore");

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("the offline items store", () => {
  beforeEach(() => {
    visibleItems.mockReset().mockResolvedValue([{ id: "a" }]);
    onItemsChanged.mockClear();
    stop.mockClear();
  });
  afterEach(() => vi.clearAllMocks());

  it("reads once and opens one channel however many components listen", async () => {
    const unsubscribers = Array.from({ length: 24 }, () => subscribeOfflineItems(() => undefined));
    await flush();
    expect(visibleItems).toHaveBeenCalledTimes(1);
    expect(onItemsChanged).toHaveBeenCalledTimes(1);
    expect(offlineSnapshot()).toEqual({ items: [{ id: "a" }], loaded: true });
    for (const unsubscribe of unsubscribers) unsubscribe();
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("reads again once per change, for everyone", async () => {
    const unsubscribe = subscribeOfflineItems(vi.fn());
    subscribeOfflineItems(vi.fn())();
    await flush();
    visibleItems.mockResolvedValue([{ id: "a" }, { id: "b" }]);
    onItemsChanged.mock.calls[0]![0]();
    await flush();
    expect(visibleItems).toHaveBeenCalledTimes(2);
    expect(offlineSnapshot().items).toHaveLength(2);
    unsubscribe();
  });

  it("starts fresh after everyone has gone", async () => {
    const unsubscribe = subscribeOfflineItems(() => undefined);
    await flush();
    unsubscribe();
    expect(offlineSnapshot()).toEqual({ items: [], loaded: false });
  });
});
