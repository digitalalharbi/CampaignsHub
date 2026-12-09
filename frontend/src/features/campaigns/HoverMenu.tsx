import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'

/**
 * CAMPAIGNS-FILTERS-PILLS-001 — one menu for every choice on the campaigns page (Owner 2026-12-09: no list anywhere; a menu
 * opens under the pointer and closes when it leaves, like the budgets export menu).
 *
 * The panel is `position: fixed`, placed from the pill's own box when it opens, so a menu inside a clipped card (the figures
 * over the chart) is never cut and never runs past the screen's edge. On a phone it is a sheet at the foot of the screen.
 * Opens on hover with a mouse, on a tap on touch; closes on a pick, a press outside, Escape or a scroll.
 */
export function HoverMenu({ summary, summaryClassName, label, testid, summaryTestid, width = 288, chevron = true, children }: {
  summary: ReactNode
  summaryClassName: string
  /** The menu's accessible name. */
  label: string
  testid: string
  summaryTestid: string
  /** The panel's width in px on a wide screen. */
  width?: number
  chevron?: boolean
  children: (close: () => void) => ReactNode
}) {
  const ref = useRef<HTMLDetailsElement>(null)
  const timer = useRef<number | undefined>(undefined)
  // A click on a menu the mouse has already opened keeps it open (it would otherwise toggle it shut under the pointer).
  const hovered = useRef(false)
  const [place, setPlace] = useState<{ top: number; left: number; width: number; sheet: boolean } | null>(null)

  const measure = () => {
    const el = ref.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const vw = window.innerWidth
    if (vw < 640) {
      setPlace({ top: 0, left: 12, width: vw - 24, sheet: true })
      return
    }
    const w = Math.min(width, vw - 16)
    const rtl = getComputedStyle(el).direction === 'rtl'
    const start = rtl ? r.right - w : r.left
    setPlace({ top: r.bottom, left: Math.max(8, Math.min(start, vw - w - 8)), width: w, sheet: false })
  }
  const setOpen = (v: boolean) => {
    window.clearTimeout(timer.current)
    if (!ref.current) return
    if (v) measure()
    ref.current.open = v
  }
  const close = () => setOpen(false)

  useEffect(() => {
    const away = (e: Event) => { if (ref.current?.open && !ref.current.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    const scroll = (e: Event) => { if (ref.current?.open && !ref.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', esc)
    window.addEventListener('scroll', scroll, true)
    return () => {
      document.removeEventListener('pointerdown', away)
      document.removeEventListener('keydown', esc)
      window.removeEventListener('scroll', scroll, true)
      window.clearTimeout(timer.current)
    }
  }, [])

  return (
    <details
      ref={ref}
      className="relative min-w-0"
      data-testid={testid}
      onToggle={() => { if (ref.current?.open) measure() }}
      onClick={(e) => e.stopPropagation()}
      onPointerEnter={(e) => { if (e.pointerType === 'mouse') { hovered.current = true; setOpen(true) } }}
      onPointerLeave={(e) => { if (e.pointerType === 'mouse') { hovered.current = false; window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setOpen(false), 150) } }}
    >
      <summary
        onClick={(e) => { if (hovered.current) { e.preventDefault(); setOpen(true) } }}
        data-testid={summaryTestid}
        className={`flex cursor-pointer list-none items-center gap-1.5 [&::-webkit-details-marker]:hidden ${summaryClassName}`}
      >
        {summary}
        {chevron && <ChevronDown className="h-3 w-3 shrink-0 text-text-muted" aria-hidden />}
      </summary>
      {/* The space above the panel is padding, not margin, so the mouse crosses into it without leaving the menu. */}
      <div
        className="fixed z-50 pt-1"
        style={place === null ? undefined : place.sheet
          ? { left: place.left, width: place.width, bottom: 12 }
          : { top: place.top, left: place.left, width: place.width }}
      >
        <div role="menu" aria-label={label} className="rounded-xl border border-border bg-surface p-1">
          {children(close)}
        </div>
      </div>
    </details>
  )
}

/** One choice in a menu: a button, the chosen one marked, never a list row. */
export function MenuChoice({ on, onClick, testid, children, muted = false }: {
  on: boolean
  onClick: () => void
  testid: string
  children: ReactNode
  /** Offered but empty (an objective with no campaign in the period). */
  muted?: boolean
}) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={on}
      data-testid={testid}
      onClick={onClick}
      className={`flex min-w-0 items-center gap-2 rounded-lg px-2.5 py-1.5 text-start text-xs font-semibold ${on ? 'bg-brand-500/10 text-text-primary' : muted ? 'text-text-muted hover:bg-surface-hover' : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary'}`}
    >
      {children}
    </button>
  )
}
