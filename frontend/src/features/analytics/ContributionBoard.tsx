import { useState, type ReactNode } from 'react'
import { ArrowDown, Eye, EyeOff, Star } from 'lucide-react'
import { Donut } from './StoreDonut'
import { ChartCard } from './charts'

/**
 * CONTRIBUTION-BOARD-001 (Owner 2026-12-18) — a ring and a ranked table as ONE component.
 *
 * The ring is the part-to-whole of the figure you chose; the table ranks the same parts and carries a performance bar under the
 * chosen column. Pressing a column header changes both the order and the ring's figure, pressing a legend entry takes a part in or
 * out of the reading. The same board answers «platforms», «content types», «budgets», «traffic sources» and «order sources»:
 * a surface hands it rows and the figures it has, nothing else.
 *
 * A figure nobody reported is `null`: drawn «—», with no bar, never counted as zero, and left out of the ring's total.
 */
export interface ContribMetric {
  key: string
  label: string
  /** How the figure is written. */
  format: (v: number) => string
  /** Additive figures (spend, results, sales) can be a ring; a ratio (ROAS, CPA) cannot, and keeps the ring on the last additive one. */
  additive?: boolean
  /** A lower figure is the better one (cost per result): the bar is drawn from the best, not from the largest. */
  lowerIsBetter?: boolean
}

export interface ContribRow {
  key: string
  label: string
  color: string
  /** A platform logo or any mark, drawn beside the name. */
  mark?: ReactNode
  values: Record<string, number | null | undefined>
}

