import { Icon } from '../comments/ui'
import { t } from '../i18n'
import type { SketchApi, SketchState } from './index'

// This is a tool preference. Changing it never rewrites a selection or its history.
export function DragMode({ api, s }: { api: SketchApi, s: SketchState }) {
  return <div data-sketch-modes role="group" aria-label={t('Drag mode')}
    className="flex shrink-0 rounded-lg bg-zinc-500/10 p-0.5">
    {[false, true].map(absolute => <button key={String(absolute)}
      data-sketch-mode={absolute ? 'absolute' : 'grid'} aria-pressed={s.absolute === absolute}
      aria-label={absolute ? t('Drag freely (absolute)') : t('Drag in layout')}
      title={absolute ? t('Drag freely (absolute)') : t('Drag in layout')}
      disabled={s.sending || s.sent} onClick={() => api.setAbsolute(absolute)}
      className="grid h-7 w-8 place-items-center rounded-md text-zinc-500 hover:bg-zinc-500/10 aria-pressed:bg-white aria-pressed:text-zinc-950 aria-pressed:shadow-sm dark:text-zinc-400 dark:aria-pressed:bg-zinc-700 dark:aria-pressed:text-white">
      <Icon name={absolute ? 'arrows-out-cardinal' : 'map'} className="size-5" />
    </button>)}
  </div>
}
