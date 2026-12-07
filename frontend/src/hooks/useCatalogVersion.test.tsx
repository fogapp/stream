import { InfiniteQueryObserver, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/api/client";
import { keys } from "@/lib/queryKeys";
import { useCatalogVersion } from "./useCatalogVersion";

vi.mock("@/api/client", async (original) => ({
  ...(await original<typeof import("@/api/client")>()),
  api: { get: vi.fn(), post: vi.fn(), postForm: vi.fn(), delete: vi.fn() },
}));

describe("useCatalogVersion", () => {
  beforeEach(() => vi.mocked(api.get).mockReset());

  it("refreshes the catalog, search and Hook's marks when the version moves, not on first sight", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    vi.mocked(api.get).mockResolvedValue({ version: "41.1" });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
    renderHook(() => useCatalogVersion(), { wrapper });

    await waitFor(() => expect(queryClient.getQueryData(keys.catalog.version())).toEqual({ version: "41.1" }));
    expect(invalidate).not.toHaveBeenCalled();

    vi.mocked(api.get).mockResolvedValue({ version: "41.1" });
    await queryClient.refetchQueries({ queryKey: keys.catalog.version() });
    expect(invalidate).not.toHaveBeenCalled();

    vi.mocked(api.get).mockResolvedValue({ version: "42.2" });
    await queryClient.refetchQueries({ queryKey: keys.catalog.version() });
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith(expect.objectContaining({ queryKey: keys.home.all })));
    expect(invalidate).toHaveBeenCalledWith(expect.objectContaining({ queryKey: keys.hook.all }));
    expect(invalidate).toHaveBeenCalledWith(expect.objectContaining({ queryKey: keys.search.all }));
  });

  it("marks an open wall stale without asking again for every page it has loaded", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wall = keys.movies.list({ library_id: "lib" });
    const pages = vi.fn().mockResolvedValue([]);
    queryClient.setQueryData(wall, { pages: [[], [], []], pageParams: [1, 2, 3] });
    // An observer, as if the wall were on screen: anything active-refetching would ask `pages` again.
    const observer = new InfiniteQueryObserver(queryClient, {
      queryKey: wall,
      queryFn: pages,
      initialPageParam: 1,
      getNextPageParam: () => undefined,
      staleTime: Infinity,
    });
    const unsubscribe = observer.subscribe(() => undefined);
    vi.mocked(api.get).mockResolvedValue({ version: "1" });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
    renderHook(() => useCatalogVersion(), { wrapper });
    await waitFor(() => expect(queryClient.getQueryData(keys.catalog.version())).toEqual({ version: "1" }));

    vi.mocked(api.get).mockResolvedValue({ version: "2" });
    await queryClient.refetchQueries({ queryKey: keys.catalog.version() });

    await waitFor(() => expect(queryClient.getQueryState(wall)?.isInvalidated).toBe(true));
    expect(pages).not.toHaveBeenCalled();
    unsubscribe();
  });
});
