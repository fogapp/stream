// Beside an API page of the manual: a request to try, against the app the
// page is served by. A token pasted in is checked, then authorizes every
// request (and only it: the browser's own session isn't sent). Until then
// there is nothing else to fill in. An endpoint is chosen from the spec's,
// its path and body start from the examples, and what comes back is shown.
// Where the token is kept between visits is the app's to say (ManualApi's
// access: Clerk's is a cookie the page can't read); without one it lasts
// while help is open, and only in this component's hands.
import { useState } from "react"
import { CircleCheckIcon, LoaderCircleIcon, SendIcon, TriangleAlertIcon } from "lucide-react"
import { cn } from "cn"
import { Combobox, type ComboboxOption } from "@/fog-ui/fog/combobox"
import { METHOD_BADGE, type EndpointDoc } from "@/fog-ui/fog/manual-api"

/** An endpoint to try, with the page it's on. */
export interface TryEndpoint {
  doc: EndpointDoc
  tag: string
}

/**
 * A token that was checked: whose it is ("e2e@example.com"), which it is,
 * and what a request carries to use it (its Authorization header, or the
 * app's own when the app keeps it), with or without the browser's cookies.
 */
export interface TryAuth {
  who: string
  label?: string
  headers: Record<string, string>
  credentials: RequestCredentials
}

interface Answer {
  status: number
  statusText: string
  ms: number
  body: string
}

const FIELD =
  "w-full rounded-md border border-border bg-transparent px-2.5 py-1.5 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"

