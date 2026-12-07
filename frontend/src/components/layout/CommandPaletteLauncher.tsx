import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { usePaletteHotkey } from "@/fog-ui/fog/palette-hotkey";
import { isTypingTarget } from "@/lib/keys";

// The palette itself (search, Hook, its forms) loads the first time it's
// opened: most visits never open it, and none needs it to paint.
const CommandPaletteDialog = lazy(() =>
  import("@/components/layout/CommandPalette").then((module) => ({ default: module.CommandPaletteDialog })),
);

/**
 * ⌘K / Ctrl-K (or "/" when not typing) opens the command palette. The keys
 * are always listened for; once opened, the dialog stays mounted so it can
 * close in place and give focus back, and each opening is a fresh one.
 */
export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  usePaletteHotkey(useCallback(() => onOpenChange(!open), [open, onOpenChange]));
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "/" && !isTypingTarget(event.target) && !open) {
        event.preventDefault();
        onOpenChange(true);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  const [opening, setOpening] = useState(open ? 1 : 0);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setOpening((count) => count + 1);
  }

  if (opening === 0) return null;
  return (
    <Suspense fallback={null}>
      <CommandPaletteDialog key={opening} open={open} onOpenChange={onOpenChange} />
    </Suspense>
  );
}
