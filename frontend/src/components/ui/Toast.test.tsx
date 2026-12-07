import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Toasts, toast } from "./Toast";

const card = (text: string) => screen.getByText(text).closest("[data-sonner-toast]");

describe("Toasts", () => {
  it("announces an error in the notifications region", async () => {
    render(<Toasts />);

    act(() => toast.error("Unsubscribe failed"));

    const message = await screen.findByText("Unsubscribe failed");
    expect(message.closest("[aria-live]")).toHaveAttribute("aria-live", "polite");
    expect(card("Unsubscribe failed")).toHaveAttribute("data-type", "error");
  });

  it("shows no toast until something is said", () => {
    render(<Toasts />);
    expect(document.querySelector("[data-sonner-toast]")).toBeNull();
  });

  it("keeps a persistent one, with its title, until it's dismissed", async () => {
    vi.useFakeTimers();
    try {
      render(<Toasts />);
      act(() => toast.error("The stream stopped arriving.", { title: "Couldn't play Heat", persistent: true }));
      act(() => vi.advanceTimersByTime(60_000));

      expect(card("Couldn't play Heat")).toHaveTextContent("The stream stopped arriving.");

      act(() => screen.getByRole("button", { name: "Close toast" }).click());
      act(() => vi.advanceTimersByTime(1_000));
      expect(screen.queryByText("Couldn't play Heat")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("lets a passing one go, and shows the same news once", () => {
    vi.useFakeTimers();
    try {
      render(<Toasts />);
      act(() => toast.error("Couldn't save"));
      act(() => vi.advanceTimersByTime(10));
      act(() => toast.error("Couldn't save"));
      act(() => vi.advanceTimersByTime(10));
      expect(screen.getAllByText("Couldn't save")).toHaveLength(1);

      act(() => vi.advanceTimersByTime(7_000));
      expect(screen.queryByText("Couldn't save")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
