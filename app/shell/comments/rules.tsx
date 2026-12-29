import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { rtl, t } from '../i18n'
import { post } from '../transport'
import type { Subject } from './decide'
import { Icon } from './ui'

type Rule = { scope: string; when: 'always' | 'build'; text: string; label?: string }
type Change = { before?: Rule; after?: Rule }
const project = '_project'
const button = 'inline-flex min-h-8 min-w-8 items-center justify-center gap-1.5 rounded-lg px-2 text-[13px] font-medium disabled:opacity-50 [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11'
const quiet = button + ' text-zinc-600 hover:bg-zinc-900/5 dark:text-zinc-300 dark:hover:bg-white/10'
const primary = button + ' bg-proto-primary px-3! text-proto-primary-fg hover:bg-proto-primary-hover'
const hint = 'text-xs leading-4 text-zinc-600 dark:text-zinc-400'

export function Rules({ subject, sheet, back }: { subject: Subject; sheet: boolean; back: () => void }) {
  const route = subject.proto + '/' + subject.variant
  const [rules, setRules] = useState<Rule[] | null>(null)
  const [draft, setDraft] = useState<Rule>()
  const [original, setOriginal] = useState<Rule>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [stale, setStale] = useState(false)
  const [message, setMessage] = useState('')
  const [deleting, setDeleting] = useState(false)
  const heading = useRef<HTMLButtonElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const open = (rule?: Rule, when: Rule['when'] = 'always') => {
    setError(''); setMessage(''); setDeleting(false)
    setOriginal(rule)
    setDraft(rule ?? { scope: subject.proto, when, text: '' })
  }
  async function load(change?: Change, signal?: AbortSignal) {
    setBusy(true); setError(''); setMessage('')
    try {
      const res = await post('rules', { route, change }, signal)
      if (res.status === 409) { setStale(true); setError(t('This rule changed elsewhere. Reload to see the latest version.')); return }
      if (res.status === 422) { setError(t('Check the Markdown in .proto/rules, then try again.')); return }
      if (!res.ok) throw Error()
      const body = await res.json()
      if (signal?.aborted || !Array.isArray(body.rules)) throw Error()
      setRules(body.rules)
      setStale(false); setDeleting(false); setDraft(undefined); setOriginal(undefined)
      if (change) setMessage(change.after ? t('Rule saved') : t('Rule deleted'))
      else if (!body.rules.length) open()
    } catch {
      if (!signal?.aborted) setError(change ? t('Could not save the rule. Try again.') : t('Could not load rules.'))
    } finally { if (!signal?.aborted) setBusy(false) }
  }
  useEffect(() => {
    const controller = new AbortController()
    void load(undefined, controller.signal)
    return () => controller.abort()
  }, [route])
  const editing = !!draft
  useLayoutEffect(() => {
    if (editing && !sheet) input.current?.focus()
    else heading.current?.focus()
  }, [editing, sheet])
  const close = () => {
    if (busy && draft) return
    if (deleting) return setDeleting(false)
    if (!draft || !rules?.length) return back()
    if (stale) { void load(); return }
    setDraft(undefined); setError('')
  }
  const text = draft?.text.trim().replace(/\s*[\r\n\t\u2028\u2029]+\s*/g, ' ')
  const save = () => {
    if (draft && text && !busy && !stale && !deleting) void load({ before: original, after: { ...draft, text } })
  }
  const keys = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close() }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); e.stopPropagation(); save() }
  }
  const scopes = [[project, t('Project')], [subject.proto, t('Prototype')], [route, subject.label]]
  const phases = [['always', t('Always')], ['build', t('Build only')]] as const
  const segment = 'flex gap-0.5 rounded-[10px] bg-black/[.05] p-0.5 dark:bg-white/[.07]'
  const choice = button + ' min-w-0 flex-1 px-1! text-xs text-zinc-600 hover:text-zinc-900 aria-pressed:bg-white aria-pressed:text-zinc-900 aria-pressed:shadow-sm dark:text-zinc-300 dark:hover:text-white dark:aria-pressed:bg-zinc-700 dark:aria-pressed:text-white'
  const explanation = (when: Rule['when']) => when === 'always' ? t('For every edit and the final app.') : t('For the final app. The prototype stays as it is.')
  return (
    <div data-rules onKeyDown={keys} className={sheet ? 'px-3 pb-1' : 'p-2'}>
      <div className="mb-2 flex items-center gap-1">
        <button ref={heading} data-rules-back aria-label={t('Back')} onClick={close} className={quiet}><Icon name="left" /></button>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold">{draft ? original ? t('Edit rule') : t('New rule') : t('Rules')}</h3>
          <p className={hint + ' truncate'}><bdi dir="ltr">{subject.label}</bdi> <bdi>{subject.name}</bdi></p>
        </div>
        {!draft && rules && <button data-rule-add className={button + ' text-sky-700 hover:bg-sky-500/10 dark:text-sky-400'} onClick={() => open()}><Icon name="plus" />{t('Add rule')}</button>}
      </div>
      {error && <div role="alert" className="mb-2 rounded-lg bg-rose-500/10 px-2.5 py-2 text-xs text-rose-700 dark:text-rose-300">{error}
        {(stale || !rules) && <button className={quiet} disabled={busy} onClick={() => void load()}>{stale ? t('Reload') : t('Retry')}</button>}
      </div>}
      {!rules ? busy && <p className={hint}>{t('Loading…')}</p> : draft ? (
        <div className="space-y-3 px-1 pb-1">
          <div>
            <div role="group" aria-label={t('When to apply')} className={segment}>
              {phases.map(([when, name]) => <button key={when} data-rule-when={when} aria-pressed={draft.when === when} disabled={busy} onClick={() => setDraft({ ...draft, when })} className={choice}>{name}</button>)}
            </div>
            <p className={hint + ' mt-1.5 px-1'}>{explanation(draft.when)}</p>
          </div>
          <textarea ref={input} data-rule-text aria-label={t('Rule text')} dir={rtl && !draft.text ? 'rtl' : 'auto'}
            rows={3} value={draft.text} disabled={busy} onChange={e => setDraft({ ...draft, text: e.target.value })}
            placeholder={draft.when === 'always' ? t('Animate every entrance and exit.') : t('On iOS, use native components.')}
            className="block w-full resize-none rounded-xl bg-zinc-900/[.035] px-3 py-2 text-start text-[13px] leading-5 outline-none ring-1 ring-inset ring-black/10 focus:ring-proto-primary-ring dark:bg-white/[.06] dark:ring-white/15 [@media(pointer:coarse)]:text-base" />
          <div>
            <p className="mb-1.5 px-1 text-xs font-medium">{t('Applies to')}</p>
            <div role="group" aria-label={t('Applies to')} className={segment}>
              {scopes.map(([scope, name]) => <button key={scope} data-rule-scope={scope} aria-pressed={draft.scope === scope} disabled={busy} onClick={() => setDraft({ ...draft, scope })} className={choice}><bdi dir="auto">{name}</bdi></button>)}
            </div>
            <p className={hint + ' mt-1.5 px-1'}>{draft.scope === project ? t('Every prototype in this project.') : draft.scope === route ? t('Only {v} and versions made from it.', { v: subject.label }) : t('All variants of this prototype, including new ones.')}</p>
          </div>
          <div className="flex items-center justify-end gap-1 border-t border-black/[.06] pt-2 dark:border-white/10">
            {deleting ? <>
              <span className="me-auto ps-1 text-xs font-medium">{t('Delete this rule?')}</span>
              <button className={quiet} disabled={busy} onClick={() => setDeleting(false)}>{t('Cancel')}</button>
              <button className={button + ' bg-rose-600 text-white'} disabled={busy} data-rule-confirm onClick={() => void load({ before: original })}>{t('Delete')}</button>
            </> : <>
              {original && <button className={quiet + ' me-auto hover:text-rose-600'} data-rule-delete aria-label={t('Delete rule')} disabled={busy || stale} onClick={() => setDeleting(true)}><Icon name="trash-simple" /></button>}
              <button className={quiet} onClick={close} disabled={busy}>{t('Cancel')}</button>
              <button className={primary} data-rule-save disabled={busy || stale || !text} onClick={save}>{busy ? t('Saving…') : t('Save')}</button>
            </>}
          </div>
        </div>
      ) : (
        <div className="space-y-3 px-1 pb-1">
          {phases.map(([when, name]) => {
            const entries = rules.filter(r => r.when === when)
            return <section key={when} data-rule-group={when}>
              <h4 className="px-1 text-[13px] font-semibold">{name}</h4>
              <p className={hint + ' px-1 pt-0.5'}>{explanation(when)}</p>
              <div className="mt-1.5 divide-y divide-black/[.06] overflow-hidden rounded-xl bg-zinc-900/[.04] dark:divide-white/10 dark:bg-white/[.06]">
                {entries.map(rule => {
                  const scope = scopes.find(([id]) => id === rule.scope)?.[1]
                  return <button key={rule.scope + ':' + rule.text} data-rule-edit={rule.scope} disabled={!scope} onClick={() => open(rule)}
                    className="flex min-h-11 w-full items-center gap-2 px-3 py-2 text-start enabled:hover:bg-black/[.04] dark:enabled:hover:bg-white/5">
                    <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                      <span className="block text-[11px] font-medium text-sky-700 dark:text-sky-400">{scope || t('From {name}', { name: rule.label })}</span>
                      <span className="block text-[13px] leading-5" data-own-side dir="auto">{rule.text}</span>
                    </span>
                    {scope && <Icon name="share-pencil" className="size-3.5 text-zinc-500 dark:text-zinc-400" />}
                  </button>
                })}
                {!entries.length && <button data-rule-new={when} className={quiet + ' w-full justify-start!'} onClick={() => open(undefined, when)}><Icon name="plus" />{t('Add rule')}</button>}
              </div>
            </section>
          })}
          {message && <p role="status" className="flex items-center gap-1.5 px-1 text-xs text-emerald-700 dark:text-emerald-400"><Icon name="check-simple" />{message}</p>}
        </div>
      )}
    </div>
  )
}
