import type { Chapter } from "@/types";

/**
 * The chapter at a moment. A chapter with no end (YouTube's info.json can
 * leave the last one open) runs to the end of the video, so the last one
 * is found too.
 */
export function chapterAt(chapters: readonly Chapter[], at: number, duration: number): Chapter | null {
  return chapters.find((chapter) => at >= chapter.start && (chapter.end === null ? at <= Math.max(duration, chapter.start) : at < chapter.end)) ?? null;
}
