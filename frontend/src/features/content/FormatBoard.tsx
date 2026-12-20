import { useMemo, useState, type ReactNode } from 'react'
import { Info } from 'lucide-react'
import { Num } from '@/components/ui/Num'
import { ContributionBoard, type ContribMetric, type ContribRow } from '@/features/analytics/ContributionBoard'
import { money, num, percent, ratio } from '@/features/analytics/format'
import { FormatComparisonStrip } from '@/features/reports/FormatComparisonStrip'
import { drawnTable, present, unattributedOf } from '@/features/reports/formatStrip'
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

/**
 * When the server drew no cross-objective table (for example a project with one type only), the board still reads each objective's own
 * types from the rows the server sent: the same figures, labelled the same way, never a blank panel where cards used to be.
 */
const FALLBACK = {
  rows: ['spend', 'results', 'cost_per_result', 'ctr', 'cpm', 'cpc', 'conversion_rate', 'roas'],
  kinds: { spend: 'money', results: 'count', cost_per_result: 'money', ctr: 'rate', cpm: 'money', cpc: 'money', conversion_rate: 'rate', roas: 'multiplier' } as Record<string, string>,
  better: { results: 'higher', cost_per_result: 'lower', ctr: 'higher', cpm: 'lower', cpc: 'lower', conversion_rate: 'higher', roas: 'higher' } as Record<string, 'higher' | 'lower'>,
  labels: {
    spend: { ar: 'الإنفاق', en: 'Spend' }, results: { ar: 'النتائج', en: 'Results' }, cost_per_result: { ar: 'تكلفة النتيجة', en: 'Cost/result' }, ctr: { ar: 'معدل النقر', en: 'CTR' },
    cpm: { ar: 'CPM', en: 'CPM' }, cpc: { ar: 'CPC', en: 'CPC' }, conversion_rate: { ar: 'التحويل', en: 'CVR' }, roas: { ar: 'معدل العائد', en: 'ROAS' },
  } as Record<string, { ar: string; en: string }>,
  verdict_order: ['roas', 'cost_per_result', 'results', 'spend'],
}

/** A figure in its own unit; null is «—». (Used by the type drill-down's cards as well as the board.) */
export function metricText(metric: 'cost_per_result' | 'cpm' | 'cpc' | 'spend' | 'ctr' | 'conversion_rate' | 'share' | 'roas' | 'results', value: number | null | undefined, currency: string | null): string {
  if (value === null || value === undefined) return '—'
  switch (metric) {
    case 'cost_per_result': case 'cpm': case 'cpc': case 'spend': return money(value, currency)
    case 'ctr': case 'conversion_rate': case 'share': return percent(value, 1)
    case 'roas': return ratio(value)
    default: return num(value)
  }
}

