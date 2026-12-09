import { useEffect, useRef } from 'react'
import { ChevronDown } from 'lucide-react'

/**
 * CAMPAIGNS-COMPARE-FILTER-001 — the chart's «مقارنة مع» as one filter pill (Owner 2026-12-09 11:36: «ابيها فلتر … احترافي … بدل ما
 * تكون … ظاهرة»). The choices stay buttons, never a native list; the panel opens under the pointer and closes when it leaves (like the
 * budgets export menu), opens on a tap on touch, and closes on a pick, a press outside or Escape.
 */
export function CompareMenu({ options, value, onPick, color, ar }: {
  options: Array<{ key: string; label: string }>
  value: string | null
  onPick: (key: string | null) => void
  /** The compared line's colour, shown on the pill and on the chosen option. */
  color: string
  ar: boolean
}) {
  const ref = useRef<HTMLDetailsElement>(null)
  const timer = useRef<number | undefined>(undefined)
  // A click on a menu the mouse has already opened keeps it open (it would otherwise toggle it shut under the pointer).
  const hovered = useRef(false)
  const setOpen = (v: boolean) => { window.clearTimeout(timer.current); if (ref.current) ref.current.open = v }
  useEffect(() => {
    const away = (e: Event) => { if (ref.current?.open && !ref.current.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); window.clearTimeout(timer.current) }
  }, [])
  const chosen = options.find((o) => o.key === value) ?? null
  const pick = (key: string | null) => { onPick(key); setOpen(false) }
  const option = (key: string | null, label: string) => {
    const on = key === (chosen?.key ?? null)

    return (
      <button
        key={key ?? 'none'}
        type="button"
        role="menuitemradio"
        aria-checked={on}
        data-testid={`ads-manager-compare-${key ?? 'none'}`}
        onClick={() => pick(key)}
        className={`flex min-w-0 items-center gap-2 rounded-lg px-2.5 py-1.5 text-start text-xs font-semibold ${on ? 'bg-brand-500/10 text-text-primary' : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary'}`}
      >
        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: on && key ? color : 'var(--text-muted)' }} />
        <span className="truncate">{label}</span>
      </button>
    )
  }

  return (
    <details
      ref={ref}
      className="relative"
      data-testid="ads-manager-compare-menu"
      onPointerEnter={(e) => { if (e.pointerType === 'mouse') { hovered.current = true; setOpen(true) } }}
      onPointerLeave={(e) => { if (e.pointerType === 'mouse') { hovered.current = false; window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setOpen(false), 150) } }}
    >
      <summary
        onClick={(e) => { if (hovered.current) { e.preventDefault(); setOpen(true) } }}
        data-testid="ads-manager-compare-menu-open"
        className={`inline-flex cursor-pointer list-none items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${chosen ? 'border-brand-500 bg-brand-500/10 text-text-primary' : 'border-border text-text-muted hover:text-text-primary'}`}
      >
        <span className="text-text-muted">{ar ? 'مقارنة مع' : 'Compare with'}</span>
        {chosen && <span className="h-2 w-2 rounded-full" style={{ background: color }} />}
        <span>{chosen ? chosen.label : (ar ? 'بدون' : 'None')}</span>
        <ChevronDown className="h-3 w-3 text-text-muted" aria-hidden />
      </summary>
      {/* The space above the panel is padding, not margin, so the mouse crosses into it without leaving the menu. */}
      <div className="absolute start-0 top-full z-30 w-72 pt-1 max-sm:fixed max-sm:inset-x-4 max-sm:top-auto max-sm:w-auto">
        <div role="menu" aria-label={ar ? 'مقارنة مع' : 'Compare with'} className="grid grid-cols-2 gap-0.5 rounded-xl border border-border bg-surface p-1">
          {option(null, ar ? 'بدون مقارنة' : 'No comparison')}
          {options.map((o) => option(o.key, o.label))}
        </div>
      </div>
    </details>
  )
}
