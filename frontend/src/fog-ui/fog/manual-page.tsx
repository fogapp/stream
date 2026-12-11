// The app's help page: its manual, whole, to read and to search, at a path of
// the app's own (/help). The help sheet is a glance at the screen in view;
// this is where someone goes to find something. The manual is the one the
// app bundles from its repo, so it is always the running version's, on fog
// or off; on fog, fog's own pages (its reference for the app, its docs) are
// a link away.
//
// The app's router drives it: the page is the path after `base`, a heading
// is the hash, a search is ?q=, and ?route=<a screen> opens the page for
// that screen (what the sheet's "Open in Help" asks for).
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { ArrowLeftIcon, ArrowRightIcon, ArrowUpRightIcon, ChevronDownIcon, SearchIcon, XIcon } from "lucide-react"
import { cn } from "cn"
import { fogOrigin, HELP_SEARCH_EVENT } from "@/fog-ui/fog/help"
import { ManualBody } from "@/fog-ui/fog/manual-body"
import {
  groupManual,
  headingsOf,
  loadManual,
  pageForRoute,
  searchManual,
  type BundledManual,
  type ManualHit,
  type ManualPage,
} from "@/fog-ui/fog/manual"

interface Where {
  pathname: string
  search: string
  hash: string
}

function FogManualPage({
  manual,
  name,
  app,
  base,
  location,
  navigate,
  fogUrl,
}: {
  /** The app's manual, bundled (import.meta.glob of manual/**\/*.md, raw). */
  manual: BundledManual
  /** What the app is called: "Stream". */
  name: string
  /** The app's name on fog, for fog's reference. */
  app: string
  /** Where the page is in the app: "/help". */
  base: string
  /** The router's location. */
  location: Where
  /** The router's navigate. */
  navigate: (to: string, opts?: { replace?: boolean }) => void
  /** fog's address, when the app runs on fog: fog's pages become links. */
  fogUrl?: string
}) {
  const [pages, setPages] = useState<ManualPage[] | null>(null)
  const [failed, setFailed] = useState(false)
  const root = base.replace(/\/$/, "")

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

  const params = new URLSearchParams(location.search)
  const route = params.get("route")
  const q = params.get("q") ?? ""
  const path = decodeURIComponent(location.pathname.slice(root.length).replace(/^\/+|\/+$/g, "")) || "overview"
  const page = pages?.find((p) => p.path === path)
  const anchor = decodeURIComponent(location.hash.replace(/^#/, ""))

  // The sheet's "Open in Help": the page for the screen it was opened on.
  useEffect(() => {
    if (!pages || route === null) return
    const to = pageForRoute(pages, route)
    navigate(to ? `${root}/${to.path}` : root, { replace: true })
  }, [pages, route, root, navigate])

  // A heading in view when asked for; else the top, on a new page.
  const top = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!page || q) return
    const el = anchor ? document.getElementById(anchor) : null
    if (el) el.scrollIntoView?.({ block: "start" })
    else if ((top.current?.getBoundingClientRect().top ?? 0) < 0) top.current?.scrollIntoView?.({ block: "start" })
  }, [page, anchor, q])

  const open = (to: string, a?: string) => navigate(`${root}/${to}${a ? `#${encodeURIComponent(a)}` : ""}`)
  const fog = fogUrl ? fogOrigin(fogUrl) : undefined
  const fogDocsHref = fog
    ? (href: string) => {
        const [where = "", a] = href.slice("fog-docs:".length).split("#", 2)
        const [source = "", ...rest] = where.split("/")
        if (!source) return undefined
        const p = rest.join("/")
        return `${fog}/docs/${encodeURIComponent(source)}${p ? `/${p.split("/").map(encodeURIComponent).join("/")}` : ""}${a ? `#${a}` : ""}`
      }
    : undefined

  if (failed) return <Message>The manual couldn't be read.</Message>
  if (!pages) return <Message>Opening the manual…</Message>
  if (pages.length === 0) return <Message>{name} has no manual yet.</Message>

  const groups = groupManual(pages)
  // A search keeps the page under it: cleared, it is back.
  const setQuery = (next: string) =>
    navigate(`${location.pathname}${next ? `?${new URLSearchParams({ q: next })}` : ""}`, { replace: !!q })

  return (
    <div
      ref={top}
      data-fog="manual-page"
      className="mx-auto grid w-full max-w-7xl gap-8 px-4 py-6 sm:px-6 lg:grid-cols-[14rem_minmax(0,1fr)] lg:px-8 lg:py-8 xl:grid-cols-[14rem_minmax(0,1fr)_12rem]"
    >
      <aside className="lg:sticky lg:top-6 lg:max-h-[calc(100dvh-3rem)] lg:self-start lg:overflow-y-auto">
        <SearchBox value={q} onChange={setQuery} name={name} />
        <details className="group mt-3 rounded-md border border-border lg:hidden">
          <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2 text-sm font-medium">
            {page && !q ? page.title : "Contents"}
            <ChevronDownIcon aria-hidden className="size-4 transition-transform group-open:rotate-180" />
          </summary>
          <div className="border-t border-border px-1 py-2">
            <Contents groups={groups} current={q ? undefined : page?.path} onOpen={open} />
          </div>
        </details>
        <nav aria-label={`${name}'s manual`} className="mt-5 hidden lg:block">
          <Contents groups={groups} current={q ? undefined : page?.path} onOpen={open} />
          {fog ? <FogLinks fog={fog} app={app} /> : null}
        </nav>
      </aside>

      {q ? (
        <Results q={q} hits={searchManual(pages, q, 30)} onOpen={(h) => open(h.path, h.anchor)} />
      ) : page ? (
        <>
          <article className="min-w-0">
            <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              {groups.find((g) => g.pages.includes(page))?.label}
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">{page.title}</h1>
            {page.summary ? <p className="mt-3 max-w-prose text-base text-muted-foreground">{page.summary}</p> : null}
            <div className="mt-8 max-w-prose">
              <ManualBody
                page={page}
                size="page"
                onPage={open}
                onScreen={(to) => navigate(to)}
                fogDocsHref={fogDocsHref}
              />
            </div>
            {page.path === "overview" ? <Directory groups={groups} onOpen={open} /> : null}
            <Neighbours pages={pages} page={page} onOpen={open} />
            {fog ? (
              <div className="mt-8 lg:hidden">
                <FogLinks fog={fog} app={app} />
              </div>
            ) : null}
          </article>
          <OnThisPage page={page} anchor={anchor} onOpen={(a) => open(page.path, a)} />
        </>
      ) : (
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">No such page</h1>
          <p className="mt-3 text-muted-foreground">
            {name}'s manual has no page called “{path}”.{" "}
            <a
              href={root}
              className="text-primary underline underline-offset-2"
              onClick={(e) => {
                e.preventDefault()
                navigate(root)
              }}
            >
              Start at the beginning
            </a>
            .
          </p>
        </div>
      )}
    </div>
  )
}

