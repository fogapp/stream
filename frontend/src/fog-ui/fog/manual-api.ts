// An app's API, as pages of its manual: one for each of the spec's tags,
// every endpoint a "## METHOD /path" section with what it takes and what it
// gives. They are written from the OpenAPI spec the server is built to, so
// the manual's API is always the running version's; and being pages, the
// help page lists them, links them and searches them like the rest. No React.
import { anchorOf, type ManualPage } from "@/fog-ui/fog/manual"

/** The parts of an OpenAPI 3 document this reads. */
export interface OpenApiSpec {
  info?: { title?: string; description?: string; version?: string }
  tags?: { name: string; description?: string }[]
  paths?: Record<string, Record<string, unknown>>
  components?: {
    schemas?: Record<string, Schema>
    responses?: Record<string, unknown>
    parameters?: Record<string, unknown>
    requestBodies?: Record<string, unknown>
    securitySchemes?: Record<string, unknown>
  }
}

interface Schema {
  $ref?: string
  example?: unknown
  default?: unknown
  type?: string | string[]
  format?: string
  description?: string
  enum?: unknown[]
  nullable?: boolean
  properties?: Record<string, Schema>
  required?: string[]
  items?: Schema
  oneOf?: Schema[]
  anyOf?: Schema[]
  allOf?: Schema[]
  additionalProperties?: boolean | Schema
}

interface Parameter {
  $ref?: string
  name: string
  in: string
  required?: boolean
  description?: string
  schema?: Schema
  /** A value it was called with: recorded from a real call, where the app records them. */
  example?: unknown
}

interface Operation {
  tags?: string[]
  summary?: string
  description?: string
  parameters?: Parameter[]
  requestBody?: { $ref?: string; description?: string; content?: Record<string, MediaType> }
  responses?: Record<string, { $ref?: string; description?: string; content?: Record<string, MediaType> }>
  security?: unknown[]
  deprecated?: boolean
}

const METHODS = ["get", "post", "put", "patch", "delete"] as const

/** An endpoint's method, as a badge: its colours. */
export const METHOD_BADGE: Record<string, string> = {
  GET: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  POST: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  PUT: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  PATCH: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  DELETE: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
}

/** One response of an endpoint: its status and what it says. */
export interface ApiResponse {
  status: string
  description: string
}

/**
 * One endpoint, as its page draws it. The words are markdown; an example
 * is JSON, written from the spec's example where it gives one, else from
 * the schema.
 */
export interface EndpointDoc {
  method: string
  path: string
  anchor: string
  /** What it does, and whether it needs no sign-in. */
  intro: string
  /** Its parameters, as a table. */
  params?: string
  /** What it takes: a line and its fields' table. */
  request?: string
  /** How it's called: its path with example values, required query, and an example body. */
  call: { path: string; query: string; body?: string; signedIn: boolean }
  success?: ApiResponse & { example?: string; fields?: string }
  failure?: { responses: ApiResponse[]; example?: string }
}

/** One endpoint: the tag's page it is on and its anchor there. */
export interface ApiEndpoint {
  method: string
  path: string
  summary: string
  /** The page: "api/proposals". */
  page: string
  anchor: string
}

/** The slug of a tag's page: "API tokens" → "api-tokens". */
export function apiSlug(tag: string): string {
  return anchorOf(tag) || "endpoints"
}

/** Every endpoint of the spec, by tag, in the spec's order. */
export function apiEndpoints(spec: OpenApiSpec, skip: string[] = []): Map<string, ApiEndpoint[]> {
  const byTag = new Map<string, ApiEndpoint[]>()
  for (const t of spec.tags ?? []) if (!skip.includes(t.name)) byTag.set(t.name, [])
  for (const [path, item] of Object.entries(spec.paths ?? {})) {
    for (const method of METHODS) {
      const op = item[method] as Operation | undefined
      if (!op) continue
      const tag = op.tags?.[0] ?? "Endpoints"
      if (skip.includes(tag)) continue
      const heading = `${method.toUpperCase()} ${path}`
      const list = byTag.get(tag) ?? []
      list.push({
        method: method.toUpperCase(),
        path,
        summary: firstSentence(op.summary || op.description || ""),
        page: `api/${apiSlug(tag)}`,
        anchor: anchorOf(heading),
      })
      byTag.set(tag, list)
    }
  }
  for (const [tag, list] of byTag) {
    if (!list.length) byTag.delete(tag)
    else list.sort(byPath)
  }
  return byTag
}

/**
 * The spec's pages: one per tag (in the spec's tags order, else by name),
 * path "api/<tag>", after any the manual writes in api/ itself. A tag that
 * a resource page names (its `api:`) says so at the top, with a link.
 */
