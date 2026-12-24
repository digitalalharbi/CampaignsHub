import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

/*
 * REPORTS-MENU-FIT-001 (Owner 2026-12-25 01:29 «اجزاء كبيرة مثل القائمة المنسدلة عند التمرير سوا بالمتصفح او الجوال») — the reports
 * page's own small menu. Measured once it opens: under the button when there is room, above it when there is not, and moved along the
 * edge so it never leaves the screen; as wide as its items and no wider, on a phone too (no sheet across the screen). Opens on hover
 * with a mouse and on a tap on touch; closes on a pick, a press outside, Escape, a scroll or the pointer leaving it.
 *
 * The campaigns and budgets pages keep their own `HoverMenu`, unchanged.
 */

const EDGE = 8
const GAP = 4

/** Where a panel of `size` goes for a button at `rect`: below, else above, else the side with more room; never past an edge. */
export function placeMenu(
  rect: { top: number; bottom: number; left: number; right: number },
  size: { width: number; height: number },
  vw: number,
  vh: number,
  rtl: boolean,
): { top: number; left: number; maxHeight: number } {
  const below = vh - rect.bottom - GAP - EDGE
  const above = rect.top - GAP - EDGE
  const down = size.height <= below || below >= above
  const room = down ? below : above
  const height = Math.min(size.height, room)
  const top = down ? rect.bottom + GAP : rect.top - GAP - height
  const start = rtl ? rect.right - size.width : rect.left
  const left = Math.max(EDGE, Math.min(start, vw - size.width - EDGE))

  return { top, left, maxHeight: room }
}

export function FitMenu({ summary, summaryClassName, label, testid, summaryTestid, children }: {
  summary: ReactNode
  summaryClassName: string
  label: string
  testid: string
  summaryTestid: string
  children: (close: () => void) => ReactNode
}) {
  const ref = useRef<HTMLDetailsElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const timer = useRef<number | undefined>(undefined)
  const hovered = useRef(false)
  const [open, setOpenState] = useState(false)
  const [place, setPlace] = useState<{ top: number; left: number; maxHeight: number } | null>(null)

  const setOpen = (v: boolean) => {
    window.clearTimeout(timer.current)
    if (!ref.current) return
    ref.current.open = v
    setPlace(null)
    setOpenState(v)
  }
  const close = () => setOpen(false)

  useLayoutEffect(() => {
    if (!open || !ref.current || !panel.current) return
    const r = ref.current.querySelector('summary')?.getBoundingClientRect() ?? ref.current.getBoundingClientRect()
    const p = panel.current.getBoundingClientRect()
    setPlace(placeMenu(r, { width: p.width, height: p.height }, window.innerWidth, window.innerHeight, getComputedStyle(ref.current).direction === 'rtl'))
  }, [open])

  useEffect(() => {
    const away = (e: Event) => { if (ref.current?.open && !ref.current.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    const scroll = (e: Event) => { if (ref.current?.open && !ref.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', esc)
    window.addEventListener('scroll', scroll, true)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('pointerdown', away)
      document.removeEventListener('keydown', esc)
      window.removeEventListener('scroll', scroll, true)
      window.removeEventListener('resize', close)
      window.clearTimeout(timer.current)
    }
  }, [])

  return (
    <details
      ref={ref}
      className="relative min-w-0"
      data-testid={testid}
      onToggle={() => { if (ref.current && ref.current.open !== open) setOpen(ref.current.open) }}
      onClick={(e) => e.stopPropagation()}
      onPointerEnter={(e) => { if (e.pointerType === 'mouse') { hovered.current = true; window.clearTimeout(timer.current); if (!ref.current?.open) setOpen(true) } }}
      onPointerLeave={(e) => { if (e.pointerType === 'mouse') { hovered.current = false; window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setOpen(false), 180) } }}
    >
      <summary
        onClick={(e) => { if (hovered.current) { e.preventDefault(); if (!ref.current?.open) setOpen(true) } }}
        data-testid={summaryTestid}
        aria-label={label}
        className={`flex cursor-pointer list-none items-center [&::-webkit-details-marker]:hidden ${summaryClassName}`}
      >
        {summary}
      </summary>
      {/* Always in the document, as the other menus are: a closed <details> does not draw it. */}
      <div
        ref={panel}
        role="menu"
        aria-label={label}
        className="fixed z-50 w-max max-w-[min(17rem,calc(100vw-16px))] overflow-y-auto rounded-xl border border-border bg-surface p-1"
        style={place === null ? { top: 0, left: 0, visibility: open ? 'hidden' : undefined } : { top: place.top, left: place.left, maxHeight: place.maxHeight }}
      >
        {children(close)}
      </div>
    </details>
  )
}
