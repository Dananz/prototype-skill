// What the comment layer can do, shared by the stage, the rail, the bar's button and the keys.
// The flow: Comment turns picking on; a pick opens a composer on the element; Add saves a draft;
// Send posts every draft as one batch. Whatever is being written when the composer is put away
// any way but Cancel or Add is held, and comes back with the next comment.
import type { CommentBatch } from '../shell'
import { climb, describe, designStorage, find, inFrame, region, reveal, openerOf, wholeTarget, targetMount } from './dom'
import { ACTION, plain } from './ui'
import type { Ctx, Host } from './ctx'
import { progress, threadOf, type Store } from './store'
import type { Action, Chosen, Draft, Item, Note, Quote, Place, Seg, Target, Time, Source, Shot } from './types'
import { noteSays, shotsOf } from './types'
import { inScope, routeOf } from './types'
import type { State } from './types'
import { sameView } from '../view/sizes'
import { t } from '../i18n'
import { variantRef } from '../variants'
import { liveNudge } from './live-nudge'

// Each picture's line in the inbox: an image in the words says its number, the one its `[image n]` has, and its file's name.
const pictureName = (s: Shot, k: number, other: string) => s.inline ? `image ${k + 1}, ${s.from === 'drop' ? 'dropped' : 'pasted'} by the user${s.name ? `: ${s.name}` : ''}` : other
const noteImages = (note: Note) => note.shots?.length ? { images: note.shots.map((s, k) => ({ dataUrl: s.src, name: pictureName(s, k, 'attached by the user') })) } : {}

const picturesOf = (d: Draft) => shotsOf(d).map((s, k) => ({ dataUrl: s.src, name: pictureName(s, k, s.pasted ? 'pasted by the user' : s.region ? 'the region, as dragged out' : s.tag !== undefined ? `the region tagged @${s.tag + 1}, as dragged out` : 'marked up') }))

const uid = () => Math.random().toString(36).slice(2, 9)
const hasWords = (d: Draft) => d.body.some(s => typeof s !== 'string' || s.trim()) || d.tags.length > 0 || shotsOf(d).length > 0

// Quote on the wire as plain text. Keep it separate locally so editing the new
// message never rewrites the quoted words, and the next quote cannot nest it.
const withQuote = (text: string, quote?: Quote) => quote
  ? '> ' + [quote.author, quote.text].join('\n').replaceAll('\n', '\n> ') + '\n\n' + text
  : text

