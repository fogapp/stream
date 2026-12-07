import { act, fireEvent, render, screen } from "@testing-library/react";
import { Link, MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { PlaybackProvider, usePlayback, usePlaybackActions, usePlayingTitle } from "@/hooks/usePlayback";
import { createSession } from "@/lib/playbackSession";
import type { NextItem } from "@/types";

vi.mock("@/hooks/useProfile", () => ({ useProfile: () => ({ profile: { id: "p1" } }) }));
vi.mock("@/components/player/Player", () => ({
  Player: ({ mode, onExpand }: { mode: string; onExpand?: () => void }) => (
    <button data-testid="player" onClick={onExpand}>
      {mode}
    </button>
  ),
}));
vi.mock("@/lib/playbackSession", async (original) => ({
  ...(await original<typeof import("@/lib/playbackSession")>()),
  createSession: vi.fn(() => Promise.resolve({ id: "session-1", title: "Heat", resume_at: 0, playlist_id: null, back_path: "/movie/m1" })),
}));

const item = (id: string): NextItem => ({ kind: "episode", id, code: null, title: id, show_title: null, image: null, playlist_id: null });

describe("PlaybackProvider", () => {
  it("keeps what only acts out of playback's re-renders, and its actions reach the latest state", () => {
    const seen: { actions: ReturnType<typeof usePlaybackActions>[]; acting: number; title: number } = { actions: [], acting: 0, title: 0 };
    function Acting() {
      seen.actions.push(usePlaybackActions());
      seen.acting += 1;
      return null;
    }
    function Title() {
      usePlayingTitle();
      seen.title += 1;
      return null;
    }
    function State() {
      const { queue, size } = usePlayback();
      return <p data-testid="state">{`${size}:${queue.map((queued) => queued.id).join(",")}`}</p>;
    }
    render(
      <MemoryRouter>
        <PlaybackProvider>
          <Acting />
          <Title />
          <State />
        </PlaybackProvider>
      </MemoryRouter>,
    );
    const [actions] = seen.actions;
    const acting = seen.acting;
    const title = seen.title;

    act(() => {
      actions.enqueue(item("a"));
    });
    // Called through the first render's function: the queue it had then was empty.
    act(() => {
      actions.enqueue(item("b"));
    });
    act(() => actions.setSize("wide"));

    expect(screen.getByTestId("state")).toHaveTextContent("wide:a,b");
    expect(seen.acting).toBe(acting);
    expect(seen.title).toBe(title);
    expect(new Set(seen.actions).size).toBe(1);
  });

  it("shrinks a player expanded over the page back to the corner when a link leads somewhere", async () => {
    function Start() {
      const { play } = usePlaybackActions();
      return <button onClick={() => play("movie", "m1")}>Start</button>;
    }
    render(
      <MemoryRouter>
        <PlaybackProvider>
          <Start />
          <Link to="/show/s1?season=2">Open in Stream</Link>
        </PlaybackProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    const player = await screen.findByTestId("player");
    expect(player).toHaveTextContent("mini");
    fireEvent.click(player);
    expect(player).toHaveTextContent("full");

    fireEvent.click(screen.getByRole("link", { name: "Open in Stream" }));

    expect(screen.getByTestId("player")).toHaveTextContent("mini");
  });

  it("asks for a play from the top there, so the transcoder warms at 0 and not at the resume point", async () => {
    const create = vi.mocked(createSession);
    create.mockClear();
    function Start() {
      const { play } = usePlaybackActions();
      return (
        <>
          <button onClick={() => play("movie", "m1", { fromStart: true })}>From the top</button>
          <button onClick={() => play("movie", "m2")}>Resume</button>
        </>
      );
    }
    render(
      <MemoryRouter>
        <PlaybackProvider>
          <Start />
        </PlaybackProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "From the top" }));
    await screen.findByTestId("player");
    expect(create).toHaveBeenLastCalledWith(expect.objectContaining({ playable_id: "m1", start: 0 }));
    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    expect(create).toHaveBeenLastCalledWith(expect.objectContaining({ playable_id: "m2", start: undefined }));
  });
});
