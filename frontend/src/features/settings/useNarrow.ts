import { useEffect, useState } from 'react'

/**
 * Below this card width a matrix becomes a list: on a phone a many-column table would scroll sideways.
 * Measured on the card, not the window, so the same rule holds beside the account menu and on a tablet.
 * Shared by the personal notifications page and the team's «من يصله ماذا».
 */
export const NARROW_PX = 600

export function useNarrow(el: HTMLElement | null, below: number = NARROW_PX): boolean {
  const [narrow, setNarrow] = useState(false)
  useEffect(() => {
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(([e]) => setNarrow(e.contentRect.width < below))
    ro.observe(el)
    return () => ro.disconnect()
  }, [el, below])
  return narrow
}
