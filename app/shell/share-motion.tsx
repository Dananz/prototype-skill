// How the Share surfaces move: pages side by side on one track, parts that fold, a button whose words
// change in place, and a list that scrolls along with what unfolds in it. All CSS, so a change of mind
// half way turns a move around from where it is.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { rtl } from './i18n'

const GO = 'ease-[cubic-bezier(.32,.72,0,1)] motion-reduce:transition-none'

/** Opens and closes by its own height. What it holds is built the first time it opens, then kept. */
export function Fold({ open, children }: { open: boolean; children: ReactNode }) {
  const [seen, setSeen] = useState(open)
  if (open && !seen) setSeen(true)
  return (
    <div inert={!open} data-fold={open ? 'open' : 'closed'} className={`grid transition-[grid-template-rows,opacity] duration-[360ms] ${GO} ${open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr] opacity-0'}`}>
      <div className="min-h-0 min-w-0 overflow-hidden">{(open || seen) && children}</div>
    </div>
  )
}

/** One place, several faces, one shown: as wide as the widest, so nothing beside it moves. */
export function Swap({ at, faces }: { at: number; faces: ReactNode[] }) {
  return <span className="grid place-items-center">{faces.map((f, i) => (
    <span key={i} aria-hidden={i !== at} className={`inline-flex items-center justify-center gap-2 whitespace-nowrap transition-[opacity,transform] duration-200 [grid-area:1/1] motion-reduce:transition-none ${i === at ? '' : 'translate-y-1 opacity-0'}`}>{f}</span>
  ))}</span>
}

/**
 * Pages side by side; the track slides to the one at `at` and the height follows it. max: the most a
 * page can be, as a CSS length (it scrolls inside that). A page not shown can't be reached.
 */
export function Pages({ at, max, children }: { at: number; max: string; children: ReactNode[] }) {
  const refs = useRef<(HTMLDivElement | null)[]>([])
  const [height, setHeight] = useState<number>()
  const [moving, setMoving] = useState(false)
  const was = useRef(at)
  useLayoutEffect(() => {
    if (was.current !== at) { was.current = at; setMoving(true) }
    const el = refs.current[at]
    if (!el) return
    const measure = () => setHeight(el.offsetHeight)
    measure()
    const ro = new ResizeObserver(measure); ro.observe(el)
    const id = window.setTimeout(() => setMoving(false), 460)
    return () => { ro.disconnect(); clearTimeout(id) }
  }, [at])
  return (
    <div style={{ height }} className={`min-h-0 overflow-hidden ${moving ? `transition-[height] duration-[420ms] ${GO}` : ''}`}>
      <div className={`flex items-start transition-transform duration-[420ms] ${GO}`} style={{ transform: `translateX(${at * (rtl ? 100 : -100)}%)` }}>
        {children.map((c, i) => <div key={i} ref={el => { refs.current[i] = el }} inert={i !== at} className={`flex w-full shrink-0 flex-col transition-opacity duration-300 motion-reduce:transition-none ${i === at ? '' : 'opacity-0'}`} style={{ maxHeight: max }}>{c}</div>)}
      </div>
    </div>
  )
}

/** While `open` unfolds, the list around ref ([data-share-scroll]) scrolls just enough to keep its end in sight. A press or a wheel stops it. */
export function useFollow(ref: RefObject<HTMLElement | null>, open: boolean) {
  const was = useRef(open)
  useEffect(() => {
    if (was.current === open) return
    was.current = open
    const list = ref.current?.closest<HTMLElement>('[data-share-scroll]')
    if (!open || !list) return
    const end = performance.now() + 520
    let id = 0
    const stop = () => cancelAnimationFrame(id)
    const step = () => {
      const over = ref.current ? ref.current.getBoundingClientRect().bottom + 24 - list.getBoundingClientRect().bottom : 0
      if (over > .5) list.scrollTop += over
      if (performance.now() < end) id = requestAnimationFrame(step)
    }
    id = requestAnimationFrame(step)
    list.addEventListener('pointerdown', stop); list.addEventListener('wheel', stop, { passive: true })
    return () => { stop(); list.removeEventListener('pointerdown', stop); list.removeEventListener('wheel', stop) }
  }, [open])
}
