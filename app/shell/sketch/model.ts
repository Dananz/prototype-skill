// Sketch mode's data, with no DOM: the items of a sketch, the edits made to them, undo and redo,
// the draft kept in the browser, and the payload sent to the agent (app/server.mjs sketchOf).
//
// A sketch is made of the variant's own elements. Each item is one of:
// - move: an element of the design lifted off it (the original hidden, a picture of it drawn where
//   the user put it, at the size they gave it);
// - copy: another picture of an element, placed somewhere else (`of` is the item it was copied from);
// - hide: an element taken away (its space stays, as in a picture with a part cut out).
// Every box is in CSS px from the variant root's top left, as comment rects are (comments/dom.ts).

export type Box = { x: number; y: number; w: number; h: number }
/** The element an item is made from, as comment targets describe it (comments/dom.ts `describe`). */
export type El = { selector: string; src?: string; component?: string; tag: string; text: string; rect: Box; shoot?: string; within?: string }
export type Recolor = { from: string; to: string }
export type Item = {
  id: string
  kind: 'move' | 'copy' | 'hide'
  el: El
  /** Where it is drawn now (not for hide). */
  to?: Box
  /** The item a copy was made from. */
  of?: string
  /** Order among the pictures: higher is drawn over lower. */
  z: number
  /** A part taken out of a moved group and put back in it: it moves and scales with that group. */
  in?: string
  /** A saved group (Ctrl+G): items with the same `set` are selected, moved, copied and hidden together. */
  set?: string
  colors?: Recolor[]
}
export type Sketch = { items: Item[]; next: number }
export const empty = (): Sketch => ({ items: [], next: 1 })

const round = (b: Box): Box => ({ x: Math.round(b.x), y: Math.round(b.y), w: Math.max(1, Math.round(b.w)), h: Math.max(1, Math.round(b.h)) })
const top = (s: Sketch) => s.items.reduce((z, i) => Math.max(z, i.z), 0)
const newId = (s: Sketch) => `s${s.next}`

/** The item drawn from this element, if one is (a move or a hide; copies are their own). */
export const itemOf = (s: Sketch, selector: string) => s.items.find(i => i.kind !== 'copy' && i.el.selector === selector)

/**
 * Where a part of a moved group shows now: its own box, moved and scaled with the group's picture.
 * (Its `el.rect` stays where it is in the design.)
 */
export function inside(group: Item, r: Box): Box {
  const g = group.to ?? group.el.rect, o = group.el.rect
  const sx = g.w / (o.w || 1), sy = g.h / (o.h || 1)
  return { x: g.x + (r.x - o.x) * sx, y: g.y + (r.y - o.y) * sy, w: r.w * sx, h: r.h * sy }
}

/**
 * Lifts an element off the design (once): the item that moves it. A part taken out of a moved group
 * (`group`) starts where it shows in the group's picture; the group's picture leaves its spot empty.
 */
export function lift(s: Sketch, el: El, group?: Item | null): [Sketch, string] {
  const at = group?.to ? round(inside(group, el.rect)) : { ...el.rect }
  const had = itemOf(s, el.selector)
  if (had) return had.kind === 'hide' ? [{ ...s, items: s.items.map(i => i === had ? { ...i, kind: 'move' as const, to: at, z: top(s) + 1 } : i) }, had.id] : [s, had.id]
  const id = newId(s)
  return [{ items: [...s.items, { id, kind: 'move', el, to: at, z: top(s) + 1 }], next: s.next + 1 }, id]
}

/**
 * After an element is lifted: what was lifted from inside it before (`holds`) stays drawn over it,
 * and what still sits on it becomes its part (it moves with it). Without this the newer picture
 * covers them, and a picture of the element leaves their spots empty.
 */
export function adopt(s: Sketch, id: string, holds: (other: Item) => boolean): Sketch {
  const it = s.items.find(i => i.id === id)
  if (!it?.to) return s
  const kids = s.items.filter(i => i.id !== id && i.kind !== 'hide' && i.to && !i.in && holds(i))
  if (!kids.length) return s
  // The element goes just under the lowest of them; the rest keep their order.
  const low = Math.min(...kids.map(k => k.z))
  const shown = s.items.filter(i => i.kind !== 'hide' && i.id !== id).sort((a, b) => a.z - b.z)
  const at = shown.findIndex(i => i.z >= low)
  shown.splice(at < 0 ? shown.length : at, 0, it)
  const z = new Map(shown.map((i, n) => [i.id, n + 1]))
  let next: Sketch = { ...s, items: s.items.map(i => z.has(i.id) ? { ...i, z: z.get(i.id)! } : i) }
  const b = it.to
  for (const k of kids) {
    const c = { x: k.to!.x + k.to!.w / 2, y: k.to!.y + k.to!.h / 2 }
    if (c.x >= b.x && c.x <= b.x + b.w && c.y >= b.y && c.y <= b.y + b.h) next = attach(next, k.id, id)
  }
  return next
}

