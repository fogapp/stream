// A page of the manual's API section that the spec wrote (manual-api.ts),
// drawn: what the page says first, then each endpoint, folding, with what
// it takes, what it gives (an example, then its fields, folded) and what it
// says when it fails. The page's markdown is still what search reads.
import { useEffect, useRef, useState, type ReactNode } from "react"
import { CheckIcon, ChevronDownIcon, ChevronsDownUpIcon, ChevronsUpDownIcon, CopyIcon, PlayIcon } from "lucide-react"
import { cn } from "cn"
import { ManualBody } from "@/fog-ui/fog/manual-body"
import { curlOf, METHOD_BADGE, type EndpointDoc } from "@/fog-ui/fog/manual-api"
import type { ManualPage } from "@/fog-ui/fog/manual"

type BodyProps = Omit<Parameters<typeof ManualBody>[0], "page" | "size">

export function ManualApiPage({
  page,
  docs,
  base,
  header,
  anchor,
  onTry,
  ...body
}: {
  page: ManualPage
  docs: EndpointDoc[]
  /** The app's address, for the example requests; the page's own by default. */
  base?: string
  /** The page's title, pinned above the endpoints. */
  header?: ReactNode
  /** The heading asked for: its endpoint opens. */
  anchor?: string
  /** "Try it": the endpoint, to fill the request form beside the page with. */
  onTry?: (anchor: string) => void
} & BodyProps) {
  // Every endpoint open to start; one asked for by its anchor opens again.
  const [shut, setShut] = useState<Set<string>>(() => new Set())
  const [was, setWas] = useState(anchor)
  if (anchor !== was) {
    setWas(anchor)
    if (anchor && shut.has(anchor)) setShut((s) => new Set([...s].filter((a) => a !== anchor)))
  }
  const allShut = docs.length > 0 && docs.every((d) => shut.has(d.anchor))
  // The pinned header's height: a heading scrolled to lands below it.
  const pinned = useRef<HTMLDivElement>(null)
  const [pinH, setPinH] = useState(0)
  useEffect(() => {
    const el = pinned.current
    if (!el || typeof ResizeObserver === "undefined") return
    const ro = new ResizeObserver(() => setPinH(el.getBoundingClientRect().height))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  // The app's own address: the page is served by it.
  const origin = base ?? (typeof window === "undefined" ? "https://app.example" : window.location.origin)
  const intro = page.body.split(/^## /m)[0]!.trim()
  const md = (text: string) => <ManualBody page={{ ...page, body: text + "\n" }} size="page" {...body} />
  return (
    // A table's middle cells (a type, where a parameter goes) keep to one
    // line: "string or null" never breaks. A name has room, and only a long
    // one breaks (anywhere: a dotted path has no spaces); what
    // a thing is takes the rest, never too narrow to read.
    <div className="space-y-6 [&_td:first-child]:min-w-[12rem] [&_td:first-child]:[overflow-wrap:anywhere] [&_td:last-child]:min-w-[14rem] [&_td:not(:first-child):not(:last-child)]:whitespace-nowrap">
      <div
        ref={pinned}
        data-fog="api-header"
        className="sticky top-[var(--fog-page-bar-h,0px)] z-10 -mx-1 flex items-end justify-between gap-4 border-b border-border bg-background px-1 pt-2 pb-3"
      >
        <div className="min-w-0">{header}</div>
        {docs.length > 1 ? (
          <button
            type="button"
            onClick={() => setShut(allShut ? new Set() : new Set(docs.map((d) => d.anchor)))}
            className="flex shrink-0 items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-sm text-foreground/80 hover:bg-foreground/[0.04] hover:text-foreground"
          >
            {allShut ? <ChevronsUpDownIcon aria-hidden className="size-4" /> : <ChevronsDownUpIcon aria-hidden className="size-4" />}
            {allShut ? "Expand all" : "Collapse all"}
          </button>
        ) : null}
      </div>
      {intro ? md(intro) : null}
      {docs.map((d) => (
        <details
          key={d.anchor}
          open={!shut.has(d.anchor)}
          onToggle={(e) => {
            const open = e.currentTarget.open
            setShut((s) => (open === !s.has(d.anchor) ? s : open ? new Set([...s].filter((a) => a !== d.anchor)) : new Set(s).add(d.anchor)))
          }}
          className="group/ep rounded-lg border border-border"
        >
          <summary className="flex cursor-pointer list-none items-center gap-3 rounded-lg px-4 py-3 hover:bg-foreground/[0.03] [&::-webkit-details-marker]:hidden">
            <h2
              id={d.anchor}
              style={{ scrollMarginTop: `calc(var(--fog-page-bar-h, 0px) + ${Math.round(pinH) + 16}px)` }}
              className="flex min-w-0 flex-1 flex-wrap items-baseline gap-2"
            >
              <span className={cn("rounded px-1.5 py-0.5 font-mono text-[0.6875rem] font-semibold tracking-wide", METHOD_BADGE[d.method])}>{d.method}</span>
              <code className="font-mono text-[0.9375rem] font-medium break-all text-foreground">{d.path}</code>
            </h2>
            <ChevronDownIcon aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-open/ep:rotate-180" />
          </summary>
          <div className="space-y-6 border-t border-border px-4 py-5">
            {d.intro ? md(d.intro) : null}
            {d.params ? <Part title="Parameters">{md(d.params)}</Part> : null}
            {d.request !== undefined ? <Part title="Request body">{d.request ? md(d.request) : null}</Part> : null}
            <Fold
              title="Example request"
              open
              action={
                onTry ? (
                  // Only where the form is: beside the page, on a wide screen.
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      onTry(d.anchor)
                    }}
                    className="hidden items-center gap-1.5 rounded-md border border-border px-2 py-1 text-xs font-medium text-foreground/80 hover:bg-foreground/[0.04] hover:text-foreground xl:inline-flex"
                  >
                    <PlayIcon aria-hidden className="size-3" />
                    Try it
                  </button>
                ) : null
              }
            >
              <Example text={curlOf(d, origin)} wrap copy />
            </Fold>
            {d.success ? (
              <Fold title="Successful response" open>
                <Status status={d.success.status} words={d.success.description} />
                {d.success.example ? <Example text={d.success.example} /> : null}
                {d.success.fields ? (
                  <Fold title="Fields" small>
                    {md(d.success.fields)}
                  </Fold>
                ) : null}
              </Fold>
            ) : null}
            {d.failure ? (
              <Fold title="Failed response">
                <ul className="space-y-1">
                  {d.failure.responses.map((r) => (
                    <li key={r.status}>
                      <Status status={r.status} words={r.description} />
                    </li>
                  ))}
                </ul>
                {d.failure.example ? <Example text={d.failure.example} /> : null}
              </Fold>
            ) : null}
          </div>
        </details>
      ))}
    </div>
  )
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      {children}
    </section>
  )
}

