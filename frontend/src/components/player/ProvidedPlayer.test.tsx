import { memo } from "react";
import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { NextItem, PlaybackSessionInfo } from "@/types";

const seen = vi.hoisted(() => ({ renders: 0, onNext: null as null | ((value: unknown) => void) }));

vi.mock("@/components/player/Player", () => ({
  Player: memo(function FakePlayer({ onNext, item }: { onNext: (value: unknown) => void; item: { id: string } }) {
    seen.renders += 1;
    seen.onNext = onNext;
    return <p data-testid="player">{item.id}</p>;
  }),
}));

const { ProvidedPlayer } = await import("@/components/player/ProvidedPlayer");

const session = { id: "s1" } as unknown as PlaybackSessionInfo;

function Host({ label, onNext }: { label: string; onNext: (next: NextItem) => void }) {
  return (
    <ProvidedPlayer
      // A new object and new functions on every render, as the provider writes them.
      item={{ kind: "movie", id: "m1" }}
      session={session}
      startAt={0}
      onChooseAudio={() => label}
      onChooseBurn={() => label}
      onPrefetch={() => label}
      onNext={onNext}
      onFailed={() => label}
    />
  );
}

describe("ProvidedPlayer", () => {
  it("doesn't re-render the player for new inline callbacks, and calls the newest", async () => {
    const first = vi.fn();
    const { rerender } = render(<Host label="a" onNext={first} />);
    await screen.findByTestId("player");
    const renders = seen.renders;

    const second = vi.fn();
    rerender(<Host label="b" onNext={second} />);
    expect(seen.renders).toBe(renders);

    act(() => seen.onNext?.("next"));
    expect(second).toHaveBeenCalledWith("next");
    expect(first).not.toHaveBeenCalled();
  });
});