/** Puts an item at a box (moved, resized or both). Parts put back in it move and scale with it. */
export function place(s: Sketch, id: string, to: Box): Sketch {
  const was = s.items.find(i => i.id === id)?.to
  const sx = was ? to.w / (was.w || 1) : 1, sy = was ? to.h / (was.h || 1) : 1
  return {
    ...s, items: s.items.map(i => {
      if (i.id === id && i.kind !== 'hide') return { ...i, to: round(to) }
      if (was && i.in === id && i.to) return { ...i, to: round({ x: to.x + (i.to.x - was.x) * sx, y: to.y + (i.to.y - was.y) * sy, w: i.to.w * sx, h: i.to.h * sy }) }
      return i
    }),
  }
}

/**
 * The items of a selection of several that move on their own: a part put back in a group that is
 * also selected moves with the group already (`place`), so it is left out, as are unknown ids.
 */
export function roots(s: Sketch, ids: string[]): string[] {
  const set = new Set(ids)
  const under = (i: Item | undefined, seen = new Set<string>()): boolean => {
    if (!i?.in || seen.has(i.id)) return false
    seen.add(i.id)
    return set.has(i.in) || under(s.items.find(g => g.id === i.in), seen)
  }
  return [...new Set(ids)].filter(id => { const i = s.items.find(x => x.id === id); return !!i && !under(i) })
}

/** Moves several items by the same distance, as one edit. */
export function shift(s: Sketch, ids: string[], dx: number, dy: number): Sketch {
  return roots(s, ids).reduce((n, id) => {
    const to = n.items.find(i => i.id === id)?.to
    return to ? place(n, id, { ...to, x: to.x + dx, y: to.y + dy }) : n
  }, s)
}

/** Copies several items (each group with its parts), as one edit: the copies' ids. Copies of a saved group are a saved group of their own. */
export function duplicateAll(s: Sketch, ids: string[], offset = 16): [Sketch, string[]] {
  const made: string[] = [], sets = new Map<string, string>()
  for (const id of roots(s, ids)) {
    const was = s.items.find(i => i.id === id)?.set
    const [next, nid] = duplicate(s, id, offset)
    if (!nid) continue
    s = next; made.push(nid)
    if (!was) continue
    if (!sets.has(was)) { sets.set(was, `g${s.next}`); s = { ...s, next: s.next + 1 } }
    const set = sets.get(was)!
    s = { ...s, items: s.items.map(i => i.id === nid ? { ...i, set } : i) }
  }
  return [tidy(s), made]
}

/** Takes several items away (see `remove`), as one edit. */
export const removeAll = (s: Sketch, ids: string[]): Sketch => tidy(roots(s, ids).reduce(remove, s))

/** The items saved in a group with this one (itself first), or just itself. */
export function setOf(s: Sketch, id: string): string[] {
  const set = s.items.find(i => i.id === id)?.set
  return set ? [id, ...s.items.filter(i => i.id !== id && i.set === set && i.kind !== 'hide').map(i => i.id)] : [id]
}

/** A saved group of one is no group: it is dropped. */
export function tidy(s: Sketch): Sketch {
  const count = new Map<string, number>()
  for (const i of s.items) if (i.set && i.kind !== 'hide') count.set(i.set, (count.get(i.set) ?? 0) + 1)
  if (!s.items.some(i => i.set && (i.kind === 'hide' || (count.get(i.set) ?? 0) < 2))) return s
  return { ...s, items: s.items.map(i => i.set && (i.kind === 'hide' || (count.get(i.set) ?? 0) < 2) ? (({ set: _, ...rest }) => rest)(i) : i) }
}

/**
 * Saves several items as one group (Ctrl+G): from then on they are selected together. Items already
 * in a saved group leave it for this one; a part put back in a selected group moves with that group
 * already, so it is left out.
 */
export function group(s: Sketch, ids: string[]): Sketch {
  const list = roots(s, ids).filter(id => s.items.find(i => i.id === id)?.kind !== 'hide')
  if (list.length < 2) return s
  const set = `g${s.next}`
  return tidy({ items: s.items.map(i => list.includes(i.id) ? { ...i, set } : i), next: s.next + 1 })
}

