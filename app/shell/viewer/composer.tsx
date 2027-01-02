import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ShotEditor } from '../comments/shot'
import { rtl, t } from '../i18n'
import { drafts, useTalk, uuid, type Draft, type Here, type Target } from './comments'
import { labelOf, targetOf } from './pins'
import { Icon } from './ui'
import { captureDesign, compress } from './attachment'
import { Quote } from './conversation'

type Query = { start: number; end: number; term: string }

/** Search the open design only. Never instantiate a second copy of a live design's controls. */
function elements(mount: HTMLElement | null | undefined, term: string) {
  if (!mount) return []
  const results: Element[] = []
  const walker = mount.ownerDocument.createTreeWalker(mount, NodeFilter.SHOW_ELEMENT)
  let seen = 0
  while (walker.nextNode() && seen++ < 2500 && results.length < 36) {
    const el = walker.currentNode as Element
    if (el.matches('script, style, path, defs, [hidden], [aria-hidden=true]')) continue
    if (el.children.length === 1 && !el.hasAttribute('aria-label') && !el.matches('button,a')) continue
    const label = labelOf(el)
    if (!label.toLocaleLowerCase().includes(term.toLocaleLowerCase())) continue
    if (!el.textContent?.trim() && !el.matches('[aria-label], img, input, button')) continue
    const r = el.getBoundingClientRect()
    if (r.width && r.height) results.push(el)
  }
  if (!term) {
    const groups = results.filter(el => el === mount.firstElementChild || el.matches('article,li,button,[role=button]') && el.childElementCount > 1)
    if (groups.length > 1) return groups.slice(0, 8)
  }
  return results.sort((a, b) => labelOf(a).length - labelOf(b).length)
}

// Render small, inert previews only for the initial suggestions. Search results stay text-only.
export function MentionPreview({ source }: { source: Element }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let disposed = false
    const node = source as HTMLElement
    const { offsetWidth: width, offsetHeight: height } = node
    if (!width || !height) return
    import('modern-screenshot').then(async ({ domToCanvas }) => {
      if (disposed) return
      const shot = await domToCanvas(node, { width, height, scale: Math.min(1, 214 / width, 114 / height), timeout: 1800 })
      const canvas = ref.current
      if (!canvas || disposed) return
      canvas.width = shot.width; canvas.height = shot.height
      canvas.getContext('2d')?.drawImage(shot, 0, 0)
    }).catch(() => {})
    return () => { disposed = true }
  }, [source])
  return <canvas ref={ref} aria-hidden />
}

