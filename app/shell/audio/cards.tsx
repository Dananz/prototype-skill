import { useState } from 'react'
import { CARD_META, CARD_NAME, CARD_WORDS } from '../card-text'
import { t, tn } from '../i18n'
import type { Proto } from '../shell'
import { Ph } from '../tree/row'
import { numberOf } from '../variants'
import { AudioIcon, Transport } from './view'

export const audioOnly = (p: Proto) => p.variants.length > 0 && p.variants.every(v => v.audio)

export function AudioHeading({ p, on, toggle }: { p: Proto; on: boolean; toggle(): void }) {
  return <button type="button" data-gallery-card={p.id} aria-expanded={on} onClick={toggle}
    className={'col-span-full mb-3 flex min-h-14 min-w-0 items-center gap-3 rounded-xl bg-white px-3 py-2 text-start ring-1 dark:bg-zinc-900 ' + (on ? 'ring-sky-500' : 'ring-black/10 dark:ring-white/10')}>
    <span className="grid size-9 place-items-center rounded-lg bg-proto-primary-soft text-proto-primary-soft-fg"><AudioIcon /></span>
    <span className="min-w-0 flex-1">
      <span dir="auto" data-fit-name className="block truncate text-sm font-semibold">{p.title}</span>
      <span className="text-xs text-zinc-500 dark:text-zinc-400">{tn(p.variants.length, '1 audio file', '{n} audio files')}</span>
    </span>
    {p.picked && <Ph name="checkFill" className="size-4 text-emerald-500" />}
    <Ph name="caretDown" className={'size-4 ' + (on ? 'rotate-180' : '')} />
  </button>
}

export function AudioCards({ p, open, pick }: { p: Proto; open(route: string): void; pick(route: string): Promise<void> }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  async function choose(route: string) {
    setBusy(true)
    setError('')
    try { await pick(route) }
    catch (e) { setError(e instanceof Error ? e.message : t('Could not send')) }
    finally { setBusy(false) }
  }
  return <div className="@container/sounds">
    {error && <p role="alert" className="mb-2 text-sm text-rose-600 dark:text-rose-400">{error}</p>}
    <div className="grid grid-cols-1 gap-2.5 @xl/sounds:grid-cols-2 @xl/sounds:gap-4 @4xl/sounds:grid-cols-3">
      {p.variants.map(v => {
        const route = p.id + '/' + v.id, label = '#' + numberOf(v.id), chosen = p.picked === v.id
        const rec = !p.picked && p.recommend?.pick === v.id, take = p.recommend?.takes[v.id]
        return <article key={route} data-sound-card={route} data-rec-card={rec || undefined}
          className={'min-w-0 rounded-xl bg-white px-3 py-2.5 ring-1 @xl/sounds:p-4 dark:bg-zinc-900 ' +
            (chosen ? 'ring-2 ring-emerald-500' : 'ring-black/10 has-[[data-playing=true]]:ring-2 has-[[data-playing=true]]:ring-proto-primary-ring dark:ring-white/10')}>
          <div className="flex items-center gap-2 @xl/sounds:flex-col @xl/sounds:items-stretch">
            <div className="flex min-w-0 flex-1 items-center">
              <button type="button" data-gallery-option={route} onClick={() => open(route)} aria-label={t('Open {name}', { name: v.name })}
                className="min-h-11 min-w-0 flex-1 rounded-md text-start text-sm font-medium hover:text-proto-primary-soft-fg">
                <span className={CARD_META}><span className={CARD_NAME}>
                  <bdi className="text-xs text-zinc-500 dark:text-zinc-400">{label}</bdi>
                  <span data-fit-name dir="auto" className="truncate">{v.name}</span>
                </span>{rec && <Ph name="sparkle" className="size-3.5 text-indigo-500" />}</span>
                <span className="mt-0.5 block truncate text-xs text-zinc-500 dark:text-zinc-400"><bdi dir="ltr">{v.audio!.file}</bdi></span>
              </button>
              <button type="button" disabled={busy || chosen} onClick={() => choose(route)} aria-pressed={chosen}
                aria-label={chosen ? t('Picked #{n}', { n: numberOf(v.id) }) : t('Pick {v}', { v: label })}
                className={'grid size-9 shrink-0 place-items-center rounded-full hover:text-proto-primary ' + (chosen ? 'text-emerald-500' : 'text-zinc-400')}>
                <Ph name={chosen ? 'checkFill' : 'circle'} className="size-5" />
              </button>
            </div>
            <div className="w-[52%] @xl/sounds:w-full"><Transport clip={{ ...v.audio!, name: v.name }} /></div>
          </div>
          {take && <p data-rec-take dir="auto" className={'mt-2 text-xs text-zinc-500 dark:text-zinc-400 ' + CARD_WORDS}>{take}</p>}
        </article>
      })}
    </div>
  </div>
}