/** Breaks up the saved groups these items are in (Ctrl+Shift+G). */
export function ungroup(s: Sketch, ids: string[]): Sketch {
  const sets = new Set(s.items.filter(i => ids.includes(i.id) && i.set).map(i => i.set))
  if (!sets.size) return s
  return { ...s, items: s.items.map(i => i.set && sets.has(i.set) ? (({ set: _, ...rest }) => rest)(i) : i) }
}

/** Puts a part back in a moved group (drawn over it), or takes it out again (`group` undefined). */
export function attach(s: Sketch, id: string, group?: string): Sketch {
  const g = group ? s.items.find(i => i.id === group && i.kind !== 'hide') : undefined
  return {
    ...s, items: s.items.map(i => {
      if (i.id !== id || i.kind === 'hide' || i.in === g?.id) return i
      const { in: _, ...rest } = i
      return g ? { ...rest, in: g.id, z: Math.max(i.z, g.z + 1) } : rest
    }),
  }
}

/** Another copy of an item, offset so both show. */
export function duplicate(s: Sketch, id: string, offset = 16): [Sketch, string | null] {
  const from = s.items.find(i => i.id === id)
  if (!from?.to) return [s, null]
  const copy = (it: Item, n: number, z: number, group?: string): Item => ({
    id: `s${n}`, kind: 'copy', el: it.el, to: { ...it.to!, x: it.to!.x + offset, y: it.to!.y + offset },
    of: it.kind === 'copy' ? it.of! : it.id, z, ...(group ? { in: group } : {}), ...(it.colors ? { colors: it.colors } : {}),
  })
  const nid = newId(s), z = top(s) + 1
  // The parts put back in a group come with its copy, in the same places on it.
  const parts = s.items.filter(i => i.in === id && i.kind !== 'hide' && i.to).sort((a, b) => a.z - b.z)
  const made = [copy(from, s.next, z), ...parts.map((p, n) => copy(p, s.next + 1 + n, z + 1 + n, nid))]
  return [{ items: [...s.items, ...made], next: s.next + made.length }, nid]
}

/**
 * Takes an item away: a copy is removed, a lifted element is hidden. A copy of it stays, as a copy of
 * the element (its `of` then names an item that is a hide, which still describes the element).
 */
export function remove(s: Sketch, id: string): Sketch {
  const it = s.items.find(i => i.id === id)
  if (!it) return s
  // The parts put back in a group go with it: a copy's parts are deleted, a group's are hidden and
  // keep `in`, so showing the group again shows them too.
  const parts = s.items.filter(i => i.in === id && i.kind !== 'hide')
  let next = parts.reduce((n, p) => remove(n, p.id), s)
  if (it.kind === 'copy') return { ...next, items: next.items.filter(i => i.id !== id) }
  next = { ...next, items: next.items.map(i => i.id === id ? { id: i.id, kind: 'hide' as const, el: i.el, z: i.z, ...(i.in ? { in: i.in } : {}) } : i) }
  return { ...next, items: next.items.map(i => parts.some(p => p.id === i.id) && i.kind === 'hide' ? { ...i, in: id } : i) }
}

/** Hides an element that was not lifted yet. */
export function hide(s: Sketch, el: El): [Sketch, string] {
  const had = itemOf(s, el.selector)
  if (had) return [remove(s, had.id), had.id]
  const id = newId(s)
  return [{ items: [...s.items, { id, kind: 'hide', el, z: 0 }], next: s.next + 1 }, id]
}

/** Shows a hidden element again, where it was. */
export function unhide(s: Sketch, id: string): Sketch {
  const it = s.items.find(i => i.id === id && i.kind === 'hide')
  if (!it) return s
  // A group's hidden parts come back with it.
  for (const p of s.items.filter(i => i.in === id && i.kind === 'hide')) s = unhide(s, p.id)
  // A copy still names it: it comes back lifted where it was, so the copy has its original.
  if (s.items.some(i => i.kind === 'copy' && i.of === id)) {
    return { ...s, items: s.items.map(i => i === it ? { ...i, kind: 'move' as const, to: { ...it.el.rect }, z: top(s) + 1 } : i) }
  }
  return { ...s, items: s.items.filter(i => i !== it) }
}

/** One step forward or back among the pictures. */
export function order(s: Sketch, id: string, dir: 1 | -1): Sketch {
  const shown = s.items.filter(i => i.kind !== 'hide').sort((a, b) => a.z - b.z)
  const at = shown.findIndex(i => i.id === id), to = at + dir
  if (at < 0 || to < 0 || to >= shown.length) return s
  ;[shown[at], shown[to]] = [shown[to], shown[at]]
  const z = new Map(shown.map((i, n) => [i.id, n + 1]))
  return { ...s, items: s.items.map(i => z.has(i.id) ? { ...i, z: z.get(i.id)! } : i) }
}

