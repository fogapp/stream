// A page of an app's manual, its markdown drawn: the help sheet's and the
// help page's, so a page reads the same in both. Headings carry the
// contract's anchors; a link leads where the contract says (another page,
// one of the app's screens, the web, or fog's docs when there is a fog).
import { Children, isValidElement, type ReactNode } from "react"
import ReactMarkdown, { defaultUrlTransform, type Components } from "react-markdown"
import remarkGfm from "remark-gfm"
import { cn } from "cn"
import { anchorOf, resolveManualLink, type ManualPage } from "@/fog-ui/fog/manual"
import { METHOD_BADGE as METHOD } from "@/fog-ui/fog/manual-api"
import { ManualModel } from "@/fog-ui/fog/manual-model"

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
    const text = textOf(children)
    // An endpoint of the API's pages: its method as a badge, its path as code.
    const ep = /^(GET|POST|PUT|PATCH|DELETE)\s+(\/\S*)$/.exec(text)
    return (
      <Tag id={anchorOf(text)} className={cn(cls, ep && "flex flex-wrap items-baseline gap-2")}>
        {ep ? (
          <>
            <span className={cn("rounded px-1.5 py-0.5 font-mono text-[0.6875rem] font-semibold tracking-wide", METHOD[ep[1]!])}>
              {ep[1]}
            </span>
            <code className="font-mono text-[0.875em] font-medium break-all">{ep[2]}</code>
          </>
        ) : (
          children
        )}
      </Tag>
    )
  }
}

const LINK = "text-primary underline underline-offset-2 hover:decoration-2"

const SIZES = {
  sheet: {
    H2: heading("h2", "pt-4 text-base font-semibold"),
    H3: heading("h3", "pt-2 font-semibold"),
    root: "space-y-3 text-sm leading-relaxed",
    code: "text-xs",
  },
  page: {
    H2: heading("h2", "mt-10 border-t border-border pt-6 text-lg font-semibold first:mt-0 first:border-0 first:pt-0"),
    H3: heading("h3", "mt-6 text-base font-semibold"),
    root: "space-y-4 text-[0.9375rem] leading-7",
    code: "text-[0.8125rem]",
  },
}

/** react-markdown's safe addresses, and fog-docs: links, which it would blank. */
// A key and a value: the size of the words around them, set apart without
// taking the line's height. A key is a keycap; a value is a soft tag.
const KEY =
  "inline-block min-w-[1.5em] rounded-[0.3em] border border-border border-b-[2px] bg-background px-[0.35em] py-0 text-center font-sans text-[0.875em] leading-[1.35] font-medium text-foreground align-[0.05em]"
const VALUE =
  "rounded-[0.35em] bg-foreground/[0.07] px-[0.4em] py-[0.05em] text-[0.9375em] font-medium whitespace-nowrap text-foreground [box-decoration-break:clone]"

function keepFogDocs(url: string): string {
  return url.startsWith("fog-docs:") || url === "key:" || url === "value:" ? url : defaultUrlTransform(url)
}

function PlainPre({ code, children }: { code: string; children?: ReactNode }) {
  return (
    <pre className={cn("overflow-x-auto rounded-md border border-border bg-foreground/[0.04] p-3 [&_code]:border-0 [&_code]:bg-transparent [&_code]:p-0", code)}>
      {children}
    </pre>
  )
}

function ManualBody({
  page,
  size = "sheet",
  onPage,
  onScreen,
  fogDocsHref,
  pageFor,
}: {
  page: ManualPage
  size?: "sheet" | "page"
  /** Open another page of the manual, at a heading. */
  onPage: (path: string, anchor?: string) => void
  /** Open one of the app's screens. */
  onScreen: (to: string) => void
  /**
   * Where a fog-docs: link leads, when there is a fog to read it on;
   * without one the link is its words alone.
   */
  fogDocsHref?: (href: string) => string | undefined
  /** The page a name in a ```model picture is the title of, for its box to link to. */
  pageFor?: (name: string) => string | undefined
}) {
  const s = SIZES[size]
  const components: Components = {
    a: ({ children, href = "" }) => {
      const link = resolveManualLink(page.path, href)
      switch (link.kind) {
        case "chip":
          return link.chip === "key" ? (
            <kbd className={KEY}>{children}</kbd>
          ) : (
            <span className={VALUE}>{children}</span>
          )
        case "page":
          return (
            <a
              href={`#${link.anchor ?? ""}`}
              className={LINK}
              onClick={(e) => {
                e.preventDefault()
                onPage(link.path, link.anchor)
              }}
            >
              {children}
            </a>
          )
        case "screen":
          return (
            <a
              href={link.to}
              className={LINK}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
                e.preventDefault()
                onScreen(link.to)
              }}
            >
              {children}
            </a>
          )
        case "web":
          return (
            <a href={link.href} target="_blank" rel="noreferrer" className={LINK}>
              {children}
            </a>
          )
        default: {
          const to = fogDocsHref?.(href)
          return to ? (
            <a href={to} target="_blank" rel="noreferrer" className={LINK}>
              {children}
            </a>
          ) : (
            <>{children}</>
          )
        }
      }
    },
    h1: s.H2,
    h2: s.H2,
    h3: s.H3,
    ul: ({ children }) => <ul className="list-disc space-y-1.5 pl-5 marker:text-muted-foreground">{children}</ul>,
    ol: ({ children }) => <ol className="list-decimal space-y-1.5 pl-5 marker:text-muted-foreground">{children}</ol>,
    blockquote: ({ children }) => (
      <blockquote className="border-l-2 border-border pl-4 text-muted-foreground">{children}</blockquote>
    ),
    code: ({ children }) => <code className={cn("rounded border border-border bg-foreground/[0.06] px-1 py-px font-mono", s.code)}>{children}</code>,
    pre: ({ children }) => {
      const inner = Children.toArray(children)[0]
      if (isValidElement<{ className?: string; children?: ReactNode }>(inner) && /\blanguage-model\b/.test(inner.props.className ?? "")) {
        return <ManualModel text={textOf(inner.props.children)} pageFor={pageFor} onPage={(p) => onPage(p)} />
      }
      return <PlainPre code={s.code}>{children}</PlainPre>
    },
    table: ({ children }) => (
      <div className="overflow-x-auto">
        <table className={cn("w-full text-left", size === "page" ? "text-sm" : "text-xs")}>{children}</table>
      </div>
    ),
    th: ({ children }) => <th className="border-b border-border py-1.5 pr-4 font-medium text-muted-foreground">{children}</th>,
    td: ({ children }) => <td className="border-b border-border py-1.5 pr-4 align-top">{children}</td>,
    img: ({ alt }) => <span className="text-muted-foreground">[{alt || "picture"}]</span>,
  }
  return (
    <div className={cn("text-foreground", s.root)} data-fog="manual-body">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components} urlTransform={keepFogDocs}>
        {page.body}
      </ReactMarkdown>
    </div>
  )
}

export { ManualBody }
