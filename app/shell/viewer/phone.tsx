// A phone (under 640 px): one design at a time, filling the space between the header and the
// switcher, scrolling inside itself both ways. Nothing here takes a sideways swipe or wheel for
// itself, so the design's own carousels, wide tables and sliders keep every gesture; only the
// switcher changes the design, and exactly one design is mounted (a phone's memory, #136). A new
// design fades up from its top.
//
// A phone prototype is drawn as the owner sees it: laid out at its own screen's size, in the phone,
// the whole of it zoomed to fit. Laid out in the space there is, which is shorter than any phone, its
// parts would run into each other.
//
// With comments (phase 1) the bar under it is the comment row and the switcher sits above the bar;
// the design's pins are over it, and pin mode (the bar's Comment button) listens on the page.
import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { rtl } from '../i18n'
import { Jump } from './bar'
import { useTalk } from './comments'
import { PHONE } from './full'
import { Pins } from './pins'
import { Mounted, type Screen } from './ui'

const BEZEL = 10 // each side (full.tsx PHONE)
const PAD = 12 // around the phone: its buttons and shadow

export function Phone({ screens, i, go, step, root, row, screen }: {
  screens: Screen[]; i: number; go: (key: string) => void; step: (d: number) => void; root: RefObject<HTMLDivElement | null>
  /** The bar's comment row is under the design. */
  row: boolean
  /** A phone prototype's own screen; null fills the space there is. */
  screen: [number, number] | null
}) {
  const talk = useTalk()
  const box = useRef<HTMLDivElement>(null)
  const area = useRef<HTMLElement>(null)
  const [room, setRoom] = useState<[number, number] | null>(null)
  useLayoutEffect(() => {
    const el = area.current!
    const measure = () => setRoom(r => (r && r[0] === el.clientWidth && r[1] === el.clientHeight ? r : [el.clientWidth, el.clientHeight]))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const [w, h] = screen ?? [0, 0]
  const W = w + 2 * BEZEL, H = h + 2 * BEZEL
  const fit = screen && room ? Math.max(0.05, Math.min(1, (room[0] - 2 * PAD) / W, (room[1] - 2 * PAD) / H)) : 1
  // The screen's width in whole px, so the design measures exactly its screen (as in full.tsx).
  const z = screen ? Math.max(1, Math.round(w * fit)) / w : 1
  const s = screens[i]
  useLayoutEffect(() => {
    box.current?.scrollTo({ top: 0, left: 0 })
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
      box.current?.animate([{ opacity: 0, translate: '0 8px' }, { opacity: 1, translate: '0 0' }], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' })
  }, [s.key])
  const mount = useCallback(() => box.current?.querySelector<HTMLElement>('[data-mount]') ?? null, [])
  // Pin mode listens on the page: the design, and what it puts on the body.
  const at = useCallback(() => document, [])
  const view = useCallback(() => ({ size: 'phone', w: w || Math.round(innerWidth), h: h || Math.round(box.current?.clientHeight ?? innerHeight) }), [w, h])
  const design = (
    <>
      <div ref={box} data-scroll className="h-full overflow-auto overscroll-contain">
        <Mounted key={s.key} v={s.v} live />
      </div>
      {row && <Pins key={s.key} variant={s.key} mount={mount} kind="phone" pick={{ on: talk.pinMode, at, view }} scale={screen ? 1 / z : undefined} />}
    </>
  )
  const bottom = row ? 'bottom-[calc(max(12px,env(safe-area-inset-bottom))+96px)]' : 'bottom-[calc(max(12px,env(safe-area-inset-bottom))+40px)]'
  return (
    <>
      {screen ? (
        <section ref={area} aria-label={`#${s.n} ${s.name}`} className={`absolute inset-x-0 top-0 flex items-center justify-center overflow-hidden ${bottom}`}>
          <div data-device-frame="phone" data-land={w > h ? '' : undefined} className={PHONE} style={{ width: W, height: H, zoom: z }}>
            <div data-phone-screen="" className="relative h-full overflow-hidden bg-white dark:bg-zinc-950">
              {/* Its size said outright: the zoomed bezel is rounded to whole px, and what is left of the phone isn't quite the screen. */}
              <div className="relative" style={{ width: w, height: h }}>{design}</div>
            </div>
          </div>
        </section>
      ) : (
        <section ref={area} aria-label={`#${s.n} ${s.name}`} className={`absolute inset-x-3 top-0 overflow-hidden rounded-[18px] bg-white shadow-[0_20px_50px_-20px_rgba(0,0,0,.45)] ring-1 ring-zinc-900/10 dark:bg-zinc-950 dark:ring-white/10 ${bottom}`}>
          {design}
        </section>
      )}
      <div dir={rtl ? 'rtl' : 'ltr'} className={`absolute inset-x-0 z-10 flex h-7 justify-center transition-opacity duration-200 motion-reduce:transition-none ${row ? 'bottom-[calc(max(12px,env(safe-area-inset-bottom))+66px)]' : 'bottom-[max(12px,env(safe-area-inset-bottom))]'} ${talk.open || talk.expanded || talk.pinMode ? 'pointer-events-none opacity-0' : ''}`}>
        <Jump screens={screens} i={i} go={go} step={step} root={root} named />
      </div>
    </>
  )
}
