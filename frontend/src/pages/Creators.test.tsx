import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "@/api/client";
import { CreatorDetail } from "@/pages/CreatorDetail";
import { Creators } from "@/pages/Creators";
import { Youtube } from "@/components/settings/Youtube";
import type { CreatorChannel, CreatorDetail as Creator, CreatorFact, CreatorFeed, CreatorFeedVideo, CreatorSearch, CreatorVideo, YoutubeStatus } from "@/types";

function fact(over: Partial<CreatorFact>): CreatorFact {
  return { id: "f1", key: "k", value: "v", label: null, platform: null, url: null, source: "wikidata", source_url: null, edited: false,
    hidden: false, handle: null, avatar_url: null, snippet: null, shared_name: false, ...over };
}

const creator: Creator = {
  id: "c1", name: "Northernlion", real_name: "Ryan Letourneau", avatar: null, banner: null, identified_at: "2026-12-22T00:00:00Z",
  bio: "A Canadian streamer.", bio_source_url: "https://en.wikipedia.org/wiki/Northernlion", wikidata_id: "Q110665353", locked_fields: [], identify_error: null, disk: { used: 0, limit: 107_374_182_400, coming: 0, waiting: 0, folder: true }, disk_budget_gb: 100, get_shorts: false,
  discovered_at: "2026-12-22T00:10:00Z", discover_error: null, scanning: false, held_until: null, scans_automatically: false, around: { people: [{ name: "hcjustin", url: "https://www.twitch.tv/hcjustin", videos: 27 }], topics: [] },
  glance: { subscribers: 1_400_000, channels: 1, videos: 1, streams: 0, library: 0, downloaded: 0, aside: 0, unjudged: 1, new: 1, timeline: { clips: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 3] } },
  facts: {
    alias: [], detail: [], article: [], channel: [fact({ id: "ch", value: "Northernlion", handle: "@Northernlion" })],
    link: [fact({ id: "tw", value: "northernlion", platform: "twitch", url: "https://www.twitch.tv/northernlion" }), fact({ id: "bad", value: "notthem", platform: "x", hidden: true })],
  },
};

const search: CreatorSearch = {
  problems: ["Wikidata couldn't be searched: too busy"],
  candidates: [
    { name: "Northernlion", description: "Canadian YouTuber", aliases: ["NL"], wikidata_id: "Q110665353", avatar_url: null, creator_id: null,
      channels: [{ youtube_id: "UC3", title: "Northernlion", handle: null, subscribers: 1_400_000 }] },
    { name: "Dan", description: null, aliases: [], wikidata_id: null, avatar_url: null, creator_id: "c9", channels: [] },
  ],
};

const video: CreatorVideo = {
  id: "v1", youtube_id: "UVZvVSKTG-8", title: "i can fix him", duration: 605, views: 10, published_at: "2026-12-21T00:00:00Z", short: false,
  url: "https://www.youtube.com/watch?v=UVZvVSKTG-8", role: "guest", score: 0.55, reasons: [{ kind: "named", text: "Names them in the title" }],
  ignored: false, hidden_by: null, verdict: null, unsure: false, judged: false, new: true, channel: { id: "cc1", title: "The Library", ignored: false }, moment: { heard: true, others: [{ id: "v9", title: "The British Krillion", channel: "The NL Archive", url: "https://www.youtube.com/watch?v=O4RX6cknS0E", duration: 740 }] }, stream_on: "2026-12-03", video_id: null, bytes: 210_000_000, download: null, download_error: null,
};

const channel: CreatorChannel = {
  id: "cc1", youtube_id: "UC_O58Rr2DOskJvs9bArpLkQ", title: "The Library", handle: null, avatar_url: null, subscribers: 325_000, url: "https://www.youtube.com/channel/UC_O58Rr2DOskJvs9bArpLkQ",
  role: "clips", rule: "ask", reasons: [{ kind: "channel", text: "100% of the channel's recent uploads link to them" }], last_upload_at: null, video_count: 12,
  preferred: false, recent: ["UVZvVSKTG-8"], check_error: null, channel_id: "lib1", followed: true,
};

