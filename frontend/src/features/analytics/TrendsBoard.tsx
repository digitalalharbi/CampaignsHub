import { Delta, deltaOf } from '@/components/ui/Delta'
import { ChartCard } from './charts'
import { SPECS } from './metricCatalog'
import type { Summary } from './api'

/**
 * TRENDS-BOARD-001 (Owner 2026-12-18) — «المقارنات والاتجاهات»: the period against the equal period before it, drawn the same everywhere.
 *
 * Each row is a figure, its previous figure and a stock-style change pill, green or red by what the figure MEANS (a falling cost is
 * green, a rising one red; spend, where neither direction is news, stays neutral). A figure nobody reported — or a previous
 * period with no data — is drawn «—» and carries no pill: absence is never turned into a zero or a fall.
 */
export interface TrendRow {
  /** The catalogue key: it decides which direction is good. */
  metric: string
  label: string
  now: string | null
  before: string | null
  /** A fraction (0.12 = +12%), or null when there is nothing to compare. */
  change: number | null
  /** For a figure the catalogue does not carry: which way is the win. */
  direction?: { invertGood?: boolean; neutral?: boolean }
}

/** Rows for the standard metrics, from one summary answer — the analytics page and a live report both build them here. */
export function trendRowsFromSummary(summary: Pick<Summary, 'current' | 'previous' | 'delta' | 'reported'> | undefined, keys: string[], ar: boolean, currency: string | null): TrendRow[] {
  if (!summary) return []
  return keys.flatMap((key) => {
    const spec = SPECS[key]
    if (!spec) return []
    const cur = (summary.current as unknown as Record<string, number | null | undefined>)[key]
    const prev = (summary.previous as unknown as Record<string, number | null | undefined>)[key]
    const sent = spec.derived || summary.reported?.[key] !== false
    const now = sent && typeof cur === 'number' ? spec.format(cur, currency) : null
    const before = sent && typeof prev === 'number' && prev !== 0 ? spec.format(prev, currency) : null
    const given = (summary.delta as Record<string, number | null | undefined> | undefined)?.[key]
    const change = now === null ? null : typeof given === 'number' ? given : deltaOf(cur, prev)

    return now === null ? [] : [{ metric: key, label: ar ? spec.label.ar : spec.label.en, now, before, change }]
  })
}

export function TrendsBoard({ rows, ar = false, title, testId = 'trends-board' }: { rows: TrendRow[]; ar?: boolean; title?: string; testId?: string }) {
  if (rows.length === 0) return null
  const T = (a: string, e: string) => (ar ? a : e)
  const hasBefore = rows.some((r) => r.before !== null)

  return (
    <ChartCard title={title ?? T('المقارنات والاتجاهات', 'Comparisons and trends')}>
      <div className="overflow-x-auto" data-testid={testId}>
        <table className="w-full min-w-[22rem] border-separate border-spacing-0 text-sm">
          <thead>
            <tr className="text-xs text-text-muted">
              <th scope="col" className="rounded-s-xl bg-surface-secondary px-3 py-2 text-start font-semibold">{T('المؤشر', 'Metric')}</th>
              <th scope="col" className="bg-surface-secondary px-2 py-2 text-center font-semibold">{T('الفترة الحالية', 'This period')}</th>
              {hasBefore && <th scope="col" className="bg-surface-secondary px-2 py-2 text-center font-semibold">{T('الفترة السابقة', 'Previous period')}</th>}
              <th scope="col" className="rounded-e-xl bg-surface-secondary px-2 py-2 text-center font-semibold">{T('التغير', 'Change')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.metric} data-testid={`${testId}-row-${r.metric}`} className="transition-colors hover:bg-surface-secondary/60">
                <th scope="row" className="border-b border-border px-3 py-3 text-start font-semibold text-text-primary">{r.label}</th>
                <td className="tnum border-b border-border px-2 py-3 text-center font-bold text-text-primary" dir="ltr">{r.now ?? '—'}</td>
                {hasBefore && <td className="tnum border-b border-border px-2 py-3 text-center text-text-secondary" dir="ltr">{r.before ?? '—'}</td>}
                <td className="border-b border-border px-2 py-3 text-center">
                  {r.change === null ? <span className="text-text-muted">—</span> : <Delta metric={r.metric} change={r.change} direction={r.direction} ar={ar} />}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-text-muted">{T('تُقارن الفترة بفترة سابقة مساوية لها في عدد الأيام، وتُترك المقارنة فارغة عند غياب بيانات الفترة السابقة.', 'The period is compared with an equal-length previous period; the comparison stays empty when that period has no data.')}</p>
    </ChartCard>
  )
}
