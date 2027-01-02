import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { t } from '../i18n'
import { call, type Design, type Target } from './comments'
import { anchorOf } from './pins'
import { Icon } from './ui'

/** Bound uploads before the first POST, including annotations and pasted images. */
export async function compress(source: string | File) {
  const img = new Image()
  img.src = typeof source === 'string' ? source : URL.createObjectURL(source)
  try {
    await img.decode()
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')!
    for (let side = 1800; side >= 240; side *= .75) {
      const k = Math.min(1, side / Math.max(img.width, img.height))
      canvas.width = Math.max(1, Math.round(img.width * k))
      canvas.height = Math.max(1, Math.round(img.height * k))
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      const jpg = canvas.toDataURL('image/jpeg', .86)
      if (jpg.length <= 165000) return jpg
    }
    throw new Error('Image too large')
  } finally { if (typeof source !== 'string') URL.revokeObjectURL(img.src) }
}

/** Capture only the design (never its surrounding viewer or discussion). */
export async function captureDesign(design: Design | null, target?: Target) {
  const mount = design?.mount()
  const root = mount?.firstElementChild as HTMLElement | null
  if (!mount || !root) throw new Error('No design')
  const el = target ? anchorOf(mount, target) : root
  if (!el) throw new Error('Missing target')
  const { domToCanvas } = await import('modern-screenshot')
  const r = root.getBoundingClientRect(), b = el.getBoundingClientRect()
  const scale = Math.min(2, 6000 / Math.max(root.offsetWidth, root.offsetHeight))
  const full = await domToCanvas(root, { scale, width: root.offsetWidth, height: root.offsetHeight, timeout: 8000,
    drawImageInterval: 0, features: { restoreScrollPosition: true }, backgroundColor: document.documentElement.classList.contains('dark') ? '#09090b' : 'white' })
  const k = full.width / r.width, pad = target?.rect ? 0 : 48
  const [x, y, w, h] = target?.rect ?? [0, 0, 100, 100]
  const l = Math.max(0, b.left - r.left + x * b.width / 100 - pad)
  const top = Math.max(0, b.top - r.top + y * b.height / 100 - pad)
  const out = document.createElement('canvas')
  out.width = Math.max(1, Math.min(r.width - l, b.width * w / 100 + 2 * pad) * k)
  out.height = Math.max(1, Math.min(r.height - top, b.height * h / 100 + 2 * pad) * k)
  out.getContext('2d')!.drawImage(full, -l * k, -top * k)
  return out.toDataURL()
}

export function Picture({ id, position }: { id: string; position: number }) {
  const [src, set] = useState('')
  const [open, show] = useState(false)
  useEffect(() => {
    let live = true
    call('api/comments/' + encodeURIComponent(id) + '/images/' + position).then(r => {
      const url = r.body?.image
      if (live && typeof url === 'string' && url.startsWith('data:image/jpeg;base64,')) set(url)
    }).catch(() => {})
    return () => { live = false }
  }, [id, position])
  return <button data-img disabled={!src} onClick={e => { e.stopPropagation(); show(!open) }}>
    {src ? <img className="h-16 rounded-lg" alt={t('Attached image')} src={src} /> : <Icon name="picture" />}
    {open && createPortal(<div data-image-view role="dialog" className="fixed inset-0 z-[300] grid place-items-center bg-black/85 p-5 text-white" onKeyDown={e => { if (e.key === 'Escape') show(false) }}>
      <button autoFocus aria-label={t('Close')} className="absolute end-4 top-4 p-2"><Icon name="close" /></button>
      <img src={src} className="max-h-[90dvh] max-w-full" alt={t('Attached image')} />
    </div>, document.body)}
  </button>
}