export function ContributionBoard({
  title,
  ringTitle,
  rows,
  metrics,
  defaultMetric,
  ar = false,
  testId = 'contribution-board',
  nameLabel,
  totalLabel,
  sort: controlledSort,
  onSort,
}: {
  title?: string
  ringTitle?: string
  rows: ContribRow[]
  metrics: ContribMetric[]
  defaultMetric?: string
  ar?: boolean
  testId?: string
  nameLabel: string
  totalLabel?: string
  /** Controlled by the host when it draws its own metric chips. */
  sort?: string
  onSort?: (key: string) => void
}) {
  const [ownSort, setOwnSort] = useState<string>(defaultMetric ?? metrics[0]?.key ?? '')
  const sort = controlledSort ?? ownSort
  const setSort = (k: string) => { setOwnSort(k); onSort?.(k) }
  const [off, setOff] = useState<Set<string>>(new Set())
  const [active, setActive] = useState<string | null>(null)
  const metric = metrics.find((m) => m.key === sort) ?? metrics[0]
  const ringMetric = metric?.additive ? metric : (metrics.find((m) => m.additive) ?? metric)
  if (!metric || !ringMetric || rows.length === 0) return null

  const live = rows.filter((r) => !off.has(r.key))
  const read = (r: ContribRow, k: string): number | null => (typeof r.values[k] === 'number' ? (r.values[k] as number) : null)
  const ordered = [...live].sort((a, b) => {
      const x = read(a, metric.key)
      const y = read(b, metric.key)
      if (x === null && y === null) return 0
      if (x === null) return 1
      if (y === null) return -1
      return metric.lowerIsBetter ? x - y : y - x
    })
  const measured = ordered.map((r) => read(r, metric.key)).filter((v): v is number => v !== null)
  const best = measured.length === 0 ? 0 : metric.lowerIsBetter ? Math.min(...measured) : Math.max(...measured)
  const worst = measured.length === 0 ? 0 : Math.max(...measured)
  const ringParts = live.flatMap((r) => { const v = read(r, ringMetric.key); return v !== null && v > 0 ? [{ key: r.key, label: r.label, value: v, color: r.color }] : [] })
  const ringTotal = ringParts.reduce((a, p) => a + p.value, 0)
  const T = (a: string, e: string) => (ar ? a : e)

  return (
    <div className="@container" data-testid={testId}>
      <div className="grid gap-4 @3xl:grid-cols-[minmax(0,17rem)_minmax(0,1fr)]">
        <ChartCard title={ringTitle ?? T('المساهمة', 'Contribution')}>
          <div className="flex flex-col items-center gap-3">
            <Donut
              testId={`${testId}-ring`}
              parts={ringParts}
              active={active}
              onActive={setActive}
              total={ringTotal > 0 ? ringMetric.format(ringTotal) : '—'}
              totalLabel={totalLabel ?? ringMetric.label}
            />
            <ul className="flex flex-wrap justify-center gap-1.5" data-testid={`${testId}-legend`}>
              {rows.map((r) => {
                const hidden = off.has(r.key)
                return (
                  <li key={r.key}>
                    <button
                      type="button"
                      aria-pressed={!hidden}
                      title={hidden ? T('إظهار', 'Show') : T('إخفاء', 'Hide')}
                      onClick={() => setOff((prev) => { const next = new Set(prev); if (next.has(r.key)) next.delete(r.key); else next.add(r.key); return next })}
                      onMouseEnter={() => !hidden && setActive(r.key)}
                      onMouseLeave={() => setActive(null)}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${hidden ? 'border-border text-text-muted line-through' : 'border-border bg-surface-secondary text-text-primary hover:border-brand-400'}`}
                    >
                      <span aria-hidden className="size-2.5 rounded-full" style={{ background: hidden ? 'var(--border)' : r.color }} />
                      {r.label}
                      {hidden ? <EyeOff size={11} aria-hidden /> : <Eye size={11} aria-hidden className="opacity-50" />}
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        </ChartCard>

        <ChartCard title={title ?? T('ترتيب الأداء', 'Performance ranking')}>
          <div className="overflow-x-auto" data-testid={`${testId}-table`}>
            <table className="w-full min-w-[26rem] border-separate border-spacing-0 text-sm">
              <thead>
                <tr className="text-xs text-text-muted">
                  <th scope="col" className="rounded-s-xl bg-surface-secondary px-3 py-2 text-start font-semibold">{nameLabel}</th>
                  {metrics.map((m, i) => (
                    <th key={m.key} scope="col" className={`bg-surface-secondary px-2 py-2 text-center font-semibold ${i === metrics.length - 1 ? 'rounded-e-xl' : ''}`} aria-sort={m.key === metric.key ? 'descending' : 'none'}>
                      <button type="button" onClick={() => setSort(m.key)} className={`inline-flex items-center gap-1 rounded-md px-1 py-0.5 transition-colors hover:text-text-primary ${m.key === metric.key ? 'font-bold text-text-primary' : ''}`}>
                        {m.key === metric.key && <ArrowDown size={12} aria-hidden />}
                        {m.label}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ordered.map((r) => (
                  <tr key={r.key} data-testid={`${testId}-row-${r.key}`} onMouseEnter={() => setActive(r.key)} onMouseLeave={() => setActive(null)} className={active === r.key ? 'bg-surface-secondary/60' : ''}>
                    <th scope="row" className="border-b border-border px-3 py-2.5 text-start font-semibold text-text-primary">
                      <span className="inline-flex items-center gap-2">
                        <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: r.color }} />
                        {r.mark}
                        <span className="truncate">{r.label}</span>
                        {measured.length > 1 && read(r, metric.key) === best && <Star size={12} className="shrink-0 fill-warning text-warning" aria-label={T('الأفضل', 'Best')} />}
                      </span>
                    </th>
                    {metrics.map((m) => {
                      const v = read(r, m.key)
                      const chosen = m.key === metric.key
                      const frac = chosen && v !== null && worst > 0 ? (m.lowerIsBetter ? (best > 0 && v > 0 ? best / v : 1) : v / (best || 1)) : 0
                      return (
                        <td key={m.key} className="border-b border-border px-2 py-2.5 text-center" data-testid={`${testId}-cell-${r.key}-${m.key}`}>
                          <span className={`tnum block ${chosen ? 'font-bold text-text-primary' : 'text-text-secondary'}`} dir="ltr">{v === null ? '—' : m.format(v)}</span>
                          {chosen && v !== null && (
                            <span aria-hidden className="mt-1 block h-1.5 overflow-hidden rounded-full bg-surface-secondary">
                              <span className="block h-full rounded-full transition-[width] duration-300" style={{ width: `${Math.max(frac * 100, 3)}%`, background: r.color }} />
                            </span>
                          )}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ChartCard>
      </div>
    </div>
  )
}
