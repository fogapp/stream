import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/api/client";
import { ChannelDetail } from "./ChannelDetail";

vi.mock("@/api/client", async (original) => ({
  ...(await original<typeof import("@/api/client")>()),
  api: { get: vi.fn(), post: vi.fn(), delete: vi.fn() },
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u", role: "member" } }) }));
vi.mock("@/components/viewing/VideoTile", () => ({ VideoTile: ({ video }: { video: { title: string } }) => <p>{video.title}</p> }));
vi.mock("@/components/viewing/ForProfiles", () => ({ ForProfiles: () => null }));
vi.mock("@/components/viewing/HideFromProfile", () => ({ HideFromProfile: () => null }));

const channel = {
  id: "c1", title: "Technology Connections", handle: "@tc", banner: null, avatar: null, video_count: 61, unwatched_count: 61,
  subscribed: false, description: null, url: null, youtube_id: "UC1", videos: [],
};
const page = (from: number, count: number) => Array.from({ length: count }, (_, index) => ({ id: `v${from + index}`, title: `Video ${from + index}` }));

describe("ChannelDetail", () => {
  it("asks for the channel without its videos, then pages the videos, so a long channel shows them all", async () => {
    vi.mocked(api.get).mockImplementation((url: string) => {
      if (url === "/channels/c1?videos=false") return Promise.resolve(channel);
      if (url.startsWith("/channels/c1/videos?")) return Promise.resolve(new URLSearchParams(url.split("?")[1]).get("page") === "1" ? page(1, 60) : page(61, 1));
      return Promise.reject(new Error(`unexpected ${url}`));
    });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={["/channel/c1"]}>
          <Routes>
            <Route path="/channel/:id" element={<ChannelDetail />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText("Video 60")).toBeInTheDocument();
    expect(vi.mocked(api.get).mock.calls.map(([url]) => url)).toContain("/channels/c1/videos?sort=newest&page=1&per=60");
    screen.getByRole("button", { name: "Show more" }).click();
    expect(await screen.findByText("Video 61")).toBeInTheDocument();
  });
});
