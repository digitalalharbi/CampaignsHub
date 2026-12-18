import { providerLabel } from '@/features/campaigns/labels'
import { liveSpark } from './liveSpark'
import { KpiCard, TrendPill } from '@/features/analytics/components'
import { TrendsBoard } from '@/features/analytics/TrendsBoard'
import { Num } from '@/components/ui/Num'
import type { LivePayload } from '../api'
import { cardHasFigure, gateResultKeys, metricLabel, MONEY_KEYS, spendHiddenByLink, type useLiveMetricReader } from './liveMetrics'
import { sectionShown } from '../reportSections'
import { resultsAreClicks, revenueReported } from './leadResults'

type Reader = ReturnType<typeof useLiveMetricReader>

/**
 * Efficiency figures the Owner lists for the KPI header — cost per result, CTR, CPC, CPM — added
 * after the report's own choice only when the operator did NOT choose the set. An operator who picked
 * the metrics picked them; a metric they left out stays absent (LIVEREP-002).
 */
const EFFICIENCY = ['cpa', 'ctr', 'cpc', 'cpm']

export function kpiKeysFor(payload: LivePayload, reader: Reader): string[] {
  const chosen = reader.keys(payload)
  if ((payload.metrics?.length ?? 0) > 0) return chosen

  const totals = payload.totals ?? {}
  const extra = EFFICIENCY.filter((k) => !chosen.includes(k) && reader.meta[k] && totals[k] !== null && totals[k] !== undefined)

  return [...chosen, ...extra]
}

/**
 * The ONE selection both the dashboard and the summary draw their KPI row from.
 *
 * Each slot is its own semantic key — never a positional fallback. A key with no figure drops out and
 * the row reflows; a key that is only another key's own name (a named result and `leads` carrying the
 * same count) is one card; and a named result reads in buyer order: spend, impressions, the result,
 * what each cost.
 */
export function visibleKpiKeys(payload: LivePayload, reader: Reader, keys: string[]): string[] {
  /*
   * NASEL-KPI-ORDER-001 — KPIs the operator CHOSE are drawn in the order they chose, and none drops out for having no figure: it
   * reads «غير متاح» (see `kpiText`). The only card that leaves is a money card on a link that hides spend — the link's own choice.
   */
  if ((payload.metrics?.length ?? 0) > 0) {
    const moneyHidden = spendHiddenByLink(payload)

    return keys
      .filter((k, i, all) => all.indexOf(k) === i)
      .filter((k) => reader.meta[k] && !(moneyHidden && MONEY_KEYS.has(k)))
      // NASEL 2026-10-29 — every platform reported zero revenue: revenue and ROAS leave even a chosen row, as if «hide revenue» were on.
      .filter((k) => revenueReported(payload) || (k !== 'revenue' && k !== 'roas'))
      // RESULT-EVENTS-001 — Results and their cost exist only where an event is defined; «none» removes them, it does not rename anything.
      .filter((k) => payload.results?.configured === true || (k !== 'results' && k !== 'cost_per_result'))
      // Results defined AS clicks beside the clicks card are one figure twice — and their cost the CPC twice: shown once each.
      .filter((k, _i, all) => !resultsAreClicks(payload) || !((k === 'results' && all.includes('clicks')) || (k === 'cost_per_result' && all.includes('cpc'))))
  }
  const t = payload.totals
  // One underlying result is one card: `leads` carrying the same count as the result is that result.
  const sameAsResult = (k: string) => k === 'leads' && t.leads !== null && t.leads !== undefined && t.leads === t.conversions
  const known = gateResultKeys(keys, payload)
    .filter((k, i, all) => all.indexOf(k) === i)
    .filter((k) => reader.meta[k] && !sameAsResult(k))
    .filter((k) => cardHasFigure(k, reader.meta[k].format(t, payload, reader.asMoney, reader.count).text, payload))

  // The primary row reads in a buyer's order whatever the objective: what it cost, who saw it,
  // what it produced, what each result cost. Everything else keeps its own relative order.
  const order = ['spend', 'impressions', 'conversions', 'cpa']
  const rank = (k: string) => (order.includes(k) ? order.indexOf(k) : order.length)
  known.sort((a, b) => rank(a) - rank(b))

  return known
}

