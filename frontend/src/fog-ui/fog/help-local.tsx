// Help without fog: the app's own manual, bundled from its repo, read in the
// help sheet. The same pages fog serves, opened the same way (the page for
// the screen in view); what only fog has (its reference, its own pages) is
// not here, and a link to it is its words alone.
import { Children, isValidElement, useEffect, useRef, useState, type ReactNode } from "react"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import {
  anchorOf,
  loadManual,
  pageForRoute,
  resolveManualLink,
  type BundledManual,
  type ManualPage,
} from "@/fog-ui/fog/manual"

function textOf(children: ReactNode): string {
  return Children.toArray(children)
    .map((c) =>
      typeof c === "string" || typeof c === "number"
        ? String(c)
        : isValidElement<{ children?: ReactNode }>(c)
          ? textOf(c.props.children)
          : "",
    )
    .join("")
}

function heading(Tag: "h2" | "h3", cls: string) {
  return function Heading({ children }: { children?: ReactNode }) {
    return (
      <Tag id={anchorOf(textOf(children))} className={cls}>
        {children}
      </Tag>
    )
  }
}

const H2 = heading("h2", "pt-4 text-base font-semibold")
const H3 = heading("h3", "pt-2 font-semibold")

function ManualHelp({
  manual,
  name,
  route,
  onNavigate,
}: {
  manual: BundledManual
  /** What the app is called: "Stream help". */
  name: string
  /** The screen in view, a path and its query. */
  route: string
  /** Open one of the app's screens; the sheet closes behind it. */
  onNavigate: (to: string) => void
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
        <p className="text-xs text-muted-foreground">{name} help</p>
        <h1 className="text-lg font-semibold leading-snug">{page.title}</h1>
        {page.summary ? <p className="text-muted-foreground">{page.summary}</p> : null}
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            a: ({ children, href = "" }) => {
              const link = resolveManualLink(page.path, href)
              switch (link.kind) {
                case "page":
                  return (
                    <button
                      type="button"
                      className="text-primary underline underline-offset-2"
                      onClick={() => setAt({ path: link.path, anchor: link.anchor })}
                    >
                      {children}
                    </button>
                  )
                case "screen":
                  return (
                    <a
                      href={link.to}
                      className="text-primary underline underline-offset-2"
                      onClick={(e) => {
                        e.preventDefault()
                        onNavigate(link.to)
                      }}
                    >
                      {children}
                    </a>
                  )
                case "web":
                  return (
                    <a href={link.href} target="_blank" rel="noreferrer" className="text-primary underline underline-offset-2">
                      {children}
                    </a>
                  )
                default:
                  return <>{children}</>
              }
            },
            h1: H2,
            h2: H2,
            h3: H3,
            ul: ({ children }) => <ul className="list-disc space-y-1 pl-5">{children}</ul>,
            ol: ({ children }) => <ol className="list-decimal space-y-1 pl-5">{children}</ol>,
            code: ({ children }) => <code className="rounded border bg-muted px-1 font-mono text-xs">{children}</code>,
            pre: ({ children }) => (
              <pre className="overflow-x-auto rounded-md border bg-muted p-3 text-xs [&_code]:border-0 [&_code]:p-0">{children}</pre>
            ),
            table: ({ children }) => (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">{children}</table>
              </div>
            ),
            th: ({ children }) => <th className="border-b py-1.5 pr-3 font-medium text-muted-foreground">{children}</th>,
            td: ({ children }) => <td className="border-b py-1.5 pr-3 align-top">{children}</td>,
            img: ({ alt }) => <span className="text-muted-foreground">[{alt || "picture"}]</span>,
          }}
        >
          {page.body}
        </ReactMarkdown>
        <nav aria-label="More in this manual" className="mt-6 border-t pt-4">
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
