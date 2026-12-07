import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { RouteButton } from "@/components/ui/Button";

describe("RouteButton", () => {
  it("is one link, styled as a button, with no button inside", () => {
    render(
      <MemoryRouter>
        <RouteButton to="/live" variant="ghost" data-tv>
          Full guide
        </RouteButton>
      </MemoryRouter>,
    );
    const link = screen.getByRole("link", { name: "Full guide" });
    expect(link).toHaveAttribute("href", "/live");
    expect(link).toHaveAttribute("data-tv");
    expect(link.className).toContain("rounded-[var(--radius-control)]");
    expect(link.querySelector("button")).toBeNull();
    expect(link).not.toHaveAttribute("target");
  });
});
