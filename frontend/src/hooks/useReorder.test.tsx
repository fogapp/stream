import { describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useReorder } from "@/hooks/useReorder";

type List = { title: string; items: { id: string }[] };
const key = ["playlists", "detail", "p1"];

const setup = (save: (ids: string[]) => Promise<unknown>) => {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  client.setQueryData<List>(key, { title: "Saturday", items: [{ id: "a" }, { id: "b" }, { id: "c" }] });
  const refresh = vi.fn();
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useReorder<List>({ queryKey: key, save, refresh }), { wrapper });
  const ids = () => client.getQueryData<List>(key)!.items.map((item) => item.id);
  return { result, ids, refresh, client };
};

describe("useReorder", () => {
  it("moves the entry on screen before the server answers, and sends the new order", async () => {
    let answer: (value: unknown) => void = () => undefined;
    const save = vi.fn(() => new Promise((resolve) => (answer = resolve)));
    const { result, ids, refresh, client } = setup(save);
    act(() => result.current.move(client.getQueryData<List>(key)!.items, 2, -1));
    await waitFor(() => expect(ids()).toEqual(["a", "c", "b"]));
    expect(save).toHaveBeenCalledWith(["a", "c", "b"]);
    expect(refresh).not.toHaveBeenCalled();
    answer(null);
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("puts it back when the server refuses", async () => {
    const { result, ids, client } = setup(() => Promise.reject(new Error("no")));
    act(() => result.current.move(client.getQueryData<List>(key)!.items, 0, 1));
    await waitFor(() => expect(ids()).toEqual(["a", "b", "c"]));
  });

  it("does nothing past either end", () => {
    const save = vi.fn(() => Promise.resolve());
    const { result, client } = setup(save);
    act(() => result.current.move(client.getQueryData<List>(key)!.items, 0, -1));
    expect(save).not.toHaveBeenCalled();
  });
});
