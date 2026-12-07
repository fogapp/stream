import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prefetchTitle } from "@/lib/queries";
import { PREFETCH_INTENT_MS, useTitlePrefetch } from "./useTitlePrefetch";

vi.mock("@/lib/queries", () => ({ prefetchTitle: vi.fn(() => Promise.resolve()) }));

describe("useTitlePrefetch", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(prefetchTitle).mockClear();
  });
  afterEach(() => vi.useRealTimers());

  const render = () => {
    const client = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    return renderHook(() => useTitlePrefetch("show", "s", 2), { wrapper }).result;
  };

  it("asks once the pointer rests", () => {
    const handlers = render();
    act(() => handlers.current.onPointerEnter());
    act(() => vi.advanceTimersByTime(PREFETCH_INTENT_MS));
    expect(prefetchTitle).toHaveBeenCalledWith(expect.anything(), "show", "s", 2);
  });

  it("asks for nothing when the pointer or focus only passes over", () => {
    const handlers = render();
    act(() => handlers.current.onPointerEnter());
    act(() => vi.advanceTimersByTime(PREFETCH_INTENT_MS / 2));
    act(() => handlers.current.onPointerLeave());
    act(() => handlers.current.onFocus());
    act(() => handlers.current.onBlur());
    act(() => vi.advanceTimersByTime(PREFETCH_INTENT_MS * 2));
    expect(prefetchTitle).not.toHaveBeenCalled();
  });
});
