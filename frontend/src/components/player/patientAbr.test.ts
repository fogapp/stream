import { describe, expect, it, vi } from "vitest";
import type { AbrController } from "hls.js/light";
import { awaitingFirstByte, patientAbr } from "@/components/player/patientAbr";

const stats = (over: Partial<{ aborted: boolean; loaded: number; first: number }> = {}) => ({
  aborted: over.aborted ?? false,
  loaded: over.loaded ?? 0,
  loading: { first: over.first ?? 0 },
});

/** Stands in for hls.js's controller: its abandon check is an arrow field, as in 1.7. */
class FakeAbr {
  fragCurrent: { stats: ReturnType<typeof stats> } | null = null;
  partCurrent: { stats: ReturnType<typeof stats> } | null = null;
  checked = vi.fn();
  _abandonRulesCheck: ((level?: unknown) => void) | null = (level?: unknown) => this.checked(level);
  hls: unknown;
  constructor(hls: unknown) {
    this.hls = hls;
  }
}

const make = () => {
  const Patient = patientAbr(FakeAbr as unknown as typeof AbrController);
  return new Patient({} as never) as unknown as FakeAbr;
};

describe("patientAbr", () => {
  it("doesn't judge a fragment the server is still making", () => {
    const abr = make();
    abr.fragCurrent = { stats: stats() };
    abr._abandonRulesCheck?.();
    expect(abr.checked).not.toHaveBeenCalled();
  });

  it("applies hls.js's rules once bytes flow", () => {
    const abr = make();
    abr.fragCurrent = { stats: stats({ first: 1200, loaded: 4096 }) };
    abr._abandonRulesCheck?.("level");
    expect(abr.checked).toHaveBeenCalledWith("level");
  });

  it("lets an aborted or absent fragment through so hls.js clears its timer", () => {
    const abr = make();
    abr._abandonRulesCheck?.();
    abr.fragCurrent = { stats: stats({ aborted: true }) };
    abr._abandonRulesCheck?.();
    expect(abr.checked).toHaveBeenCalledTimes(2);
  });

  it("reads a part before its fragment", () => {
    const abr = make();
    abr.fragCurrent = { stats: stats({ first: 10, loaded: 1 }) };
    abr.partCurrent = { stats: stats() };
    abr._abandonRulesCheck?.();
    expect(abr.checked).not.toHaveBeenCalled();
  });
});

describe("awaitingFirstByte", () => {
  it("is true only before any byte", () => {
    expect(awaitingFirstByte(stats())).toBe(true);
    expect(awaitingFirstByte(stats({ first: 5 }))).toBe(false);
    expect(awaitingFirstByte(undefined)).toBe(false);
  });
});
