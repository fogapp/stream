import type { ReactNode } from "react";
import { Button } from "@/components/ui/Button";

/** What to do with what's selected: sits over the end of the list while anything is. */
export function SelectionBar({ count, noun, onClear, children }: { count: number; noun: string; onClear: () => void; children: ReactNode }) {
  if (count === 0) return null;
  return (
    <div role="toolbar" aria-label="Selected" className="sticky bottom-4 z-30 flex flex-wrap items-center gap-2 rounded-[var(--radius-card)] border border-border bg-surface-raised p-3 shadow-xl">
      <p className="mr-auto pl-1 text-sm font-medium text-foreground">
        {count} {count === 1 ? noun : `${noun}s`} selected
      </p>
      {children}
      <Button variant="ghost" size="sm" onClick={onClear}>
        Clear
      </Button>
    </div>
  );
}