/** Changes one of an item's colors; changing it back to what it was drops the change. */
export function recolor(s: Sketch, id: string, from: string, to: string): Sketch {
  return {
    ...s, items: s.items.map(i => {
      if (i.id !== id || i.kind === 'hide') return i
      const rest = (i.colors ?? []).filter(c => c.from !== from)
      const colors = from === to ? rest : [...rest, { from, to }]
      const { colors: _, ...plain } = i
      return colors.length ? { ...plain, colors } : plain
    }),
  }
}

/** Whether a sketch changes anything: an item moved, resized, copied, hidden, recolored or saved in a group. */
export const changed = (s: Sketch) => s.items.some(i => i.kind !== 'move' || !!i.colors?.length || !!i.set || !same(i.to!, i.el.rect))
const same = (a: Box, b: Box) => Math.round(a.x) === Math.round(b.x) && Math.round(a.y) === Math.round(b.y) && Math.round(a.w) === Math.round(b.w) && Math.round(a.h) === Math.round(b.h)

/** Undo and redo over whole sketches (they are small). */
export type History = { past: Sketch[]; now: Sketch; future: Sketch[] }
export const history = (now: Sketch = empty()): History => ({ past: [], now, future: [] })
export const commit = (h: History, next: Sketch): History => next === h.now ? h : { past: [...h.past, h.now].slice(-200), now: next, future: [] }
export const undo = (h: History): History => h.past.length ? { past: h.past.slice(0, -1), now: h.past.at(-1)!, future: [h.now, ...h.future] } : h
export const redo = (h: History): History => h.future.length ? { past: [...h.past, h.now], now: h.future[0], future: h.future.slice(1) } : h

/** What is sent: the stage it was drawn on and the items that change something, in order. */
export function payload(s: Sketch, stage: { w: number; h: number }) {
  const items = s.items.filter(i => i.kind !== 'move' || !!i.colors?.length || !!i.set || !same(i.to!, i.el.rect) || s.items.some(c => c.of === i.id || c.in === i.id))
  return {
    stage: { w: Math.max(1, Math.round(stage.w)), h: Math.max(1, Math.round(stage.h)) },
    items: items.map(i => ({
      id: i.id, kind: i.kind, el: i.el,
      ...(i.to ? { to: round(i.to) } : {}),
      ...(i.of ? { of: i.of } : {}),
      ...(i.in && i.kind !== 'hide' && items.some(g => g.id === i.in) ? { in: i.in } : {}),
      z: i.z,
      ...(i.set && i.kind !== 'hide' ? { set: i.set } : {}),
      ...(i.colors?.length ? { colors: i.colors } : {}),
    })),
  }
}

/** The draft as kept in the browser, and read back (anything malformed is dropped). */
export const draftKey = (session: string, route: string) => `proto-sketch:${session}:${route}`
export function readDraft(raw: string | null): Sketch | null {
  try {
    const d = JSON.parse(raw ?? 'null')
    if (!d || !Array.isArray(d.items) || !Number.isInteger(d.next)) return null
    const box = (b: unknown): b is Box => !!b && typeof b === 'object' && ['x', 'y', 'w', 'h'].every(k => Number.isFinite((b as Record<string, number>)[k]))
    const items = (d.items as Item[]).filter(i => i && /^s\d{1,4}$/.test(i.id) && ['move', 'copy', 'hide'].includes(i.kind) && i.el && typeof i.el.selector === 'string' && box(i.el.rect) && (i.kind === 'hide' || box(i.to)))
      .map(i => i.set === undefined || /^g\d{1,4}$/.test(i.set) ? i : (({ set: _, ...rest }) => rest)(i))
    return items.length ? tidy({ items, next: d.next }) : null
  } catch { return null }
}

/**
 * Keeps the items whose element is still the one they were made from (`found` says what the
 * selector finds now, or null): an edit to the variant can put another element at the same place.
 * Copies go with the item they were copied from.
 */
export function restore(s: Sketch, found: (el: El) => { tag: string; text: string } | null): { sketch: Sketch; lost: number } {
  const ok = new Set(s.items.filter(i => { const f = found(i.el); return !!f && f.tag === i.el.tag && f.text === i.el.text }).map(i => i.id))
  const items = s.items.filter(i => ok.has(i.id) && (i.kind !== 'copy' || ok.has(i.of!)))
    .map(i => i.in && !ok.has(i.in) ? (({ in: _, ...rest }) => rest)(i) : i)
  return { sketch: tidy({ ...s, items }), lost: s.items.length - items.length }
}
