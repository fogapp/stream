import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "@/api/client";
import { toast } from "@/components/ui/Toast";
import { REFRESH_LOOKS_MS, useRefreshFromTmdb } from "@/hooks/useRefreshFromTmdb";

const auth = vi.hoisted(() => ({ role: "admin" }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { role: auth.role } }) }));

function setup() {
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { invalidate, hook: renderHook(() => useRefreshFromTmdb(), { wrapper }) };
}

describe("useRefreshFromTmdb", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    auth.role = "admin";
  });

  it("asks for the refresh, says so, and looks again once the job has had time", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const post = vi.spyOn(api, "post").mockResolvedValue(undefined);
    const info = vi.spyOn(toast, "info");
    const { hook, invalidate } = setup();

    act(() => hook.result.current?.({ kind: "show", id: "s1" }, "Severance"));

    await waitFor(() => expect(info).toHaveBeenCalledWith("Refreshing Severance from TMDB"));
    expect(post).toHaveBeenCalledWith("/metadata/show/s1/refresh");
    expect(invalidate).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(REFRESH_LOOKS_MS[0]));
    expect(invalidate).toHaveBeenCalledWith(expect.objectContaining({ queryKey: ["shows"] }));
    expect(invalidate).toHaveBeenCalledWith(expect.objectContaining({ queryKey: ["home"] }));
  });

  it("isn't offered to someone who isn't an admin", () => {
    auth.role = "member";
    expect(setup().hook.result.current).toBeNull();
  });
});