export function ManualApiTry({
  endpoints,
  chosen,
  onChoose,
  auth,
  onAuthorize,
  onForget,
  base,
  fresh = 0,
  name,
}: {
  endpoints: TryEndpoint[]
  /** The endpoint's anchor. */
  chosen: string | null
  onChoose: (anchor: string) => void
  auth: TryAuth | null
  /** Check a token; it says what was wrong, or nothing when it's good. */
  onAuthorize: (token: string) => Promise<string | undefined>
  onForget: () => void
  /** The app's address; the page's own by default. */
  base?: string
  /** Changed to start the chosen endpoint over from its example ("Try it"). */
  fresh?: number
  /** What the app is called: "Clerk". */
  name: string
}) {
  const origin = (base ?? (typeof window === "undefined" ? "" : window.location.origin)).replace(/\/$/, "")
  const pick = endpoints.find((e) => e.doc.anchor === chosen) ?? endpoints[0]
  const doc = pick?.doc
  const startPath = doc ? doc.call.path + (doc.call.query ? `?${doc.call.query}` : "") : ""
  const [path, setPath] = useState(startPath)
  const [body, setBody] = useState(doc?.call.body ?? "")
  const [answer, setAnswer] = useState<Answer | null>(null)
  const [error, setError] = useState("")
  const [sending, setSending] = useState(false)
  // The token field: shown until a token is good, and again when asked.
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState("")
  const [checking, setChecking] = useState(false)
  const [refused, setRefused] = useState("")
  const showToken = !auth || editing
  const authorize = async () => {
    if (!draft.trim()) return
    setChecking(true)
    setRefused("")
    const wrong = await onAuthorize(draft.trim())
    setChecking(false)
    if (wrong) setRefused(wrong)
    else {
      setEditing(false)
      setDraft("")
    }
  }
  // Another endpoint: its own example path and body, and nothing answered yet.
  const [was, setWas] = useState(`${doc?.anchor}#${fresh}`)
  if (`${doc?.anchor}#${fresh}` !== was) {
    setWas(`${doc?.anchor}#${fresh}`)
    setPath(startPath)
    setBody(doc?.call.body ?? "")
    setAnswer(null)
    setError("")
  }

  if (!doc) return null
  const options: ComboboxOption[] = endpoints.map((e) => ({
    value: e.doc.anchor,
    label: `${e.doc.method} ${e.doc.path}`,
    hint: firstLine(e.doc.intro),
    keywords: [e.tag],
    group: e.tag,
  }))
  const changes = doc.method !== "GET"

  const send = async () => {
    setSending(true)
    setError("")
    setAnswer(null)
    const started = performance.now()
    try {
      const res = await fetch(origin + (path.startsWith("/") ? path : `/${path}`), {
        method: doc.method,
        // Only the token speaks for the caller: not the browser's session.
        // Kept by the app, it's the app's cookie, asked for by its header.
        credentials: auth?.credentials ?? "omit",
        headers: {
          Accept: "application/json",
          ...(auth?.headers ?? {}),
          ...(doc.call.body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        ...(doc.call.body !== undefined && doc.method !== "GET" ? { body } : {}),
      })
      const text = await res.text()
      setAnswer({ status: res.status, statusText: res.statusText, ms: Math.round(performance.now() - started), body: pretty(text) })
    } catch (e) {
      setError(`It didn't answer: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setSending(false)
    }
  }

  return (
    <section id="fog-manual-try" aria-label="Try a request" className="space-y-3 border-t border-border pt-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-medium text-muted-foreground">Try a request</h2>
        {auth ? (
          <button
            type="button"
            aria-expanded={editing}
            title={auth.who ? `Authorized as ${auth.who}` : "Authorized"}
            onClick={() => {
              setEditing((e) => !e)
              setDraft("")
              setRefused("")
            }}
            className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-300"
          >
            <CircleCheckIcon aria-hidden className="size-3.5" />
            Authorized
          </button>
        ) : null}
      </div>
      {showToken ? (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault()
            void authorize()
          }}
        >
          <label className="block space-y-1">
            <span className="text-xs text-foreground/80">API token</span>
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={auth ? "Paste another token" : "Paste a token"}
              className={cn(FIELD, "font-mono")}
            />
          </label>
          {auth && editing ? (
            <p className="text-xs text-muted-foreground">
              {auth.who ? `Authorized as ${auth.who}` : "Authorized"}
              {auth.label ? `, with ${auth.label}` : ""}.
            </p>
          ) : null}
          {refused ? (
            <p role="alert" className="text-xs text-destructive">
              {refused}
            </p>
          ) : null}
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={checking || !draft.trim()}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-sm font-medium hover:bg-foreground/[0.04] disabled:opacity-50"
            >
              {checking ? <LoaderCircleIcon aria-hidden className="size-4 animate-spin" /> : null}
              Authorize
            </button>
            {auth ? (
              <button
                type="button"
                onClick={() => {
                  onForget()
                  setEditing(false)
                  setDraft("")
                  setAnswer(null)
                }}
                className="rounded-md border border-border px-3 py-1.5 text-sm text-foreground/80 hover:bg-foreground/[0.04] hover:text-foreground"
              >
                Remove
              </button>
            ) : null}
          </div>
        </form>
      ) : null}
      {auth ? (
        <>
      <div className="space-y-1">
        <span className="text-xs text-foreground/80">Endpoint</span>
        <Combobox
          aria-label="Endpoint"
          options={options}
          value={doc.anchor}
          onChange={(v) => v && onChoose(v)}
          searchPlaceholder="Find an endpoint"
          className="border-border"
          renderOption={(o) => {
            const [method = "", p = ""] = o.label.split(" ", 2)
            return (
              <span className="flex min-w-0 flex-col">
                <span className="flex min-w-0 items-baseline gap-1.5">
                  <span className={cn("rounded px-1 font-mono text-[0.625rem] font-semibold", METHOD_BADGE[method])}>{method}</span>
                  <span className="truncate font-mono text-xs">{p}</span>
                </span>
                {o.hint ? <span className="truncate text-xs text-muted-foreground">{o.hint}</span> : null}
              </span>
            )
          }}
        />
      </div>
      <label className="block space-y-1">
        <span className="text-xs text-foreground/80">Path</span>
        <input value={path} onChange={(e) => setPath(e.target.value)} spellCheck={false} className={cn(FIELD, "font-mono text-xs")} />
      </label>
      {doc.call.body !== undefined ? (
        <label className="block space-y-1">
          <span className="text-xs text-foreground/80">Body</span>
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            spellCheck={false}
            rows={7}
            className={cn(FIELD, "resize-y font-mono text-xs leading-relaxed")}
          />
        </label>
      ) : null}
      {changes ? (
        <p role="note" className="flex gap-2 rounded-md border border-amber-500/60 bg-amber-500/10 px-2.5 py-2 text-xs text-amber-900 dark:text-amber-200">
          <TriangleAlertIcon aria-hidden className="mt-px size-3.5 shrink-0" />
          <span>
            This is a {doc.method} request. It may commit changes to your {name} instance.
          </span>
        </p>
      ) : null}
      <button
        type="button"
        data-send
        onClick={() => void send()}
        disabled={sending}
        className="flex w-full items-center justify-center gap-2 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
      >
        {sending ? <LoaderCircleIcon aria-hidden className="size-4 animate-spin" /> : <SendIcon aria-hidden className="size-4" />}
        Send
      </button>
      {error ? <p role="alert" className="text-xs text-destructive">{error}</p> : null}
      {answer ? (
        <div aria-label="Response" role="region" className="space-y-1.5">
          <p className="flex items-baseline gap-2 text-xs">
            <span
              className={cn(
                "rounded px-1.5 py-px font-mono font-semibold",
                answer.status < 400 ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : "bg-rose-500/15 text-rose-700 dark:text-rose-300",
              )}
            >
              {answer.status}
            </span>
            <span className="text-foreground/80">{answer.statusText}</span>
            <span className="ml-auto text-muted-foreground">{answer.ms} ms</span>
          </p>
          <pre className="max-h-80 overflow-auto rounded-md border border-border bg-foreground/[0.04] p-2.5 font-mono text-xs leading-relaxed break-all whitespace-pre-wrap">
            <code>{answer.body || "(no body)"}</code>
          </pre>
        </div>
      ) : null}
        </>
      ) : null}
    </section>
  )
}

function pretty(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    return text
  }
}

function firstLine(md: string): string {
  return (md.split("\n")[0] ?? "").replace(/[*_`]/g, "").slice(0, 90)
}