/**
 * The headline: four figures that dominate, then the rest compact. Numbers first; the period
 * comparison is the pill beside each, not a sentence under it.
 */
/** A chosen KPI with no figure says so — «غير متاح» — instead of an empty card or an invented zero. */
export function kpiText(text: string, ar: boolean): string {
  const trimmed = text.trim()

  return trimmed === '' || trimmed === '—' ? (ar ? 'غير متاح' : 'Not available') : text
}

export function LiveKpiBoard({
  payload,
  reader,
  ar,
  keys,
  heroOnly = false,
}: {
  payload: LivePayload
  reader: Reader
  ar: boolean
  keys: string[]
  heroOnly?: boolean
}) {
  if (!sectionShown(payload, 'kpis')) return null
  const t = payload.totals
  // Withheld (REPORT-COVERAGE-001): `undefined` removes the pill; a null would draw «—» beside every figure.
  const withheld = payload.comparison !== undefined && !payload.comparison.comparable
  const d: Record<string, number | null | undefined> = withheld ? {} : (payload.deltas ?? {})
  const known = visibleKpiKeys(payload, reader, keys)
  const hero = known.slice(0, 4)
  const rest = heroOnly ? [] : known.slice(4)

  return (
    <div className="flex flex-col gap-3">
      <ComparisonWithheld payload={payload} ar={ar} />
      <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4" data-testid="live-kpis">
        {hero.map((key) => {
          const meta = reader.meta[key]
          const read = meta.format(t, payload, reader.asMoney, reader.count)

          return (
            <KpiCard
              key={key}
              label={metricLabel(meta, key, payload, ar)}
              value={kpiText(read.text, ar)}
              exact={read.exact ?? undefined}
              delta={d[key]}
              invertGood={meta.invertGood}
              spark={liveSpark(key, payload.timeseries)}
            />
          )
        })}
      </div>

      {rest.length > 0 && (
        <dl data-testid="live-kpis-secondary" className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {rest.map((key) => {
            const meta = reader.meta[key]
            const read = meta.format(t, payload, reader.asMoney, reader.count)

            return (
              <div key={key} data-testid={`live-kpi-${key}`} className="min-w-0 rounded-xl border border-border bg-surface px-3 py-2">
                <dt className="truncate text-[11px] font-semibold text-text-muted">{metricLabel(meta, key, payload, ar)}</dt>
                <dd className="mt-0.5 flex flex-wrap items-center justify-between gap-1">
                  <span className="tnum text-base font-extrabold text-text-primary" title={read.exact ?? undefined}>
                    <Num>{kpiText(read.text, ar)}</Num>
                  </span>
                  {d[key] !== undefined && d[key] !== null && <TrendPill delta={d[key]} invertGood={meta.invertGood} />}
                </dd>
              </div>
            )
          })}
        </dl>
      )}
    </div>
  )
}

/**
 * What the figures cover, as counts rather than a sentence.
 *
 * The Owner's header listed «active campaigns». A campaign count is campaign-level and the client
 * report rule keeps campaign identity off every client surface, so the header counts what a client
 * reads everywhere else on the page instead: the platforms that carried spend or results, and the
 * pieces of content that ran.
 */
