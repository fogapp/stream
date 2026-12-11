// The help sheet: an app's manual over the right of the page. On fog it
// frames fog's help page, which fog renders read-only for exactly this, with
// the reference fog writes; without fog it reads the manual the app bundles
// from its repo. A link to one of the app's screens opens it in the app.
// With `page`, the app's help page (FogManualPage), the sheet links to it:
// the sheet is for a glance at the screen in view, the page for reading.
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/fog-ui/ui/sheet"
import { BookOpenIcon } from "lucide-react"
import { helpUrl } from "@/fog-ui/fog/help"
import { ManualHelp } from "@/fog-ui/fog/help-local"
import type { BundledManual } from "@/fog-ui/fog/manual"

function FogHelpSheet({
  app,
  fogUrl,
  manual,
  name,
  onNavigate,
  page,
  open,
  onOpenChange,
}: {
  /** The app's name on fog: whose manual. */
  app: string
  /**
   * fog's address, the app's sign-in issuer, when the app runs on fog: the
   * sheet reads from fog. Left out, the sheet reads `manual` if there is
   * one, else fog at fog.<the household's domain>.
   */
  fogUrl?: string
  /** The app's own manual, bundled (import.meta.glob of manual/**\/*.md, raw), for help without fog. */
  manual?: BundledManual
  /** What the app is called, for "Stream help"; the app's name when left out. */
  name?: string
  /** Open one of the app's screens (its router's navigate); a full load when left out. */
  onNavigate?: (to: string) => void
  /**
   * The path of the app's help page ("/help"), when it has one: the sheet
   * links to it, at the page in view.
   */
  page?: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const local = !fogUrl && manual
  const { pathname, search } = window.location
  const go = (to: string) => {
    onOpenChange(false)
    if (onNavigate) onNavigate(to)
    else window.location.assign(to)
  }
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-md" data-fog="help-sheet">
        <SheetTitle className="sr-only">Help</SheetTitle>
        <SheetDescription className="sr-only">This app's manual, for the screen in view.</SheetDescription>
        {/* Read when it opens, so it is the screen in view then. */}
        {!open ? null : local ? (
          <ManualHelp
            manual={manual}
            name={name ?? app}
            route={pathname + search}
            onNavigate={go}
            onOpenPage={page ? (path) => go(`${page}/${path}`) : undefined}
          />
        ) : (
          <div className="flex h-full flex-col">
            {page ? (
              <div className="flex shrink-0 justify-end border-b border-border px-5 py-2">
                <a
                  href={`${page}?${new URLSearchParams({ route: pathname + search })}`}
                  className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline"
                  onClick={(e) => {
                    e.preventDefault()
                    go(e.currentTarget.getAttribute("href")!)
                  }}
                >
                  <BookOpenIcon aria-hidden className="size-3.5" />
                  Open in Help
                </a>
              </div>
            ) : null}
            <iframe title="Help" src={helpUrl(app, { fogUrl })} className="min-h-0 w-full flex-1 border-0" />
          </div>
        )}
      </SheetContent>
    </Sheet>
  )
}

export { FogHelpSheet }
