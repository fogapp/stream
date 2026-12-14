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
  /** Where it comes in its section (front matter `order:`), lowest first; then by title. */
  order?: number
  /** A how-to's feature: the name of a page in features/ ("grid-tv"), which groups it. */
  feature?: string
  /**
   * The group the page is listed under in its section (front matter
   * `group:`): "Filing". A how-to without one takes its feature's.
   */
  group?: string
  /**
   * A resource's place in the app's API (front matter `api:`), for its
   * endpoints: a tag ("Proposals"), or a path they start with ("/api/v1/matters").
   */
  api?: string[]
  /** The page's markdown, without its front matter or a leading title. */
  body: string
}

/**
 * The manual's sections, in reading order: a page's is the first whose
 * prefix its path has. A section with no pages isn't shown.
 */
export const SECTIONS: { prefix: string; label: string }[] = [
  { prefix: "overview", label: "Overview" },
  { prefix: "start/", label: "Getting started" },
  { prefix: "features/", label: "Features" },
  { prefix: "tasks/", label: "How-to guides" },
  { prefix: "concepts/", label: "Concepts" },
  { prefix: "resources/", label: "Resources" },
  { prefix: "troubleshooting", label: "Troubleshooting" },
  { prefix: "reference/", label: "Reference" },
  { prefix: "api/", label: "API" },
  { prefix: "", label: "More" },
]

/** The index in SECTIONS of the page at path. */
export function sectionOf(path: string): number {
  return SECTIONS.findIndex((s) =>
    s.prefix.endsWith("/") ? path.startsWith(s.prefix) : s.prefix === "" || path === s.prefix || path.startsWith(s.prefix + "/"),
  )
}

/** The manual's pages, in reading order: by section (SECTIONS), then order, then title. */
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

export function byReadingOrder(a: ManualPage, b: ManualPage): number {
  return (
    sectionOf(a.path) - sectionOf(b.path) ||
    (a.order ?? Infinity) - (b.order ?? Infinity) ||
    a.title.toLowerCase().localeCompare(b.title.toLowerCase())
  )
}

/** One page: its front matter (title, summary, routes, order, feature, group, api) and its body. */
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
  const order = meta.order !== undefined && /^-?\d+(\.\d+)?$/.test(meta.order) ? Number(meta.order) : undefined
  const api = meta.api ? parseNames(meta.api) : undefined
  return {
    path,
    title: title || path,
    summary: meta.summary ?? "",
    routes,
    ...(order !== undefined ? { order } : {}),
    ...(meta.feature ? { feature: meta.feature } : {}),
    ...(meta.group ? { group: meta.group } : {}),
    ...(api?.length ? { api } : {}),
    body: body.trim() + "\n",
  }
}

/** `[A, "B c"]` or `A`: names, unquoted. */
function parseNames(raw: string): string[] {
  return raw
    .trim()
    .replace(/^\[/, "")
    .replace(/\]$/, "")
    .split(",")
    .map((s) => unquote(s.trim()))
    .filter(Boolean)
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
  /**
   * Not a link: a key to press (`[⌘K](key:)`) or a value the app shows or
   * takes (`[Needs action](value:)`), drawn as a chip. Elsewhere, its words.
   */
  | { kind: "chip"; chip: "key" | "value" }

/** Where a link on the page at from leads, in the app's own help. */
export function resolveManualLink(from: string, href: string): ManualLink {
  if (href === "key:" || href === "value:") return { kind: "chip", chip: href === "key:" ? "key" : "value" }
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
  /**
   * The section's pages by group (front matter `group:`; a how-to takes its
   * feature's group, else its feature's title), in the order the groups
   * first come; pages of no group first, unlabelled. Absent when no page in
   * the section has a group.
   */
  sub?: { label: string; pages: ManualPage[]; fold?: boolean }[]
}

/** The pages by section (SECTIONS), each in reading order, and by group within one. */
export function groupManual(pages: ManualPage[]): ManualGroup[] {
  const groups: ManualGroup[] = []
  for (const page of pages) {
    const { label } = SECTIONS[sectionOf(page.path)]!
    const last = groups[groups.length - 1]
    if (last?.label === label) last.pages.push(page)
    else groups.push({ label, pages: [page] })
  }
  const features = pages.filter((p) => p.path.startsWith("features/"))
  const featureOf = (p: ManualPage) => (p.feature ? features.find((f) => f.path === `features/${p.feature}`) : undefined)
  for (const g of groups) {
    const tasks = g.pages[0]!.path.startsWith("tasks/")
    // A how-to comes in its feature's place, then its own.
    const rank = (p: ManualPage) => {
      const f = featureOf(p)
      return f ? features.indexOf(f) : -1
    }
    const inOrder = tasks ? [...g.pages].sort((a, b) => rank(a) - rank(b)) : g.pages
    const groupOf = (p: ManualPage) => {
      if (p.group) return p.group
      if (!tasks) return ""
      const f = featureOf(p)
      return f ? f.group || f.title : ""
    }
    if (!inOrder.some(groupOf)) {
      g.pages = inOrder
      continue
    }
    const sub: NonNullable<ManualGroup["sub"]> = [{ label: "", pages: [] }]
    for (const p of inOrder) {
      const label = groupOf(p)
      const s = sub.find((x) => x.label === label)
      if (s) s.pages.push(p)
      else sub.push({ label, pages: [p] })
    }
    g.sub = sub.filter((s) => s.pages.length)
    g.pages = g.sub.flatMap((s) => s.pages)
  }
  return groups
}

/** The pages in the order the contents show them: next and before follow it. */
export function readingOrder(groups: ManualGroup[]): ManualPage[] {
  return groups.flatMap((g) => g.pages)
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
  /** For a ### heading, the ## it sits under. */
  parent: string
  text: string
}

function sectionsOf(page: ManualPage): Section[] {
  const sections: Section[] = [{ level: 1, heading: "", parent: "", text: "" }]
  let fence = false
  let h2 = ""
  for (const line of page.body.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence
    const h = fence ? null : /^(#{2,3})\s+(.+?)\s*#*\s*$/.exec(line)
    if (h) {
      const heading = plain(h[2]!)
      if (h[1]!.length === 2) h2 = heading
      sections.push({ level: h[1]!.length, heading, parent: h[1]!.length === 3 ? h2 : "", text: "" })
    }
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
  /** For a ### section, the ## it sits under ("" otherwise): "Why" alone says nothing. */
  parent: string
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
      const under = words(s.parent)
      const title = words(page.title)
      const body = words(plain(s.text) + " " + (s.heading ? "" : page.summary))
      let score = 0
      let all = true
      for (const w of want) {
        const inHead = head.filter((x) => x.startsWith(w)).length
        const inUnder = under.filter((x) => x.startsWith(w)).length
        const inTitle = title.filter((x) => x.startsWith(w)).length
        const inBody = body.filter((x) => x.startsWith(w)).length
        if (!inHead && !inUnder && !inTitle && !inBody) {
          all = false
          break
        }
        score += inHead * 10 + inUnder * 2 + inTitle * 4 + Math.min(inBody, 5)
      }
      if (!all) continue
      if (s.heading && s.heading.toLowerCase() === query.trim().toLowerCase()) score += 50
      scored.push({
        score,
        hit: {
          path: page.path,
          title: page.title,
          heading: s.heading,
          parent: s.parent,
          // A ### heading's anchor is often one of many ("Fix"): its ## says where.
          anchor: s.parent ? anchorOf(s.parent) : s.heading ? anchorOf(s.heading) : undefined,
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
