// A manual's picture of how its things relate: a fenced ```model block, one
// relation a line ("Proposal -> Filing: becomes"), drawn as boxes and arrows,
// top to bottom. Where it isn't drawn (fog's docs, a plain reader) the block
// still reads as what it says. A box whose name is a page's title links to it.
import { useMemo } from "react"
import { H, layout, parseModel, W } from "@/fog-ui/fog/manual-model-layout"

// An app's own names for a card and the page, whichever it has (shadcn's
// card, Clerk's surface): an unknown colour would paint a box black.
const PAPER = "var(--color-background, Canvas)"
const BOX = "var(--color-card, var(--color-surface, var(--color-background, Canvas)))"

function ManualModel({
  text,
  pageFor,
  onPage,
}: {
  text: string
  /** The page a box's name is the title of, if any. */
  pageFor?: (name: string) => string | undefined
  onPage?: (path: string) => void
}) {
  const { nodes, edges } = useMemo(() => parseModel(text), [text])
  const { placed, width, height } = useMemo(() => layout(nodes, edges), [nodes, edges])
  if (!nodes.length) return null
  const pad = 8
  const vw = width + pad * 2
  const vh = height + pad * 2
  return (
    <figure data-fog="manual-model" className="not-prose my-2 overflow-x-auto rounded-lg border border-border bg-foreground/[0.02] p-3">
      <svg
        viewBox={`${-pad} ${-pad} ${vw} ${vh}`}
        width={vw}
        style={{ maxWidth: "100%", height: "auto" }}
        className="mx-auto block text-muted-foreground"
        role="img"
        aria-label={edges.map((e) => `${e.from} ${e.label || "to"} ${e.to}`).join("; ")}
      >
        <defs>
          <marker id="fog-model-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L8,4 L0,8 z" fill="currentColor" />
          </marker>
        </defs>
        {edges.map((e, i) => {
          const a = placed.get(e.from)
          const b = placed.get(e.to)
          if (!a || !b || a === b) return null
          let d: string
          let lx: number
          let ly: number
          if (a.layer === b.layer) {
            // Side by side: across, from the near edges.
            const right = b.x > a.x
            const x1 = right ? a.x + W : a.x
            const x2 = right ? b.x : b.x + W
            const y = a.y + H / 2
            d = `M${x1},${y} L${x2},${y}`
            lx = (x1 + x2) / 2
            ly = y - 8
          } else {
            const down = b.layer > a.layer
            const x1 = a.x + W / 2
            const y1 = down ? a.y + H : a.y
            const x2 = b.x + W / 2
            const y2 = down ? b.y : b.y + H
            const k = (y2 - y1) / 2
            d = `M${x1},${y1} C${x1},${y1 + k} ${x2},${y2 - k} ${x2},${y2}`
            lx = (x1 + x2) / 2
            ly = (y1 + y2) / 2
          }
          const lw = e.label.length * 6.1 + 10
          return (
            <g key={i}>
              <path d={d} fill="none" stroke="currentColor" strokeWidth={1.25} markerEnd="url(#fog-model-arrow)" />
              {e.label ? (
                <>
                  <rect x={lx - lw / 2} y={ly - 9} width={lw} height={18} rx={4} style={{ fill: PAPER }} />
                  <text x={lx} y={ly + 4} textAnchor="middle" fontSize={11} className="fill-muted-foreground">
                    {e.label}
                  </text>
                </>
              ) : null}
            </g>
          )
        })}
        {[...placed.values()].map((n) => {
          const to = pageFor?.(n.name)
          const box = (
            <>
              <rect
                x={n.x}
                y={n.y}
                width={W}
                height={H}
                rx={8}
                style={{ fill: BOX }}
                className={to ? "stroke-primary/60" : "stroke-border"}
                strokeWidth={1.25}
              />
              <text x={n.x + W / 2} y={n.y + H / 2 + 4.5} textAnchor="middle" fontSize={13} fontWeight={500} className="fill-foreground">
                {n.name}
              </text>
            </>
          )
          return to ? (
            <a
              key={n.name}
              href={`#${to}`}
              className="cursor-pointer [&:hover_rect]:stroke-primary [&:hover_rect]:stroke-2"
              onClick={(e) => {
                e.preventDefault()
                onPage?.(to)
              }}
            >
              <title>{`${n.name}: what it is`}</title>
              {box}
            </a>
          ) : (
            <g key={n.name}>{box}</g>
          )
        })}
      </svg>
    </figure>
  )
}

export { ManualModel }
