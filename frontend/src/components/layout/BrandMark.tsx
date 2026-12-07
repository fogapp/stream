import { cn } from "@/lib/cn";

/**
 * Stream's logo: the play mark brushed in three strokes, alone on the
 * surface. Which drawing — the one coloured for dark surfaces or for light —
 * is the `--brand-mark` token's to say (index.css), so this never branches
 * on theme, and the always-dark surfaces (the TV shell, the profile picker)
 * get the dark one from their own `data-theme`. The drawing leaves room
 * around the strokes for their spatter; it is scaled up here so the mark
 * itself fills the box.
 * Decorative: the word "Stream" beside it, or the page title, names it.
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "block h-8 w-8 shrink-0 bg-(image:--brand-mark) bg-size-[145%] bg-center bg-no-repeat",
        className,
      )}
    />
  );
}
