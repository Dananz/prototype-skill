// Smart guides while dragging in Sketch mode, with no DOM: where a box being moved or resized snaps
// so it lines up with the boxes around it (their edges and centers), or sits at an equal gap in a row
// or column, and the lines that show why. Boxes are in the variant's CSS px, as the model's are.

import type { Box } from './model'

/** A line two or more boxes line up on: `at` across the axis (x for a vertical line), from..to along it. */
export type Guide = { axis: 'x' | 'y'; at: number; from: number; to: number }
/** A gap shown as equal to another: from..to along the axis (x for a gap in a row), at the other coordinate. */
export type Gap = { axis: 'x' | 'y'; from: number; to: number; at: number }
export type Snap = { dx: number; dy: number; guides: Guide[]; gaps: Gap[] }

type Axis = 'x' | 'y'
const start = (b: Box, a: Axis) => a === 'x' ? b.x : b.y
const size = (b: Box, a: Axis) => a === 'x' ? b.w : b.h
const end = (b: Box, a: Axis) => start(b, a) + size(b, a)
const other = (a: Axis): Axis => a === 'x' ? 'y' : 'x'
const anchors = (b: Box, a: Axis) => [start(b, a), start(b, a) + size(b, a) / 2, end(b, a)]
const moved = (b: Box, a: Axis, d: number): Box => a === 'x' ? { ...b, x: b.x + d } : { ...b, y: b.y + d }
// Whether two boxes share a row (for gaps along x) or a column (along y).
const overlaps = (p: Box, q: Box, a: Axis) => start(p, other(a)) < end(q, other(a)) && end(p, other(a)) > start(q, other(a))
// Equal within a rounding error.
const same = (p: number, q: number) => Math.abs(p - q) < 0.5

// A gap segment; `mine` is the fixed box it shares with the moved box (it is then placed again once
// the box has snapped on the other axis too).
type Seg = Gap & { mine?: Box }
type Pick = { d: number; gap?: Seg[] }

/** The equal-gap positions along one axis: between two neighbors, or repeating a neighbor's own gap. */
function gapPicks(box: Box, others: Box[], a: Axis): { d: number; gaps: Seg[] }[] {
  const row = others.filter(o => overlaps(o, box, a))
  const mid = start(box, a) + size(box, a) / 2
  const before = row.filter(o => end(o, a) <= mid).sort((p, q) => end(q, a) - end(p, a))[0]
  const after = row.filter(o => start(o, a) >= mid).sort((p, q) => start(p, a) - start(q, a))[0]
  const at = (p: Box, q: Box) => (Math.max(start(p, other(a)), start(q, other(a))) + Math.min(end(p, other(a)), end(q, other(a)))) / 2
  const out: { d: number; gaps: Seg[] }[] = []
  if (before && after) {
    const room = start(after, a) - end(before, a) - size(box, a)
    if (room >= 0) {
      const s = end(before, a) + room / 2, b = moved(box, a, s - start(box, a))
      out.push({ d: s - start(box, a), gaps: [
        { axis: a, from: end(before, a), to: s, at: at(before, b), mine: before },
        { axis: a, from: s + size(box, a), to: start(after, a), at: at(b, after), mine: after },
      ] })
    }
  }
  // The gap the neighbor has to its own neighbor on the far side, repeated on this side.
  if (before) {
    const far = others.filter(o => o !== before && overlaps(o, before, a) && end(o, a) <= start(before, a)).sort((p, q) => end(q, a) - end(p, a))[0]
    if (far) {
      const g = start(before, a) - end(far, a), s = end(before, a) + g, b = moved(box, a, s - start(box, a))
      out.push({ d: s - start(box, a), gaps: [
        { axis: a, from: end(far, a), to: start(before, a), at: at(far, before) },
        { axis: a, from: end(before, a), to: s, at: at(before, b), mine: before },
      ] })
    }
  }
  if (after) {
    const far = others.filter(o => o !== after && overlaps(o, after, a) && start(o, a) >= end(after, a)).sort((p, q) => start(p, a) - start(q, a))[0]
    if (far) {
      const g = start(far, a) - end(after, a), e = start(after, a) - g, b = moved(box, a, e - end(box, a))
      out.push({ d: e - end(box, a), gaps: [
        { axis: a, from: e, to: start(after, a), at: at(b, after), mine: after },
        { axis: a, from: end(after, a), to: start(far, a), at: at(after, far) },
      ] })
    }
  }
  return out
}