function Message({ children }: { children: ReactNode }) {
  return <p className="px-4 py-8 text-sm text-muted-foreground sm:px-6 lg:px-8">{children}</p>
}

function SearchBox({
  value,
  onChange,
  name,
}: {
  value: string
  onChange: (q: string) => void
  name: string
}) {
  const input = useRef<HTMLInputElement>(null)
  // Typed here, kept here: the address follows, without a navigation per key
  // stealing the caret.
  const [text, setText] = useState(value)
  const [was, setWas] = useState(value)
  // The address changed from elsewhere (a result followed, back): it wins.
  if (value !== was) {
    setWas(value)
    if (value.trim() !== text.trim()) setText(value)
  }
  useEffect(() => {
    const t = setTimeout(() => {
      if (text.trim() !== value.trim()) onChange(text.trim())
    }, 150)
    return () => clearTimeout(t)
  }, [text, value, onChange])
  // ? and the dock's help button, here, are a search.
  useEffect(() => {
    const focus = () => {
      input.current?.focus()
      input.current?.select()
    }
    window.addEventListener(HELP_SEARCH_EVENT, focus)
    return () => window.removeEventListener(HELP_SEARCH_EVENT, focus)
  }, [])
  return (
    <div className="relative">
      <SearchIcon aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
      <input
        ref={input}
        type="search"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && text) {
            e.preventDefault()
            setText("")
            onChange("")
          }
        }}
        placeholder={`Search ${name} help`}
        aria-label={`Search ${name} help`}
        className="h-9 w-full rounded-md border border-input bg-background pr-8 pl-8 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 [&::-webkit-search-cancel-button]:hidden"
      />
      {text ? (
        <button
          type="button"
          aria-label="Clear search"
          className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
          onClick={() => {
            setText("")
            onChange("")
            input.current?.focus()
          }}
        >
          <XIcon aria-hidden className="size-3.5" />
        </button>
      ) : (
        <kbd className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded border border-border px-1 font-mono text-[0.6875rem] text-muted-foreground">
          ?
        </kbd>
      )}
    </div>
  )
}

