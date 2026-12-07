import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Menu } from "./Menu";

function open() {
  fireEvent.click(screen.getByRole("button", { name: "Show settings" }));
}

describe("Menu", () => {
  it("keeps its panel closed until the trigger is clicked", () => {
    render(
      <Menu label="Show settings" icon={<span aria-hidden>·</span>}>
        <p>Priority</p>
      </Menu>,
    );
    expect(screen.queryByText("Priority")).not.toBeInTheDocument();
    open();
    expect(screen.getByRole("dialog", { name: "Show settings" })).toHaveTextContent("Priority");
    expect(screen.getByRole("button", { name: "Show settings" })).toHaveAttribute("aria-expanded", "true");
  });

  it("closes on Escape, giving focus back to its button", async () => {
    render(
      <Menu label="Show settings" icon={<span aria-hidden>·</span>}>
        <label htmlFor="priority">Priority</label>
        <input id="priority" />
      </Menu>,
    );
    open();
    fireEvent.keyDown(screen.getByLabelText("Priority"), { key: "Escape" });
    expect(screen.queryByText("Priority")).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Show settings" })).toHaveFocus());
  });

  it("stays open for a click on its own contents", () => {
    render(
      <Menu label="Show settings" icon={<span aria-hidden>·</span>}>
        <label htmlFor="priority">Priority</label>
        <input id="priority" />
      </Menu>,
    );
    open();
    fireEvent.pointerDown(screen.getByLabelText("Priority"));
    fireEvent.click(screen.getByLabelText("Priority"));
    expect(screen.getByLabelText("Priority")).toBeInTheDocument();
  });
});