function Fold({
  title,
  open = false,
  small,
  action,
  children,
}: {
  title: string
  open?: boolean
  small?: boolean
  /** A button at the end of its title's row. */
  action?: ReactNode
  children: ReactNode
}) {
  // Its own state, not a group's: a fold sits inside another, and an open
  // one around it mustn't turn its chevron.
  const [isOpen, setOpen] = useState(open)
  return (
    <details open={isOpen} onToggle={(e) => setOpen(e.currentTarget.open)} className={cn(small && "border-y border-border")}>
      <summary
        className={cn(
          "flex cursor-pointer list-none items-center gap-1.5 [&::-webkit-details-marker]:hidden",
          small ? "py-2 text-sm text-foreground/80 hover:text-foreground" : "text-sm font-semibold text-foreground",
        )}
      >
        <ChevronDownIcon aria-hidden className={cn("size-3.5 text-muted-foreground transition-transform", !isOpen && "-rotate-90")} />
        {title}
        {action ? <span className="ml-auto font-normal">{action}</span> : null}
      </summary>
      <div className={cn("space-y-3", small ? "border-t border-border py-3" : "mt-3")}>{children}</div>
    </details>
  )
}

function Status({ status, words }: { status: string; words: string }) {
  const ok = /^2/.test(status)
  return (
    <p className="flex items-baseline gap-2 text-sm">
      <span
        className={cn(
          "rounded px-1.5 py-px font-mono text-xs font-semibold",
          ok ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : "bg-rose-500/15 text-rose-700 dark:text-rose-300",
        )}
      >
        {status}
      </span>
      <span className="text-foreground/90">{words || (ok ? "OK" : "")}</span>
    </p>
  )
}

function Example({ text, label, wrap, copy }: { text: string; label?: string; wrap?: boolean; copy?: boolean }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(t)
  }, [copied])
  return (
    <figure>
      {label ? <figcaption className="pb-1 text-xs text-muted-foreground">{label}</figcaption> : null}
      <div className="relative">
        <pre
          className={cn(
            "max-h-96 overflow-auto rounded-md border border-border bg-foreground/[0.04] p-3 font-mono text-[0.8125rem] leading-relaxed",
            wrap && "break-all whitespace-pre-wrap",
            copy && "pr-11",
          )}
        >
          <code>{text}</code>
        </pre>
        {copy ? (
          <button
            type="button"
            aria-label={copied ? "Copied" : "Copy to clipboard"}
            title={copied ? "Copied" : "Copy to clipboard"}
            onClick={() => {
              void navigator.clipboard?.writeText(text).then(() => setCopied(true), () => undefined)
            }}
            className="absolute top-2 right-2 rounded-md border border-border bg-background p-1.5 text-muted-foreground hover:text-foreground"
          >
            {copied ? <CheckIcon aria-hidden className="size-3.5" /> : <CopyIcon aria-hidden className="size-3.5" />}
          </button>
        ) : null}
      </div>
    </figure>
  )
}
