// An app's own manual (fog's docs/docs-contract.md), read by the app itself
// when it doesn't run on fog: the pages it bundles from its repo's manual/,
// their front matter, the page for a screen, and where a link on a page
// leads. fog does the same on fog (internal/manual); the rules here are the
// contract's, so a page reads the same either way. No React.

/** What `import.meta.glob("<repo>/manual/**\/*.md", { query: "?raw", import: "default" })` gives. */
export type BundledManual = Record<string, () => Promise<string>>

export interface ManualPage {
  /** The page's path in the manual without ".md": "overview", "tasks/add-a-library". */
  path: string
  title: string
  summary: string
  routes: string[]
  /** The page's markdown, without its front matter or a leading title. */
  body: string
}

/** The manual's pages, in reading order: overview, tasks, concepts, troubleshooting, the rest. */
export async function loadManual(bundled: BundledManual): Promise<ManualPage[]> {
  const keys = Object.keys(bundled).filter((k) => /\.md$/i.test(k))
  const root = commonDir(keys)
  const pages = await Promise.all(
    keys.map(async (k) => parsePage(k.slice(root.length).replace(/\.md$/i, ""), await bundled[k]!())),
  )
  return pages.filter((p) => !p.path.split("/").some((s) => s.startsWith("."))).sort(byReadingOrder)
}

/** The manual's root in the bundle's keys: where overview.md is, which is
 *  always at the root; else the directory every page shares. */
function commonDir(keys: string[]): string {
  const overview = keys.find((k) => /(^|\/)overview\.md$/i.test(k))
  if (overview) return overview.slice(0, overview.lastIndexOf("/") + 1)
  if (keys.length === 0) return ""
  let prefix = keys[0]!.slice(0, keys[0]!.lastIndexOf("/") + 1)
  for (const k of keys) {
    while (!k.startsWith(prefix)) prefix = prefix.slice(0, prefix.slice(0, -1).lastIndexOf("/") + 1)
  }
  return prefix
}

function byReadingOrder(a: ManualPage, b: ManualPage): number {
  const rank = (p: string) =>
    p === "overview" ? 0 : p.startsWith("tasks/") ? 1 : p.startsWith("concepts/") ? 2 : p === "troubleshooting" ? 3 : 4
  return rank(a.path) - rank(b.path) || a.title.toLowerCase().localeCompare(b.title.toLowerCase())
}

/** One page: its front matter (title, summary, routes) and its body. */
export function parsePage(path: string, text: string): ManualPage {
  let body = text.replace(/\r\n/g, "\n")
  const meta: Record<string, string> = {}
  let routes: string[] = []
  const fm = /^---\n([\s\S]*?)\n---\n?/.exec(body)
  if (fm) {
    body = body.slice(fm[0].length)
    for (const line of fm[1]!.split("\n")) {
      const m = /^([a-z]+):\s*(.*)$/.exec(line)
      if (!m) continue
      const [, key, raw] = m as unknown as [string, string, string]
      if (key === "routes") routes = parseList(raw)
      else meta[key] = unquote(raw.trim())
    }
  }
  let title = meta.title ?? ""
  const h1 = /^\s*# (.+)\n?/.exec(body)
  if (h1) {
    body = body.slice(h1[0].length)
    title ||= h1[1]!.trim()
  }
  return { path, title: title || path, summary: meta.summary ?? "", routes, body: body.trim() + "\n" }
}

function parseList(raw: string): string[] {
  const inner = raw.trim().replace(/^\[/, "").replace(/\]$/, "")
  return inner
    .split(",")
    .map((s) => unquote(s.trim()))
    .filter((s) => s.startsWith("/"))
}

