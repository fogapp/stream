import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/api/client";
import { Toasts } from "@/components/ui/Toast";
import { dismissRequest, trackedRequests, trackRequest } from "@/lib/hookRequests";
import type { HookProgress } from "@/types";
import { RequestToasts } from "./RequestToasts";

vi.mock("@/api/client", async (original) => ({
  ...(await original<typeof import("@/api/client")>()),
  api: { get: vi.fn() },
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u" } }) }));

const arrival = (overrides: Partial<HookProgress>): HookProgress => ({
  kind: "movie", title: "Arrival", phase: "downloading", detail: null, progress: 0.42, eta_seconds: 250, in_stream_id: null, episodes: null, arrived: null, hook_url: null,
  ...overrides,
});

/** Where the router is, and what the link that led there handed over. */
function Place() {
  const { pathname, search, state } = useLocation();
  return <p data-testid="place">{`${pathname}${search} ${JSON.stringify(state)}`}</p>;
}

function renderToasts(at = "/") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[at]}>
        <Toasts>
          <RequestToasts />
        </Toasts>
        <Place />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("RequestToasts", () => {
  beforeEach(() => {
    vi.mocked(api.get).mockReset();
    trackRequest({ userId: "u", kind: "movie", id: "w1", title: "Arrival", seasons: [] });
  });
  afterEach(() => trackedRequests().forEach((request) => dismissRequest(request.key)));

  it("shows how far a requested film is, and how long is left", async () => {
    vi.mocked(api.get).mockResolvedValue(arrival({}));
    renderToasts();

    expect(await screen.findByRole("group", { name: "Requested: Arrival" })).toBeInTheDocument();
    expect(await screen.findByText("Downloading · 42% · about 4 min left")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "42");
    expect(screen.queryByRole("link")).toBeNull();
    expect(api.get).toHaveBeenCalledWith("/hook/movies/w1/progress", expect.anything());
  });

  it("links to the film once Stream plays it, and opening it is the end of the toast", async () => {
    vi.mocked(api.get).mockResolvedValue(arrival({ phase: "available", progress: 1, eta_seconds: null, in_stream_id: "m1" }));
    renderToasts();

    const link = await screen.findByRole("link", { name: "Watch in Stream" });
    expect(link).toHaveAttribute("href", "/movie/m1");
    expect(screen.getByText("Ready to watch")).toBeInTheDocument();

    fireEvent.click(link);
    expect(trackedRequests()).toEqual([]);
    await waitFor(() => expect(screen.queryByRole("group", { name: "Requested: Arrival" })).toBeNull());
  });

  it("opens a show at the season that arrived, naming its new episodes, and stays to count the rest", async () => {
    dismissRequest("u-movie-w1");
    trackRequest({ userId: "u", kind: "show", id: "s1", title: "Severance", seasons: [2] });
    vi.mocked(api.get).mockResolvedValue(
      arrival({
        kind: "show", title: "Severance", in_stream_id: "sh1", episodes: { total: 10, in_stream: 2 },
        arrived: { season_number: 2, episode_numbers: [1, 2] },
      }),
    );
    renderToasts();

    const toast = await screen.findByRole("group", { name: "Requested: Severance" });
    fireEvent.click(await within(toast).findByRole("link", { name: "Open in Stream" }));

    expect(screen.getByTestId("place")).toHaveTextContent('/show/sh1?season=2 {"arrived":[1,2]}');
    expect(screen.getByRole("group", { name: "Requested: Severance" })).toBeInTheDocument();
  });

  it("sends the person to Hook when Hook needs a look at what it downloaded", async () => {
    vi.mocked(api.get).mockResolvedValue(
      arrival({
        phase: "stalled", progress: null, eta_seconds: null,
        detail: "Could not confirm the download is this film — needs a look", hook_url: "https://hook.example/wants/w1",
      }),
    );
    renderToasts();

    expect(await screen.findByText("Could not confirm the download is this film — needs a look")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Look in Hook" });
    expect(link).toHaveAttribute("href", "https://hook.example/wants/w1");
    expect(link).toHaveAttribute("target", "_blank");
  });

  it("offers Hook only when there is something there to settle", async () => {
    vi.mocked(api.get).mockResolvedValue(arrival({ phase: "finishing", progress: 1, eta_seconds: null, hook_url: "https://hook.example/wants/w1" }));
    renderToasts();

    await screen.findByText("Downloaded · Stream is filing it");
    expect(screen.queryByRole("link", { name: "Look in Hook" })).toBeNull();
  });

  it("goes when it is dismissed, and stays gone", async () => {
    vi.mocked(api.get).mockResolvedValue(arrival({}));
    renderToasts();
    await screen.findByText("Downloading · 42% · about 4 min left");

    act(() => screen.getByRole("button", { name: "Dismiss" }).click());

    expect(localStorage.getItem("stream_hook_requests")).toBe("[]");
    await waitFor(() => expect(screen.queryByRole("group", { name: "Requested: Arrival" })).toBeNull());
  });

  it("says when Hook isn't answering, rather than nothing", async () => {
    vi.mocked(api.get).mockRejectedValue(new Error("network"));
    renderToasts();

    expect(await screen.findByText("Hook isn't answering.")).toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("stays out of the way of a player, and of someone else signed in here", () => {
    vi.mocked(api.get).mockResolvedValue(arrival({}));
    renderToasts("/watch/movie/m9").unmount();
    expect(api.get).not.toHaveBeenCalled();

    dismissRequest("u-movie-w1");
    trackRequest({ userId: "someone-else", kind: "movie", id: "w1", title: "Arrival", seasons: [] });
    renderToasts();
    expect(screen.queryByRole("group")).toBeNull();
  });
});