const feed: CreatorFeed = {
  id: "c1", name: "Northernlion", real_name: "Ryan Letourneau", avatar: null, banner: null, identified_at: "2026-12-22T00:00:00Z", bio: null, bio_source_url: null,
  video_count: 3, unwatched_count: 2, latest: "2026-12-21", followed: false, links: [], roles: { clips: 2, guest: 1 },
};

const watchable: CreatorFeedVideo = {
  kind: "video", id: "lib-v1", title: "bouba", upload_date: "2026-12-21", duration_seconds: 300, images: {}, progress: null, watched: false,
  channel: { id: "lib1", title: "The Library", avatar: null }, role: "clips", found_id: "v1",
};

const youtube: YoutubeStatus = {
  yt_dlp_version: "2026.12.20", libraries: [], tracked: [], downloads: { queued: 0, downloading: 0, done: 0, failed: 0, skipped: 0, removed: 0 }, end_screen: true,
  creators: { automatic: false, count: 0, scanning: 0, last_scanned_at: null, held_until: null },
};

function answer(path: string) {
  if (path === "/youtube") return youtube;
  if (path.startsWith("/creator_feeds/c1/videos")) return [watchable];
  if (path === "/creator_feeds/c1") return feed;
  if (path === "/creator_feeds") return [feed];
  if (path.includes("/verdicts/preview")) return { channel: { title: "The Library", videos: 12 }, downloaded: true, alike: [{ ...video, id: "v2", title: "i can fix him too" }] };
  if (path.endsWith("/verdicts"))
    return {
      verdicts: 9, months: [{ month: "2026-12", judged: 9, right: 7 }],
      voice: { videos: 6, needed: 2, learned_at: "2026-12-22T00:00:00Z", last_error: null, checked: 5, heard: 2 },
      models: [
        { kind: "match", version: 2, examples: 14, right: 0.92, right_without: 0.8, latest: 2, hiding: 3, good: 8, bad: 6, needed: 4, leans: [{ sort: "word", text: "guide", good: false }] },
        { kind: "taste", version: null, examples: null, right: null, right_without: null, latest: null, hiding: 0, good: 5, bad: 1, needed: 4, leans: [] },
      ],
      recent: [{ id: "said1", youtube_id: "UVZvVSKTG-8", title: "a lion guide", reason: "not_them", at: "2026-12-22T00:00:00Z", file_deleted: true }],
    };
  if (path.includes("/estimate")) return [{ since: "new", videos: 0, bytes: 0 }, { since: "year", videos: 40, bytes: 8_589_934_592 }];
  if (path.includes("/videos")) return [video];
  if (path.endsWith("/channels")) return [channel];
  return path === "/creators" ? [] : creator;
}

function show(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>{children}</MemoryRouter>
    </QueryClientProvider>
  );
  render(
    <Routes>
      <Route path="/settings" element={<Youtube />} />
      <Route path="/creators" element={<Creators />} />
      <Route path="/creator/:id" element={<CreatorDetail />} />
    </Routes>,
    { wrapper },
  );
}

const who = { role: "admin", kind: "standard" };
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u", role: who.role } }) }));
vi.mock("@/hooks/useProfile", () => ({ useProfile: () => ({ profile: { id: "p", kind: who.kind } }) }));
vi.mock("@/hooks/usePlayback", () => ({
  usePlayback: () => ({ current: null, pip: null, enqueue: vi.fn(), openPip: vi.fn() }), usePlayingTitle: () => null, usePlaybackActions: () => ({ enqueue: vi.fn() }),
}));

