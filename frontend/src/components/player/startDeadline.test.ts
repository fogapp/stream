import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { START_PENDING_GRACE_MS, START_WITHIN_MS, watchStart } from "@/components/player/startDeadline";

const element = (readyState = 0) => {
  const video = document.createElement("video");
  Object.defineProperty(video, "readyState", { value: readyState, configurable: true });
  return video;
};

describe("watchStart", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("gives up after thirty seconds of nothing", () => {
    const missed = vi.fn();
    watchStart(element(), () => false, missed);
    vi.advanceTimersByTime(START_WITHIN_MS);
    expect(missed).toHaveBeenCalledWith(30);
  });

  it("waits longer while the start's requests are still being answered", () => {
    const missed = vi.fn();
    watchStart(element(), () => true, missed);
    vi.advanceTimersByTime(START_WITHIN_MS);
    expect(missed).not.toHaveBeenCalled();
    vi.advanceTimersByTime(START_PENDING_GRACE_MS);
    expect(missed).toHaveBeenCalledWith(45);
  });

  it("does nothing once there's a picture, or after being cancelled", () => {
    const missed = vi.fn();
    watchStart(element(2), () => false, missed);
    const cancel = watchStart(element(), () => false, missed);
    cancel();
    vi.advanceTimersByTime(START_WITHIN_MS + START_PENDING_GRACE_MS);
    expect(missed).not.toHaveBeenCalled();
  });
});
