import { find, zoomOf } from '../comments/dom'
import { place, type El, type FlexEdit, type Sketch } from './model'

function axis(node: HTMLElement) {
  const parent = node.parentElement
  if (!parent) return null
  const css = getComputedStyle(parent)
  const flex = css.display.endsWith('flex'), grid = css.display.endsWith('grid')
  const block = !flex && !grid && ['block', 'flow-root', 'list-item'].includes(css.display)
  if (!flex && !grid && !block) return null
  if (['absolute', 'fixed'].includes(getComputedStyle(node).position)) return null
  return { parent, block, flex, horizontal: css.flexDirection.startsWith('row') === css.writingMode.startsWith('horizontal') }
}

// Do not reparent React nodes or clone their inputs. Restore only properties owned by Sketch.
export function flexLayer() {
  let revert: (() => void)[] = []
  const clear = () => { for (const undo of revert.reverse()) undo(); revert = [] }
  function set(node: HTMLElement, key: string, value: string) {
    const css = node.style, before = css.getPropertyValue(key), priority = css.getPropertyPriority(key)
    css.setProperty(key, value, 'important')
    revert.push(() => {
      if (css.getPropertyValue(key) === value && css.getPropertyPriority(key) === 'important') css.setProperty(key, before, priority)
    })
  }
  function show(mount: HTMLElement, s: Sketch) {
    clear()
    for (const f of s.flex ?? []) {
      const node = find(mount, f.el), a = node && axis(node)
      if (!node || !a) continue
      if (f.order !== undefined) {
        // A normal stack has no CSS order. Only opt it into flex when a reorder is committed
        // or previewed. Preserve native grid and flex tracks, gaps and writing directions.
        if (a.block) {
          const inline = [...a.parent.children].some(n => getComputedStyle(n).display.startsWith('inline'))
          set(a.parent, 'display', 'flex')
          set(a.parent, 'flex-direction', inline ? 'row' : 'column')
          if (inline) set(a.parent, 'flex-wrap', 'wrap')
        }
        set(node, 'order', String(f.order))
      }
      if (!f.width && !f.height) continue
      set(node, 'box-sizing', 'border-box')
      if (f.width) set(node, 'width', f.width + 'px')
      if (f.height) set(node, 'height', f.height + 'px')
      const basis = a.horizontal ? f.width : f.height
      if (basis && a.flex) {
        set(node, 'flex-basis', basis + 'px')
        set(node, 'flex-grow', '0')
      }
    }
    for (const i of s.items) if (i.kind === 'hide' && !i.in) {
      const node = find(mount, i.el)
      if (node && axis(node)) set(node, 'display', 'none')
    }
  }
  return { show, clear }
}

