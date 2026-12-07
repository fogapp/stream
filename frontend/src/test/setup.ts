import "@testing-library/jest-dom/vitest";

// Node 25 and up have a localStorage of their own, which does nothing without
// --localstorage-file and hides jsdom's. Code under test gets a working one.
if (typeof window !== "undefined" && typeof globalThis.localStorage?.setItem !== "function") {
  const items = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => void items.delete(key),
    setItem: (key, value) => void items.set(key, String(value)),
  };
  Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true });
  Object.defineProperty(window, "localStorage", { value: storage, configurable: true });
}

// jsdom has no matchMedia, and fog-ui's sidebar (shadcn's useIsMobile) reads
// it on mount. Nothing matches, as when it's absent.
if (!window.matchMedia) {
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList;
}

// sonner keeps its toasts in a module-level store and replays the live ones
// to every new <Toaster />, so one test's toasts would reach the next.
import { afterEach } from "vitest";
import { toast } from "sonner";
afterEach(() => {
  toast.dismiss();
});

// fog-ui's comboboxes are cmdk lists: cmdk measures the list with a
// ResizeObserver and scrolls the highlighted row into view; jsdom has neither.
if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}
Element.prototype.scrollIntoView ??= () => {};
