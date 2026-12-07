import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { TvQueryState } from "@/components/tv/TvQueryState";

const query = <T,>(over: Partial<{ isPending: boolean; isError: boolean; data: T; refetch: () => unknown }>) => ({
  isPending: false,
  isError: false,
  data: undefined as T | undefined,
  refetch: vi.fn(),
  ...over,
});

describe("TvQueryState", () => {
  it("offers a Retry the remote can reach when nothing loaded", () => {
    const failed = query<string[]>({ isError: true });
    render(<TvQueryState query={failed} errorMessage="This library didn't load.">{() => null}</TvQueryState>);
    expect(screen.getByText("This library didn't load.")).toBeInTheDocument();
    const retry = screen.getByRole("button", { name: "Try again" });
    expect(retry).toHaveAttribute("data-tv");
    fireEvent.click(retry);
    expect(failed.refetch).toHaveBeenCalled();
  });

  it("keeps what's shown when a later page failed", () => {
    render(
      <TvQueryState query={query({ isError: true, data: ["a"] })} errorMessage="Didn't load.">
        {(list) => <p>{list.join()}</p>}
      </TvQueryState>,
    );
    expect(screen.getByText("a")).toBeInTheDocument();
    expect(screen.queryByText("Didn't load.")).not.toBeInTheDocument();
  });

  it("says when there's nothing, and loads in between", () => {
    const { rerender } = render(<TvQueryState query={query({ isPending: true })} errorMessage="x" empty={{ title: "Nothing here yet" }}>{() => null}</TvQueryState>);
    expect(screen.getByText("Loading…")).toBeInTheDocument();
    rerender(<TvQueryState query={query({ data: [] })} errorMessage="x" empty={{ title: "Nothing here yet" }}>{() => null}</TvQueryState>);
    expect(screen.getByText("Nothing here yet")).toBeInTheDocument();
  });
});
