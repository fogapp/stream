import { useSyncExternalStore, type ReactNode } from "react";
import { X } from "lucide-react";
import { toast as sonner } from "sonner";
import { Toaster } from "@/fog-ui/fog/toaster";
import { IconButton } from "@/components/ui/IconButton";
import { cn } from "@/lib/cn";

/**
 * The console's one transient-message surface.
 *
 * Exists because the UI is server-state-driven: a failed mutation refetches
 * the unchanged value and the control quietly snaps back, which reads as a
 * no-op rather than a failure. Queries have LoadingState/ErrorState; this is
 * the mutation-side counterpart, wired once through MutationCache.onError so
 * no individual button has to remember to report bad news.
 *
 * Mounted once at the root, above the routes, so the full-screen players
 * (outside the app shell) can speak too. fog-ui's toaster (sonner) draws and
 * announces them, above everything — the floating player and dialogs
 * included; this keeps Stream's small vocabulary in front of it.
 */

// Errors only for now: nothing has ever had good news urgent enough for a
// toast; "info" arrived with remediations — a bulk action that returns
// in 200ms needs one line saying what it did.
export type ToastKind = "error" | "info";
export interface ToastOptions {
  /** A bold first line: what it was about ("Couldn't play Heat"). */
  title?: string;
  /**
   * Stays until it's dismissed: for news the viewer may have missed while it
   * happened — a play that stopped, with the player gone from the screen.
   */
  persistent?: boolean;
  /** One thing to press on it: a way back, usually. */
  action?: { label: string; onClick: () => void };
}

const DISMISS_MS = 6_000;
const MAX_VISIBLE = 4;

function say(kind: ToastKind, message: string, { title, persistent, action }: ToastOptions) {
  const show = kind === "error" ? sonner.error : sonner;
  show(title ?? message, {
    // The same news again (a second try failing the same way) replaces the first.
    id: `${title ?? ""}\n${message}`,
    description: title ? message : undefined,
    action,
    duration: persistent ? Infinity : DISMISS_MS,
  });
}

/** Imperative, so non-component code (the mutation cache) can speak. */
export const toast = {
  error(message: string, options: ToastOptions = {}) {
    say("error", message, options);
  },
  info(message: string, options: ToastOptions = {}) {
    say("info", message, options);
  },
};

/**
 * A card shaped like the toaster's own, for a toast that draws its own
 * content with `toast.custom` from "sonner" (a request on its way, with
 * its progress and links). `onDismiss` draws the Dismiss button.
 */
export function ToastCard({
  onDismiss,
  className,
  children,
  ...props
}: {
  onDismiss?: () => void;
  className?: string;
  children: ReactNode;
  role?: "alert" | "status" | "group";
  "aria-label"?: string;
}) {
  return (
    <div
      className={cn(
        // sonner sizes only its own toasts: as wide as they are, and the full width on a phone.
        "flex w-full min-[601px]:w-[var(--width)] items-start gap-2 rounded-lg border border-border bg-popover py-2 pr-2 pl-4 text-[13px] text-popover-foreground shadow-lg",
        className,
      )}
      {...props}
    >
      <div className="min-w-0 flex-1 py-1">{children}</div>
      {onDismiss ? (
        <IconButton label="Dismiss" className="-mr-1 shrink-0" onClick={onDismiss}>
          <X className="h-4 w-4" aria-hidden />
        </IconButton>
      ) : null}
    </div>
  );
}

// The theme lives on <html data-theme>, set by useTheme; the toaster follows it.
function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
}
const currentTheme = () => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");

/** The one toast stack, top right. `children` are what puts toasts of its own on it (RequestToasts). */
export function Toasts({ children }: { children?: ReactNode }) {
  const theme = useSyncExternalStore(subscribe, currentTheme, () => "light" as const);
  return (
    <>
      {children}
      <Toaster theme={theme} position="top-right" visibleToasts={MAX_VISIBLE} closeButton />
    </>
  );
}
