import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import { SessionsTable } from "./SessionsTable";
import type { Page, PlaybackDecisionDetail, PlaybackDecisionRow } from "@/types";

const get = vi.fn();
vi.mock("@/api/client", () => ({ api: { get: (...args: unknown[]) => get(...args), post: vi.fn() } }));

function play(id: string, title: string): PlaybackDecisionRow {
  return {
    id,
    title,
    started_at: "2026-11-28T10:00:00Z",
    ended_at: null,
    position_seconds: 0,
    state: "ended",
    profile: null,
    device: { id: "d1", name: "Living room" },
    method: "direct",
    summary: null,
    reasons: [],
    fix_hint: null,
    transcode_error: null,
    media_file: { id: `f${id}`, filename: `${title}.mkv` },
    stalls: 0,
    recoveries: 0,
    errors: 0,
    startup_ms: 400,
    outcome: "clean",
  };
}

let shown: PlaybackDecisionRow[] = [];

function respond(url: string) {
  if (url.startsWith("/playback_decisions/facets")) return Promise.resolve({ profiles: [], devices: [] });
  if (url.startsWith("/playback_decisions?")) {
    const page: Page<PlaybackDecisionRow> = { rows: shown, total: shown.length, total_capped: false, page: 1, per: 50 };
    return Promise.resolve(page);
  }
  const id = url.split("/").pop()!;
  const detail: PlaybackDecisionDetail = { ...play(id, "Alien"), summary: "Played as it is", decision: {}, events: [] };
  return Promise.resolve(detail);
}

function Where() {
  return <output aria-label="URL">{useLocation().search}</output>;
}

function show(url = "/playback?tab=sessions") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <SessionsTable />
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}

describe("SessionsTable", () => {
  it("lets a play go from the selection once a refresh no longer shows it", async () => {
    get.mockImplementation(respond);
    shown = [play("a", "Alien"), play("b", "Brazil")];
    const client = show();
    fireEvent.click(await screen.findByRole("checkbox", { name: "Select Alien" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Brazil" }));
    expect(screen.getByRole("region", { name: "Selected rows" })).toHaveTextContent("2 plays selected");

    shown = [play("b", "Brazil")];
    await act(() => client.refetchQueries());
    expect(await screen.findByText("1 play selected")).toBeInTheDocument();
  });

  it("opens a play's particulars from its row", async () => {
    get.mockImplementation(respond);
    shown = [play("a", "Alien")];
    show();
    fireEvent.click(await screen.findByText("Living room"));
    expect(await screen.findByText("Played as it is")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Hide details" })).toHaveAttribute("aria-expanded", "true");
  });

  it("shows a health card's filters as pills, and a pill's × takes its filter out of the URL", async () => {
    get.mockImplementation(respond);
    shown = [play("a", "Alien")];
    show("/playback?tab=sessions&outcomes=failed&methods=remux");
    expect(await screen.findByRole("button", { name: "Filter: Outcome is Conversion failed" })).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith(expect.stringContaining("methods%5B%5D=remux&outcomes%5B%5D=failed"), expect.anything());

    fireEvent.click(screen.getByRole("button", { name: "Remove filter Outcome" }));
    expect(screen.getByRole("status", { name: "URL" })).toHaveTextContent("?tab=sessions&methods=remux");
  });
});
