import { describe, expect, it } from "vitest";
import { chapterAt } from "@/components/player/chapters";

const chapters = [
  { start: 0, end: 60, title: "Intro" },
  { start: 60, end: null, title: "The rest" },
];

describe("chapterAt", () => {
  it("finds a chapter by its start and end", () => {
    expect(chapterAt(chapters, 30, 300)?.title).toBe("Intro");
  });

  it("runs an open-ended last chapter to the end of the video", () => {
    expect(chapterAt(chapters, 250, 300)?.title).toBe("The rest");
    expect(chapterAt(chapters, 300, 300)?.title).toBe("The rest");
  });

  it("finds nothing before the first or without chapters", () => {
    expect(chapterAt([{ start: 10, end: 20, title: null }], 5, 100)).toBeNull();
    expect(chapterAt([], 5, 100)).toBeNull();
  });
});
