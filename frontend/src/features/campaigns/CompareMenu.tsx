import { HoverMenu, MenuChoice } from './HoverMenu'

/**
 * CAMPAIGNS-COMPARE-FILTER-001 — the chart's «مقارنة مع» as one filter pill (Owner 2026-12-09 11:36: «ابيها فلتر … احترافي … بدل ما
 * تكون … ظاهرة»). The choices stay buttons, never a native list; the panel is the page's one menu (`HoverMenu`).
 */
export function CompareMenu({ options, value, onPick, color, ar }: {
  options: Array<{ key: string; label: string }>
  value: string | null
  onPick: (key: string | null) => void
  /** The compared line's colour, shown on the pill and on the chosen option. */
  color: string
  ar: boolean
}) {
  const chosen = options.find((o) => o.key === value) ?? null
  const dot = (on: boolean, key: string | null) => (
    <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: on && key ? color : 'var(--text-muted)' }} />
  )

  return (
    <HoverMenu
      testid="ads-manager-compare-menu"
      summaryTestid="ads-manager-compare-menu-open"
      label={ar ? 'مقارنة مع' : 'Compare with'}
      summaryClassName={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${chosen ? 'border-brand-500 bg-brand-500/10 text-text-primary' : 'border-border text-text-muted hover:text-text-primary'}`}
      summary={<>
        <span className="text-text-muted">{ar ? 'مقارنة مع' : 'Compare with'}</span>
        {chosen && <span className="h-2 w-2 rounded-full" style={{ background: color }} />}
        <span>{chosen ? chosen.label : (ar ? 'بدون' : 'None')}</span>
      </>}
    >
      {(close) => (
        <div className="grid grid-cols-2 gap-0.5">
          {[{ key: null as string | null, label: ar ? 'بدون مقارنة' : 'No comparison' }, ...options].map((o) => {
            const on = o.key === (chosen?.key ?? null)
            return (
              <MenuChoice key={o.key ?? 'none'} on={on} testid={`ads-manager-compare-${o.key ?? 'none'}`} onClick={() => { onPick(o.key); close() }}>
                {dot(on, o.key)}
                <span className="truncate">{o.label}</span>
              </MenuChoice>
            )
          })}
        </div>
      )}
    </HoverMenu>
  )
}
