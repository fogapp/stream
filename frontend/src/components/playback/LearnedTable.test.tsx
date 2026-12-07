import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { LearnedTable } from "./LearnedTable";
import type { Page, PlaybackLessonRow } from "@/types";

const get = vi.fn();
vi.mock("@/api/client", () => ({ api: { get: (...args: unknown[]) => get(...args), delete: vi.fn() } }));

function lesson(id: string): PlaybackLessonRow {
  return {
    id,
    media_file_id: `f${id}`,
    filename: `File ${id}`,
    client_class: "Safari",
    rung: "direct",
    rung_label: "Playing as-is",
    failures: 1,
    successes: 0,
    failure_class: null,
    cause: null,
    last_failed_at: null,
    last_succeeded_at: null,
    active: true,
    retry_at: null,
  };
}

function page(n: number): Page<PlaybackLessonRow> {
  return { rows: [lesson(`${n}`)], total: 120, total_capped: false, page: n, per: 50 };
}

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <LearnedTable />
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe("LearnedTable", () => {
  it("starts on the first page and turns pages as the API counts them", async () => {
    get.mockImplementation((url: string) => Promise.resolve(page(Number(new URL(url, "http://x").searchParams.get("page")))));
    show();
    expect(await screen.findByText("1–50 of 120 lessons")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous page" })).toBeDisabled();
    expect(get).toHaveBeenLastCalledWith("/playback_lessons?page=1&per=50", expect.anything());

    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(await screen.findByText("51–100 of 120 lessons")).toBeInTheDocument();
    expect(get).toHaveBeenLastCalledWith("/playback_lessons?page=2&per=50", expect.anything());
  });
});
