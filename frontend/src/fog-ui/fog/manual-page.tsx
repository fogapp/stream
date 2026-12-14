// The app's help page: its manual, whole, to read and to search, at a path of
// the app's own (/help). The help sheet is a glance at the screen in view;
// this is where someone goes to find something. The manual is the one the
// app bundles from its repo, so it is always the running version's, on fog
// or off; on fog, fog's own pages (its reference for the app, its docs) are
// a link away.
//
// The app's router drives it: the page is the path after `base`, a heading
// is the hash, a search is ?q=, and ?route=<a screen> opens the page for
// that screen (what the sheet's "Open in Help" asks for). Its columns stick
// below fog's page bar (--fog-page-bar-h) when the app has one.
//
// Given the app's OpenAPI spec, the manual's API section is written from it
// (manual-api.ts): a page per tag, after any the manual has in api/ itself,
// and a resource page (`api:` in its front matter) lists its endpoints.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { ArrowLeftIcon, ArrowRightIcon, ArrowUpRightIcon, ChevronDownIcon, SearchIcon, XIcon } from "lucide-react"
import { cn } from "cn"
import { fogOrigin, HELP_SEARCH_EVENT } from "@/fog-ui/fog/help"
import { ManualBody } from "@/fog-ui/fog/manual-body"
import { apiDocs, apiEndpoints, apiPages, type ApiEndpoint, type OpenApiSpec } from "@/fog-ui/fog/manual-api"
import { ManualApiPage } from "@/fog-ui/fog/manual-api-page"
import { ManualApiTry, type TryAuth, type TryEndpoint } from "@/fog-ui/fog/manual-api-try"
import {
  groupManual,
  headingsOf,
  loadManual,
  pageForRoute,
  readingOrder,
  searchManual,
  sectionOf,
  SECTIONS,
  type BundledManual,
  type ManualGroup,
  type ManualHit,
  anchorOf,
  type ManualHeading,
  type ManualPage,
} from "@/fog-ui/fog/manual"

const API_SECTION = SECTIONS.findIndex((s) => s.prefix === "api/")

/** The app's API, for the manual's API section. */
export interface ManualApi {
  /** The OpenAPI spec the server is built to, loaded when help opens. */
  spec: () => Promise<OpenApiSpec>
  /** Tags that aren't for people to call (another app's, a test's). */
  skip?: string[]
  /**
   * Where a pasted token is checked: a GET that answers 200 for a good one,
   * with who it is (`email` or `name`): "/api/v1/me". Without it a token is
   * taken as it is.
   */
  whoami?: string
  /**
   * How the app keeps a token between visits, without the page holding it:
   * it takes the token once and authorizes the panel's requests itself (a
   * cookie the page can't read). Without it, a token lasts while help is
   * open and goes in each request's Authorization header.
   */
  access?: TryAccess
}

/** An app's way of keeping "Try a request"'s token out of the page's hands. */
export interface TryAccess {
  /** Whose token is kept, if one is and it's still good. */
  load: () => Promise<TryWho | null>
  /** Hand a pasted token over: whose it is, or what's wrong. */
  start: (token: string) => Promise<TryWho | { wrong: string }>
  /** Forget it. */
  end: () => Promise<void>
  /** What a request carries instead of the token, for the app to know it. */
  headers: Record<string, string>
}

/** Whose a token is: "e2e@example.com", and which token ("Trying things · clerk_5b49d9"). */
export interface TryWho {
  who: string
  label?: string
}

/** A token checked against the app: who it is, or what's wrong. */
async function checkToken(api: ManualApi | undefined, token: string): Promise<TryWho | { wrong: string }> {
  if (!api?.whoami) return { who: "" }
  try {
    const res = await fetch(window.location.origin + api.whoami, {
      credentials: "omit",
      headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
    })
    if (res.status === 401 || res.status === 403) return { wrong: "That token isn't accepted. It may be revoked or expired." }
    if (!res.ok) return { wrong: `It answered ${res.status}. Try again.` }
    const me = (await res.json().catch(() => ({}))) as { email?: string; name?: string }
    return { who: me.email || me.name || "" }
  } catch {
    return { wrong: "It didn't answer. Try again." }
  }
}

