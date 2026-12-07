import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/api/client";
import { toast } from "@/components/ui/Toast";
import { useSetWatched } from "@/hooks/useSetWatched";
import { keys } from "@/lib/queryKeys";

vi.mock("@/api/client", async (original) => ({
  ...(await original<typeof import("@/api/client")>()),
  api: { post: vi.fn(() => Promise.resolve(null)) },
}));
vi.mock("@/components/ui/Toast", () => ({ toast: { info: vi.fn(), error: vi.fn() } }));

function setup() {
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { invalidate, ...renderHook(() => useSetWatched(), { wrapper }) };
}

describe("useSetWatched", () => {
  it("marks a whole show at once, and refreshes Home's Continue watching and Next up too", async () => {
    const { result, invalidate } = setup();
    act(() => result.current.mutate({ item: { kind: "show", id: "s1" }, watched: true }));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.post).toHaveBeenCalledWith("/shows/s1/watched", { watched: true });
    expect(invalidate).toHaveBeenCalledWith(expect.objectContaining({ queryKey: keys.home.all }));
    expect(toast.info).not.toHaveBeenCalled();
  });

  it("marks one title, and says so by name when asked", async () => {
    const { result } = setup();
    act(() => result.current.mutate({ item: { kind: "video", id: "v1" }, watched: false, announce: "Toasters" }));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.post).toHaveBeenCalledWith("/watch_states", { playable_type: "video", playable_id: "v1", watched: false });
    expect(toast.info).toHaveBeenCalledWith("Toasters: marked unwatched");
  });
});