describe("Creators", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    who.role = "admin";
  });

  it("is only watching for a member: their videos, by what they are, and following them", async () => {
    who.role = "member";
    const get = vi.spyOn(api, "get").mockImplementation((path: string) => Promise.resolve(answer(path)) as Promise<never>);
    const post = vi.spyOn(api, "post").mockResolvedValue({ followed: true } as never);
    show("/creators");
    expect(await screen.findByText("2 unwatched")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add creator" })).toBeNull();
    fireEvent.click(screen.getByRole("link", { name: /Northernlion/ }));

    expect((await screen.findAllByText("bouba")).length).toBeGreaterThan(0);
    expect(screen.queryByRole("tab")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Guest 1" }));
    await waitFor(() => expect(get).toHaveBeenCalledWith(expect.stringContaining("role=guest"), expect.anything()));
    fireEvent.click(screen.getByRole("button", { name: "Follow" }));
    await waitFor(() => expect(post).toHaveBeenCalledWith("/creator_feeds/c1/follow"));
    expect(get.mock.calls.map(([path]) => path).filter((path) => path.startsWith("/creators"))).toEqual([]);
  });

  it("scans everyone when asked, once, and by itself only when switched on", async () => {
    const status = { ...youtube, creators: { automatic: false, count: 2, scanning: 0, last_scanned_at: null, held_until: null } };
    vi.spyOn(api, "get").mockImplementation((path: string) => Promise.resolve(path === "/youtube" ? status : answer(path)) as Promise<never>);
    const post = vi.spyOn(api, "post").mockResolvedValue({ ...status.creators, scanning: 2 } as never);
    const patch = vi.spyOn(api, "patch").mockResolvedValue({ ...status, creators: { ...status.creators, automatic: true } } as never);
    show("/settings");
    const toggle = await screen.findByRole("checkbox", { name: /Scan automatically/ });
    expect(toggle).not.toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Scan all 2 now" }));
    expect(await screen.findByRole("button", { name: "Scanning…" })).toBeDisabled();
    expect(post).toHaveBeenCalledWith("/creators/scan");
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle).toBeChecked());
    expect(patch).toHaveBeenCalledWith("/youtube/creators", { enabled: true });
  });

  it("waits to be told to look for someone just added", async () => {
    let who: Creator = { ...creator, discovered_at: null };
    vi.spyOn(api, "get").mockImplementation((path: string) => Promise.resolve(path === "/creators/c1" ? who : answer(path)) as Promise<never>);
    const post = vi.spyOn(api, "post").mockImplementation(() => {
      who = { ...who, scanning: true };
      return Promise.resolve(undefined) as Promise<never>;
    });
    show("/creator/c1");
    expect(await screen.findByText(/Not searched for yet/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Scan now" }));
    expect(await screen.findByText(/Searching YouTube for them/)).toBeInTheDocument();
    expect(post).toHaveBeenCalledWith("/creators/c1/discover");
    expect(screen.getByRole("button", { name: "Scanning…" })).toBeDisabled();
  });

  it("says when YouTube asked it to slow down, and that the scan goes on", async () => {
    const who: Creator = { ...creator, scanning: true, held_until: new Date(Date.now() + 3_600_000).toISOString() };
    vi.spyOn(api, "get").mockImplementation((path: string) => Promise.resolve(path === "/creators/c1" ? who : answer(path)) as Promise<never>);
    show("/creator/c1");
    expect(await screen.findByText(/asked Stream to slow down, so it waits until .* The scan goes on after that/)).toBeInTheDocument();
  });

  it("opens on what there is to watch, where one can be called a bad match", async () => {
    const here = { ...creator, glance: { ...creator.glance, library: 3 } };
    vi.spyOn(api, "get").mockImplementation((path: string) => Promise.resolve(path === "/creators/c1" ? here : answer(path)) as Promise<never>);
    show("/creator/c1");
    expect(await screen.findByRole("tab", { name: "Watch 3" })).toHaveAttribute("aria-selected", "true");
    fireEvent.pointerDown(await screen.findByRole("button", { name: "More for bouba" }), { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Bad match…" }));
    expect(await screen.findByRole("dialog", { name: "Bad match" })).toHaveTextContent("bouba");
  });

  it("finds someone, says what couldn't be asked, and opens the one picked", async () => {
    vi.spyOn(api, "get").mockImplementation((path: string) => Promise.resolve(answer(path)) as Promise<never>);
    const post = vi.spyOn(api, "post").mockImplementation((path: string) => Promise.resolve(path === "/creators/search" ? search : creator) as Promise<never>);
    show("/creators");
    await screen.findByText("Nobody yet");
    fireEvent.click(screen.getAllByRole("button", { name: "Add creator" })[0]);
    fireEvent.change(screen.getByLabelText("Name or channel link"), { target: { value: "northernlion" } });
    fireEvent.click(screen.getByRole("button", { name: "Find them" }));

    expect(await screen.findByText("Northernlion (1.4M)")).toBeInTheDocument();
    expect(screen.getByText(/too busy/)).toBeInTheDocument();
    // Dan is followed already.
    expect(screen.getByRole("link", { name: "Open" })).toHaveAttribute("href", "/creator/c9");
    fireEvent.click(screen.getByRole("button", { name: "Add Northernlion" }));

    expect(await screen.findByRole("heading", { name: "Northernlion", level: 1 })).toBeInTheDocument();
    expect(post).toHaveBeenLastCalledWith("/creators", { name: "Northernlion", wikidata_id: "Q110665353", channel_ids: ["UC3"] });
  });

  it("links out, says who said so, and hides what's wrong", async () => {
    vi.spyOn(api, "get").mockImplementation((path: string) => Promise.resolve(answer(path)) as Promise<never>);
    const patch = vi.spyOn(api, "patch").mockResolvedValue(creator as never);
    show("/creator/c1?tab=about");
    const links = await screen.findByRole("region", { name: "Find them elsewhere" });
    expect(within(links).getByRole("link", { name: /northernlion/ })).toHaveAttribute("target", "_blank");
    expect(within(links).getByText(/Wikidata/)).toBeInTheDocument();
    expect(screen.queryByText("notthem")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show 1 hidden" }));
    expect(screen.getByText("notthem")).toBeInTheDocument();

    fireEvent.pointerDown(within(links).getByRole("button", { name: "More for northernlion" }), { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Not right, hide it" }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith("/creators/c1/facts/tw", { hidden: true }));
  });

  it("shows what was found and why, and sets aside what's picked", async () => {
    vi.spyOn(api, "get").mockImplementation((path: string) => Promise.resolve(answer(path)) as Promise<never>);
    const patch = vi.spyOn(api, "patch").mockResolvedValue(undefined as never);
    show("/creator/c1");
    expect(await screen.findByText("Names them in the title")).toBeInTheDocument();
    expect(screen.getByText("New")).toBeInTheDocument();
    expect(screen.getByText("Not judged yet")).toBeInTheDocument();
    expect(screen.queryByRole("toolbar")).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select i can fix him" }));
    fireEvent.click(within(screen.getByRole("toolbar", { name: "Selected" })).getByRole("button", { name: "Ignore" }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith("/creators/c1/videos", { ids: ["v1"], ignored: true }));
    await waitFor(() => expect(screen.queryByRole("toolbar")).toBeNull());
  });

  it("says who else cut the same moment, and whose cut to keep", async () => {
    vi.spyOn(api, "get").mockImplementation((path: string) => Promise.resolve(answer(path)) as Promise<never>);
    const patch = vi.spyOn(api, "patch").mockResolvedValue([{ ...channel, preferred: true }] as never);
    show("/creator/c1");
    expect(await screen.findByRole("link", { name: "The NL Archive (12:20)" })).toHaveAttribute("href", "https://www.youtube.com/watch?v=O4RX6cknS0E");
    expect(screen.getByText(/^Same moment as/)).toBeInTheDocument();

    cleanup();
    show("/creator/c1?tab=channels");
    fireEvent.click(await screen.findByRole("button", { name: `Prefer ${channel.title}'s cuts` }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith("/creators/c1/channels/preferred", { ids: [channel.id], preferred: true }));
    expect(await screen.findByRole("button", { name: `Stop preferring ${channel.title}'s cuts` })).toHaveAttribute("aria-pressed", "true");
  });

  it("says what's wrong with one, and with the others like it", async () => {
    vi.spyOn(api, "get").mockImplementation((path: string) => Promise.resolve(answer(path)) as Promise<never>);
    const post = vi.spyOn(api, "post").mockResolvedValue({ ids: ["said1", "said2"] } as never);
    show("/creator/c1");
    fireEvent.click(await screen.findByRole("checkbox", { name: "Select i can fix him" }));
    fireEvent.click(screen.getByRole("button", { name: "Bad match" }));
    const dialog = await screen.findByRole("dialog", { name: "Bad match" });
    expect(await within(dialog).findByText(/Its file is deleted straight away/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("radio", { name: /Not my kind of thing/ }));
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "The same goes for 1 video like it" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Bad match" }));
    await waitFor(() => expect(post).toHaveBeenCalledWith("/creators/c1/verdicts", { ids: ["v1", "v2"], reason: "not_my_thing" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("asks about what it isn't sure of", async () => {
    vi.spyOn(api, "get").mockImplementation((path: string) => Promise.resolve(path.includes("sort=unsure") ? [{ ...video, unsure: true }] : answer(path)) as Promise<never>);
    const post = vi.spyOn(api, "post").mockResolvedValue({ ids: ["said1"] } as never);
    show("/creator/c1");
    fireEvent.click(await screen.findByRole("button", { name: "Yes, i can fix him is right" }));
    await waitFor(() => expect(post).toHaveBeenCalledWith("/creators/c1/verdicts", { ids: ["v1"], reason: "good" }));
  });

  it("shows what it has learned, and takes back what was said", async () => {
    vi.spyOn(api, "get").mockImplementation((path: string) => Promise.resolve(answer(path)) as Promise<never>);
    const post = vi.spyOn(api, "post").mockResolvedValue(undefined as never);
    show("/creator/c1?tab=learning");
    expect(await screen.findByText(/heard them in 2/)).toBeInTheDocument();
    expect(await screen.findByText("7 of 9")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Telling whether it's them" })).toHaveTextContent("92% of the time; the evidence alone gets 80%");
    expect(screen.getByRole("region", { name: "Your kind of thing" })).toHaveTextContent("Needs 3 more bad ones before it can learn anything");
    fireEvent.click(screen.getByRole("button", { name: "Undo what you said about a lion guide" }));
    await waitFor(() => expect(post).toHaveBeenCalledWith("/creators/c1/verdicts/undo", { ids: ["said1"] }));
  });

  it("downloads what's picked, saying how big it is", async () => {
    vi.spyOn(api, "get").mockImplementation((path: string) => Promise.resolve(answer(path)) as Promise<never>);
    const post = vi.spyOn(api, "post").mockResolvedValue(undefined as never);
    show("/creator/c1");
    fireEvent.click(await screen.findByRole("checkbox", { name: "Select i can fix him" }));
    fireEvent.click(screen.getByRole("button", { name: "Download, about 200 MB" }));
    await waitFor(() => expect(post).toHaveBeenCalledWith("/creators/c1/picks", { ids: ["v1"] }));
  });

  it("asks how far back to go before including a channel", async () => {
    const other = { ...channel, channel_id: null, followed: false };
    vi.spyOn(api, "get").mockImplementation((path: string) => Promise.resolve(path.endsWith("/channels") ? [other] : answer(path)) as Promise<never>);
    const patch = vi.spyOn(api, "patch").mockResolvedValue([{ ...other, rule: "get" }] as never);
    show("/creator/c1?tab=channels");
    fireEvent.click(await screen.findByRole("radio", { name: "Included" }));
    const dialog = await screen.findByRole("dialog", { name: "Include The Library" });
    fireEvent.click(await within(dialog).findByRole("radio", { name: /The last year too.*40 videos, about 8.0 GB/ }));
    expect(within(dialog).queryByText(/more than the/)).toBeNull();
    expect(patch).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Include" }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith("/creators/c1/channels", { ids: ["cc1"], rule: "get", since: "year" }));
  });

  it("includes a channel, says it's followed already, and leads to its videos", async () => {
    vi.spyOn(api, "get").mockImplementation((path: string) => Promise.resolve(answer(path)) as Promise<never>);
    const patch = vi.spyOn(api, "patch").mockResolvedValue([{ ...channel, rule: "get" }] as never);
    show("/creator/c1?tab=channels");
    const group = await screen.findByRole("region", { name: "Clips and edits" });
    expect(within(group).getByRole("link", { name: "You follow this" })).toHaveAttribute("href", "/channel/lib1");
    fireEvent.click(within(group).getByRole("radio", { name: "Included" }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith("/creators/c1/channels", { ids: ["cc1"], rule: "get" }));
    await waitFor(() => expect(screen.getByRole("radio", { name: "Included" })).toBeChecked());
    fireEvent.click(screen.getByRole("button", { name: "12 videos" }));
    expect(await screen.findByRole("button", { name: /Only The Library/ })).toBeInTheDocument();
    expect(vi.mocked(api.get)).toHaveBeenCalledWith(expect.stringContaining("channel_id=cc1"), expect.anything());
  });
});