export function LiveScopeCounts({ payload, ar }: { payload: LivePayload; ar: boolean }) {
  const rows = payload.platforms ?? []
  // REPORT-FILTERS-FUNCTIONAL-001 — a link that chose neither spend nor results still has active platforms: those with any figure it carries.
  const carried = rows.some((p) => 'spend' in p || 'conversions' in p)
  const active = rows.filter((p) => carried
    ? (Number(p.spend ?? 0) > 0) || Number(p.conversions ?? 0) > 0
    : Object.values(p).some((v) => typeof v === 'number' && v > 0)).length
  const content = payload.creatives_in_scope

  const items: Array<{ key: string; label: string; value: string }> = [
    { key: 'platforms', label: ar ? 'منصات نشطة' : 'Active platforms', value: String(active) },
    ...(content === null || content === undefined ? [] : [{ key: 'content', label: ar ? 'محتوى عُرض' : 'Content that ran', value: String(content) }]),
    { key: 'days', label: ar ? 'أيام' : 'Days', value: String(payload.period.days) },
  ]

  return (
    <div data-testid="live-scope-counts" className="flex flex-wrap gap-2">
      {items.map((i) => (
        <span key={i.key} data-testid={`live-count-${i.key}`} className="inline-flex items-baseline gap-1.5 rounded-full border border-border bg-surface px-3 py-1 text-xs text-text-secondary">
          <span className="tnum text-sm font-extrabold text-text-primary"><Num>{i.value}</Num></span>
          {i.label}
        </span>
      ))}
    </div>
  )
}

/** REPORT-COVERAGE-001 — why the period comparison is withheld, said once above the figures it would have moved. */
export function ComparisonWithheld({ payload, ar }: { payload: LivePayload; ar: boolean }) {
  const cmp = payload.comparison
  const providerName = (c: string) => providerLabel(c, ar ? 'ar' : 'en')
  if (!cmp || cmp.comparable) return null

  return (
        <p data-testid="live-comparison-withheld" className="rounded-xl border border-warning/40 bg-warning/5 px-3 py-2 text-sm text-text-secondary">
          {cmp.through
            ? (ar
              ? `${cmp.window === 'previous' ? 'الفترة السابقة' : 'هذه الفترة'} مغطاة حتى ${cmp.through} فقط (${cmp.contributors.map(providerName).join('، ')} لم تُبلّغ بعدها)، فلا تُقارَن بالفترة ${cmp.window === 'previous' ? 'الحالية' : 'السابقة'}.`
              : `${cmp.window === 'previous' ? 'The previous period' : 'This period'} is covered through ${cmp.through} only (${cmp.contributors.map(providerName).join(', ')} did not report after it), so it is not compared with the ${cmp.window === 'previous' ? 'current' : 'previous'} period.`)
            : (ar
              ? `${cmp.window === 'previous' ? 'الفترة السابقة' : 'هذه الفترة'} غير مكتملة (${cmp.contributors.map(providerName).join('، ')})، فلا تُقارَن بالفترة ${cmp.window === 'previous' ? 'الحالية' : 'السابقة'}.`
              : `${cmp.window === 'previous' ? 'The previous period' : 'This period'} is incomplete (${cmp.contributors.map(providerName).join(', ')}), so it is not compared with the ${cmp.window === 'previous' ? 'current' : 'previous'} period.`)}
        </p>
  )
}


/**
 * TRENDS-BOARD-001 on the live link — the SAME period-against-period board the analytics page draws, from the figures this link already
 * carries: each shown KPI with the previous period's own figure and the change (green or red by what the figure means). A link whose
 * comparison is withheld, or whose previous period has nothing to compare, draws nothing for that row.
 */
export function LiveTrendsBoard({ payload, reader, ar }: { payload: LivePayload; reader: Reader; ar: boolean }) {
  const withheld = payload.comparison !== undefined && !payload.comparison.comparable
  if (withheld || !payload.deltas) return null
  const deltas = payload.deltas as Record<string, number | null | undefined>
  const keys = visibleKpiKeys(payload, reader, Object.keys(deltas)).filter((k) => typeof deltas[k] === 'number')
  const rows = keys.map((key) => {
    const meta = reader.meta[key]
    const read = meta.format(payload.totals, payload, reader.asMoney, reader.count)

    const prior = payload.previous_totals ? meta.format(payload.previous_totals as typeof payload.totals, payload, reader.asMoney, reader.count) : null

    return { metric: key, label: metricLabel(meta, key, payload, ar), now: kpiText(read.text, ar), before: prior ? kpiText(prior.text, ar) : null, change: deltas[key] as number, direction: { invertGood: meta.invertGood } }
  })

  return <TrendsBoard rows={rows} ar={ar} testId="live-trends-board" />
}
