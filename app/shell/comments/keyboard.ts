// How much of the layout viewport lies outside the visible area while a phone is typing.
// Safari can pan the viewport as it opens the keyboard, moving the top and bottom together.
import { useEffect, useState } from 'react'

const NONE = { top: 0, bottom: 0 }

export function useKeyboardInsets(on: boolean) {
  const [insets, setInsets] = useState(NONE)
  useEffect(() => {
    const vv = window.visualViewport
    if (!on || !vv) { setInsets(NONE); return }
    const f = () => {
      // Rects in the drawer are relative to the scrolled layout viewport. Safari may also
      // report that page scroll in offsetTop while its keyboard is moving.
      const offset = vv.pageTop - window.scrollY
      const top = Math.max(0, Math.round(offset))
      const bottom = Math.max(0, Math.round(window.innerHeight - (offset + vv.height)))
      setInsets(current => current.top === top && current.bottom === bottom ? current : { top, bottom })
    }
    f()
    vv.addEventListener('resize', f)
    vv.addEventListener('scroll', f)
    window.addEventListener('scroll', f, { passive: true })
    return () => { vv.removeEventListener('resize', f); vv.removeEventListener('scroll', f); window.removeEventListener('scroll', f) }
  }, [on])
  return insets
}

export function useKeyboard(on: boolean) {
  return useKeyboardInsets(on).bottom
}