function unquote(s: string): string {
  return /^(["']).*\1$/.test(s) ? s.slice(1, -1) : s
}

/**
 * The page that explains the screen at route (a path and its query), as the
 * contract matches routes: a pattern's path is the route's, or, ending in
 * "*", the start of it; a query in a pattern must be in the route with that
 * value. The longest pattern wins; the overview when nothing does.
 */
export function pageForRoute(pages: ManualPage[], route: string): ManualPage | undefined {
  const [path = "", query = ""] = route.split("?", 2)
  const have = new URLSearchParams(query)
  let best: ManualPage | undefined
  let bestLen = -1
  for (const page of pages) {
    for (const pattern of page.routes) {
      if (routeMatches(pattern, path, have) && pattern.length > bestLen) {
        best = page
        bestLen = pattern.length
      }
    }
  }
  return best ?? pages.find((p) => p.path === "overview") ?? pages[0]
}

function routeMatches(pattern: string, path: string, have: URLSearchParams): boolean {
  const [pPath = "", pQuery = ""] = pattern.split("?", 2)
  const trim = (s: string) => (s.length > 1 ? s.replace(/\/$/, "") : s)
  if (pPath.endsWith("*")) {
    if (!path.startsWith(pPath.slice(0, -1))) return false
  } else if (trim(pPath) !== trim(path)) {
    return false
  }
  for (const [k, v] of new URLSearchParams(pQuery)) {
    if (have.get(k) !== v) return false
  }
  return true
}

/** A heading's anchor, as the contract defines it. */
export function anchorOf(heading: string): string {
  return heading
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
}

export type ManualLink =
  | { kind: "page"; path: string; anchor?: string }
  | { kind: "screen"; to: string }
  | { kind: "web"; href: string }
  /** A page of fog's, which isn't here without fog: its words alone. */
  | { kind: "fog" }

/** Where a link on the page at from leads, in the app's own help. */
export function resolveManualLink(from: string, href: string): ManualLink {
  if (href.startsWith("fog-docs:")) return { kind: "fog" }
  if (href.startsWith("/")) return { kind: "screen", to: href }
  if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return { kind: "web", href }
  const [file = "", anchor] = href.split("#", 2)
  if (!file) return { kind: "page", path: from, anchor: anchor || undefined }
  if (!/\.md$/i.test(file)) return { kind: "web", href }
  const parts = from.includes("/") ? from.slice(0, from.lastIndexOf("/")).split("/") : []
  for (const seg of file.replace(/\.md$/i, "").split("/")) {
    if (seg === "..") parts.pop()
    else if (seg && seg !== ".") parts.push(seg)
  }
  return { kind: "page", path: parts.join("/"), anchor: anchor || undefined }
}

/** The manual's parts, in reading order, for its table of contents. */
export interface ManualGroup {
  label: string
  pages: ManualPage[]
}

/** The pages grouped by what they're for: start here, how to, how it works, when something's wrong. */
export function groupManual(pages: ManualPage[]): ManualGroup[] {
  const label = (p: string) =>
    p === "overview"
      ? "Start here"
      : p.startsWith("tasks/")
        ? "How to"
        : p.startsWith("concepts/")
          ? "How it works"
          : p === "troubleshooting"
            ? "When something's wrong"
            : "More"
  const groups: ManualGroup[] = []
  for (const page of pages) {
    const l = label(page.path)
    const last = groups[groups.length - 1]
    if (last?.label === l) last.pages.push(page)
    else groups.push({ label: l, pages: [page] })
  }
  return groups
}

/** A heading of a page: its level (2 or 3), its words, its anchor. */
export interface ManualHeading {
  level: 2 | 3
  text: string
  anchor: string
}

/** The page's ## and ### headings, outside code, for "On this page". */
export function headingsOf(page: ManualPage): ManualHeading[] {
  return sectionsOf(page)
    .filter((s) => s.heading)
    .map((s) => ({ level: s.level as 2 | 3, text: s.heading, anchor: anchorOf(s.heading) }))
}

interface Section {
  level: number
  heading: string
  text: string
}

function sectionsOf(page: ManualPage): Section[] {
  const sections: Section[] = [{ level: 1, heading: "", text: "" }]
  let fence = false
  for (const line of page.body.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence
    const h = fence ? null : /^(#{2,3})\s+(.+?)\s*#*\s*$/.exec(line)
    if (h) sections.push({ level: h[1]!.length, heading: plain(h[2]!), text: "" })
    else sections[sections.length - 1]!.text += line + "\n"
  }
  return sections
}

/** Markdown's words without its marks: links keep their text, code its contents. */
function plain(md: string): string {
  return md
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*`]/g, "")
    .replace(/<[^>]+>/g, "")
    .trim()
}

/** One place in the manual a search found. */
export interface ManualHit {
  path: string
  title: string
  /** The section's heading, or "" for the top of the page. */
  heading: string
  anchor?: string
  /** A sentence or a row around the words, for reading in the list. */
  snippet: string
}

const STOP = new Set(["a", "an", "and", "the", "to", "of", "in", "on", "is", "it", "for", "my", "i", "how", "do", "does", "what", "why", "can", "with"])

function words(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/['’]/g, "")
    .split(/[^\p{L}\p{N}_]+/u)
    .filter(Boolean)
}

/**
 * The sections of the manual with every word of query (each the start of a
 * word there), best first: a heading that says it, then a title that does,
 * then how often. As fog searches a manual, so it finds the same.
 */
export function searchManual(pages: ManualPage[], query: string, limit = 20): ManualHit[] {
  const asked = words(query)
  const terms = asked.filter((w) => !STOP.has(w))
  const want = terms.length ? terms : asked
  if (!want.length) return []
  const scored: { hit: ManualHit; score: number }[] = []
  for (const page of pages) {
    for (const s of sectionsOf(page)) {
      const head = words(s.heading || page.title)
      const title = words(page.title)
      const body = words(plain(s.text) + " " + (s.heading ? "" : page.summary))
      let score = 0
      let all = true
      for (const w of want) {
        const inHead = head.filter((x) => x.startsWith(w)).length
        const inTitle = title.filter((x) => x.startsWith(w)).length
        const inBody = body.filter((x) => x.startsWith(w)).length
        if (!inHead && !inTitle && !inBody) {
          all = false
          break
        }
        score += inHead * 10 + inTitle * 4 + Math.min(inBody, 5)
      }
      if (!all) continue
      if (s.heading && s.heading.toLowerCase() === query.trim().toLowerCase()) score += 50
      scored.push({
        score,
        hit: {
          path: page.path,
          title: page.title,
          heading: s.heading,
          anchor: s.heading ? anchorOf(s.heading) : undefined,
          snippet: snippetOf(s.text, want) || (s.heading ? "" : page.summary),
        },
      })
    }
  }
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((s) => s.hit)
}

/** The block of text (a paragraph, a list item, a table row) with most of the words. */
function snippetOf(text: string, want: string[]): string {
  const blocks: string[] = []
  let cur: string[] = []
  let fence = false
  const flush = () => {
    if (cur.length) blocks.push(cur.join(" "))
    cur = []
  }
  for (const raw of text.split("\n")) {
    if (/^\s*(```|~~~)/.test(raw)) {
      fence = !fence
      flush()
      continue
    }
    if (fence) continue
    const line = raw.trim()
    if (!line) {
      flush()
      continue
    }
    if (/^\|/.test(line)) {
      flush()
      const cells = line.split("|").map((c) => plain(c)).filter(Boolean)
      if (cells.length && !cells.every((c) => /^:?-+:?$/.test(c))) blocks.push(cells.length > 1 ? `${cells[0]}: ${cells.slice(1).join(" · ")}` : cells[0]!)
      continue
    }
    if (/^([-*+]|\d+\.)\s/.test(line)) {
      flush()
      cur.push(line.replace(/^([-*+]|\d+\.)\s+/, ""))
      continue
    }
    cur.push(line.replace(/^>\s?/, ""))
  }
  flush()
  let best = ""
  let bestN = 0
  for (const b of blocks.map(plain)) {
    const ws = words(b)
    const n = want.filter((w) => ws.some((x) => x.startsWith(w))).length
    if (n > bestN) {
      best = b
      bestN = n
    }
  }
  if (!best) best = blocks.map(plain).find((b) => words(b).length >= 4) ?? ""
  return best.length > 220 ? best.slice(0, 217).replace(/\s+\S*$/, "") + "…" : best
}