export function apiPages(
  spec: OpenApiSpec,
  opts: { skip?: string[]; resources?: ManualPage[]; order?: number } = {},
): ManualPage[] {
  const byTag = apiEndpoints(spec, opts.skip)
  const declared = (spec.tags ?? []).map((t) => t.name)
  const tags = [...byTag.keys()].sort((a, b) => {
    const ia = declared.indexOf(a)
    const ib = declared.indexOf(b)
    if (ia >= 0 || ib >= 0) return (ia < 0 ? Infinity : ia) - (ib < 0 ? Infinity : ib)
    return a.toLowerCase().localeCompare(b.toLowerCase())
  })
  const base = opts.order ?? 100
  return tags.map((tag, i) => {
    const about = spec.tags?.find((t) => t.name === tag)?.description
    const owners = (opts.resources ?? []).filter((r) => r.api?.includes(tag))
    const lines: string[] = []
    if (about) lines.push(about.trim(), "")
    if (owners.length) {
      lines.push(
        `What these endpoints work with: ${owners.map((r) => `[${r.title}](../${r.path}.md)`).join(", ")}.`,
        "",
      )
    }
    for (const op of operationsOf(spec, tag)) lines.push(...endpointMarkdown(spec, op.method, op.path, op.op), "")
    const n = byTag.get(tag)!.length
    return {
      path: `api/${apiSlug(tag)}`,
      title: tag,
      summary: owners.length
        ? `${n} ${n === 1 ? "endpoint" : "endpoints"} for ${owners.map((r) => r.title.toLowerCase()).join(", ")}.`
        : `${n} ${n === 1 ? "endpoint" : "endpoints"}.`,
      routes: [],
      order: base + i,
      body: lines.join("\n").trim() + "\n",
    }
  })
}

function operationsOf(spec: OpenApiSpec, tag: string) {
  const out: { method: string; path: string; op: Operation }[] = []
  for (const [path, item] of Object.entries(spec.paths ?? {})) {
    for (const method of METHODS) {
      const op = item[method] as Operation | undefined
      if (op && (op.tags?.[0] ?? "Endpoints") === tag) out.push({ method, path, op: withPathParameters(spec, op, item.parameters) })
    }
  }
  return out.sort(byPath)
}

/** An operation with the parameters its path declares for every method ({id}), its own winning. */
function withPathParameters(spec: OpenApiSpec, op: Operation, shared: unknown): Operation {
  if (!Array.isArray(shared) || !shared.length) return op
  const own = (op.parameters ?? []).map((p) => resolve<Parameter>(spec, p))
  const key = (p: Parameter) => `${p.in}:${p.name}`
  const inherited = (shared as Parameter[]).map((p) => resolve<Parameter>(spec, p)).filter((p) => !own.some((o) => key(o) === key(p)))
  return { ...op, parameters: [...inherited, ...own] }
}

/** A collection before its members, then each by method: GET, POST, PUT, PATCH, DELETE. */
function byPath(a: { method: string; path: string }, b: { method: string; path: string }): number {
  const sa = a.path.split("/")
  const sb = b.path.split("/")
  for (let i = 0; i < Math.min(sa.length, sb.length); i++) {
    if (sa[i] === sb[i]) continue
    // A parameter ({id}) after a fixed word at the same place: /x/count before /x/{id}.
    const pa = sa[i]!.startsWith("{")
    const pb = sb[i]!.startsWith("{")
    if (pa !== pb) return pa ? 1 : -1
    return sa[i]!.localeCompare(sb[i]!)
  }
  return sa.length - sb.length || METHODS.indexOf(a.method.toLowerCase() as (typeof METHODS)[number]) - METHODS.indexOf(b.method.toLowerCase() as (typeof METHODS)[number])
}

type Response = { description?: string; content?: Record<string, MediaType> }

/** The tag's endpoints, each as its page draws it. */
export function apiDocs(spec: OpenApiSpec, tag: string): EndpointDoc[] {
  return operationsOf(spec, tag).map((o) => endpointDoc(spec, o.method, o.path, o.op))
}

