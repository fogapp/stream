import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/api/client";
import { AppShell } from "./AppShell";

vi.mock("@/api/client", async (original) => ({
  ...(await original<typeof import("@/api/client")>()),
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));
const who = vi.hoisted(() => ({ kind: "standard" }));
const attention = vi.hoisted(() => ({ items: [] as { section: string; reason: string }[] }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u", name: "Ann", role: "member" }, signOut: vi.fn() }) }));
vi.mock("@/hooks/useProfile", () => ({
  useProfile: () => ({ profile: { id: "p", name: "Robin", color: "#888", avatar: "🦊", kind: who.kind }, switchProfile: vi.fn() }),
}));
vi.mock("@/hooks/useCatalogVersion", () => ({ useCatalogVersion: () => undefined }));

function renderShell(path = "/live") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <AppShell />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("AppShell's sidebar", () => {
  beforeEach(() => {
    who.kind = "standard";
    attention.items = [];
    vi.mocked(api.get).mockReset().mockImplementation(async (path: string) => {
      if (path.startsWith("/notifications")) return { notifications: [], unread_count: 4 };
      if (path === "/sidebar") return { order: [], hidden: [] };
      if (path === "/libraries") return [];
      if (path === "/baseball" || path === "/basketball") return { available: false };
      if (path === "/settings/attention") return { items: attention.items };
      return [];
    });
  });

  it("lists the destinations, with Settings and Notifications in the dock rather than the list", async () => {
    renderShell();
    const nav = within(screen.getByRole("navigation", { name: "Navigation" }));
    expect(await nav.findByRole("link", { name: "Grid" })).toHaveAttribute("data-active", "true");
    expect(nav.queryByRole("link", { name: "Settings" })).toBeNull();
    expect(screen.getByRole("button", { name: "Settings" })).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Notifications, 4 unread" })).toHaveAttribute("href", "/notifications");
  });

  it("opens Settings' sections from the cog, then All settings", async () => {
    renderShell("/settings?tab=users");
    fireEvent.pointerDown(screen.getByRole("button", { name: "Settings" }), { button: 0, ctrlKey: false });
    const items = await screen.findAllByRole("menuitem");
    // A member: no admin-only sections.
    expect(items.map((item) => [item.textContent, item.getAttribute("href")])).toEqual([
      ["General", "/settings"],
      ["Viewing", "/settings?tab=viewing"],
      ["Libraries", "/settings?tab=libraries"],
      ["Integrations", "/settings?tab=integrations"],
      ["Users", "/settings?tab=users"],
      ["API tokens", "/settings?tab=tokens"],
      ["About", "/settings?tab=about"],
      ["All settings", "/settings"],
    ]);
    expect(screen.getByRole("menuitem", { name: "Users" })).toHaveAttribute("aria-current", "page");
  });

  it("puts a dot on the cog, and on the section, when something in Settings wants a look", async () => {
    attention.items = [{ section: "libraries", reason: "Can't read the folder for Movies" }];
    renderShell();
    const cog = await screen.findByRole("button", { name: "Settings: Can't read the folder for Movies" });
    fireEvent.pointerDown(cog, { button: 0, ctrlKey: false });
    const libraries = await screen.findByRole("menuitem", { name: /Libraries/ });
    expect(within(libraries).getByRole("img", { name: "Can't read the folder for Movies" })).toBeInTheDocument();
  });

  it("wears the profile's face in the dock", () => {
    renderShell();
    expect(screen.getByRole("button", { name: "Account: Robin" })).toHaveTextContent("🦊");
  });

  it("gives a kid profile no settings cog", async () => {
    who.kind = "kid";
    renderShell();
    await screen.findByRole("link", { name: /^Notifications/ });
    expect(screen.queryByRole("button", { name: /^Settings/ })).toBeNull();
    expect(api.get).not.toHaveBeenCalledWith("/settings/attention", expect.anything());
  });
});
