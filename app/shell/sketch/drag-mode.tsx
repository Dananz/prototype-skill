import { t } from '../i18n'
import type { SketchApi, SketchState } from './index'

// This is a tool preference. Changing it never rewrites a selection or its history.
export function DragMode({ api, s }: { api: SketchApi, s: SketchState }) {
  return <div data-sketch-modes role="group" aria-label={t('Drag mode')}
    className="flex shrink-0 rounded-lg bg-zinc-500/10 p-0.5 text-xs font-semibold">
    {[false, true].map(absolute => <button key={String(absolute)}
      data-sketch-mode={absolute ? 'absolute' : 'grid'} aria-pressed={s.absolute === absolute}
      title={absolute ? t('Drag freely (absolute)') : t('Drag in layout')}
      disabled={s.sending || s.sent} onClick={() => api.setAbsolute(absolute)}
      className="h-7 rounded-md px-2 text-zinc-500 aria-pressed:bg-white aria-pressed:text-zinc-950 aria-pressed:shadow-sm dark:text-zinc-400 dark:aria-pressed:bg-zinc-700 dark:aria-pressed:text-white">
      {absolute ? t('Absolute') : t('Grid')}
    </button>)}
  </div>
}