// Freeze hit regions at pickup. Current rectangles would flip the target back and
// forth as neighbours change lines. Actual visual slots cover RTL and reverse axes.
export function flexDrag(mount: HTMLElement, base: Sketch, node: HTMLElement, describe: (node: HTMLElement) => El | null, handle: string | null, selection?: El[]) {
  const a = axis(node)
  if (!a) return null
  if (a.parent === mount || node.namespaceURI !== 'http://www.w3.org/1999/xhtml') return null
  const zoom = zoomOf(mount)
  // A recolor, group or previous free drag may already draw this element as a picture.
  const pictures = new Map(base.items.filter(i => i.kind === 'move' && !i.in).map(i => [i.el.selector, i]))
  const old = new Map(base.flex?.map(f => [f.el.selector, f]))
  const slots = Array.from(a.parent.children).flatMap(child => {
    const n = child as HTMLElement, cs = getComputedStyle(n)
    if (['absolute', 'fixed'].includes(cs.position) || cs.display === 'none' || n.hasAttribute('data-sketch-layer')) return []
    const r = n.getBoundingClientRect(), el = describe(n)
    if (!el || !r.width || !r.height) return []
    const edit: FlexEdit = old.get(el.selector) ?? { el }
    const item = pictures.get(el.selector)
    const pic = item && mount.querySelector<HTMLElement>(`[data-sketch-layer] > [data-sketch-item="${item.id}"]`)
    return [{ n, edit, r, order: Number(cs.order), item, pic }]
  }).sort((a, b) => a.order - b.order)
  const from = slots.findIndex(s => s.n === node)
  if (from < 0 || (!handle && slots.length < 2)) return null
  const source = slots[from], { r } = source
  const chosen = new Set(selection?.map(el => el.selector) ?? [source.edit.el.selector])
  const moving = slots.filter(s => chosen.has(s.edit.el.selector))
  if (moving.length !== chosen.size || !moving.includes(source)) return null
  const at = source.pic?.getBoundingClientRect() ?? r
  const merge = (edits: FlexEdit[]) => {
    const all = new Map(old)
    for (const f of edits) all.set(f.el.selector, f)
    return { ...base, flex: [...all.values()] }
  }
  // The finger starts at the picture, which may be away from its original slot.
  const rejoin = moving.some(s => s.pic)
  let previous = rejoin ? -1 : from, preview = base
  const move = (dx: number, dy: number) => {
    if (handle) {
      const edit = { ...source.edit }
      const size = (v: number) => Math.min(20000, Math.max(4, Math.round(v)))
      if (/[ew]/.test(handle)) edit.width = size(r.width / zoom + (handle.includes('e') ? dx : -dx))
      if (/[ns]/.test(handle)) edit.height = size(r.height / zoom + (handle.includes('s') ? dy : -dy))
      return merge([edit])
    }
    const x = at.left + at.width / 2 + dx * zoom, y = at.top + at.height / 2 + dy * zoom
    let target = from, best = Infinity
    for (const [index, slot] of slots.entries()) {
      const b = slot.r
      const distance = Math.hypot(Math.max(0, b.left - x, x - b.right), Math.max(0, b.top - y, y - b.bottom))
      if (distance < best) { target = index; best = distance }
    }
    if (previous === target) return preview
    previous = target
    const sorted = slots.filter(s => !moving.includes(s))
    const index = sorted.indexOf(slots[target])
    if (index < 0) {
      preview = rejoin ? merge(slots.map(({ edit }, order) => ({ ...edit, order }))) : base
      return preview
    }
    sorted.splice(index + (target > from ? 1 : 0), 0, ...moving)
    preview = merge(sorted.map(({ edit }, order) => ({ ...edit, order })))
    return preview
  }
  // A translation follows the finger without changing the space reserved by Flexbox.
  // Read the destination only when the browser has actually rearranged the row.
  const followers = moving.map(({ n, pic }) => {
    const target = pic || n, start = target.getBoundingClientRect()
    let offsetX = 0, offsetY = 0
    let animation: Animation | undefined
    const clear = () => { animation?.cancel(); animation = undefined }
    function follow(dx: number, dy: number, reflow: boolean) {
      if (reflow) {
        clear()
        const slot = target.getBoundingClientRect()
        offsetX = (start.left - slot.left) / zoom
        offsetY = (start.top - slot.top) / zoom
      }
      const frame = { translate: (dx + offsetX) + 'px ' + (dy + offsetY) + 'px', zIndex: '2147483646', opacity: '0.88' }
      if (!animation) animation = target.animate([frame, frame], { duration: 1, fill: 'both' })
      else (animation.effect as KeyframeEffect).setKeyframes([frame, frame])
    }
    return { follow, clear }
  })
  const clear = () => followers.forEach(f => f.clear())
  function follow(dx: number, dy: number, reflow: boolean) {
    if (!handle) followers.forEach(f => f.follow(dx, dy, reflow))
  }
  function alignPictures(now: Sketch) {
    if (now === base) return now
    for (const slot of slots) {
      const { item, n } = slot
      if (!item?.to) continue
      // Other free pictures stay put. A picture still sitting in its slot follows the reflow.
      const before = slot.pic && original.get(slot.pic)
      if (!moving.includes(slot) && (!before || Math.abs(before.left - slot.r.left) > 1 || Math.abs(before.top - slot.r.top) > 1)) continue
      const box = describe(n)?.rect
      if (box) now = place(now, item.id, box)
    }
    return now
  }
  const original = new Map(slots.flatMap(s => s.pic ? [[s.pic, s.pic.getBoundingClientRect()] as const] : []))
  return { move, follow, clear, alignPictures }
}
