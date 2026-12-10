// The help sheet: an app's manual over the right of the page. On fog it
// frames fog's help page, which fog renders read-only for exactly this, with
// the reference fog writes; without fog it reads the manual the app bundles
// from its repo. A link to one of the app's screens opens it in the app.
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/fog-ui/ui/sheet"
import { helpUrl } from "@/fog-ui/fog/help"
import { ManualHelp } from "@/fog-ui/fog/help-local"
import type { BundledManual } from "@/fog-ui/fog/manual"

function FogHelpSheet({
  app,
  fogUrl,
  manual,
  name,
  onNavigate,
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
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const local = !fogUrl && manual
  const { pathname, search } = window.location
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
            onNavigate={(to) => {
              onOpenChange(false)
              if (onNavigate) onNavigate(to)
              else window.location.assign(to)
            }}
          />
        ) : (
          <iframe title="Help" src={helpUrl(app, { fogUrl })} className="h-full w-full border-0" />
        )}
      </SheetContent>
    </Sheet>
  )
}

export { FogHelpSheet }
