// Help without fog: the app's own manual, bundled from its repo, read in the
// help sheet. The same pages fog serves, opened the same way (the page for
// the screen in view); what only fog has (its reference, its own pages) is
// not here, and a link to it is its words alone.
import { useEffect, useRef, useState } from "react"
import { BookOpenIcon } from "lucide-react"
import { ManualBody } from "@/fog-ui/fog/manual-body"
import { loadManual, pageForRoute, type BundledManual, type ManualPage } from "@/fog-ui/fog/manual"

function ManualHelp({
  manual,
  name,
  route,
  onNavigate,
  onOpenPage,
}: {
  manual: BundledManual
  /** What the app is called: "Stream help". */
  name: string
  /** The screen in view, a path and its query. */
  route: string
  /** Open one of the app's screens; the sheet closes behind it. */
  onNavigate: (to: string) => void
  /** Open this page in the app's help page, whole; no link to it when left out. */
  onOpenPage?: (path: string) => void
}) {
  const [pages, setPages] = useState<ManualPage[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [at, setAt] = useState<{ path: string; anchor?: string } | null>(null)
  const top = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let live = true
    loadManual(manual).then(
      (p) => live && setPages(p),
      () => live && setFailed(true),
    )
    return () => {
      live = false
    }
  }, [manual])

  const page = pages ? (at ? pages.find((p) => p.path === at.path) : pageForRoute(pages, route)) : undefined

  useEffect(() => {
    if (!at?.anchor) {
      top.current?.scrollIntoView?.({ block: "start" })
      return
    }
    document.getElementById(at.anchor)?.scrollIntoView?.({ block: "start" })
  }, [at])

  if (failed) return <p className="p-5 text-sm text-muted-foreground">The manual couldn't be read.</p>
  if (!pages) return <p className="p-5 text-sm text-muted-foreground">Opening the manual…</p>
  if (!page) return <p className="p-5 text-sm text-muted-foreground">This app has no manual yet.</p>

  return (
    <div className="h-full overflow-y-auto" data-fog="help-local">
      <div ref={top} className="space-y-3 px-5 pt-5 pb-8 text-sm leading-relaxed text-foreground">
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">{name} help</p>
          {onOpenPage ? (
            <button
              type="button"
              className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline"
              onClick={() => onOpenPage(page.path)}
            >
              <BookOpenIcon aria-hidden className="size-3.5" />
              Open in Help
            </button>
          ) : null}
        </div>
        <h1 className="text-lg font-semibold leading-snug">{page.title}</h1>
        {page.summary ? <p className="text-muted-foreground">{page.summary}</p> : null}
        <ManualBody page={page} onPage={(path, anchor) => setAt({ path, anchor })} onScreen={onNavigate} />
        <nav aria-label="More in this manual" className="mt-6 border-t border-border pt-4">
          <p className="pb-1 text-xs text-muted-foreground">More in {name}'s manual</p>
          <ul className="space-y-0.5">
            {pages.map((p) => (
              <li key={p.path}>
                <button
                  type="button"
                  aria-current={p.path === page.path ? "page" : undefined}
                  className={p.path === page.path ? "text-primary" : "hover:underline"}
                  onClick={() => setAt({ path: p.path })}
                >
                  {p.title}
                </button>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </div>
  )
}

export { ManualHelp }