function Contents({
  groups,
  current,
  onOpen,
}: {
  groups: ReturnType<typeof groupManual>
  current?: string
  onOpen: (path: string) => void
}) {
  return (
    <div className="space-y-5">
      {groups.map((g) => (
        <div key={g.label}>
          <p className="px-2 pb-1 text-xs font-medium text-muted-foreground">{g.label}</p>
          <ul>
            {g.pages.map((p) => (
              <li key={p.path}>
                <PageLink
                  path={p.path}
                  onOpen={onOpen}
                  aria-current={p.path === current ? "page" : undefined}
                  className={cn(
                    "block rounded-md px-2 py-1.5 text-sm leading-snug",
                    p.path === current
                      ? "bg-accent font-medium text-accent-foreground"
                      : "text-foreground/80 hover:bg-accent/60 hover:text-foreground",
                  )}
                >
                  {p.path === "overview" ? "Overview" : p.title}
                </PageLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}

function PageLink({
  path,
  anchor,
  onOpen,
  children,
  ...rest
}: {
  path: string
  anchor?: string
  onOpen: (path: string, anchor?: string) => void
  children: ReactNode
  className?: string
  "aria-current"?: "page"
}) {
  return (
    <a
      href={`./${path}${anchor ? `#${anchor}` : ""}`}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
        e.preventDefault()
        onOpen(path, anchor)
      }}
      {...rest}
    >
      {children}
    </a>
  )
}

function OnThisPage({ page, anchor, onOpen }: { page: ManualPage; anchor: string; onOpen: (anchor: string) => void }) {
  const headings = useMemo(() => headingsOf(page), [page])
  const [active, setActive] = useState(anchor)
  // The heading being read: the last one above the upper third of the window.
  useEffect(() => {
    const spy = () => {
      let at = ""
      for (const h of headings) {
        const el = document.getElementById(h.anchor)
        if (el && el.getBoundingClientRect().top < window.innerHeight / 3) at = h.anchor
      }
      setActive(at)
    }
    spy()
    document.addEventListener("scroll", spy, { capture: true, passive: true })
    return () => document.removeEventListener("scroll", spy, { capture: true })
  }, [headings])
  if (headings.length < 2) return <div className="hidden xl:block" />
  return (
    <nav aria-label="On this page" className="hidden xl:sticky xl:top-6 xl:block xl:max-h-[calc(100dvh-3rem)] xl:self-start xl:overflow-y-auto">
      <p className="pb-2 text-xs font-medium text-muted-foreground">On this page</p>
      <ul className="space-y-0.5 border-l border-border">
        {headings.map((h) => (
          <li key={h.anchor}>
            <a
              href={`#${h.anchor}`}
              onClick={(e) => {
                e.preventDefault()
                onOpen(h.anchor)
              }}
              className={cn(
                "-ml-px block border-l py-1 text-[0.8125rem] leading-snug",
                h.level === 3 ? "pl-6" : "pl-3",
                active === h.anchor
                  ? "border-primary text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {h.text}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}

/** On the overview: everything else in the manual, each with what it's for. */
function Directory({ groups, onOpen }: { groups: ReturnType<typeof groupManual>; onOpen: (path: string) => void }) {
  const rest = groups.map((g) => ({ ...g, pages: g.pages.filter((p) => p.path !== "overview") })).filter((g) => g.pages.length)
  if (!rest.length) return null
  return (
    <section aria-label="In this manual" className="mt-12 space-y-8 border-t border-border pt-8">
      {rest.map((g) => (
        <div key={g.label}>
          <h2 className="text-lg font-semibold">{g.label}</h2>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2">
            {g.pages.map((p) => (
              <li key={p.path}>
                <PageLink
                  path={p.path}
                  onOpen={onOpen}
                  className="block h-full rounded-lg border border-border bg-card p-4 transition-colors hover:border-primary/50 hover:bg-accent/40"
                >
                  <span className="block font-medium text-foreground">{p.title}</span>
                  {p.summary ? <span className="mt-1 block text-sm text-muted-foreground">{p.summary}</span> : null}
                </PageLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  )
}

function Neighbours({ pages, page, onOpen }: { pages: ManualPage[]; page: ManualPage; onOpen: (path: string) => void }) {
  const i = pages.indexOf(page)
  const prev = pages[i - 1]
  const next = pages[i + 1]
  if (!prev && !next) return null
  return (
    <nav aria-label="Pages beside this one" className="mt-12 grid gap-3 border-t border-border pt-6 sm:grid-cols-2">
      {prev ? (
        <PageLink path={prev.path} onOpen={onOpen} className="group rounded-lg border border-border p-3 hover:border-primary/50">
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            <ArrowLeftIcon aria-hidden className="size-3" /> Before
          </span>
          <span className="mt-0.5 block text-sm font-medium group-hover:text-primary">{prev.title}</span>
        </PageLink>
      ) : (
        <span />
      )}
      {next ? (
        <PageLink path={next.path} onOpen={onOpen} className="group rounded-lg border border-border p-3 text-right hover:border-primary/50">
          <span className="flex items-center justify-end gap-1 text-xs text-muted-foreground">
            Next <ArrowRightIcon aria-hidden className="size-3" />
          </span>
          <span className="mt-0.5 block text-sm font-medium group-hover:text-primary">{next.title}</span>
        </PageLink>
      ) : null}
    </nav>
  )
}

function Results({ q, hits, onOpen }: { q: string; hits: ManualHit[]; onOpen: (hit: ManualHit) => void }) {
  return (
    <section aria-label="Search results" className="min-w-0 xl:col-span-2">
      <h1 className="text-2xl font-semibold tracking-tight">
        {hits.length ? `${hits.length === 30 ? "30+" : hits.length} ${hits.length === 1 ? "place" : "places"}` : "Nothing"} for “{q}”
      </h1>
      {hits.length === 0 ? (
        <p className="mt-3 text-muted-foreground">Try fewer words, or a word from the screen you're on.</p>
      ) : (
        <ul className="mt-6 max-w-3xl divide-y divide-border border-y border-border">
          {hits.map((h) => (
            <li key={`${h.path}#${h.anchor ?? ""}`}>
              <PageLink path={h.path} anchor={h.anchor} onOpen={() => onOpen(h)} className="block py-4 hover:bg-accent/40 sm:px-3">
                <span className="block text-xs text-muted-foreground">{h.heading ? h.title : "Page"}</span>
                <span className="mt-0.5 block font-medium text-foreground">
                  <Marked text={h.heading || h.title} q={q} />
                </span>
                {h.snippet ? (
                  <span className="mt-1 block text-sm text-muted-foreground">
                    <Marked text={h.snippet} q={q} />
                  </span>
                ) : null}
              </PageLink>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** text, the starts of words that match q marked. */
function Marked({ text, q }: { text: string; q: string }) {
  const terms = q
    .toLowerCase()
    .split(/[^\p{L}\p{N}_]+/u)
    .filter((w) => w.length > 1)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
  if (!terms.length) return <>{text}</>
  const re = new RegExp(`(?<![\\p{L}\\p{N}_])(${terms.join("|")})`, "giu")
  const parts = text.split(re)
  return (
    <>
      {parts.map((part, i) =>
        i % 2 ? (
          <mark key={i} className="rounded-sm bg-primary/15 px-0.5 text-foreground">
            {part}
          </mark>
        ) : (
          part
        ),
      )}
    </>
  )
}

/** On fog: what fog knows about the app that the manual doesn't say. */
function FogLinks({ fog, app }: { fog: string; app: string }) {
  const link = (to: string, label: string) => (
    <li>
      <a
        href={`${fog}/docs/${encodeURIComponent(app)}/${to}`}
        target="_blank"
        rel="noreferrer"
        className="flex items-center justify-between rounded-md px-2 py-1.5 text-sm text-foreground/80 hover:bg-accent/60 hover:text-foreground"
      >
        {label}
        <ArrowUpRightIcon aria-hidden className="size-3.5 text-muted-foreground" />
      </a>
    </li>
  )
  return (
    <div className="mt-6 border-t border-border pt-4">
      <p className="px-2 pb-1 text-xs font-medium text-muted-foreground">On fog</p>
      <ul>
        {link("reference/running", "How it's running")}
        {link("reference/environment", "Its settings and secrets")}
      </ul>
    </div>
  )
}

export { FogManualPage }
