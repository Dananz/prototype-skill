// Sketch mode's data, with no DOM: the items of a sketch, the edits made to them, undo and redo,
// the draft kept in the browser, and the payload sent to the agent (app/server.mjs sketchOf).
//
// A sketch is made of the variant's own elements. Each item is one of:
// - move: an element of the design lifted off it (the original hidden, a picture of it drawn where
//   the user put it, at the size they gave it);
// - copy: another picture of an element, placed somewhere else (`of` is the item it was copied from);
// - hide: an element taken away (its space stays, as in a picture with a part cut out).
// Every box is in CSS px from the variant root's top left, as comment rects are (comments/dom.ts).

export type Size = { w: number; h: number }
export type Box = Size & { x: number; y: number }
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
  /** A copy's parts taken out of it (see `cut`): the copy draws their spots empty. */
  holes?: El[]
  /** A saved group (Ctrl+G): items with the same `set` are selected, moved, copied and hidden together. */
  set?: string
  colors?: Recolor[]
}
/** Native layout edits are separate from detached pictures. CSS order never changes DOM paths. */
export type FlexEdit = { el: El; order?: number; width?: number; height?: number }
export type Sketch = { items: Item[]; next: number; flex?: FlexEdit[] }
export const countParts = (s: Sketch) => s.items.length + (s.flex?.length ?? 0)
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
  if (had?.kind === 'hide') {
    const { in: _, ...item } = had
    return [{ ...s, items: s.items.map(i => i === had ? { ...item, el, kind: 'move', to: at, z: top(s) + 1 } : i) }, had.id]
  }
  if (had) return [s, had.id]
  const id = newId(s)
  return [{ ...s, items: [...s.items, { id, kind: 'move', el, to: at, z: top(s) + 1 }], next: s.next + 1 }, id]
}

/**
 * Takes a part out of a copy: another copy, of the part, where the copy shows it, in the copy (it
 * moves with it). The copy keeps its spot empty, even once the part is dragged away or deleted. Its
 * source is the copy's, so it is kept and sent as long as the copy is. What the copy had taken out
 * of the part before goes with it: its spots stay empty in the part too, and a part of it that was
 * kept moves with it now. `holds` says whether an element is inside the part (the page knows; by
 * default, whether its box is).
 */
export function cut(s: Sketch, el: El, copy: Item, holds: (o: El) => boolean = o => within(o.rect, el.rect)): [Sketch, string] | null {
  if (copy.kind !== 'copy' || !copy.to || !copy.of) return null
  const id = newId(s)
  const holes = copy.holes?.filter(h => h.selector !== el.selector && holds(h))
  const item: Item = { id, kind: 'copy', el, to: round(inside(copy, el.rect)), of: copy.of, z: top(s) + 1, in: copy.id, ...(copy.colors ? { colors: copy.colors } : {}), ...(holes?.length ? { holes } : {}) }
  const has = copy.holes?.some(h => h.selector === el.selector)
  const items = has ? s.items : s.items.map(i => i.id === copy.id ? { ...i, holes: [...i.holes ?? [], el] } : i)
  return [adopt({ ...s, items: [...items, item], next: s.next + 1 }, id, o => holds(o.el), copy.id), id]
}

/** Takes a part of a copy away: the copy leaves its spot empty, and the design keeps it. */
export function cutAway(s: Sketch, el: El, copy: Item, holds?: (o: El) => boolean): Sketch | null {
  const made = cut(s, el, copy, holds)
  return made && remove(...made)
}

const within = (a: Box, b: Box) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h

/**
 * After an element is lifted: what was lifted from inside it before (`holds`) stays drawn over it,
 * and what still sits on it becomes its part (it moves with it). Without this the newer picture
 * covers them, and a picture of the element leaves their spots empty. Parts put back in `among`
 * (the copy a part was cut from) are the only ones that count then.
 */
