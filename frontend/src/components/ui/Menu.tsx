import type { ReactNode } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/fog-ui/ui/popover";
import { cn } from "@/lib/cn";

/**
 * A popover hung off a button, for the controls a page needs to keep but not
 * to show: settings that are set once and then left alone. The panel holds
 * arbitrary children rather than a list of menu items, because what gets
 * tucked away here is usually a small form (a show's auto-skip preferences),
 * not a set of commands — those are an `ActionMenu`.
 *
 * fog-ui's popover (Radix): Escape or a click away closes it, focus goes
 * back to the button, and it flips to stay on screen.
 */
export function Menu({
  label,
  icon,
  children,
  align = "right",
  placement = "below",
  className,
}: {
  /** Accessible name for the trigger — the panel's heading too. */
  label: string;
  icon: ReactNode;
  children: ReactNode;
  align?: "left" | "right";
  /** Above for a control bar along the bottom of the screen. */
  placement?: "below" | "above";
  className?: string;
}) {
  return (
    <Popover>
      <PopoverTrigger
        className={cn(
          "inline-flex h-8 items-center justify-center gap-1.5 rounded-[var(--radius-control)]",
          "border border-border bg-surface-raised px-3 text-sm font-medium transition-colors",
          "text-muted hover:text-foreground aria-expanded:text-foreground",
          className,
        )}
      >
        {icon}
        <span className="sr-only">{label}</span>
      </PopoverTrigger>
      <PopoverContent
        aria-label={label}
        side={placement === "below" ? "bottom" : "top"}
        align={align === "right" ? "end" : "start"}
        collisionPadding={8}
        // Above a dialog's layer (70), for one inside a dialog.
        className="z-[70] w-64 max-w-[calc(100vw-2rem)] p-3 text-left"
      >
        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">{label}</p>
        {children}
      </PopoverContent>
    </Popover>
  );
}
