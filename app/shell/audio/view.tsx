import { useEffect, useState, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import play from '@phosphor-icons/core/assets/fill/play-fill.svg?raw'
import pause from '@phosphor-icons/core/assets/fill/pause-fill.svg?raw'
import waveform from '@phosphor-icons/core/assets/bold/waveform-bold.svg?raw'
import repeat from '@phosphor-icons/core/assets/regular/repeat.svg?raw'
import reset from '@phosphor-icons/core/assets/regular/arrow-counter-clockwise.svg?raw'
import download from '@phosphor-icons/core/assets/regular/download-simple.svg?raw'
import { rtl, t } from '../i18n'
import { createPlayer, type Preview } from './engine.mjs'

type Clip = { name: string; file: string; src: string }
const player = createPlayer()
if (import.meta.hot) import.meta.hot.dispose(player.dispose)
// Reusing the same file across the gallery and its detail page keeps the playhead.
// Leaving it must also silence a repeat when the playback controls disappear.
export function followAudio(sources: (string | undefined)[]) {
  const { src } = player.get()
  if (src && !sources.includes(src)) player.reset()
}
const idle = player.get()
const useClip = (src: string) => useSyncExternalStore(player.subscribe, () => player.get().src === src ? player.get() : idle)

export function AudioIcon({ svg = waveform }: { svg?: string }) {
  return <span aria-hidden="true" className="inline-grid size-5 shrink-0 place-items-center [&>svg]:size-full" dangerouslySetInnerHTML={{ __html: svg }} />
}

export function AudioButton({ clip, small }: { clip: Clip; small?: boolean }) {
  const state = useClip(clip.src)
  const label = state.error ? t('Cannot play this file') : state.playing ? t('Pause {name}', { name: clip.name }) : t('Play {name}', { name: clip.name })
  return <button type="button" data-audio-play={clip.file} aria-label={label} title={label}
    onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); player.toggle(clip.src) }}
    className={'grid shrink-0 place-items-center rounded-full ' + (small ? 'size-7 [&_span]:size-4 [@media(pointer:coarse)]:size-9 ' : 'size-11 ') +
      (state.error ? 'text-red-600 dark:text-red-300' : state.playing || state.time ? 'bg-proto-primary text-white' :
        (small ? 'text-zinc-500 dark:text-zinc-300 ' : 'bg-proto-primary-soft text-proto-primary-soft-fg ') + 'hover:bg-proto-primary hover:text-white')}>
    <AudioIcon svg={state.playing ? pause : play} />
  </button>
}

const tool = 'grid size-10 shrink-0 place-items-center rounded-full hover:bg-zinc-900/5 dark:hover:bg-white/10'
function Loop() {
  const on = useSyncExternalStore(player.subscribe, () => player.get().loop)
  return <button type="button" data-audio-repeat aria-label={t('Repeat audio')} title={t('Repeat audio')} aria-pressed={on}
    className={tool + (on ? ' bg-proto-primary-soft text-proto-primary-soft-fg' : '')} onClick={() => player.loop(!on)}>
    <AudioIcon svg={repeat} />
  </button>
}

export function AudioTools() {
  return <div className="flex items-center">
    <Loop />
    <button type="button" className={tool} aria-label={t('Reset playback')} title={t('Reset playback')} onClick={player.reset}><AudioIcon svg={reset} /></button>
  </div>
}

export function Transport({ clip, large = false }: { clip: Clip; large?: boolean }) {
  const [info, setInfo] = useState<Preview | null>()
  const state = useClip(clip.src)
  useEffect(() => {
    let live = true
    setInfo(undefined)
    player.preview(clip.src).then(p => { if (live) setInfo(p) }, () => { if (live) setInfo(null) })
    return () => { live = false }
  }, [clip.src])
  const progress = info ? state.time / info.duration * 100 : 0
  const wave = <svg className="size-full" viewBox="0 0 384 48" preserveAspectRatio="none" aria-hidden="true">
    <path d={info?.path ?? 'M0 24h384'} stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
  </svg>
  return <div dir="ltr" data-audio-player={clip.file} data-playing={state.playing} data-time={state.time.toFixed(2)}
    className={'flex min-w-0 items-center gap-2 @xl/sounds:gap-3 ' + (large ? 'flex-wrap justify-center gap-4' : '')}>
    {large && <button type="button" className={tool} aria-label={t('Restart audio')} onClick={() => player.play(clip.src)}><AudioIcon svg={reset} /></button>}
    <AudioButton clip={clip} />
    <button type="button" disabled={!info} aria-label={t('Play from waveform, {name}', { name: clip.name })}
      className={'relative min-w-0 cursor-crosshair text-zinc-500 hover:text-indigo-500 dark:text-zinc-400 ' + (large ? 'order-first h-32 w-full @xl/sounds:h-48' : 'h-11 flex-1 @xl/sounds:h-14')}
      onClick={e => {
        const rect = e.currentTarget.getBoundingClientRect()
        if (info) player.play(clip.src, e.detail ? info.duration * (e.clientX - rect.left) / rect.width : 0)
      }}>
      {wave}
      {(state.playing || progress > 0) && <>
        <span className="absolute inset-0 text-proto-primary dark:text-indigo-300" style={{ clipPath: 'inset(0 ' + (100 - progress) + '% 0 0)' }}>{wave}</span>
        <span className="absolute inset-y-1 w-0.5 bg-proto-primary dark:bg-indigo-300" style={{ left: progress + '%' }} />
      </>}
    </button>
    {large && <Loop />}
    <span className={'text-xs tabular-nums text-zinc-500 dark:text-zinc-400 ' + (large ? 'w-full text-center' : '')}>
      {info && (large ? player.clock(state.time, info.duration) + ' / ' + player.clock(info.duration) : player.clock(state.playing || state.time ? state.time : info.duration, info.duration))}
    </span>
    {(info === null || state.error) && <span dir="auto" role="alert" className="text-xs text-red-700 dark:text-red-300">{t('Cannot play this file')}</span>}
  </div>
}

export function SoundPage({ clip }: { clip: Clip }) {
  return <main dir={rtl ? 'rtl' : 'ltr'} className="@container/sounds grid min-h-full place-items-center bg-white text-zinc-900 dark:bg-zinc-950 dark:text-white">
    <section className="w-full min-w-0 max-w-[840px] px-6 py-10 @xl/sounds:px-12">
      <header className="mb-8 flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <h1 dir="auto" className="text-3xl font-semibold [overflow-wrap:anywhere]">{clip.name}</h1>
          <p className="mt-1 text-sm text-zinc-500 [overflow-wrap:anywhere] dark:text-zinc-400"><bdi>{clip.file}</bdi></p>
        </div>
        <a className={tool} download={clip.file} href={clip.src} aria-label={t('Download audio')}><AudioIcon svg={download} /></a>
      </header>
      <Transport clip={clip} large />
    </section>
  </main>
}

// Vue variants use the same shell player and playback state.
export function mountSound(host: HTMLElement, clip: Clip) {
  const root = createRoot(host)
  root.render(<SoundPage clip={clip} />)
  return () => root.unmount()
}
