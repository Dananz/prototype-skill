import { createElement } from 'react'
import { t } from './i18n'

export function levelLabel(level?: number) {
  const name = level && ['', 'Exact', 'Rearranged', 'Extended', 'Restyled', 'Free'][level]
  return name ? `${level} · ${t(name)}` : ''
}

const badge = 'max-w-full shrink-0 truncate rounded-md bg-zinc-900/[.05] px-1.5 py-0.5 text-[11px] font-medium leading-4 text-zinc-600 dark:bg-white/[.08] dark:text-zinc-300'
export function Level({ level }: { level?: number }) {
  return level ? createElement('span', { 'data-level': level, className: badge }, levelLabel(level)) : null
}
export function levelHtml(level?: number) {
  return level ? `<span data-level="${level}" class="${badge}">${levelLabel(level)}</span>` : ''
}
