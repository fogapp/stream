// The layout of a manual's ```model picture (manual-model.tsx draws it):
// its relations read from the block, and each box's row, top to bottom by
// the longest way to it. No React.
export interface ModelEdge {
  from: string
  to: string
  label: string
}

/** The relations of a model block: "A -> B: label", "A -> B"; other lines are skipped. */
export function parseModel(text: string): { nodes: string[]; edges: ModelEdge[] } {
  const nodes: string[] = []
  const edges: ModelEdge[] = []
  const add = (n: string) => {
    if (!nodes.includes(n)) nodes.push(n)
  }
  for (const line of text.split("\n")) {
    const m = /^\s*(.+?)\s*->\s*(.+?)\s*(?::\s*(.*))?$/.exec(line)
    if (!m || line.trim().startsWith("#")) {
      const lone = line.trim()
      if (lone && !lone.startsWith("#") && !lone.includes("->")) add(lone)
      continue
    }
    add(m[1]!)
    add(m[2]!)
    edges.push({ from: m[1]!, to: m[2]!, label: (m[3] ?? "").trim() })
  }
  return { nodes, edges }
}

export interface Placed {
  name: string
  layer: number
  x: number
  y: number
}

export const W = 136
export const H = 38
const GAP_X = 28
const GAP_Y = 64

/** Each node's layer: the longest way to it from a node nothing points at (cycles broken where first met). */
export function layout(nodes: string[], edges: ModelEdge[]): { placed: Map<string, Placed>; width: number; height: number } {
  const out = new Map<string, string[]>()
  for (const n of nodes) out.set(n, [])
  // Drop the edges that close a cycle, in a walk from the nodes in order.
  const forward: ModelEdge[] = []
  const state = new Map<string, 1 | 2>()
  const outEdges = (n: string) => edges.filter((e) => e.from === n)
  const visit = (n: string) => {
    state.set(n, 1)
    for (const e of outEdges(n)) {
      const s = state.get(e.to)
      if (s === 1) continue
      forward.push(e)
      if (!s) visit(e.to)
    }
    state.set(n, 2)
  }
  const roots = nodes.filter((n) => !edges.some((e) => e.to === n && e.from !== n))
  for (const n of [...roots, ...nodes]) if (!state.has(n)) visit(n)
  for (const e of forward) if (e.from !== e.to) out.get(e.from)!.push(e.to)

  const layer = new Map<string, number>()
  const indeg = new Map(nodes.map((n) => [n, 0]))
  for (const [, tos] of out) for (const t of tos) indeg.set(t, indeg.get(t)! + 1)
  const queue = nodes.filter((n) => indeg.get(n) === 0)
  for (const n of queue) layer.set(n, 0)
  while (queue.length) {
    const n = queue.shift()!
    for (const t of out.get(n)!) {
      layer.set(t, Math.max(layer.get(t) ?? 0, layer.get(n)! + 1))
      indeg.set(t, indeg.get(t)! - 1)
      if (indeg.get(t) === 0) queue.push(t)
    }
  }

  const rows: string[][] = []
  for (const n of nodes) (rows[layer.get(n) ?? 0] ??= []).push(n)
  // Each row under the middle of what points at it (one pass), then by first mention.
  const col = new Map<string, number>()
  rows[0]?.forEach((n, i) => col.set(n, i))
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r] ?? []
    const at = (n: string) => {
      const ps = forward.filter((e) => e.to === n && col.has(e.from)).map((e) => col.get(e.from)!)
      return ps.length ? ps.reduce((a, b) => a + b, 0) / ps.length : Infinity
    }
    row.sort((a, b) => at(a) - at(b) || nodes.indexOf(a) - nodes.indexOf(b))
    row.forEach((n, i) => col.set(n, i))
  }

  const widest = Math.max(1, ...rows.map((r) => r?.length ?? 0))
  const width = widest * W + (widest - 1) * GAP_X
  const placed = new Map<string, Placed>()
  rows.forEach((row, r) => {
    const rowW = row.length * W + (row.length - 1) * GAP_X
    const left = (width - rowW) / 2
    row.forEach((n, i) => placed.set(n, { name: n, layer: r, x: left + i * (W + GAP_X), y: r * (H + GAP_Y) }))
  })
  return { placed, width, height: rows.length * H + (rows.length - 1) * GAP_Y }
}
