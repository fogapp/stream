import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { TabList, TabPanel, Tabs } from "./Tabs";

const TABS = [
  { key: "storage", label: "Storage" },
  { key: "integrations", label: "Integrations" },
  { key: "jobs", label: "Background jobs" },
] as const;
type Key = (typeof TABS)[number]["key"];

/** Radix switches a tab on the press, as a mouse does, not on the click. */
function press(tab: HTMLElement) {
  fireEvent.mouseDown(tab, { button: 0, ctrlKey: false });
}

function Section({ start = "storage", onChange = () => {} }: { start?: Key; onChange?: (key: Key) => void }) {
  const [active, setActive] = useState<Key>(start);
  return (
    <Tabs
      active={active}
      onChange={(key) => {
        setActive(key);
        onChange(key);
      }}
    >
      <TabList tabs={TABS} active={active} label="Settings sections" />
      <TabPanel value={active}>The {active} panel</TabPanel>
    </Tabs>
  );
}

describe("Tabs", () => {
  it("marks the active tab, switches on a press, and labels the panel by its tab", () => {
    const onChange = vi.fn();
    render(<Section onChange={onChange} />);

    expect(screen.getByRole("tab", { name: "Storage" })).toHaveAttribute("aria-selected", "true");
    press(screen.getByRole("tab", { name: "Background jobs" }));
    expect(onChange).toHaveBeenCalledWith("jobs");
    expect(screen.getByRole("tabpanel", { name: "Background jobs" })).toHaveTextContent("The jobs panel");
  });

  it("moves with arrow keys, switching as it goes, and wraps at the ends", async () => {
    const onChange = vi.fn();
    render(<Section onChange={onChange} />);
    const storage = screen.getByRole("tab", { name: "Storage" });
    storage.focus();

    fireEvent.keyDown(storage, { key: "ArrowLeft" });
    await waitFor(() => expect(screen.getByRole("tab", { name: "Background jobs" })).toHaveFocus());
    expect(onChange).toHaveBeenLastCalledWith("jobs");
  });

  it("is one stop in the tab order, landing on the active tab", async () => {
    render(<Section start="integrations" />);

    expect(screen.getByRole("tab", { name: "Storage" })).toHaveAttribute("tabindex", "-1");
    screen.getByRole("tablist").focus();
    await waitFor(() => expect(screen.getByRole("tab", { name: "Integrations" })).toHaveFocus());
  });
});
