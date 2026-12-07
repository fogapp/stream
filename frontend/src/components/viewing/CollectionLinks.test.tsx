import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { AddToCollection } from "@/components/viewing/CollectionLinks";

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { role: "admin" } }) }));
const get = vi.fn();
vi.mock("@/api/client", () => ({ api: { get: (...args: unknown[]) => get(...args), post: vi.fn(), delete: vi.fn() } }));

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <AddToCollection item={{ kind: "movie", id: "m1" }} member={[]} onChange={() => undefined} />
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe("AddToCollection", () => {
  it("says the collections didn't load, rather than showing none, and tries again", async () => {
    get.mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce([{ id: "c1", title: "Alien", collection_kind: "manual" }]);
    show();
    fireEvent.click(screen.getByRole("button", { name: "Add to collection" }));
    expect(await screen.findByText("Couldn't load collections.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Alien")).toBeInTheDocument();
    expect(screen.queryByText("Couldn't load collections.")).not.toBeInTheDocument();
  });
});