function endpointDoc(spec: OpenApiSpec, method: string, path: string, op: Operation): EndpointDoc {
  const heading = `${method.toUpperCase()} ${path}`
  const intro: string[] = []
  if (op.deprecated) intro.push("*Deprecated.*")
  const words = [op.summary, op.description].filter(Boolean).join("\n\n").trim()
  if (words) intro.push(words)
  if (op.security && op.security.length === 0) intro.push("No sign-in needed.")
  const params = (op.parameters ?? []).map((p) => resolve<Parameter>(spec, p))
  const sample = (p: Parameter) => {
    const v = p.example !== undefined ? p.example : exampleOf(spec, p.schema ?? { type: "string" }, p.name)
    return typeof v === "object" ? JSON.stringify(v) : String(v)
  }
  const filled = path.replace(/\{([^}]+)\}/g, (_m, name: string) => {
    const p = params.find((x) => x.in === "path" && x.name === name)
    return encodeURIComponent(p ? sample(p) : sampleString(undefined, name))
  })
  const query = params
    .filter((p) => p.in === "query" && p.required)
    .map((p) => `${encodeURIComponent(p.name)}=${encodeURIComponent(sample(p))}`)
    .join("&")
  const doc: EndpointDoc = {
    method: method.toUpperCase(),
    path,
    anchor: anchorOf(heading),
    intro: intro.join("\n\n"),
    call: { path: filled, query, signedIn: !(op.security && op.security.length === 0) },
  }

  if (params.length) {
    const rows = ["| Name | In | Type | |", "|---|---|---|---|"]
    for (const p of params) {
      const about = describe({ ...(p.schema ? merged(spec, p.schema) : {}), description: p.description })
      rows.push(row([code(p.name) + (p.required ? " *" : ""), p.in, typeOf(spec, p.schema), about]))
    }
    doc.params = rows.join("\n")
  }

  const body = op.requestBody ? resolve<NonNullable<Operation["requestBody"]>>(spec, op.requestBody) : undefined
  if (body) {
    const bodySchema = jsonSchema(body.content)
    doc.request = [body.description ?? "", ...(bodySchema ? ["", ...fieldsTable(spec, bodySchema)] : [])].join("\n").trim()
    const given = jsonExample(body.content)
    if (given !== undefined || bodySchema) doc.call.body = json(given ?? exampleOf(spec, bodySchema!))
  }

  const responses = Object.entries(op.responses ?? {}).map(([status, r]) => [status, resolve<Response>(spec, r)] as const)
  const ok = responses.find(([st]) => /^2/.test(st))
  if (ok) {
    const [status, r] = ok
    const schema = jsonSchema(r.content)
    const fields = schema ? fieldsTable(spec, schema) : []
    doc.success = {
      status,
      description: r.description ?? "",
      ...(schema || jsonExample(r.content) !== undefined ? { example: json(jsonExample(r.content) ?? exampleOf(spec, schema!)) } : {}),
      ...(fields.length ? { fields: fields.join("\n") } : {}),
    }
  }
  // What can go wrong: the statuses it says, else, behind a sign-in, a
  // refusal; the example is the first's, or the spec's own error shape.
  let failed = responses.filter(([st]) => /^[45]/.test(st))
  const errorShape = errorSchema(spec)
  if (!failed.length && !(op.security && op.security.length === 0) && errorShape) {
    failed = [["401", { description: "Not signed in, or the token isn't good." }]]
  }
  if (failed.length) {
    const [, first] = failed[0]!
    const schema = jsonSchema(first.content) ?? errorShape
    const given = jsonExample(first.content)
    doc.failure = {
      responses: failed.map(([status, r]) => ({ status, description: r.description ?? "" })),
      ...(given !== undefined || schema ? { example: json(given ?? exampleOf(spec, schema!)) } : {}),
    }
  }
  return doc
}

/** The endpoint as markdown, for search and for a reader without the page. */
function endpointMarkdown(spec: OpenApiSpec, method: string, path: string, op: Operation): string[] {
  const d = endpointDoc(spec, method, path, op)
  const out = [`## ${d.method} ${d.path}`, ""]
  if (d.intro) out.push(d.intro, "")
  if (d.params) out.push("**Parameters**", "", d.params, "")
  if (d.request !== undefined) out.push("**Request body**", "", d.request, "")
  if (d.success) {
    out.push("**Successful response**", "", `${code(d.success.status)} ${d.success.description}`.trimEnd(), "")
    if (d.success.fields) out.push(d.success.fields, "")
  }
  if (d.failure) {
    out.push("**Failed response**", "", ...d.failure.responses.map((r) => `- ${code(r.status)} ${r.description}`.trimEnd()), "")
  }
  return out
}

