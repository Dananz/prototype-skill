import { useLayoutEffect, useRef } from 'react'

// Let CSS reverse an in-flight transition on reopen. An inert panel releases input
// immediately, then leaves the DOM as soon as its own transitions finish.
export function usePanel(open: boolean, exited: () => void) {
  const ref = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (open) return
    let live = true
    const transitions = ref.current?.getAnimations() ?? []
    Promise.allSettled(transitions.map(a => a.finished)).then(() => { if (live) exited() })
    return () => { live = false }
  }, [open, exited])
  return ref
}

export const propertyRow = 'grid grid-cols-[min(35%,5.75rem)_minmax(0,1fr)] items-start gap-2 text-left'