const UNATTRIBUTED = '__unattributed'
const SERIES = ['var(--brand-500)', 'var(--info)', 'var(--purple)', 'var(--teal)', 'var(--warning)', 'var(--text-muted)']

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
    const f = (data.objectives ?? []).filter((o) => o.family !== 'unknown' && (o.formats ?? []).length >= (all ? 2 : 1))

    return f.length >= 2 ? f : []
  }, [data.objectives, all])
  const [scope, setScope] = useState<string>('all')
  const objectivesOnly = (data.objectives ?? []).filter((o) => o.family !== 'unknown' && (o.formats ?? []).length >= 1)
  // Without the server's table the board reads one objective at a time: the chosen one, else the first.
  const activeScope = all ? scope : scope !== 'all' ? scope : objectivesOnly[0]?.family ?? 'all'
  if (!all && objectivesOnly.length === 0) return null

  const family = activeScope === 'all' ? null : (data.objectives ?? []).find((o) => o.family === activeScope) ?? null
  const base = all ?? { rows: FALLBACK.rows, formats: [] as { format: string; creatives: number; small_sample: boolean }[], cell: () => null, table: FALLBACK }
  if (!all && !family) return null
  const read = (row: string, format: string): number | null => {
    if (!family) return all!.cell(row, format)
    const f = (family.formats ?? []).find((x) => x.format === format) as unknown as { metrics?: Record<string, unknown> } & Record<string, unknown> | undefined
    const raw = f?.metrics?.[row] ?? f?.[row]
    const kind = base.table.kinds?.[row]
    if (hidesMoney && (kind === 'money' || kind === 'multiplier')) return null

    return present(raw) ? raw : null
  }
  const formats = family ? (family.formats ?? []).map((f) => ({ format: f.format, creatives: f.creatives, small_sample: f.small_sample })) : base.formats.map((f) => ({ format: f.format, creatives: f.creatives, small_sample: f.small_sample }))
  const metricRows = base.rows.filter((r) => formats.some((f) => read(r, f.format) !== null))
  if (metricRows.length === 0 || formats.length === 0) return null

  const metrics: ContribMetric[] = metricRows.map((r) => {
    const kind = base.table.kinds?.[r] as Kind
    const better = base.table.better?.[r]
    const l = base.table.labels?.[r] ?? { ar: r, en: r }

    return { key: r, label: ar ? l.ar : l.en, format: (v: number) => figure(kind, v, currency), additive: kind === 'count' || kind === 'money', lowerIsBetter: better === 'lower', directional: Boolean(better) }
  })
  const first = base.table.verdict_order?.find((r) => metricRows.includes(r)) ?? metricRows[0]
  const typeRows: ContribRow[] = formats.map((f, i) => ({ key: f.format, label: kindName(f.format, ar), color: SERIES[i % SERIES.length], values: Object.fromEntries(metricRows.map((r) => [r, read(r, f.format)])) }))
  // RECONCILIATION-001 — what the types do not carry of a count is a row of its own, so the types and it add up to the report's total.
  const keyOf = (r: string): string | null => (r === 'results' ? family?.result_metric ?? null : r)
  const remainders = Object.fromEntries(metricRows.flatMap((r) => {
    const shown = formats.reduce((a, f) => a + (read(r, f.format) ?? 0), 0)
    const u = unattributedOf(data, keyOf(r), shown)

    return u ? [[r, u.remainder]] : []
  }))
  const hasRemainder = Object.keys(remainders).length > 0
  const rows: ContribRow[] = hasRemainder
    ? [...typeRows, { key: UNATTRIBUTED, label: ar ? 'غير منسوب لمحتوى' : 'Not attributed to content', color: 'var(--text-muted)', neutral: true, values: Object.fromEntries(metricRows.map((r) => [r, remainders[r] ?? null])) }]
    : typeRows
  const byKey = new Map(formats.map((f) => [f.format, f]))
  const creatives = family ? family.totals?.creatives ?? null : data.totals?.creatives ?? null
  const withMetrics = family ? null : data.totals?.creatives_with_metrics ?? null
  const rowOf = (format: string): FormatComparisonRow | null => {
    for (const o of data.objectives ?? []) { const f = (o.formats ?? []).find((x) => x.format === format); if (f) return f }

    return null
  }
  // The identity of the figure the board opens on: the report's total = what the types carry + what no type carries.
  const lead = metricRows.find((r) => remainders[r] !== undefined)
  const leadTotal = lead ? data.reconciliation?.[keyOf(lead) ?? '']?.total ?? null : null
  const reconciled = lead && leadTotal !== null
    ? ` ${(base.table.labels?.[lead] ?? { ar: lead, en: lead })[ar ? 'ar' : 'en']}: ${num(leadTotal)} = ${num(leadTotal - remainders[lead])} ${ar ? 'منسوبة لمحتوى' : 'attributed to content'} + ${num(remainders[lead])} ${ar ? 'غير منسوبة (تُبلّغ على مستوى الحملة)' : 'not attributed (reported at the campaign)'}.`
    : ''
  const sentence = `${coverageLine(ar, creatives, withMetrics)}${reconciled}`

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
            {[...(all ? [{ key: 'all', label: { ar: 'كل الأهداف', en: 'All objectives' } }] : []), ...families.map((o) => ({ key: o.family, label: o.label }))].map((s) => (
              <button key={s.key} type="button" role="tab" aria-selected={activeScope === s.key} data-testid={`format-scope-${s.key}`} onClick={() => setScope(s.key)}
                className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${activeScope === s.key ? 'bg-brand-600 text-white' : 'text-text-secondary hover:bg-surface-hover'}`}>
                {ar ? s.label.ar : s.label.en}
              </button>
            ))}
          </div>
        ) : undefined}
        rowBadges={(key) => {
          if (key === UNATTRIBUTED) {
            const why = ar ? 'تُبلّغ المنصة بهذه الأرقام على مستوى الحملة ولا تفصّلها حسب الإعلان، فلا تُنسب إلى نوع.' : 'The platform reports these at the campaign and does not break them down by ad, so no type carries them.'

            return <span data-testid="format-unattributed-why" title={why} className="inline-flex"><Info size={12} aria-hidden className="text-text-muted" /><span className="sr-only">{why}</span></span>
          }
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