export function createActions(store: Store, host: Host) {
  const get = store.get, set = store.set
  const here = (i: Pick<Item, 'proto' | 'variant' | 'state'>) => { if (host.visible?.(i)) return true; const p = get().place; return !!p && i.proto === p.proto && i.variant === p.variant && (i.state ?? '') === (p.state ?? '') }
  let opening = 0
  let inspectConfirm: (() => void) | null = null
  // The tweaks the user had changed on the variant as they wrote: the comment is about what they saw.
  const tweaksOf = (p: { proto: string; variant: string; state?: string }) => { const list = p.variant ? host.tweaks?.(p) ?? [] : []; return { tweaks: list.length ? list : undefined } }
  // A comment's words trimmed at both ends; the tags stay where they were written among them.
  const trimmed = (segs: Seg[]) => segs.map((s, i) => typeof s === 'string' && i === 0 ? s.trimStart() : s).map((s, i, all) => typeof s === 'string' && i === all.length - 1 ? s.trimEnd() : s).filter(s => s !== '')
  // Sent from the prototype the page was on when it began: a continuation after navigating on must not
  // widen to what the new page holds (in the session lobby, which holds every prototype's comments).
  const drafts = (scope: string | null) => get().items.filter(i => !i.sent && inScope(scope, i.proto))
  async function sendIn(scope: string | null, only?: string) {
    const todo = drafts(scope).filter(item => !only || item.id === only)
    if (!todo.length || get().sending) return
    const phone = get().place?.phone ?? false
    const batch: CommentBatch = {
      theme: host.dark() ? 'dark' : 'light',
      viewport: { w: innerWidth, h: innerHeight, phone },
      // The design's saved settings, so a pinned comment can be shot with the design as it is here.
      ...(() => { const s = todo.some(i => i.target) ? designStorage() : undefined; return s ? { storage: s } : {} })(),
      comments: todo.map(i => ({
        route: routeOf(i),
        text: plain(i),
        ...(i.target?.point ? { point: i.target.point } : {}),
        ...(i.target?.region ? { region: i.target.region } : {}),
        target: i.target,
        // Written in a device view: about that layout.
        ...(i.target?.view ? { view: i.target.view } : {}),
        // On the motion: a moment or a range, in ms of the take, and how long the take is.
        ...(i.time ? { at: i.time.at, ...(i.time.to !== undefined ? { to: i.time.to } : {}), take: i.time.take } : {}),
        ...(i.tags.length ? { tags: i.tags } : {}),
        ...(shotsOf(i).length ? { images: picturesOf(i) } : {}),
        ...(i.tweaks?.length ? { tweaks: i.tweaks } : {}),
        // On one element: how the user wants it answered, when they chose (options in place or variants);
        // the agent's call is the default and goes as no choice at all.
        ...(i.ask && i.ask !== 'agent' && i.target && !i.target.whole && !i.time ? { ask: i.ask } : {}),
      })),
    }
    set({ sending: true, error: '' })
    try {
      const { id: batchId } = await host.send(batch)
      const at = new Map(todo.map((d, k) => [d.id, k + 1]))
      set(s => ({ sending: false, items: s.items.map(i => at.has(i.id) ? { ...i, sent: { batch: batchId, i: at.get(i.id)! } } : i) }))
      if (!get().live) liveNudge.sent(todo.length)
      // One added while this send was on its way is still a draft: in Send as I add, it follows at once.
      if (get().live && drafts(scope).length) void sendIn(scope)
    } catch (e) {
      set({ sending: false, error: e instanceof Error ? e.message : t('Could not send') })
    }
  }
  const act = {
    here,
    /** Comments on what is on screen. */
    onScreen: () => get().items.filter(here),
    /** Comments of the prototype the page is on (all of them in the session lobby). */
    inScope: () => get().items.filter(i => inScope(get().scope, i.proto)),
    drafts: () => drafts(get().scope),

    /** The prototype the page is on, or null in the session lobby. */
    setScope(scope: string | null) { if (get().scope !== scope) set({ scope, threadId: undefined }) },
    setCard(card: State['card']) { const was = get().card; if (was?.proto !== card?.proto || was?.title !== card?.title) set({ card }) },

    /** The page moved (or stopped being somewhere comments can go). */
    setPlace(place: Place | null) {
      const was = get().place
      const same = !!place && !!was && place.proto === was.proto && place.variant === was.variant && (place.state ?? '') === (was.state ?? '')
      if (same && place!.compare !== was!.compare) { set({ place, mode: { kind: 'idle' }, active: null, pendingTag: null }); return }
      // Another device view (or none) is another layout: a comment open on the last one is held.
      if (same && !sameView(place!.view, was!.view)) { set(s => ({ place, ...(s.mode.kind === 'compose' || s.mode.kind === 'tag' ? { mode: { kind: 'idle' as const }, pendingTag: null } : {}) })); return }
      if (same) { if (place!.title !== was!.title || place!.phone !== was!.phone) set({ place }); return }
      // A comment half-written stays held (it was kept as it was typed); picking just stops.
      set({ place, mode: { kind: 'idle' }, active: null, pendingTag: null })
    },

    toggle() { opening++; if (get().place) set(s => ({ mode: s.mode.kind === 'pick' ? { kind: 'idle' } : { kind: 'pick' }, active: null, wholeTag: false })) },
    stop() { opening++; set({ mode: { kind: 'idle' }, wholeTag: false }) },
    close() { opening++; set({ mode: { kind: 'idle' }, active: null, pendingTag: null, wholeTag: false }) },
    /** The whole-variant box's Tag an element: the next pick is a tag for it, not a new comment. */
    tagWhole(owner = 'island') { opening++; if (get().place) set({ mode: { kind: 'pick' }, active: null, wholeTag: true, tagOwner: owner, wholePicked: null }) },
    /** The element picked for the whole-variant box (null: picking was called off). */
    wholeTagDone(picked: Target | null) { opening++; set({ mode: { kind: 'idle' }, wholeTag: false, wholePicked: picked }) },
    wholeTagTaken() { if (get().wholePicked || get().tagOwner) set({ wholePicked: null, tagOwner: null }) },
    /** Registers or clears the touch-inspected element's confirm handler while picking. */
    setInspect(confirm: (() => void) | null) {
      inspectConfirm = confirm
      const on = !!confirm
      if (get().inspected !== on) set({ inspected: on })
    },
    /** Confirms the currently touch-inspected element (same as tapping Comment / Tag on its outline). */
    confirmInspect() {
      const fn = inspectConfirm
      if (!fn || get().mode.kind !== 'pick') return
      inspectConfirm = null
      if (get().inspected) set({ inspected: false })
      fn()
    },
    /** `quote`: the words highlighted on the design, which start the comment as a quote. */
    begin(target: Target, quote?: string, trail?: Target[]) { opening++; set({ mode: { kind: 'compose', target, ...(quote ? { quote } : {}), ...(trail?.length ? { trail } : {}) }, active: null, wholeTag: false }) },
    /**
     * Moves the new comment being written up to the element around the one it is on, keeping what
     * was typed; `down` steps back to the element it came up from. A saved comment, or one on a
     * spot or a region, stays where it is.
     */
    parent() {
      const m = get().mode, mount = host.mount()
      if (m.kind !== 'compose' || m.id || m.target.point || m.target.region || !mount) return
      const el = find(mount, m.target), up = el && climb(mount, el)
      if (!up) return
      const t = describe(mount, up)
      set({ mode: { ...m, target: m.target.view ? { ...t, view: m.target.view } : t, trail: [...(m.trail ?? []), m.target] } })
    },
    /**
     * Moves or resizes the region a new comment is on, to the box (l, t)-(r, b) in this page's px:
     * it is on the smallest element around the new box, under the box's middle.
     */
    reshape(l: number, t: number, r: number, b: number) {
      const m = get().mode, mount = host.mount()
      if (m.kind !== 'compose' || m.id || !m.target.region || !mount) return
      const cx = (l + r) / 2, cy = (t + b) / 2
      const under = (host.view?.()?.at(cx, cy)?.el ?? document.elementsFromPoint(cx, cy).find(e => e !== mount && mount.contains(e))) as HTMLElement | undefined
      const el = under && under !== mount && mount.contains(under) ? under : find(mount, m.target)
      if (!el) return
      const t2 = region(mount, el, ...inFrame(el, l, t), ...inFrame(el, r, b))
      set({ mode: { ...m, target: m.target.view ? { ...t2, view: m.target.view } : t2 } })
    },
    down() {
      const m = get().mode
      if (m.kind !== 'compose' || !m.trail?.length) return
      set({ mode: { ...m, target: m.trail[m.trail.length - 1], trail: m.trail.slice(0, -1) } })
    },
    /** The variant on screen as a target (in the device view's layout while one is on); null where there is no design. */
    wholeTarget(): Target | null {
      const mount = host.mount(), p = get().place
      if (!mount || !p) return null
      const t = wholeTarget(mount, p.title), v = host.view?.()
      return v?.size ? { ...t, view: { size: v.size, w: v.w!, h: v.h! } } : t
    },
    /**
     * A comment on the variant as a whole, from the box in the Comments panel: saved as a draft at
     * once with no composer in between, so a comment half-written on an element is left as it is.
     * `tags`: what it tagged (elements, other variants), each mentioned after the words.
     */
    commentWhole(segs: Seg[], tags: Target[] = [], shots: Shot[] = []) {
      const p = get().place, t = act.wholeTarget()
      const body = trimmed(segs)
      if (!p || !t || (!body.some(s => typeof s !== 'string' || s.trim()) && !shots.length)) return false
      // Variants side by side: one comment for each of them still on, each on its own variant.
      const on = act.chosenWholes()
      if (on) {
        const made = on.map(({ c, target }) => {
          const n = Math.max(0, ...get().items.filter(i => i.proto === c.proto && i.variant === c.variant).map(i => i.n)) + 1
          return { id: uid(), proto: c.proto, variant: c.variant, ...(c.state ? { state: c.state } : {}), n, body, tags, shots, target, ...tweaksOf(c), at: Date.now() } as Item
        })
        if (!made.length) return false
        set(s => ({ items: [...s.items, ...made] }))
        if (get().live) void act.send()
        return true
      }
      const n = Math.max(0, ...get().items.filter(i => i.proto === p.proto && i.variant === p.variant).map(i => i.n)) + 1
      const item: Item = { id: uid(), proto: p.proto, variant: p.variant, ...(p.state ? { state: p.state } : {}), n, body, tags, shots, target: t, ...tweaksOf(p), at: Date.now() }
      set(s => ({ items: [...s.items, item] }))
      if (get().live) void act.send()
      return true
    },
    /** A comment on the exploration as a whole, all its variants, from its own page: on no variant and no element. */
    commentProto(segs: Seg[], tags: Target[] = [], shots: Shot[] = []) {
      const c = get().card, body = trimmed(segs)
      if (!c || (!body.some(s => typeof s !== 'string' || s.trim()) && !shots.length)) return false
      const n = Math.max(0, ...get().items.filter(i => i.proto === c.proto && !i.variant).map(i => i.n)) + 1
      set(s => ({ items: [...s.items, { id: uid(), proto: c.proto, variant: '', n, body, tags, shots, at: Date.now() }] }))
      if (get().live) void act.send()
      return true
    },
    wholeFocus(on: boolean) { if (get().wholeFocus !== on) set({ wholeFocus: on }) },
    /** Puts the focus in the whole-variant box (the shell has opened the panel or the sheet around it). */
    askWhole() { set({ focusAsk: true, threadId: undefined }) },
    askDone() { if (get().focusAsk) set({ focusAsk: false }) },
    /** A comment on a moment or a range of the motion, written in the motion dock. */
    beginTime(time: Time) { opening++; set({ mode: { kind: 'time', time }, active: null }) },
    /** Pick an element to tag from the open composer; it comes back to it with the pick. */
    tagPick() { set(s => s.mode.kind === 'compose' ? { mode: { ...s.mode, kind: 'tag' } } : s.mode.kind === 'time' ? { mode: { ...s.mode, tagging: true } } : {}) },
    tagDone(picked: Target | null) {
      set(s => s.mode.kind === 'tag' ? { mode: { ...s.mode, kind: 'compose' }, pendingTag: picked }
        : s.mode.kind === 'time' && s.mode.tagging ? { mode: { ...s.mode, tagging: false }, pendingTag: picked } : {})
    },
    tagTaken() { set({ pendingTag: null }) },
    /** Opens a sent comment the agent has not taken in the composer, the way a draft opens. */
    edit(id: string) { act.open(id, false, true) },
    locate(id: string) {
      const item = get().items.find(i => i.id === id)
      if (!item?.target || item.time) return act.open(id)
      act.openIsland(false)
      act.open(id, false, false, true)
    },
    open(id: string, reference = true, edit = false, locate = false) {
      const found = get().items.find(x => x.id === id)
      if (!found) return
      const i = get().place?.compare && found.target ? { ...found, target: { ...found.target, source: { proto: found.proto, variant: found.variant, ...(found.state ? { state: found.state } : {}) } } } : found
      if (reference && get().mode.kind === 'compose' && host.onReferenceComment?.(i)) return
      const request = ++opening
      // A comment on the design shows on the layout it was written on: its device view, or none.
      if (i.target || i.time) host.setView?.(i.target?.view ?? null)
      // An element in a closed menu, tab or popup is shown first: what opens it is pressed.
      const mode = () => ({ active: id, mode: locate || (i.sent && !edit) ? { kind: 'idle' as const } : i.time ? { kind: 'time' as const, time: i.time, id } : i.target ? { kind: 'compose' as const, target: i.target, id } : { kind: 'idle' as const } })
      const show = async () => {
        if (!i.target) return
        // The destination and its iframe can finish mounting after navigation. A later selection
        // cancels this request before it can press controls in another comment's design.
        for (const end = performance.now() + 5000; request === opening && get().items.some(x => x.id === id) && performance.now() < end; await new Promise(r => setTimeout(r, 40))) {
          const scope = host.mount(), mount = targetMount(scope, i.target)
          if (!here(i) || !mount || mount.dataset.route !== `${i.proto}/${i.variant}` || !(find(mount, i.target) || openerOf(mount, i.target))) continue
          set(mode())
          const current = () => request === opening && get().active === id && here(i) && mount === targetMount(host.mount(), i.target) && mount.isConnected
          const el = await reveal(mount, i.target, current)
          if (current()) el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
          return
        }
      }
      if (!here(i)) { host.go(i.proto, i.variant, i.state); set({ active: id }); void show(); return }
      set(mode())
      void show()
    },
    /** Follow a reference, including its state and closed menu/tab, after navigation is ready. */
    revealTarget(target: Target) {
      // A whole prototype opens on its own page, where all its variants are.
      if (target.protoRef) { ++opening; host.go(target.protoRef.proto, ''); return }
      const source: Source | undefined = target.source ?? target.variantRef
      if (!source) return
      const request = ++opening
      if (!here(source)) host.go(source.proto, source.variant, source.state)
      void (async () => {
        for (const end = performance.now() + 5000; request === opening && performance.now() < end; await new Promise(r => setTimeout(r, 40))) {
          if (!here(source)) continue
          const scope = host.mount(), mount = targetMount(scope, { source })
          if (!mount || mount.dataset.route !== `${source.proto}/${source.variant}`) continue
          const current = () => request === opening && here(source) && scope === host.mount() && mount.isConnected
          const el = await reveal(mount, target, current)
          if (current()) el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
          return
        }
      })()
    },
    resume() {
      const request = ++opening, h = get().held
      if (!h) return
      const show = () => set({ active: null, mode: h.time ? { kind: 'time', time: h.time } : { kind: 'compose', target: h.target! } })
      const source = h.target?.source
      if (!source || here(source)) { show(); return }
      host.go(source.proto, source.variant, source.state)
      void (async () => {
        for (const end = performance.now() + 5000; request === opening && get().held === h && performance.now() < end; await new Promise(r => setTimeout(r, 40))) {
          if (targetMount(host.mount(), h.target)) { show(); return }
        }
      })()
    },
    discardHeld() { set({ held: null }) },
    /** Called as a new comment is written, so it survives being put away. */
    hold(d: Draft, target?: Target, time?: Time) { set(s => ({ held: hasWords(d) ? { ...d, ...(time ? { time } : { target }), ...(s.place ? { proto: s.place.proto } : {}) } : null })) },
    /** Pressing the design while a comment is open: the comment stays where it is and the composer says so. */
    guard(el?: HTMLElement) { if (el && host.onGuardPick?.(el)) return; if (get().mode.kind === 'compose') set(s => ({ nudge: s.nudge + 1 })) },

    save(d: Draft, target: Target | undefined, id?: string, time?: Time) {
      opening++
      const base = get().place
      if (!base) return
      const p = target?.source ?? base
      if (id) set(s => ({ items: s.items.map(i => i.id === id ? { ...i, ...d, ...(i.sent ? {} : tweaksOf(i)) } : i), held: null, mode: { kind: 'idle' }, active: null }))
      else {
        const n = Math.max(0, ...get().items.filter(i => i.proto === p.proto && i.variant === p.variant).map(i => i.n)) + 1
        const item: Item = { id: uid(), proto: p.proto, variant: p.variant, ...(p.state ? { state: p.state } : {}), n, ...d, ...(time ? { time } : { target }), ...tweaksOf(p), at: Date.now() }
        set(s => ({ items: [...s.items, item], held: null, mode: { kind: 'idle' }, active: null }))
        // Send as I add: it goes now, and Claude starts on it while the next one is written.
        if (get().live) void act.send()
      }
    },
    /**
     * Saves a change to a sent comment: on the server first, so the list never shows words the agent
     * won't get. Throws when it could not (with `taken` once the agent has it); the words are the caller's to keep.
     */
    async saveSent(id: string, d: Draft) {
      const i = get().items.find(x => x.id === id)
      if (!i?.sent) return
      const next = { ...i, ...d }
      const srcs = (x: Draft) => shotsOf(x).map(s => s.src).join()
      await host.edit(i.sent.batch, i.sent.i, { text: withQuote(plain(next), i.quote), tags: next.tags, ...(srcs(i) === srcs(next) ? {} : { images: picturesOf(next) }) })
      opening++
      set(s => ({ items: s.items.map(x => x.id === id ? { ...x, ...d } : x), ...((s.mode.kind === 'compose' || s.mode.kind === 'tag' || s.mode.kind === 'time') && s.mode.id === id ? { mode: { kind: 'idle' as const }, active: null } : {}) }))
    },
    setLive(on: boolean) { liveNudge.setLive(on); set({ live: on }) },
    /** The variants side by side on the stage (null: one variant, or none). Those left out stay out while they are still chosen. */
    setChosen(list: Chosen[] | null) {
      const was = get().chosen
      const key = (l: Chosen[] | null) => l ? l.map(c => `${c.route}:${c.state ?? ''}:${c.label}:${c.name}`).join() : ''
      if (key(was) === key(list)) return
      set(s => ({ chosen: list, chosenOff: list ? s.chosenOff.filter(r => list.some(c => c.route === r)) : [] }))
    },
    /** All of them on (an empty list) or all out. */
    setChosenOff(routes: string[]) { set({ chosenOff: routes }) },
    /** Puts a chosen variant in or out of the next whole-variant comment. */
    flipChosen(route: string) { set(s => ({ chosenOff: s.chosenOff.includes(route) ? s.chosenOff.filter(r => r !== route) : [...s.chosenOff, route] })) },
    /** Each chosen variant still on, as the whole of it on the stage; null when none are side by side. */
    chosenWholes(): { c: Chosen; target: Target }[] | null {
      const on = act.chosenOn(), p = get().place
      if (!on || !p) return null
      const scope = host.mount(), v = host.view?.()
      return on.flatMap(c => {
        const mount = targetMount(scope, { source: { proto: c.proto, variant: c.variant, ...(c.state ? { state: c.state } : {}) } })
        if (!mount) return []
        const w = wholeTarget(mount, p.title)
        return [{ c, target: v?.size ? { ...w, view: { size: v.size, w: v.w!, h: v.h! } } : w }]
      })
    },
    /** The chosen variants a whole-variant comment goes to now, or null when none are side by side. */
    chosenOn(): Chosen[] | null { const s = get(); return s.chosen && s.chosen.length > 1 ? s.chosen.filter(c => !s.chosenOff.includes(c.route)) : null },
    cancel() { opening++; set({ held: null, mode: { kind: 'idle' }, active: null, pendingTag: null }) },
    remove(id: string) { act.removeAll([id]) },
    /**
     * Deletes comments from the list, whatever became of them. One sent and not done is taken back
     * from Claude too (the server marks it withdrawn, or drops a batch nobody took yet); a done one,
     * or one whose batch the server no longer lists (an old one that got stuck), only leaves the list.
     * What is open stays open unless it is one of these.
     */
    removeAll(ids: string[]) {
      const s = get()
      // A comment goes with its thread: the follow-ups answering Claude about it.
      const gone = new Set([...ids, ...s.items.filter(i => i.re && ids.includes(i.re.id)).map(i => i.id)])
      if (!gone.size) return
      const m = s.mode
      const open = (s.active && gone.has(s.active)) || ((m.kind === 'compose' || m.kind === 'tag' || m.kind === 'time') && !!m.id && gone.has(m.id))
      for (const i of s.items) if (gone.has(i.id) && i.sent && progress(i, s.inbox).state !== 'done') void host.withdraw(i.sent.batch, i.sent.i)
      set(x => ({
        threadId: x.threadId && gone.has(x.threadId) ? undefined : x.threadId,
        unreadThreads: new Set([...x.unreadThreads ?? []].filter(id => !gone.has(id))),
        items: x.items.filter(i => !gone.has(i.id)),
        replies: Object.fromEntries(Object.entries(x.replies).filter(([id]) => !gone.has(id))),
        ...(open ? { mode: { kind: 'idle' as const }, active: null } : {}),
      }))
    },

    /** Every draft of the prototype on screen, as one batch. */
    send() { return sendIn(get().scope) },
    updateDraftText(id: string, text: string) {
      if (get().sending || !text.trim()) return
      set(s => ({ items: s.items.map(i => i.id === id && !i.sent && i.body.every(seg => typeof seg === 'string') ? { ...i, body: [text.trim()] } : i) }))
    },
    sendOne(id: string) { return sendIn(get().scope, id) },
    /**
     * A decision on a variant (Pick, More like this, Build it), sent at once as a batch of its own:
     * a comment with the action and no element, the note as its words. It joins the list as already
     * sent, so it waits with Claude until answered like any comment, and drafts are left for their
     * own send. Throws with the server's reason, also when the batch arrived but a pick in it
     * couldn't be made (it waits with Claude then, saying why).
     */
    async decide(to: { proto: string; variant: string }, action: Action, note: Note = { body: [], tags: [] }, polish?: { key: string; label: string }) {
      const label = variantRef(null, to.variant), say = polish && polish.key !== 'prototype:unslop' ? `Polish ${label} with ${polish.label}` : ACTION[action].say(label), words = noteSays(note) ? plain(note) : ''
      const sent = await host.send({
        theme: host.dark() ? 'dark' : 'light',
        viewport: { w: innerWidth, h: innerHeight, phone: innerWidth < 640 },
        comments: [{ route: `${to.proto}/${to.variant}`, text: words ? `${say}: ${words}` : say, action, ...(polish ? { polishSkill: polish.key } : {}), ...noteImages(note), ...(words && note.tags.length ? { tags: note.tags } : {}), ...(action === 'pick' && words ? { note: words } : {}) }],
      })
      const item: Item = { id: uid(), proto: to.proto, variant: to.variant, n: 0, shots: note.shots, body: words ? note.body : [], tags: words ? note.tags : [], action, ...(polish ? { polishLabel: sent.results[0]?.polishLabel ?? polish.label } : {}), at: Date.now(), sent: { batch: sent.id, i: 1 } }
      set(s => ({ items: s.items.some(i => i.sent?.batch === sent.id && i.sent.i === 1) ? s.items : [...s.items, item] }))
      const r = sent.results[0]
      if (!r?.failed) return
      if (r.nothing) throw new Error(`${label} isn’t picked any more, so there was nothing to take back.`)
      if (r.marked) throw new Error(`Picked ${label}, but your requests still change the variant they did (${r.failed}). ${host.agentName?.() ?? 'Agent'} is told.`)
      throw new Error(`Couldn’t ${action === 'pick' ? `pick ${label}` : 'take the pick back'}: ${r.failed}. ${host.agentName?.() ?? 'Agent'} is told.`)
    },
    /**
     * More variants of a prototype, a request of its own (action more-variants, on the prototype, not
     * a variant): `count` new directions, the note as its words. It joins the list as already sent,
     * on no variant. Throws with the server's reason.
     */
    async moreVariants(proto: string, count: number, note: Note = { body: [], tags: [] }) {
      const words = noteSays(note) ? plain(note) : '', n = Math.max(1, Math.min(9, Math.round(count)))
      const say = `${n} more variant${n === 1 ? '' : 's'}`
      const sent = await host.send({
        theme: host.dark() ? 'dark' : 'light',
        viewport: { w: innerWidth, h: innerHeight, phone: innerWidth < 640 },
        comments: [{ route: proto, text: words ? `${say}: ${words}` : say, action: 'more-variants', count: n, ...noteImages(note), ...(words && note.tags.length ? { tags: note.tags } : {}) }],
      })
      const item: Item = { id: uid(), proto, variant: '', n: 0, shots: note.shots, body: words ? note.body : [], tags: words ? note.tags : [], action: 'more-variants', count: n, at: Date.now(), sent: { batch: sent.id, i: 1 } }
      set(s => ({ items: s.items.some(i => i.sent?.batch === sent.id && i.sent.i === 1) ? s.items : [...s.items, item] }))
    },
    /**
     * Generate copy options for the words highlighted on the design: a request of its own (action
     * copy-options, on the element they are in, the words and the optional note as its text), not the
     * whole variant's. It joins the list as already sent, with no pin. Throws with the server's reason.
     */
    async askCopy(target: Target, quote: string, note = '') {
      const p = get().place
      if (!p) throw new Error('Nothing to ask about here')
      const words = note.trim()
      const text = `Generate copy options for “${quote}”${words ? `: ${words}` : ''}`
      const sent = await host.send({
        theme: host.dark() ? 'dark' : 'light',
        viewport: { w: innerWidth, h: innerHeight, phone: p.phone },
        comments: [{ route: `${p.proto}/${p.variant}`, text, action: 'copy-options', target }],
      })
      const item: Item = { id: uid(), proto: p.proto, variant: p.variant, n: 0, body: [`“${quote}”${words ? ` · ${words}` : ''}`], tags: [], action: 'copy-options', target, at: Date.now(), sent: { batch: sent.id, i: 1 } }
      set(s => ({ items: s.items.some(i => i.sent?.batch === sent.id && i.sent.i === 1) ? s.items : [...s.items, item] }))
    },
    /**
     * An answer to Claude's reply on a comment (`id`, the thread's first): sent at once as a batch of
     * its own, as a decision is, so drafts still being written are left for their own send. It is on
     * what the comment is on (its element, spot, moment, layout), so the agent reads it in place and
     * Show on design still works, and it names the thread's last sent turn, whose reply it answers.
     * It joins the thread as already sent, with the comment's pin number and no pin of its own.
     * Throws with the server's reason; the words are the caller's to keep.
     */
    async followUp(id: string, note: Note, quote?: Quote) {
      const s = get(), root = s.items.find(i => i.id === id)
      if (!root || !noteSays(note)) return
      const words = withQuote(plain(note), quote)
      const last = threadOf(s.items, root).filter(i => i.sent).at(-1)
      if (!last?.sent) throw new Error('Send the comment first')
      const re = { batch: last.sent.batch, n: last.sent.i }
      const sent = await host.send({
        theme: host.dark() ? 'dark' : 'light',
        viewport: { w: innerWidth, h: innerHeight, phone: s.place?.phone ?? innerWidth < 640 },
        comments: [{
          // More variants is on the prototype, not a variant.
          route: root.variant ? routeOf(root) : root.proto,
          text: words,
          ...(note.tags.length ? { tags: note.tags } : {}),
          ...noteImages(note),
          ...(root.target?.point ? { point: root.target.point } : {}),
          ...(root.target?.region ? { region: root.target.region } : {}),
          ...(root.target ? { target: root.target } : {}),
          ...(root.target?.view ? { view: root.target.view } : {}),
          ...(root.time ? { at: root.time.at, ...(root.time.to !== undefined ? { to: root.time.to } : {}), take: root.time.take } : {}),
          re,
        }],
      })
      const item: Item = {
        id: uid(), proto: root.proto, variant: root.variant, ...(root.state ? { state: root.state } : {}), n: root.n, quote, body: note.body, tags: note.tags, shots: note.shots,
        ...(root.target ? { target: root.target } : {}), ...(root.time ? { time: root.time } : {}),
        at: Date.now(), sent: { batch: sent.id, i: 1 }, re: { id: root.id, batch: re.batch, i: re.n },
      }
      let removed = false
      set(x => {
        // Deleting the root while the request was in flight must not resurrect its follow-up.
        removed = !x.items.some(i => i.id === root.id)
        return removed ? {} : { items: x.items.some(i => i.sent?.batch === sent.id && i.sent.i === 1) ? x.items : [...x.items, item] }
      })
      if (removed) {
        try { await host.withdraw(sent.id, 1) }
        catch (e) {
          const error = `Could not withdraw deleted reply: ${e instanceof Error ? e.message : t('Could not send')}`
          set({ error })
          throw new Error(error)
        }
      }
    },
    clearError() { set({ error: '' }) },
    openSheet(open: boolean) { set({ sheet: open, ...(!open && { threadId: undefined }) }) },
    openIsland(open: boolean) { if (get().island !== open) set({ island: open, ...(!open && { threadId: undefined }) }) },
  }
  return act
}
export type Actions = ReturnType<typeof createActions>
export type { Ctx }