export function adopt(s: Sketch, id: string, holds: (other: Item) => boolean, among?: string): Sketch {
  const it = s.items.find(i => i.id === id)
  if (!it?.to) return s
  const kids = s.items.filter(i => i.id !== id && i.kind !== 'hide' && i.to && (among ? i.in === among : !i.in) && holds(i))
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
  if (!was) return s
  to = round(to)
  const sx = to.w / was.w, sy = to.h / was.h
  const members = new Set(subtree(s, id).map(i => i.id))
  return { ...s, items: s.items.map(i => {
    const b = i.to
    if (!b || !members.has(i.id)) return i
    if (i.id === id) return { ...i, to }
    return { ...i, to: round({ x: to.x + (b.x - was.x) * sx, y: to.y + (b.y - was.y) * sy, w: b.w * sx, h: b.h * sy }) }
  }) }
}

/** The group and every descendant, regardless of drawing order. */
function subtree(s: Sketch, id: string): Item[] {
  const children = new Map<string, Item[]>()
  for (const i of s.items) if (i.in) {
    const parts = children.get(i.in) ?? []
    parts.push(i)
    children.set(i.in, parts)
  }
  const root = s.items.find(i => i.id === id)
  const out: Item[] = []
  const visit = (i: Item) => {
    out.push(i)
    for (const child of children.get(i.id) ?? []) visit(child)
  }
  if (root) visit(root)
  return out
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
  return tidy({ ...s, items: s.items.map(i => list.includes(i.id) ? { ...i, set } : i), next: s.next + 1 })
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
  if (g && (g.id === id || !roots(s, [g.id, id]).includes(g.id))) return s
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
  const [from, ...parts] = subtree(s, id)
  if (!from?.to) return [s, null]
  const shown = [from, ...parts.filter(p => p.to).sort((a, b) => a.z - b.z)]
  const ids = new Map(shown.map((p, n) => [p.id, `s${s.next + n}`]))
  const z = top(s) + 1
  const made = shown.map((it, n): Item => {
    const b = it.to!
    const group = it.in && ids.get(it.in)
    return {
      id: ids.get(it.id)!, kind: 'copy', el: it.el, to: { ...b, x: b.x + offset, y: b.y + offset },
      of: it.kind === 'copy' ? it.of : it.id, z: z + n,
      ...(group ? { in: group } : {}), ...(it.colors ? { colors: it.colors } : {}), ...(it.holes ? { holes: it.holes } : {}),
    }
  })
  return [{ ...s, items: [...s.items, ...made], next: s.next + made.length }, made[0].id]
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
  if (it.kind === 'copy') return { ...next, items: next.items.filter(i => i.id !== id).map(i => {
    if (i.in !== id) return i
    const { in: _, ...rest } = i
    return rest
  }) }
  next = { ...next, items: next.items.map(i => i.id === id ? { id: i.id, kind: 'hide' as const, el: i.el, z: i.z, ...(i.in ? { in: i.in } : {}) } : i) }
  return { ...next, items: next.items.map(i => parts.some(p => p.id === i.id) && i.kind === 'hide' ? { ...i, in: id } : i) }
}

/** Hides an element that was not lifted yet. */
export function hide(s: Sketch, el: El): [Sketch, string] {
  const had = itemOf(s, el.selector)
  if (had) return [remove(s, had.id), had.id]
  const id = newId(s)
  return [{ ...s, items: [...s.items, { id, kind: 'hide', el, z: 0 }], next: s.next + 1 }, id]
}

/** Shows a hidden element again, where it was. */
export function unhide(s: Sketch, id: string): Sketch {
  const it = s.items.find(i => i.id === id && i.kind === 'hide')
  if (!it) return s
  // A group's hidden parts come back with it.
  for (const p of s.items.filter(i => i.in === id && i.kind === 'hide')) s = unhide(s, p.id)
  // A copy still names it: it comes back lifted where it was, so the copy has its original.
  if (s.items.some(i => i.kind === 'copy' && i.of === id)) return lift(s, it.el)[0]
  return { ...s, items: s.items.filter(i => i !== it) }
}

/**
 * One step forward or back among the pictures. A group moves with its parts, and a part never goes
 * under its own group (its background would cover it).
 */
