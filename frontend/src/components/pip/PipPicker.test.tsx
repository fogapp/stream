import { describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { PipPicker } from "@/components/pip/PipPicker";
import { keys } from "@/lib/queryKeys";
import type { Airing, Guide, GuideStation } from "@/types";

const openPip = vi.fn();
vi.mock("@/hooks/usePlayback", () => ({ usePlayback: () => ({ pip: null }), usePlaybackActions: () => ({ openPip }) }));

const now = Date.now();
const station = (number: string, name: string, title: string): GuideStation =>
  ({
    id: `st-${number}`,
    number,
    name,
    airings: [{ id: `a-${number}`, title, subtitle: null, starts_at: new Date(now - 60_000).toISOString(), ends_at: new Date(now + 3_600_000).toISOString() } as Airing],
  }) as GuideStation;

function picker(stations: GuideStation[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(keys.live.guide("now", "4h"), { stations, now: new Date(now).toISOString(), time_zone: "UTC" } as Guide);
  client.setQueryData(keys.liveStreams.list(), []);
  client.setQueryData(keys.home.hubs(), { hubs: [] });
  client.setQueryData(keys.baseball.availability(), { available: false });
  render(
    <QueryClientProvider client={client}>
      <PipPicker playing={{ kind: "title", playable: "movie", id: "m1", title: "Heat" }} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Picture in picture" }));
  return screen.getByRole("menu");
}

describe("PipPicker", () => {
  it("lists a few channels as they are", () => {
    const menu = picker([station("2", "Comedy", "Frasier"), station("3", "Drama", "The Wire")]);
    expect(within(menu).queryByRole("searchbox")).toBeNull();
    expect(within(menu).getByRole("menuitem", { name: /2 Comedy · Frasier/ })).toBeTruthy();
  });

  it("narrows many channels by number, name or what's on, and Enter takes the first", () => {
    const many = Array.from({ length: 12 }, (_, index) => station(String(index + 1), `Channel ${index + 1}`, `Show ${index + 1}`));
    many.push(station("40", "Westerns", "Gunsmoke"));
    const menu = picker(many);
    const field = within(menu).getByRole("searchbox", { name: "Find a channel" });

    fireEvent.change(field, { target: { value: "gunsm" } });
    expect(within(menu).getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["40 Westerns · Gunsmoke"]);

    fireEvent.change(field, { target: { value: "nothing like it" } });
    expect(within(menu).getByText(/No channel matches/)).toBeTruthy();

    fireEvent.change(field, { target: { value: "1" } });
    expect(within(menu).getAllByRole("menuitem")[0]?.textContent).toBe("1 Channel 1 · Show 1");
    fireEvent.keyDown(field, { key: "Enter" });
    expect(openPip).toHaveBeenCalledWith({ kind: "station", stationId: "st-1", number: "1", title: "Channel 1" });
  });
});
