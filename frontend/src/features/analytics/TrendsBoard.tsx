import { Info } from 'lucide-react'
import { Delta, deltaOf } from '@/components/ui/Delta'
import { MetricTable } from '@/components/ui/MetricTable'
import { ChartCard } from './charts'
import { SPECS } from './metricCatalog'
import type { Summary } from './api'
import { Num } from '@/components/ui/Num'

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

const COMPARE_RULE = (ar: boolean) => (ar
  ? 'تُقارن الفترة بفترة سابقة مساوية لها في عدد الأيام، وتُترك المقارنة فارغة عند غياب بيانات الفترة السابقة.'
  : 'The period is compared with an equal-length previous period; the comparison stays empty when that period has no data.')

export function TrendsBoard({ rows, ar = false, title, testId = 'trends-board' }: { rows: TrendRow[]; ar?: boolean; title?: string; testId?: string }) {
  if (rows.length === 0) return null
  const T = (a: string, e: string) => (ar ? a : e)
  const hasBefore = rows.some((r) => r.before !== null)

  return (
    <ChartCard
      title={title ?? T('المقارنات والاتجاهات', 'Comparisons and trends')}
      action={
        // The comparison's rule is a mark with its sentence on hover, never a line of text under the table (Owner 2026-12-23 22:00).
        <span data-testid={`${testId}-rule`} title={COMPARE_RULE(ar)} aria-label={COMPARE_RULE(ar)} className="inline-grid cursor-help text-text-muted"><Info size={14} aria-hidden /></span>
      }
    >
      <div data-testid={testId}>
        <MetricTable
          head={[T('المؤشر', 'Metric'), T('الفترة الحالية', 'This period'), ...(hasBefore ? [T('الفترة السابقة', 'Previous period')] : []), T('التغير', 'Change')]}
          rows={rows.map((r) => [
            <span key="l" data-testid={`${testId}-row-${r.metric}`} className="font-semibold text-text-primary">{r.label}</span>,
            <Num key="n" className="tnum font-bold text-text-primary">{r.now ?? '—'}</Num>,
            ...(hasBefore ? [<Num key="b" className="tnum text-text-secondary">{r.before ?? '—'}</Num>] : []),
            r.change === null ? <span key="c" className="text-text-muted">—</span> : <Delta key="c" metric={r.metric} change={r.change} direction={r.direction} ar={ar} />,
          ])}
        />
      </div>
    </ChartCard>
  )
}
