import { describe, expect, it, vi } from "vitest";
import { attachSource, BUFFER_BYTES, bufferSeconds } from "@/components/player/source";

const handlers = { onFailure: vi.fn(), onUnsupported: vi.fn() };

describe("attachSource", () => {
  it("starts a file at the resume point with a media fragment, and at the top without one", () => {
    const element = document.createElement("video");
    attachSource(element, { kind: "file", url: "/media/s/t/original" }, 90, false, handlers);
    expect(element.getAttribute("src")).toBe("/media/s/t/original#t=90.000");

    attachSource(element, { kind: "file", url: "/media/s/t/original" }, 0, false, handlers);
    expect(element.getAttribute("src")).toBe("/media/s/t/original");
  });

  it("leaves a native HLS start to the playlist", () => {
    const element = document.createElement("video");
    attachSource(element, { kind: "hls", url: "/media/s/t/hls/index.m3u8" }, 90, true, handlers);
    expect(element.getAttribute("src")).toBe("/media/s/t/hls/index.m3u8");
  });
});

describe("bufferSeconds", () => {
  it("keeps what was asked for when the bitrate is unknown or modest", () => {
    expect(bufferSeconds(60, undefined)).toBe(60);
    expect(bufferSeconds(60, 8_000_000)).toBe(60);
  });

  it("holds a high-bitrate original to about BUFFER_BYTES ahead", () => {
    const seconds = bufferSeconds(60, 80_000_000);
    expect(seconds).toBeLessThan(60);
    expect((seconds * 80_000_000) / 8).toBeLessThanOrEqual(BUFFER_BYTES);
  });

  it("never goes below a few seconds", () => {
    expect(bufferSeconds(60, 10_000_000_000)).toBe(4);
  });
});

describe("startPending", () => {
  it("is never pending for a file or native HLS", () => {
    const element = document.createElement("video");
    expect(attachSource(element, { kind: "file", url: "/f" }, 0, false, handlers).startPending()).toBe(false);
  });
});
