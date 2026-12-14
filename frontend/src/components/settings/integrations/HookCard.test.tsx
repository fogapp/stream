import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "@/api/client";
import { HookCard } from "@/components/settings/integrations/HookCard";
import type { AppConnection } from "@/types";

const link = "https://fog.home.test/apps/stream/integrations?connect=hook";
const back = `&return_to=${encodeURIComponent(window.location.href)}`;

function connection(over: Partial<AppConnection>): AppConnection {
  return { app: "hook", role: "provider", installed: true, state: "available", incomplete: false, consent: false,
    restarts: false, problem: null, connect_url: null, ...over };
}

function show(available: boolean, connections: AppConnection[]) {
  vi.spyOn(api, "get").mockImplementation((path: string) =>
    Promise.resolve(path === "/hook" ? { available } : connections) as Promise<never>);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  render(<HookCard />, { wrapper });
}

describe("HookCard", () => {
  afterEach(() => vi.restoreAllMocks());

  it("links into fog to connect Hook, and back to this page", async () => {
    show(false, [connection({ connect_url: link })]);
    const connect = await screen.findByRole("link", { name: "Connect" });
    expect(connect).toHaveAttribute("href", link + back);
    expect(connect).toHaveAttribute("target", "_self");
    expect(screen.getByText(/once it\u2019s connected|once it's connected/)).toBeInTheDocument();
  });

  it("says how to connect in fog when fog offers no link", async () => {
    show(false, []);
    expect(await screen.findByText(/on Stream's Integrations tab in fog/)).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("says what stands in the way when fog gives a reason", async () => {
    show(false, [connection({ installed: false, problem: "Install hook, then connect it" })]);
    expect(await screen.findByText("Install hook, then connect it")).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("offers nothing more once both directions are connected", async () => {
    show(true, [connection({ state: "connected" }), connection({ role: "consumer", state: "connected" })]);
    expect(await screen.findByText("Connected")).toBeInTheDocument();
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("offers Hook's own connection to Stream beside it", async () => {
    const other = "https://fog.home.test/apps/hook/integrations?connect=stream";
    show(true, [connection({ state: "connected" }), connection({ role: "consumer", connect_url: other })]);
    expect(await screen.findByRole("link", { name: "Connect Hook to Stream" })).toHaveAttribute("href", other + back);
    expect(screen.queryByRole("link", { name: "Connect" })).toBeNull();
  });
});
