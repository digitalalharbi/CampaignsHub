import { useMemo, useState, type ReactNode } from 'react'
import { Info } from 'lucide-react'
import { Num } from '@/components/ui/Num'
import { ContributionBoard, type ContribMetric, type ContribRow } from '@/features/analytics/ContributionBoard'
import { money, num, percent, ratio } from '@/features/analytics/format'
import { FormatComparisonStrip } from '@/features/reports/FormatComparisonStrip'
import { drawnTable, present } from '@/features/reports/formatStrip'
import { creativeKindLabel as kindName } from './creativeKind'
import type { FormatComparisonPayload, FormatComparisonRow } from './api'

/**
 * FORMAT-BOARD-001 (Owner 2026-12-18) — «مقارنة أنواع المحتوى» as the ONE contribution board, everywhere it is drawn.
 *
 * It was drawn twice, by two components with two sets of tests: bars one figure at a time in the report, and a donut, cards and a
 * table in Analytics. Now both are this: the ring is the types' share of the figure, the table carries every figure of the report's
 * own KPIs per type with a bar under the sorted one, a type is marked with its sample (creatives behind it, «small sample»), pressing a
 * type opens the host's drill-down (its content as cover cards in Analytics), and the objective switch reads the same figures for
 * one family at a time. A host adds only what it owns: the drill-down and where the coverage line goes.
 *
 * Accuracy rules carried over unchanged: a type that did not report a figure reads «—» (no bar, no zero), money is never drawn for a
 * reader the server cut it for, a share is stated only for counts and money, and the best type is named only where the figure has a
 * direction, at least two types answer and nothing ties.
 */

type Kind = 'money' | 'rate' | 'multiplier' | 'ratio' | 'count' | undefined

function figure(kind: Kind, value: number, currency: string | null): string {
  switch (kind) {
    case 'money': return money(value, currency)
    case 'rate': return percent(value, 1)
    case 'multiplier': return ratio(value)
    case 'ratio': return value.toFixed(2)
    default: return num(value)
  }
}

const SERIES = ['var(--brand-500)', 'var(--info)', 'var(--purple)', 'var(--teal)', 'var(--warning)', 'var(--text-muted)']
const RESULT_ROWS = new Set(['purchases', 'conversions', 'revenue', 'roas', 'cpa', 'leads', 'cpl', 'installs', 'cpi', 'add_to_cart', 'conversion_rate'])

function coverageLine(ar: boolean, creatives: number | null, withMetrics: number | null): string {
  if (creatives === null) return ''
  if (withMetrics !== null && withMetrics < creatives) {
    return ar ? `مبنية على ${withMetrics} من ${creatives} محتوى لها أرقام في هذه الفترة.` : `Built on ${withMetrics} of ${creatives} creatives with figures in this period.`
  }

  return ar ? `مبنية على ${creatives} محتوى.` : `Built on ${creatives} creatives.`
}