export function Composer({ here, pins, counter, onSent }: { here: Here; pins: boolean; counter: ReactNode; onSent: () => void }) {
  const talk = useTalk()
  const { expanded, placing, thread, pinMode } = talk
  const key = drafts.key(here.variant) + (thread ? '|' + thread : '')
  const [draft, set] = useState<Draft>(() => drafts.get(key))
  const latest = useRef(draft)
  const { text, target, tags = [], pictures = [] } = draft
  const [error, warn] = useState('')
  const [busy, wait] = useState(false)
  const [sent, confirm] = useState(false)
  useEffect(() => {
    if (!sent) return
    const timer = setTimeout(() => confirm(false), 2200)
    return () => clearTimeout(timer)
  }, [sent])
  const [editor, edit] = useState<{ src: string; index?: number }>()
  const [query, search] = useState<Query>()
  const [index, light] = useState(0)
  const area = useRef<HTMLTextAreaElement>(null)
  const upload = useRef<HTMLInputElement>(null)
  const caret = useRef<number | null>(null)
  const canPick = pins && talk.reach
  const candidates = useMemo(() => query ? elements(talk.design.current?.mount(), query.term) : [], [query])
  useEffect(() => {
    if (!expanded && !query) return
    const outside = (e: Event) => {
      const el = e.target as Element
      if (el.closest?.('[data-viewer-bar], [data-shot-editor], [data-target-tools], [data-pin], [data-image-view]')) return
      search(undefined)
      if (!talk.pinMode && !talk.thread) talk.expand(false)
    }
    document.addEventListener('pointerdown', outside, true)
    return () => document.removeEventListener('pointerdown', outside, true)
  }, [expanded, query, talk.pinMode, talk.thread])
  const quote = draft.quote && talk.notes.find(n => n.id === draft.quote)
  const update = (patch: Partial<Draft>) => {
    const next = { ...latest.current, id: undefined, ...patch }
    latest.current = next
    drafts.set(key, next); set(next); warn('')
  }
  useLayoutEffect(() => {
    if (talk.quote) update({ quote: talk.quote })
  }, [talk.quote])
  useLayoutEffect(() => {
    if (!placing || placing.variant !== here.variant) return
    const { target, tag } = placing
    if (tag === undefined) update({ target })
    else {
      const refs = tags.slice()
      refs[tag] = target
      update({ tags: refs })
    }
    talk.expand(true)
    if (target.kind === 'region' && !placing.trail?.length) void capture(target)
  }, [placing])
  useLayoutEffect(() => {
    const el = area.current!
    el.style.height = 'auto'
    el.style.height = (expanded ? Math.max(52, el.scrollHeight) : 40) + 'px'
    if (caret.current !== null) {
      el.setSelectionRange(caret.current, caret.current)
      caret.current = null
    }
  }, [text, expanded, query])

  function begin(tag?: number, chosen?: Target) {
    if (tag !== undefined && tag >= 12) { warn(t('Up to 12 elements')); return }
    area.current?.blur()
    search(undefined)
    talk.tag(tag)
    talk.setPinMode(true)
    if (chosen && talk.design.current) talk.setPlacing({ target: chosen, variant: here.variant, where: talk.design.current.where, tag })
  }
  function choose(el?: Element) {
    const design = talk.design.current, m = design?.mount()
    if (!query || !design || !m) return
    caret.current = query.start
    update({ text: text.slice(0, query.start) + text.slice(query.end) })
    const slot = target || thread || tags.length ? tags.length : undefined
    if (!el) return begin(slot)
    const b = el.getBoundingClientRect()
    const ref = targetOf(m, el, b.left + b.width / 2, b.top + b.height / 2, design.view())
    const existing = tags.findIndex(tag => tag.path === ref.path)
    begin(target?.path === ref.path ? undefined : existing >= 0 ? existing : slot, ref)
  }
  function change(el: HTMLTextAreaElement) {
    const end = el.selectionStart, text = el.value
    update({ text })
    const match = canPick && text.slice(0, end).match(/(?:^|[^\p{L}\p{N}_.+\-])@([^\s@]*)$/u)
    light(0)
    search(match ? { term: match[1], start: end - match[1].length - 1, end } : undefined)
  }
  async function attach(files: File[]) {
    if (busy) return
    wait(true); talk.expand(true)
    const room = 6 - pictures.length
    try {
      for (const file of files.filter(f => f.type.startsWith('image/')).slice(0, room)) {
        const src = await compress(file)
        update({ pictures: [...(latest.current.pictures || []), src] })
      }
      if (files.length > room) warn(t('Up to six images'))
    } catch { warn(t('Could not attach image')) } finally { wait(false) }
  }
  async function capture(ref?: Target) {
    if (pictures.length >= 6) { warn(t('Up to six images')); return }
    wait(true)
    try { edit({ src: await captureDesign(talk.design.current, ref) }) }
    catch { warn(t('Could not capture design')) } finally { wait(false) }
  }
  const canSend = !busy && !!(text.trim() || pictures.length || tags.length)
  async function send() {
    if (!canSend) return
    const id = draft.id || uuid()
    update({ id }); wait(true)
    const root = talk.notes.find(n => n.id === thread)
    const result = await talk.add(id, here.variant, text.trim(), root?.target || target || null, thread, { tags, pictures, quote: quote ? quote.id : undefined })
    wait(false)
    if (!result.ok && result.refused) { drafts.forget(id); update({}); warn(result.why); return }
    talk.reveal(null)
    set({ text: '' }); latest.current = { text: '' }
    talk.setPinMode(false); search(undefined)
    if (!result.ok) { if (!thread) talk.setOpen(true); warn(result.why) }
    else if (!thread) { area.current?.blur(); talk.expand(false); confirm(true) }
    onSent()
  }
  const pickButton = canPick && <button data-pin-toggle className="discussion-tool" aria-label={t('Select an element or point')} aria-pressed={pinMode}
    onClick={() => pinMode ? talk.setPinMode(false) : begin(thread ? tags.length : undefined)}>
    <Icon name={matchMedia('(pointer: coarse)').matches ? 'touchElement' : 'pickElement'} className="size-5" />
  </button>
  return <div className="discussion-compose" data-pin-composer={placing ? '' : undefined}
    onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); void attach([...e.dataTransfer.files]) }}
    onPaste={e => { if (e.clipboardData.files.length) { e.preventDefault(); void attach([...e.clipboardData.files]) } }}>
    {sent && !expanded && !talk.open && !pinMode && <span role="status" className="discussion-sent">{t('Comment added')}</span>}
    {query && <div data-mentions onMouseDown={e => e.preventDefault()}>
      <div className="flex items-center justify-between">
        <button data-pick-mention onClick={() => choose()}><Icon name="pickElement" />{t('Pick on design')}</button>
        <button aria-label={t('Close')} onClick={() => search(undefined)}><Icon name="x" /></button>
      </div>
      <div role="listbox" className="flex gap-1.5 overflow-x-auto">
        {candidates.map((el, i) => <button role="option" aria-selected={i === index} key={i} onMouseEnter={() => light(i)} onClick={() => choose(el)}>
          {!query.term && i < 8 && <MentionPreview source={el} />}
          <span className="truncate">{labelOf(el)}</span>
        </button>)}
      </div>
    </div>}
    {pinMode && !placing && <div className="flex items-center gap-2 px-2 py-1 text-sm">
      <button aria-label={t('Cancel')} onClick={() => talk.setPinMode(false)}><Icon name="x" /></button>
      {matchMedia('(pointer: coarse)').matches ? t('Tap to select, hold to pin') : t('Click an element or drag to select an area')}
    </div>}
    {error && <p data-comment-error role="alert" className="px-2 py-1 text-xs text-red-500">{error}</p>}
    {expanded && !talk.told && <p data-told className="px-2 pb-1 text-xs text-zinc-500 dark:text-zinc-300">{t('Everyone with this link sees your name and comments.')}</p>}
    <div className="discussion-row">
      {!expanded && pickButton}
      <div className="discussion-input">
        {expanded && <>
          {quote && <Quote note={quote} remove={() => update({ quote: undefined })} />}
          {(target || tags.length > 0 || pictures.length > 0) && <div className="discussion-tokens">
            {[...(target ? [target] : []), ...tags].map((ref, i) => {
              const slot = i - (target ? 1 : 0)
              return <span key={i} data-target-chip>
                <button disabled={!canPick} onClick={() => begin(slot < 0 ? undefined : slot, ref)}>
                  <Icon name={slot >= 0 ? 'tag' : ref.kind === 'point' ? 'pin' : 'selection'} />
                  <bdi className="truncate">{ref.kind === 'point' ? t('Pin') : ref.label || t('Element')}</bdi>
                </button>
                <button aria-label={t('Remove target')} onClick={() => {
                  talk.setPinMode(false); talk.reveal(null)
                  update(slot < 0 ? { target: undefined } : { tags: tags.filter((_, j) => j !== slot) })
                }}><Icon name="x" /></button>
              </span>
            })}
            {pictures.map((src, i) => <span key={i} className="relative">
              <button onClick={() => edit({ index: i, src })}><img className="h-12 w-[72px] rounded-lg object-cover" alt={t('Edit image')} src={src} /></button>
              <button aria-label={t('Remove image')} className="absolute -end-1 -top-1 rounded-full bg-zinc-800 p-0.5 text-white" onClick={() => update({ pictures: pictures.filter((_, j) => i !== j) })}><Icon name="x" /></button>
            </span>)}
          </div>}
        </>}
        <textarea data-comment-field data-reply-box={thread ? '' : undefined} ref={area} rows={1} dir={text ? 'auto' : undefined}
          aria-label={t('Comment on #{n}', { n: here.n })} placeholder={thread ? t('Reply in thread…') : expanded ? t('Write a comment…') : t('Comment on the design…')}
          readOnly={busy} value={text} onChange={e => change(e.currentTarget)} onFocus={() => {
            if (!thread && talk.open) talk.setOpen(false)
            talk.reveal(placing?.target || target || null)
            talk.setPinMode(false); talk.expand(true)
          }} onBlur={() => {
            if (!latest.current.text && !latest.current.target && !latest.current.pictures?.length && !latest.current.tags?.length && !thread && !query) talk.expand(false)
          }}
          onKeyDown={e => {
            if (e.nativeEvent.isComposing) return
            if (query) {
              if (e.key === 'Escape') { search(undefined); return }
              if (['ArrowDown','ArrowUp','ArrowLeft','ArrowRight'].includes(e.key)) {
                e.preventDefault()
                const next = Math.max(0, Math.min(candidates.length - 1, index + ((e.key === 'ArrowDown' || e.key === (rtl ? 'ArrowLeft' : 'ArrowRight')) ? 1 : -1)))
                light(next)
                document.querySelectorAll('[data-mentions] [role=option]')[next]?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
                return
              }
              if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); choose(candidates[index]); return }
            }
            if (e.key === 'Enter' && !e.shiftKey && (e.ctrlKey || e.metaKey || !matchMedia('(pointer: coarse)').matches)) { e.preventDefault(); void send() }
          }} />
        {expanded && <div className="discussion-tools" onPointerDown={e => e.preventDefault()}>
          {pickButton}
          {canPick && <button className="discussion-tool" aria-label={t('Tag an element')} aria-expanded={!!query} data-tag onClick={() => {
            const el = area.current!
            el.focus({ preventScroll: true })
            light(0); search(query ? undefined : { term: '', start: el.selectionStart, end: el.selectionStart })
          }}><Icon name="tag" className="size-5" /></button>}
          <button className="discussion-tool" disabled={busy} aria-label={t('Attach image')} onClick={() => upload.current?.click()}><Icon name="picture" className="size-5" /></button>
          {canPick && <button className="discussion-tool" data-camera disabled={busy} aria-label={t('Capture and annotate')} onClick={() => void capture(placing?.target || target)}><Icon name="camera" className="size-5" /></button>}
          <button className="discussion-tool" data-send data-reply-send={thread ? '' : undefined} aria-label={t('Send')} disabled={!canSend} onClick={send}><Icon name="send" className="size-5" /></button>
        </div>}
      </div>
      {!talk.open && !pinMode && counter}
    </div>
    <input ref={upload} hidden type="file" accept="image/*" multiple onChange={e => { void attach([...(e.target.files || [])]); e.target.value = '' }} />
    {editor && createPortal(<div data-shot-editor dir={rtl ? 'rtl' : 'ltr'}><ShotEditor src={editor.src} onCancel={() => edit(undefined)} onDone={async src => {
      wait(true)
      try {
        const picture = await compress(src)
        update({ pictures: editor.index === undefined ? [...pictures, picture] : pictures.map((p, i) => i === editor.index ? picture : p) })
        talk.expand(true); edit(undefined)
      } catch { warn(t('Could not attach image')) } finally { wait(false) }
    }} /></div>, document.body)}
  </div>
}
