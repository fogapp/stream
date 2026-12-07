import { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { ActionMenu, ActionMenuItem, ActionMenuLink } from "./ActionMenu";

/** Radix opens its menu on a pointer press, not a click. */
const press = (element: Element) => fireEvent.pointerDown(element, { button: 0, ctrlKey: false, pointerType: "mouse" });

function Commands({ onWatched }: { onWatched: () => void }) {
  const [page, setPage] = useState<"main" | "more">("main");
  if (page === "more") {
    return (
      <ActionMenuItem onSelect={() => setPage("main")} keepOpen autoFocus>
        Back
      </ActionMenuItem>
    );
  }
  return (
    <>
      <ActionMenuItem onSelect={() => undefined}>Play</ActionMenuItem>
      <ActionMenuItem onSelect={onWatched}>Mark as watched</ActionMenuItem>
      <ActionMenuItem onSelect={() => setPage("more")} keepOpen>
        Add to playlist…
      </ActionMenuItem>
      <ActionMenuLink to="/show/1">Go to show</ActionMenuLink>
    </>
  );
}

function renderMenu(onWatched = vi.fn()) {
  render(
    <MemoryRouter>
      <ActionMenu label="More for Heat">{() => <Commands onWatched={onWatched} />}</ActionMenu>
      <button type="button">Elsewhere</button>
    </MemoryRouter>,
  );
  return onWatched;
}

describe("ActionMenu", () => {
  it("renders its commands only once opened", () => {
    renderMenu();
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    press(screen.getByRole("button", { name: "More for Heat" }));
    expect(screen.getByRole("menu", { name: "More for Heat" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Go to show" })).toHaveAttribute("href", "/show/1");
  });

  it("opens from the keyboard on the first command, moves with the arrows, runs one and gives focus back", async () => {
    const onWatched = renderMenu();
    const trigger = screen.getByRole("button", { name: "More for Heat" });
    trigger.focus();
    fireEvent.keyDown(trigger, { key: "Enter" });
    await waitFor(() => expect(screen.getByRole("menuitem", { name: "Play" })).toHaveFocus());
    fireEvent.keyDown(screen.getByRole("menuitem", { name: "Play" }), { key: "ArrowDown" });
    await waitFor(() => expect(screen.getByRole("menuitem", { name: "Mark as watched" })).toHaveFocus());
    fireEvent.click(screen.getByRole("menuitem", { name: "Mark as watched" }));
    expect(onWatched).toHaveBeenCalledOnce();
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("stays open for a command that turns to another page", async () => {
    renderMenu();
    press(screen.getByRole("button", { name: "More for Heat" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Add to playlist…" }));
    expect(screen.getByRole("menu")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("menuitem", { name: "Back" })).toHaveFocus());
  });

  it("closes on Escape", async () => {
    renderMenu();
    const trigger = screen.getByRole("button", { name: "More for Heat" });
    press(trigger);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("closes again on a second press of its button", () => {
    renderMenu();
    const trigger = screen.getByRole("button", { name: "More for Heat" });
    press(trigger);
    expect(screen.getByRole("menu")).toBeInTheDocument();
    press(trigger);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });
});