/** The smallest move along one axis, within `tol`, that lines the box up: edges and centers first, then gaps. */
function pick(box: Box, others: Box[], a: Axis, tol: number, only?: number[]): Pick | null {
  let best: Pick | null = null
  const mine = only ?? anchors(box, a)
  for (const o of others) for (const t of anchors(o, a)) for (const m of mine) {
    const d = t - m
    if (Math.abs(d) <= tol && (!best || Math.abs(d) < Math.abs(best.d))) best = { d }
  }
  if (only) return best
  for (const g of gapPicks(box, others, a)) {
    // An edge or a center wins a tie: it is the stronger intent.
    if (Math.abs(g.d) <= tol && (!best || Math.abs(g.d) < Math.abs(best.d) - 0.5)) best = { d: g.d, gap: g.gaps }
  }
  return best
}

/** The lines the box now shares with others along one axis, each as long as the boxes on it. */
function linesOf(box: Box, others: Box[], a: Axis, only?: number[]): Guide[] {
  const lines: Guide[] = []
  for (const m of only ?? anchors(box, a)) {
    const on = others.filter(o => anchors(o, a).some(t => same(t, m)))
    if (!on.length) continue
    const from = Math.min(start(box, other(a)), ...on.map(o => start(o, other(a))))
    const to = Math.max(end(box, other(a)), ...on.map(o => end(o, other(a))))
    if (!lines.some(l => same(l.at, m))) lines.push({ axis: a, at: m, from, to })
  }
  return lines
}

/**
 * Where a box being moved snaps: by at most `tol` on each axis, so an edge or its center lines up
 * with another box's, or so it sits at an equal gap in its row or column.
 */
export function snapMove(box: Box, others: Box[], tol: number): Snap {
  const px = pick(box, others, 'x', tol), py = pick(box, others, 'y', tol)
  const dx = px?.d ?? 0, dy = py?.d ?? 0
  const b = { ...box, x: box.x + dx, y: box.y + dy }
  return {
    dx, dy,
    guides: [...(px && !px.gap ? linesOf(b, others, 'x') : []), ...(py && !py.gap ? linesOf(b, others, 'y') : [])],
    // A segment touching the box sits in the middle of what it shares with its neighbor, where the box
    // is now; one between two others stays.
    gaps: [...px?.gap ?? [], ...py?.gap ?? []].map(({ mine, ...g }) => !mine ? g : { ...g, at: (Math.max(start(b, other(g.axis)), start(mine, other(g.axis))) + Math.min(end(b, other(g.axis)), end(mine, other(g.axis)))) / 2 }),
  }
}

/**
 * Where a box being resized snaps: only the sides being dragged move (`x`/`y`: its start or end
 * side on that axis), by at most `tol`, to another box's edge or center.
 */
export function snapEdges(box: Box, sides: { x?: 'start' | 'end'; y?: 'start' | 'end' }, others: Box[], tol: number): { box: Box; guides: Guide[] } {
  let b = { ...box }
  const guides: Guide[] = []
  for (const a of ['x', 'y'] as const) {
    const side = sides[a]
    if (!side) continue
    const edge = side === 'start' ? start(b, a) : end(b, a)
    const p = pick(b, others, a, tol, [edge])
    if (!p) continue
    const s = size(b, a)
    if ((side === 'start' ? s - p.d : s + p.d) < 4) continue
    // The far side stays: the dragged one moves, the size changes with it.
    if (side === 'start') b = a === 'x' ? { ...b, x: b.x + p.d, w: s - p.d } : { ...b, y: b.y + p.d, h: s - p.d }
    else b = a === 'x' ? { ...b, w: s + p.d } : { ...b, h: s + p.d }
    guides.push(...linesOf(b, others, a, [edge + p.d]))
  }
  return { box: b, guides }
}
