import { useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { MoreHorizontal } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/fog-ui/ui/dropdown-menu";
import { cn } from "@/lib/cn";

/**
 * A list of commands hung off a "…" button (where `Menu` holds a small form
 * instead), on fog-ui's dropdown menu (Radix): arrow keys and a typed letter
 * walk the commands, Enter runs one, Escape or a click away closes it, and
 * it is kept on screen, so a card in a sideways-scrolling row can open one
 * without it being clipped. Not modal: a click on the next "…" along opens
 * that one.
 *
 * Children render only while open — anything they fetch waits for the
 * menu — and get `close`. A command closes the menu as it runs; one that
 * turns the menu to another page of commands says `keepOpen`.
 */
export function ActionMenu({
  label,
  children,
  className,
  icon,
  trigger: custom,
}: {
  /** Accessible name for the trigger, e.g. "More for Heat". */
  label: string;
  children: (close: () => void) => ReactNode;
  className?: string;
  /** The trigger's icon, when it isn't "…" (with `className` to match the controls around it). */
  icon?: ReactNode;
  /**
   * The button itself, in place of the round "…" — a sidebar row's
   * `SidebarMenuAction`. It gets the label, the ref and the click guard.
   */
  trigger?: ReactElement;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  // A click away goes where it was aimed; otherwise focus goes back to the "…".
  const clickedAway = useRef(false);

  return (
    <DropdownMenu open={open} onOpenChange={setOpen} modal={false}>
      <DropdownMenuTrigger
        ref={trigger}
        asChild={custom !== undefined}
        aria-label={label}
        // Cards are links: the button sits beside them, but be sure.
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
        }}
        className={
          custom
            ? className
            : cn(
                "inline-flex h-8 w-8 items-center justify-center rounded-full bg-background/85 text-foreground transition",
                "hover:bg-surface-raised",
                className,
              )
        }
      >
        {custom ?? icon ?? <MoreHorizontal className="h-4 w-4" aria-hidden />}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        aria-label={label}
        collisionPadding={8}
        // Above a dialog's layer (70), for a menu inside one.
        className="z-[70] min-w-48 max-w-[calc(100vw-1rem)]"
        onInteractOutside={(event) => {
          // The button toggles the menu itself. Left to Radix, a press on it
          // while the last menu is still fading out would reopen it and at
          // once dismiss it again.
          if (event.target instanceof Node && trigger.current?.contains(event.target)) event.preventDefault();
          else clickedAway.current = true;
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const away = clickedAway.current;
          clickedAway.current = false;
          // Unless the command opened something that took focus (a dialog).
          if (!away && (document.activeElement === document.body || !document.activeElement)) trigger.current?.focus({ preventScroll: true });
        }}
      >
        {children(() => setOpen(false))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** One command in an `ActionMenu`. */
export function ActionMenuItem({
  icon,
  children,
  onSelect,
  disabled = false,
  keepOpen = false,
  autoFocus = false,
}: {
  icon?: ReactNode;
  children: ReactNode;
  onSelect: () => void;
  disabled?: boolean;
  /** The menu stays open: for a command that shows another page of commands. */
  keepOpen?: boolean;
  /** Takes focus when it appears: the first item of a page switched to. */
  autoFocus?: boolean;
}) {
  const item = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (autoFocus) item.current?.focus();
  }, [autoFocus]);
  return (
    <DropdownMenuItem
      ref={item}
      disabled={disabled}
      onSelect={(event) => {
        if (keepOpen) event.preventDefault();
        onSelect();
      }}
    >
      <ItemBody icon={icon}>{children}</ItemBody>
    </DropdownMenuItem>
  );
}

/** A command in an `ActionMenu` that goes somewhere in the app. */
export function ActionMenuLink({ to, icon, children }: { to: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <DropdownMenuItem asChild>
      <Link to={to}>
        {icon ? <ItemBody icon={icon}>{children}</ItemBody> : <span className="min-w-0 flex-1 truncate">{children}</span>}
      </Link>
    </DropdownMenuItem>
  );
}

function ItemBody({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return (
    <>
      {/* Always there, so commands with and without an icon line up. */}
      <span className="flex h-4 w-4 shrink-0 items-center justify-center text-muted">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{children}</span>
    </>
  );
}

/** A rule between groups of commands, or a small heading over one. */
export function ActionMenuSeparator({ label }: { label?: string }) {
  if (label) return <DropdownMenuLabel className="pb-1 pt-2 text-xs font-medium uppercase tracking-wide text-muted">{label}</DropdownMenuLabel>;
  return <DropdownMenuSeparator />;
}