interface Loaded {
  pages: ManualPage[]
  /** Each tag's endpoints, when there is an API. */
  endpoints: Map<string, ApiEndpoint[]>
  /** The pages the spec wrote. */
  generated: Set<ManualPage>
  /** The spec, and the tag each page it wrote is for. */
  spec?: OpenApiSpec
  tagOf: Map<ManualPage, string>
}

async function loadAll(manual: BundledManual, api?: ManualApi): Promise<Loaded> {
  const [own, spec] = await Promise.all([loadManual(manual), api ? api.spec().catch(() => undefined) : undefined])
  if (!spec) return { pages: own, endpoints: new Map(), generated: new Set(), tagOf: new Map() }
  const resources = own.filter((p) => p.path.startsWith("resources/"))
  const written = apiPages(spec, { skip: api?.skip, resources })
  const taken = new Set(own.map((p) => p.path))
  const fresh = written.filter((p) => !taken.has(p.path))
  // After the manual's own API pages, before anything it has outside the sections.
  const cut = own.findIndex((p) => sectionOf(p.path) > API_SECTION)
  const at = cut < 0 ? own.length : cut
  return {
    pages: [...own.slice(0, at), ...fresh, ...own.slice(at)],
    endpoints: apiEndpoints(spec, api?.skip),
    generated: new Set(fresh),
    spec,
    tagOf: new Map(fresh.map((p) => [p, p.title])),
  }
}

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
  api,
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
  /** The app's API, written into the manual's API section. */
  api?: ManualApi
}) {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const pages = loaded?.pages ?? null
  const [failed, setFailed] = useState(false)
  // Trying a request: the token pasted (kept while help is open, never
  // stored) and the endpoint chosen.
  const [auth, setAuth] = useState<TryAuth | null>(null)
  // A token the app kept from before: whose it is, with no pasting.
  useEffect(() => {
    const access = api?.access
    if (!access) return
    let live = true
    access.load().then(
      (who) => live && who && setAuth({ ...who, headers: access.headers, credentials: "same-origin" }),
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [api])
  const authorize = async (token: string) => {
    const access = api?.access
    const r = access
      ? await access.start(token).catch(() => ({ wrong: "It didn't answer. Try again." }))
      : await checkToken(api, token)
    if ("wrong" in r) return r.wrong
    setAuth(
      access
        ? { ...r, headers: access.headers, credentials: "same-origin" }
        : { ...r, headers: { Authorization: `Bearer ${token}` }, credentials: "omit" },
    )
    return undefined
  }
  const forget = () => {
    setAuth(null)
    void api?.access?.end().catch(() => undefined)
  }
  const [trying, setTrying] = useState<string | null>(null)
  const [fresh, setFresh] = useState(0)
  // "Try it" on an endpoint: the form beside the page starts from it, in view,
  // waiting for a token if there isn't one yet, else to be sent.
  const tryIt = (a: string) => {
    setTrying(a)
    setFresh((n) => n + 1)
    requestAnimationFrame(() => {
      const form = document.getElementById("fog-manual-try")
      form?.scrollIntoView?.({ block: "nearest" })
      const field = form?.querySelector<HTMLElement>(auth ? "button[data-send]" : "input[type=password]")
      field?.focus({ preventScroll: true })
    })
  }
  const tryable = useMemo<TryEndpoint[]>(
    () => (loaded?.spec ? [...loaded.tagOf.values()].flatMap((tag) => apiDocs(loaded.spec!, tag).map((doc) => ({ doc, tag }))) : []),
    [loaded],
  )
  const root = base.replace(/\/$/, "")

  useEffect(() => {
    let live = true
    loadAll(manual, api).then(
      (l) => live && setLoaded(l),
      () => live && setFailed(true),
    )
    return () => {
      live = false
    }
  }, [manual, api])

  const params = new URLSearchParams(location.search)
  const route = params.get("route")
  const q = params.get("q") ?? ""
  const path = decodeURIComponent(location.pathname.slice(root.length).replace(/^\/+|\/+$/g, "")) || "overview"
  const page = pages?.find((p) => p.path === path)
  const anchor = decodeURIComponent(location.hash.replace(/^#/, ""))
  // The request to try follows the page: an endpoint linked to, else the page's first.
  // (and again once the spec is read: the endpoints weren't there to find before)
  const at = `${path}#${anchor}#${tryable.length}`
  const [tryWas, setTryWas] = useState(at)
  if (at !== tryWas) {
    setTryWas(at)
    const here = tryable.find((e) => e.doc.anchor === anchor) ?? tryable.find((e) => page && loaded?.tagOf.get(page) === e.tag)
    if (here) setTrying(here.doc.anchor)
  }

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

  const groups = foldApi(groupManual(pages), loaded!.generated)
  const ordered = readingOrder(groups)
  // A box in a model picture: the resource (or any page) of that name.
  const pageFor = (name: string) => {
    const n = name.toLowerCase()
    const hit =
      pages.find((p) => p.path.startsWith("resources/") && [p.title.toLowerCase(), p.path.slice(10)].includes(n)) ??
      pages.find((p) => p.path.startsWith("resources/") && p.title.toLowerCase().replace(/s$/, "") === n.replace(/s$/, ""))
    return hit?.path
  }
  // A search keeps the page under it: cleared, it is back.
  const setQuery = (next: string) =>
    navigate(`${location.pathname}${next ? `?${new URLSearchParams({ q: next })}` : ""}`, { replace: !!q })

  return (
    <div
      ref={top}
      data-fog="manual-page"
      className="grid w-full gap-8 px-4 py-6 sm:px-6 lg:grid-cols-[19rem_minmax(0,1fr)] lg:gap-10 lg:px-8 lg:py-8 xl:grid-cols-[17rem_minmax(0,1fr)_clamp(19rem,25vw,30rem)] xl:gap-8 2xl:grid-cols-[19rem_minmax(0,1fr)_clamp(19rem,25vw,30rem)] 2xl:gap-10"
    >
      <aside className="lg:sticky lg:top-[calc(var(--fog-page-bar-h,0px)+1.5rem)] lg:max-h-[calc(100dvh-var(--fog-page-bar-h,0px)-3rem)] lg:self-start lg:overflow-y-auto">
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
            {loaded!.spec && loaded!.tagOf.has(page) ? (
              // An API page: its header pinned over its endpoints, with a fold for all of them.
              <ManualApiPage
                page={page}
                docs={apiDocs(loaded!.spec, loaded!.tagOf.get(page)!)}
                header={<PageTitle label={groups.find((g) => g.pages.includes(page))?.label} page={page} />}
                anchor={anchor}
                onTry={tryIt}
                onPage={open}
                onScreen={(to) => navigate(to)}
                fogDocsHref={fogDocsHref}
                pageFor={pageFor}
              />
            ) : (
              <>
                <PageTitle label={groups.find((g) => g.pages.includes(page))?.label} page={page} />
                <div className="mt-8 max-w-prose">
                  <ManualBody
                    page={page}
                    size="page"
                    onPage={open}
                    onScreen={(to) => navigate(to)}
                    fogDocsHref={fogDocsHref}
                    pageFor={pageFor}
                  />
                </div>
              </>
            )}
            {page.api?.length ? <InTheApi tags={page.api} endpoints={loaded!.endpoints} onOpen={open} /> : null}
            {page.path === "overview" ? <Directory groups={groups} onOpen={open} /> : null}
            <Neighbours pages={ordered} page={page} onOpen={open} />
            {fog ? (
              <div className="mt-8 lg:hidden">
                <FogLinks fog={fog} app={app} />
              </div>
            ) : null}
          </article>
          <aside className="hidden space-y-6 xl:sticky xl:top-[calc(var(--fog-page-bar-h,0px)+1.5rem)] xl:block xl:max-h-[calc(100dvh-var(--fog-page-bar-h,0px)-3rem)] xl:self-start xl:overflow-y-auto">
            <OnThisPage
              page={page}
              anchor={anchor}
              endpoints={loaded!.generated.has(page) ? [...loaded!.endpoints.values()].flat().filter((e) => e.page === page.path) : undefined}
              onOpen={(a) => open(page.path, a)}
            />
            {loaded!.tagOf.has(page) ? (
              <ManualApiTry
                endpoints={tryable}
                chosen={trying ?? tryable.find((e) => e.tag === loaded!.tagOf.get(page))?.doc.anchor ?? null}
                onChoose={setTrying}
                fresh={fresh}
                name={name}
                auth={auth}
                onAuthorize={authorize}
                onForget={forget}
              />
            ) : null}
          </aside>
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

function PageTitle({ label, page }: { label?: string; page: ManualPage }) {
  return (
    <>
      <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{label}</p>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">{page.title}</h1>
      {page.summary ? <p className="mt-3 max-w-prose text-base text-muted-foreground">{page.summary}</p> : null}
    </>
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
    // "/" too, as on most sites with a search, unless something is being typed.
    const slash = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return
      const t = e.target as HTMLElement | null
      if (t?.closest?.("input, textarea, select, [contenteditable]:not([contenteditable=false])")) return
      e.preventDefault()
      focus()
    }
    window.addEventListener(HELP_SEARCH_EVENT, focus)
    window.addEventListener("keydown", slash)
    return () => {
      window.removeEventListener(HELP_SEARCH_EVENT, focus)
      window.removeEventListener("keydown", slash)
    }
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
          /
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
  groups: ManualGroup[]
  current?: string
  onOpen: (path: string) => void
}) {
  const item = (p: ManualPage) => (
    <li key={p.path}>
      <PageLink
        path={p.path}
        onOpen={onOpen}
        aria-current={p.path === current ? "page" : undefined}
        className={cn(
          "block rounded-md px-2 py-1.5 text-sm leading-snug",
          p.path === current
            ? "bg-primary/10 font-medium text-foreground"
            : "text-foreground/75 hover:bg-foreground/[0.04] hover:text-foreground",
        )}
      >
        {p.path === "overview" ? "Overview" : p.title}
      </PageLink>
    </li>
  )
  // Sections start closed, but for the one being read; one opened or closed by hand stays so.
  const [toggled, setToggled] = useState<Record<string, boolean>>({})
  // Arriving on a page opens its section again, even one closed by hand.
  const [was, setWas] = useState(current)
  if (current !== was) {
    setWas(current)
    const g = groups.find((x) => x.pages.some((p) => p.path === current))
    if (g && toggled[g.label] === false) setToggled((t) => {
      const next = { ...t }
      delete next[g.label]
      return next
    })
  }
  return (
    <div className="space-y-1">
      {groups.map((g) => {
        // A section that is one page of its own name is that page, unheaded.
        const lone = g.pages.length === 1 && (g.pages[0]!.path === "overview" || g.pages[0]!.title === g.label)
        if (lone) return <ul key={g.label}>{g.pages.map(item)}</ul>
        const here = g.pages.some((p) => p.path === current)
        const open = toggled[g.label] ?? here
        const id = `fog-manual-section-${anchorOf(g.label)}`
        return (
          <section key={g.label} aria-label={g.label}>
            <h2>
              <button
                type="button"
                aria-expanded={open}
                aria-controls={id}
                onClick={() => setToggled((t) => ({ ...t, [g.label]: !open }))}
                className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-sm font-semibold tracking-tight text-foreground hover:bg-foreground/[0.04]"
              >
                {g.label}
                <ChevronDownIcon aria-hidden className={cn("size-4 text-muted-foreground transition-transform", open ? "rotate-180" : undefined)} />
              </button>
            </h2>
            <div id={id} hidden={!open} className="mt-0.5 mb-3 ml-2.5 space-y-3 border-l border-border pl-1.5">
              {(g.sub ?? [{ label: "", pages: g.pages }]).map((s, i) =>
                s.fold ? (
                  <details key={i} open={s.pages.some((p) => p.path === current)} className="group/fold">
                    <summary className="flex cursor-pointer list-none items-center justify-between rounded-md px-2 py-1.5 text-sm text-foreground/75 hover:bg-foreground/[0.04] hover:text-foreground">
                      {s.label}
                      <ChevronDownIcon aria-hidden className="size-3.5 text-muted-foreground transition-transform group-open/fold:rotate-180" />
                    </summary>
                    <ul className="ml-2 border-l border-border pl-1">{s.pages.map(item)}</ul>
                  </details>
                ) : (
                  <div key={i}>
                    {s.label ? (
                      <h3 className="mb-0.5 rounded-md bg-foreground/[0.035] px-2 py-1 text-[0.8125rem] font-semibold text-foreground">{s.label}</h3>
                    ) : null}
                    <ul>{s.pages.map(item)}</ul>
                  </div>
                ),
              )}
            </div>
          </section>
        )
      })}
    </div>
  )
}

/** The API section: the manual's own pages, then the spec's, folded away under "Endpoints". */
function foldApi(groups: ManualGroup[], generated: Set<ManualPage>): ManualGroup[] {
  return groups.map((g) => {
    if (!g.pages.some((p) => generated.has(p))) return g
    const own = g.pages.filter((p) => !generated.has(p))
    const spec = g.pages.filter((p) => generated.has(p))
    return {
      ...g,
      sub: [...(own.length ? [{ label: "", pages: own }] : []), { label: "Endpoints", pages: spec, fold: true }],
    }
  })
}

/** On a resource's page: the endpoints that work with it. */
function InTheApi({
  tags,
  endpoints,
  onOpen,
}: {
  tags: string[]
  endpoints: Map<string, ApiEndpoint[]>
  onOpen: (path: string, anchor?: string) => void
}) {
  // A tag's endpoints, or ("/api/v1/picture/contacts") those whose path starts so.
  const all = [...endpoints.values()].flat()
  const list = [
    ...new Set(tags.flatMap((t) => (t.startsWith("/") ? all.filter((e) => e.path === t || e.path.startsWith(t + "/")) : (endpoints.get(t) ?? [])))),
  ]
  if (!list.length) return null
  return (
    <section aria-label="In the API" className="mt-12 max-w-prose border-t border-border pt-6">
      <details className="group/api rounded-lg border border-border">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-3 py-2.5 hover:bg-foreground/[0.03] [&::-webkit-details-marker]:hidden">
          <span>
            <span className="font-semibold text-foreground">In the API</span>
            <span className="ml-2 text-sm text-muted-foreground">
              {list.length} {list.length === 1 ? "endpoint" : "endpoints"}
            </span>
          </span>
          <ChevronDownIcon aria-hidden className="size-4 text-muted-foreground transition-transform group-open/api:rotate-180" />
        </summary>
        <ul className="divide-y divide-border border-t border-border">
          {list.map((e) => (
            <li key={`${e.method} ${e.path}`}>
              <PageLink path={e.page} anchor={e.anchor} onOpen={onOpen} className="flex items-baseline gap-3 px-3 py-2 hover:bg-foreground/[0.03]">
                <span className="w-14 shrink-0 font-mono text-[0.6875rem] font-semibold text-muted-foreground">{e.method}</span>
                <span className="min-w-0">
                  <code className="font-mono text-[0.8125rem] break-all text-foreground">{e.path}</code>
                  {e.summary ? <span className="block text-sm text-muted-foreground">{e.summary}</span> : null}
                </span>
              </PageLink>
            </li>
          ))}
        </ul>
      </details>
    </section>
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

function OnThisPage({
  page,
  anchor,
  endpoints,
  onOpen,
}: {
  page: ManualPage
  anchor: string
  /** On a page the spec wrote: its endpoints, listed by name in place of their headings. */
  endpoints?: ApiEndpoint[]
  onOpen: (anchor: string) => void
}) {
  // A ### that comes again ("Why", "Fix" under every entry) says nothing out of place, and has no anchor of its own.
  const headings = useMemo(() => {
    const all = headingsOf(page)
    const seen = (h: ManualHeading) => all.filter((x) => x.anchor === h.anchor).length > 1
    return all.filter((h) => h.level === 2 || (!endpoints && !seen(h)))
  }, [page, endpoints])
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
  if (headings.length < 2) return null
  return (
    <nav aria-label="On this page">
      <p className="pb-2 text-xs font-medium text-muted-foreground">{endpoints ? "Endpoints" : "On this page"}</p>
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
              <HeadingText text={h.text} endpoint={endpoints?.find((e) => e.anchor === h.anchor)} />
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}

/** A heading as "On this page" lists it; an endpoint by its name, its method beside it. */
function HeadingText({ text, endpoint }: { text: string; endpoint?: ApiEndpoint }) {
  const ep = /^(GET|POST|PUT|PATCH|DELETE)\s+(\/\S*)$/.exec(text)
  if (!ep) return <>{text}</>
  const name = endpoint?.summary?.trim()
  return (
    <span className="flex items-baseline gap-2" title={`${ep[1]} ${ep[2]}`}>
      <span className="w-10 shrink-0 font-mono text-[0.625rem] font-semibold tracking-wide">{ep[1]}</span>
      {name ? (
        // Its name: the summary up to its first aside.
        <span className="line-clamp-2 min-w-0">{name.replace(/\s+[—–-]\s.*$|[,;:(].*$|\.$/, "").trim() || name}</span>
      ) : (
        <span className="min-w-0 font-mono text-[0.75rem] break-all">{ep[2]}</span>
      )}
    </span>
  )
}

/** On the overview: everything else in the manual, each with what it's for. */
function Directory({ groups, onOpen }: { groups: ManualGroup[]; onOpen: (path: string) => void }) {
  const rest = groups.filter((g) => g.pages.some((p) => p.path !== "overview"))
  if (!rest.length) return null
  const card = (p: ManualPage) => (
    <li key={p.path}>
      <PageLink
        path={p.path}
        onOpen={onOpen}
        className="block h-full rounded-lg border border-border p-4 transition-colors hover:border-primary/50 hover:bg-foreground/[0.03]"
      >
        <span className="block font-medium text-foreground">{p.title}</span>
        {p.summary ? <span className="mt-1 block text-sm text-muted-foreground">{p.summary}</span> : null}
      </PageLink>
    </li>
  )
  const grid = (ps: ManualPage[]) => <ul className="mt-3 grid gap-3 sm:grid-cols-2">{ps.map(card)}</ul>
  return (
    <section aria-label="In this manual" className="mt-12 space-y-10 border-t border-border pt-8">
      {rest.map((g) => (
        <div key={g.label}>
          <h2 className="text-lg font-semibold">{g.label}</h2>
          {(g.sub ?? [{ label: "", pages: g.pages }]).map((s, i) =>
            s.fold ? (
              // The spec's pages, by name: a card each would be a wall.
              <p key={i} className="mt-3 text-sm leading-7 text-muted-foreground">
                <span className="font-medium text-foreground">{s.label}:</span>{" "}
                {s.pages.map((p, j) => (
                  <span key={p.path}>
                    {j ? " · " : ""}
                    <PageLink path={p.path} onOpen={onOpen} className="text-foreground/80 underline-offset-2 hover:text-primary hover:underline">
                      {p.title}
                    </PageLink>
                  </span>
                ))}
              </p>
            ) : (
              <div key={i} className={s.label ? "mt-5" : undefined}>
                {s.label ? <h3 className="text-sm font-semibold text-foreground">{s.label}</h3> : null}
                {grid(s.pages.filter((p) => p.path !== "overview"))}
              </div>
            ),
          )}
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
              <PageLink path={h.path} anchor={h.anchor} onOpen={() => onOpen(h)} className="block py-4 hover:bg-foreground/[0.03] sm:px-3">
                <span className="block text-xs text-muted-foreground">
                  {h.heading ? [h.title, h.parent].filter(Boolean).join(" › ") : "Page"}
                </span>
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
        className="flex items-center justify-between rounded-md px-2 py-1.5 text-sm text-foreground/80 hover:bg-foreground/[0.04] hover:text-foreground"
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