export function order(s: Sketch, id: string, dir: 1 | -1): Sketch {
  const shown = s.items.filter(i => i.kind !== 'hide').sort((a, b) => a.z - b.z)
  const it = shown.find(i => i.id === id)
  if (!it) return s
  const block = new Set(subtree(s, id).filter(i => i.kind !== 'hide').map(i => i.id))
  block.add(id)
  const moving = shown.filter(i => block.has(i.id)), rest = shown.filter(i => !block.has(i.id))
  const was = rest.filter(i => i.z < it.z).length
  const floor = it.in ? rest.findIndex(i => i.id === it.in) + 1 : 0
  const at = Math.max(floor, Math.min(rest.length, was + dir))
  if (at === was) return s
  const list = [...rest.slice(0, at), ...moving, ...rest.slice(at)]
  const z = new Map(list.map((i, n) => [i.id, n + 1]))
  return { ...s, items: s.items.map(i => z.has(i.id) ? { ...i, z: z.get(i.id)! } : i) }
}

/**
 * Changes one of an item's colors; changing it back to what it was drops the change. A color it has
 * already gives back the same sketch, so it makes no undo step.
 */
export function recolor(s: Sketch, id: string, from: string, to: string): Sketch {
  const it = s.items.find(i => i.id === id)
  const now = it?.colors?.find(c => c.from === from)?.to ?? from
  if (!it || it.kind === 'hide' || now === to) return s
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
export const changed = (s: Sketch) => !!s.flex?.length || s.items.some(i => i.kind !== 'move' || !!i.colors?.length || !!i.set || !!i.in || !same(i.to!, i.el.rect))
const same = (a: Box, b: Box) => Math.round(a.x) === Math.round(b.x) && Math.round(a.y) === Math.round(b.y) && Math.round(a.w) === Math.round(b.w) && Math.round(a.h) === Math.round(b.h)

/** Undo and redo over whole sketches (they are small). */
export type History = { past: Sketch[]; now: Sketch; future: Sketch[] }
export const history = (now: Sketch = empty()): History => ({ past: [], now, future: [] })
export const commit = (h: History, next: Sketch): History => next === h.now ? h : { past: [...h.past, h.now].slice(-200), now: next, future: [] }
export const undo = (h: History): History => h.past.length ? { past: h.past.slice(0, -1), now: h.past.at(-1)!, future: [h.now, ...h.future] } : h
export const redo = (h: History): History => h.future.length ? { past: [...h.past, h.now], now: h.future[0], future: h.future.slice(1) } : h

/** What is sent: the stage it was drawn on and the items that change something, in order. */
export function payload(s: Sketch, stage: Size, measure?: (el: El) => Box | undefined) {
  const items = s.items.filter(i => i.kind !== 'move' || !!i.colors?.length || !!i.set || !!i.in || !same(i.to!, i.el.rect) || s.items.some(c => c.of === i.id || c.in === i.id))
  // Send the browser's final layout in the same coordinates as ordinary edits.
  const layout = new Map<string, Omit<FlexEdit, 'el'>>()
  let next = s.next
  for (const { el, ...edit } of s.flex ?? []) {
    const to = measure?.(el)
    if (!to) continue
    const existing = items.find(i => i.kind !== 'copy' && i.el.selector === el.selector)
    if (existing?.kind === 'hide') continue
    const id = existing?.id ?? `s${next++}`
    if (!existing) items.push({ kind: 'move', id, el, to, z: 0 })
    layout.set(id, edit)
  }
  const visible = new Set(items.filter(i => i.kind !== 'hide').map(i => i.id))
  const order = top(s) > 1000 ? new Map([...items].sort((a, b) => a.z - b.z).map((i, n) => [i.id, n + 1])) : null
  return {
    stage: { w: Math.max(1, Math.round(stage.w)), h: Math.max(1, Math.round(stage.h)) },
    items: items.map(i => ({
      id: i.id, kind: i.kind, el: i.el,
      ...(layout.has(i.id) ? { flex: layout.get(i.id) } : {}),
      ...(i.to ? { to: round(i.to) } : {}),
      ...(i.of ? { of: i.of } : {}),
      ...(i.in && i.kind !== 'hide' && visible.has(i.in) ? { in: i.in } : {}),
      z: order?.get(i.id) ?? i.z,
      ...(i.set && i.kind !== 'hide' ? { set: i.set } : {}),
      ...(i.colors?.length ? { colors: i.colors } : {}),
      ...(i.holes?.length && i.kind === 'copy' ? { holes: i.holes } : {}),
    })),
  }
}

/** The draft as kept in the browser, and read back (anything malformed is dropped). */
export const draftKey = (session: string, route: string) => `proto-sketch:${session}:${route}`
type Draft = Sketch & { stage?: Size }
export function readDraft(raw: string | null): Draft | null {
  try {
    const d = JSON.parse(raw ?? 'null')
    if (!d || !Array.isArray(d.items) || !Number.isInteger(d.next)) return null
    const box = (b: unknown): b is Box => !!b && typeof b === 'object' && ['x', 'y', 'w', 'h'].every(k => Number.isFinite((b as Record<string, number>)[k]))
    const items = (d.items as Item[]).slice(0, 200).filter(i => i && /^s\d{1,15}$/.test(i.id) && ['move', 'copy', 'hide'].includes(i.kind) && i.el && typeof i.el.selector === 'string' && box(i.el.rect) && (i.kind === 'hide' || box(i.to)))
      .map(i => i.set === undefined || /^g\d{1,15}$/.test(i.set) ? i : (({ set: _, ...rest }) => rest)(i))
      .map(i => i.holes === undefined || (i.kind === 'copy' && Array.isArray(i.holes) && i.holes.every(h => h && typeof h.selector === 'string' && box(h.rect))) ? i : (({ holes: _, ...rest }) => rest)(i))
    const flex: FlexEdit[] = Array.isArray(d.flex) ? d.flex.slice(0, 200 - items.length).filter((f: FlexEdit) =>
      f && typeof f.el?.selector === 'string' && box(f.el.rect) &&
      (f.order === undefined || (Number.isInteger(f.order) && f.order >= 0 && f.order < 200)) &&
      [f.width, f.height].every(n => n === undefined || (Number.isInteger(n) && n >= 1 && n <= 20000)) &&
      (f.order !== undefined || f.width !== undefined || f.height !== undefined)) : []
    if ((!items.length && !flex.length) || new Set(items.map(i => i.id)).size !== items.length) return null
    for (const i of items) {
      const seen = new Set([i.id])
      for (let parent = i.in; parent; parent = items.find(g => g.id === parent)?.in) {
        if (seen.has(parent)) return null
        seen.add(parent)
      }
    }
    const stage = d.stage
    return { ...tidy({ items, next: d.next, ...(flex.length ? { flex } : {}) }), ...(stage && Number.isInteger(stage.w) && Number.isInteger(stage.h) ? { stage } : {}) }
  } catch { return null }
}

/**
 * Keeps the items whose element is still the one they were made from (`found` says what the
 * selector finds now, or null): an edit to the variant can put another element at the same place.
 * Copies go with the item they were copied from.
 */
export function restore(d: Draft, stage: Size, found: (el: El) => El | null): { sketch: Sketch; lost: number } {
  // CSS layout survives a viewport change. Free pictures use absolute stage coordinates.
  const sameStage = d.stage?.w === stage.w && d.stage.h === stage.h
  const flex = (d.flex ?? []).flatMap(f => {
    const el = found(f.el)
    return el && el.tag === f.el.tag && el.text === f.el.text ? [{ ...f, el }] : []
  })
  const byId = new Map<string, Item>()
  for (const i of sameStage ? d.items : []) {
    const el = found(i.el)
    if (!el || el.tag !== i.el.tag || el.text !== i.el.text) continue
    // A hole whose part is gone from the design is dropped: the copy draws all it still has.
    const holes = i.holes?.map(h => { const f = found(h); return f && f.tag === h.tag && f.text === h.text ? f : null }).filter(Boolean) as El[] | undefined
    const { holes: _, ...rest } = i
    byId.set(i.id, { ...rest, el, ...(holes?.length ? { holes } : {}) })
  }
  for (const i of byId.values()) {
    const source = i.of && byId.get(i.of)
    if (i.kind === 'copy' && (!source || source.kind === 'copy')) byId.delete(i.id)
  }
  const items = [...byId.values()].map(i => {
    const parent = i.in && byId.get(i.in)
    if (!i.in || (parent && (i.kind === 'hide' || parent.kind !== 'hide'))) return i
    const { in: _, ...rest } = i
    return rest
  })
  return { sketch: tidy({ items, next: d.next, ...(flex.length ? { flex } : {}) }), lost: countParts(d) - items.length - flex.length }
}