export function FormatBoard({
  data,
  ar,
  client,
  heading = true,
  framed = true,
  renderDrill,
}: {
  data: FormatComparisonPayload
  ar: boolean
  client: boolean
  heading?: boolean
  framed?: boolean
  /** The host's drill-down for one type (Analytics draws the type's content as cover cards). */
  renderDrill?: (row: FormatComparisonRow) => ReactNode
}) {
  const hidesMoney = client || data.spend_hidden === true
  const all = useMemo(() => drawnTable(data, hidesMoney), [data, hidesMoney])
  const currency = hidesMoney ? null : data.currency
  const families = useMemo(() => {
    const f = (data.objectives ?? []).filter((o) => o.family !== 'unknown' && (o.formats ?? []).length >= 2)

    return f.length >= 2 ? f : []
  }, [data.objectives])
  const [scope, setScope] = useState<string>('all')
  if (!all) return null

  const family = scope === 'all' ? null : (data.objectives ?? []).find((o) => o.family === scope) ?? null
  const read = (row: string, format: string): number | null => {
    if (!family) return all.cell(row, format)
    const f = (family.formats ?? []).find((x) => x.format === format) as unknown as { metrics?: Record<string, unknown> } & Record<string, unknown> | undefined
    const raw = f?.metrics?.[row] ?? f?.[row]
    const kind = all.table.kinds?.[row]
    if (hidesMoney && (kind === 'money' || kind === 'multiplier')) return null

    return present(raw) ? raw : null
  }
  const formats = family ? (family.formats ?? []).map((f) => ({ format: f.format, creatives: f.creatives, small_sample: f.small_sample })) : all.formats.map((f) => ({ format: f.format, creatives: f.creatives, small_sample: f.small_sample }))
  const metricRows = all.rows.filter((r) => formats.some((f) => read(r, f.format) !== null))
  if (metricRows.length === 0 || formats.length === 0) return null

  const metrics: ContribMetric[] = metricRows.map((r) => {
    const kind = all.table.kinds?.[r] as Kind
    const better = all.table.better?.[r]
    const l = all.table.labels?.[r] ?? { ar: r, en: r }

    return { key: r, label: ar ? l.ar : l.en, format: (v: number) => figure(kind, v, currency), additive: kind === 'count' || kind === 'money', lowerIsBetter: better === 'lower', directional: Boolean(better) }
  })
  const first = all.table.verdict_order?.find((r) => metricRows.includes(r)) ?? metricRows[0]
  const rows: ContribRow[] = formats.map((f, i) => ({ key: f.format, label: kindName(f.format, ar), color: SERIES[i % SERIES.length], values: Object.fromEntries(metricRows.map((r) => [r, read(r, f.format)])) }))
  const byKey = new Map(formats.map((f) => [f.format, f]))
  const creatives = family ? family.totals?.creatives ?? null : data.totals?.creatives ?? null
  const withMetrics = family ? null : data.totals?.creatives_with_metrics ?? null
  const rowOf = (format: string): FormatComparisonRow | null => {
    for (const o of data.objectives ?? []) { const f = (o.formats ?? []).find((x) => x.format === format); if (f) return f }

    return null
  }
  const sentence = `${coverageLine(ar, creatives, withMetrics)}${metricRows.some((r) => RESULT_ROWS.has(r)) ? (ar ? ' النتائج المحسوبة هي المنسوبة لكل محتوى، وقد تكون أقل من إجمالي التقرير على مستوى الحملات.' : ' Results are those attributed to each creative and can be below the report’s campaign-level total.') : ''}`

  return (
    <section data-testid="format-interactive" className={`flex min-w-0 flex-col gap-3 ${framed ? 'rounded-2xl border border-border bg-surface p-4' : ''}`}>
      <ContributionBoard
        testId="format-board"
        ar={ar}
        nameLabel={ar ? 'النوع' : 'Type'}
        ringTitle={heading ? (ar ? 'مقارنة أنواع المحتوى' : 'Content types') : (ar ? 'المساهمة' : 'Contribution')}
        title={ar ? 'ترتيب الأنواع' : 'Type ranking'}
        defaultMetric={first}
        showShare
        metrics={metrics}
        rows={rows}
        toolbar={families.length > 0 ? (
          <div role="tablist" aria-label={ar ? 'الهدف' : 'Objective'} className="inline-flex flex-wrap rounded-lg border border-border p-0.5 text-xs">
            {[{ key: 'all', label: { ar: 'كل الأهداف', en: 'All objectives' } }, ...families.map((o) => ({ key: o.family, label: o.label }))].map((s) => (
              <button key={s.key} type="button" role="tab" aria-selected={scope === s.key} data-testid={`format-scope-${s.key}`} onClick={() => setScope(s.key)}
                className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${scope === s.key ? 'bg-brand-600 text-white' : 'text-text-secondary hover:bg-surface-hover'}`}>
                {ar ? s.label.ar : s.label.en}
              </button>
            ))}
          </div>
        ) : undefined}
        rowBadges={(key) => {
          const f = byKey.get(key)
          if (!f) return null

          return (
            <>
              <span className="text-xs font-normal text-text-muted"><Num>{ar ? `${f.creatives} محتوى` : `${f.creatives} creatives`}</Num></span>
              {f.small_sample && <span className="rounded bg-warning/15 px-1.5 py-0.5 text-xs font-semibold text-warning">{ar ? 'عينة صغيرة' : 'Small sample'}</span>}
            </>
          )
        }}
        renderDetail={renderDrill ? (key) => { const row = rowOf(key); return row ? renderDrill(row) : null } : undefined}
        detailLabel={ar ? 'محتوى النوع' : 'Type content'}
        footer={(
          <div className="flex flex-col gap-2">
            {creatives !== null && (
              <span data-testid="format-coverage" title={sentence} className="inline-flex w-fit items-center gap-1.5 rounded-full border border-border bg-surface-secondary px-2.5 py-1 text-xs font-semibold text-text-secondary">
                <Info size={12} aria-hidden />
                <span dir="ltr" className="tnum" aria-hidden>{withMetrics ?? creatives} / {creatives}</span>
                <span className="sr-only">{sentence}</span>
              </span>
            )}
            <details data-testid="format-table-toggle" className="group">
              <summary className="cursor-pointer select-none text-xs font-semibold text-brand-600">{ar ? 'التفاصيل' : 'Details'}</summary>
              <div className="mt-2"><FormatComparisonStrip data={data} ar={ar} client={client} title={false} /></div>
            </details>
          </div>
        )}
      />
    </section>
  )
}
