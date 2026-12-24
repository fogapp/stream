import { describe, expect, it } from "vitest";
import { dayLabel } from "./time";

// Local-time constructors throughout, so the suite reads the same in any zone.
const now = new Date(2026, 11, 22, 1, 0, 0);
const at = (...parts: [number, number, number, number, number]) => new Date(...parts).toISOString();

describe("dayLabel", () => {
  it("calls the same calendar day Today", () => {
    expect(dayLabel(at(2026, 11, 22, 0, 5), now)).toBe("Today");
    expect(dayLabel(at(2026, 11, 22, 23, 59), now)).toBe("Today");
  });

  it("goes by the calendar, not by 24 hours", () => {
    // Two hours ago, but last night.
    expect(dayLabel(at(2026, 11, 21, 23, 0), now)).toBe("Yesterday");
    expect(dayLabel(at(2026, 11, 21, 0, 0), now)).toBe("Yesterday");
  });

  it("names an older day, leaving the year off while it's this one", () => {
    const older = new Date(2026, 11, 19, 15, 0);
    expect(dayLabel(older.toISOString(), now)).toBe(
      older.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }),
    );
  });

  it("adds the year once it's a different one", () => {
    expect(dayLabel(at(2025, 11, 30, 15, 0), now)).toContain("2025");
    expect(dayLabel(at(2026, 5, 30, 15, 0), now)).not.toContain("2026");
  });

  it("answers for a missing or unreadable time", () => {
    expect(dayLabel(null, now)).toBe("never");
    expect(dayLabel("not a time", now)).toBe("unknown");
  });
});