/** The call as a command: curl, against base (the app's address). */
export function curlOf(d: EndpointDoc, base: string): string {
  const url = `${base.replace(/\/$/, "")}${d.call.path}${d.call.query ? `?${d.call.query}` : ""}`
  const lines = [`curl ${d.method === "GET" ? "" : `-X ${d.method} `}"${url}"`]
  if (d.call.signedIn) lines.push(`-H "Authorization: Bearer $TOKEN"`)
  if (d.call.body !== undefined) {
    lines.push(`-H "Content-Type: application/json"`)
    lines.push(`-d '${d.call.body.replace(/'/g, `'\\''`)}'`)
  }
  return lines.join(" \\\n  ")
}

/** The spec's own error body: a schema named for errors. */
function errorSchema(spec: OpenApiSpec): Schema | undefined {
  const name = Object.keys(spec.components?.schemas ?? {}).find((n) => /^(errors?|problem|error_?response)$/i.test(n))
  return name ? { $ref: `#/components/schemas/${name}` } : undefined
}

/** A body's type: its schema, and an example (or named examples, the first of which is used). */
interface MediaType {
  schema?: Schema
  example?: unknown
  examples?: Record<string, { value?: unknown }>
}

/** The example a body gives: its own, else the first of its named ones. */
function jsonExample(content?: Record<string, MediaType>): unknown {
  if (!content) return undefined
  const json = Object.entries(content).find(([k]) => /json/.test(k)) ?? Object.entries(content)[0]
  const media = json?.[1]
  if (!media) return undefined
  if (media.example !== undefined) return media.example
  return Object.values(media.examples ?? {}).find((e) => e && e.value !== undefined)?.value
}

function json(v: unknown): string {
  return JSON.stringify(v, null, 2)
}

const SAMPLE_DATE = "2026-03-14T09:30:00Z"

/** An example of what a schema describes: its own example, else made from its types. */
export function exampleOf(spec: OpenApiSpec, s0: Schema | undefined, name = "", depth = 0, seen: Set<string> = new Set()): unknown {
  if (!s0) return null
  if (s0.example !== undefined) return s0.example
  const ref = s0.$ref
  if (ref) {
    if (seen.has(ref) || depth > 6) return null
    seen = new Set(seen).add(ref)
  }
  const s = merged(spec, s0)
  if (s.example !== undefined) return s.example
  if (s.default !== undefined && s.default !== null) return s.default
  if (s.enum?.length) return s.enum.find((e) => e !== null) ?? null
  const alt = (s.oneOf ?? s.anyOf)?.find((x) => merged(spec, x).type !== "null")
  if (alt) return exampleOf(spec, alt, name, depth + 1, seen)
  const types = Array.isArray(s.type) ? s.type.filter((t) => t !== "null") : s.type ? [s.type] : []
  const type = types[0] ?? (s.properties ? "object" : s.items ? "array" : "")
  switch (type) {
    case "object": {
      const out: Record<string, unknown> = {}
      if (depth > 5) return out
      for (const [k, p] of Object.entries(s.properties ?? {})) out[k] = exampleOf(spec, p, k, depth + 1, seen)
      if (!s.properties && s.additionalProperties && typeof s.additionalProperties === "object") {
        out.key = exampleOf(spec, s.additionalProperties, "", depth + 1, seen)
      }
      return out
    }
    case "array":
      return depth > 5 ? [] : [exampleOf(spec, s.items, name.replace(/s$/, ""), depth + 1, seen)]
    case "integer":
      return /count|total|limit|size|number|^n$/i.test(name) ? 3 : 1
    case "number":
      return /amount|price|total|balance/i.test(name) ? 42.5 : 1.5
    case "boolean":
      return true
    case "string":
      return sampleString(s.format, name)
    default:
      return null
  }
}

function sampleString(format: string | undefined, name: string): string {
  switch (format) {
    case "date-time":
      return SAMPLE_DATE
    case "date":
      return SAMPLE_DATE.slice(0, 10)
    case "time":
      return "09:30"
    case "uuid":
      return "7d1f2c9a-4b3e-4c8d-9a21-5e6f7a8b9c0d"
    case "email":
      return "someone@example.com"
    case "uri":
    case "url":
      return "https://example.com/"
  }
  if (/error|message/i.test(name)) return "What went wrong, in words."
  if (/(^|_)id$/i.test(name)) return "7d1f2c9a-4b3e-4c8d-9a21-5e6f7a8b9c0d"
  if (/_at$|date|time/i.test(name)) return SAMPLE_DATE
  if (/email/i.test(name)) return "someone@example.com"
  if (/url|href|link/i.test(name)) return "https://example.com/"
  if (/name|title/i.test(name)) return "Example"
  return "string"
}

function jsonSchema(content?: Record<string, { schema?: Schema }>): Schema | undefined {
  if (!content) return undefined
  const json = Object.entries(content).find(([k]) => /json/.test(k)) ?? Object.entries(content)[0]
  return json?.[1].schema
}

/** A schema's fields as a table: name, type, what it is; nested objects a level or two deep. */
function fieldsTable(spec: OpenApiSpec, schema: Schema): string[] {
  const rows: string[][] = []
  walk(spec, schema, "", 0, rows, new Set())
  if (!rows.length) return []
  return ["| Field | Type | |", "|---|---|---|", ...rows.slice(0, 60).map(row), ...(rows.length > 60 ? [row(["…", "", `${rows.length - 60} more`])] : [])]
}

function walk(spec: OpenApiSpec, s0: Schema | undefined, prefix: string, depth: number, rows: string[][], seen: Set<string>) {
  if (!s0) return
  const ref = s0.$ref
  if (ref) {
    if (seen.has(ref)) return
    seen = new Set(seen).add(ref)
  }
  const s = merged(spec, s0)
  // A list's fields are its items' (a list at the top: the items' alone).
  if (s.type === "array" || s.items) {
    walk(spec, s.items, prefix ? `${prefix}[]` : "", depth, rows, seen)
    return
  }
  if (!s.properties || depth > 2) return
  const required = new Set(s.required ?? [])
  for (const [name, p0] of Object.entries(s.properties)) {
    const p = merged(spec, p0)
    const full = prefix ? `${prefix}.${name}` : name
    rows.push([code(full) + (required.has(name) ? " *" : ""), typeOf(spec, p0), describe(p)])
    const inner = p.type === "array" || p.items ? merged(spec, p.items ?? {}) : p
    if (inner.properties && depth < 2) walk(spec, p0, full, depth + 1, rows, seen)
  }
}

/** A schema with its $ref followed and its allOf folded in. */
function merged(spec: OpenApiSpec, s0: Schema): Schema {
  let s = resolve<Schema>(spec, s0)
  if (s.allOf?.length) {
    const parts = s.allOf.map((x) => merged(spec, x))
    s = {
      ...s,
      properties: Object.assign({}, ...parts.map((x) => x.properties ?? {}), s.properties ?? {}),
      required: [...parts.flatMap((x) => x.required ?? []), ...(s.required ?? [])],
      type: s.type ?? "object",
    }
  }
  return s
}

function describe(s: Schema): string {
  const bits = [s.description ?? ""]
  if (s.enum?.length) bits.push(`One of ${s.enum.map((e) => code(String(e))).join(", ")}.`)
  return bits.filter(Boolean).join(" ")
}

/** A schema's type in words: "string (date-time)", "Proposal[]", "integer or null". */
function typeOf(spec: OpenApiSpec, s?: Schema): string {
  if (!s) return ""
  if (s.$ref) return refName(s.$ref)
  const alts = s.oneOf ?? s.anyOf
  if (alts) return alts.map((x) => typeOf(spec, x)).join(" or ")
  if (s.allOf?.length === 1) return typeOf(spec, s.allOf[0])
  const types = Array.isArray(s.type) ? s.type : s.type ? [s.type] : s.properties ? ["object"] : []
  let t = types
    .filter((x) => x !== "null")
    .map((x) => (x === "array" ? `${typeOf(spec, s.items) || "any"}[]` : x + (s.format ? ` (${s.format})` : "")))
    .join(" or ")
  if (s.nullable || types.includes("null")) t = t ? `${t} or null` : "null"
  return t
}

function refName(ref: string): string {
  return ref.slice(ref.lastIndexOf("/") + 1)
}

function resolve<T>(spec: OpenApiSpec, x: T | { $ref?: string }): T {
  let cur = x as { $ref?: string }
  for (let i = 0; i < 10 && cur?.$ref?.startsWith("#/"); i++) {
    let at: unknown = spec
    for (const seg of cur.$ref.slice(2).split("/")) at = (at as Record<string, unknown> | undefined)?.[seg.replace(/~1/g, "/").replace(/~0/g, "~")]
    if (!at) break
    cur = at as { $ref?: string }
  }
  return cur as T
}

function code(s: string): string {
  return "`" + s.replace(/`/g, "'") + "`"
}

function row(cells: string[]): string {
  // A cell is one line: a list in it becomes its items, run on.
  return "| " + cells.map((c) => c.replace(/\|/g, "\\|").replace(/\s*\n\s*[-*]\s+/g, " · ").replace(/\s*\n\s*/g, " ")).join(" | ") + " |"
}

function firstSentence(s: string): string {
  const t = s.trim().split("\n")[0] ?? ""
  const m = /^(.+?[.!?])(\s|$)/.exec(t)
  return (m ? m[1]! : t).slice(0, 200)
}
