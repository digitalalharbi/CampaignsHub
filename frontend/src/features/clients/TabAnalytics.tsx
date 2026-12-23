import { useQuery } from '@tanstack/react-query'
import { StatCard, StatGrid } from '@/components/ui/StatCard'
import { AlertTriangle, CheckCircle2, Clock, XCircle } from 'lucide-react'
import { getClientAnalytics, type ClientAnalytics } from './api'
import { compact, money, moneyExact, num as fullNumber, ratio } from '@/features/analytics/format'
import { ChartCard, KpiSparkline, MetricLineChart, SpendRevenueAreaChart, StatusMixBar, type MixTone } from '@/features/analytics/charts'
import { sparkFor } from '@/features/analytics/metricCatalog'
import type { TimePoint } from '@/features/analytics/api'
import { useState, type ReactNode } from 'react'
import { objectiveLabel } from '@/features/campaigns/labels'
import { useT } from '@/lib/i18n'
import { QueryFailure } from '@/components/ui/QueryFailure'
import { useUi } from '@/stores/ui'
import { labelUnit } from '@/lib/money/mark'
import { DateRangePicker } from '@/components/ui/DateRangePicker'
import { usePeriod } from '@/lib/period/usePeriod'
import { ContributionBoard } from '@/features/analytics/ContributionBoard'
import { platformColor } from '@/features/analytics/platformColor'
import { platformLabel } from '@/lib/platforms'
import { ProviderMark } from '@/components/ProviderMark'
import { PerformanceNotice } from '@/features/disclaimers/PerformanceNotice'
import { useDisclaimer } from '@/features/disclaimers/api'
import { Num } from '@/components/ui/Num'

/**
 * NUMBER-PRESENTATION-001 §58 — this surface had its own formatter, and it followed neither rule.
 *
 * Counts printed in full («1,425,443» in a card sixty pixels wide) and money printed in full beside
 * them, with no way to reach either figure's exact form because there was nothing to reach — the
 * display WAS the record. The canonical formatters are used now: a large figure abbreviates and
 * carries its full form on the value's own title, and a cost-per keeps its decimals.
 */
const num = (v: number | null | undefined, digits = 0): string =>
  v === null || v === undefined ? '—' : v.toLocaleString('en-US', { maximumFractionDigits: digits })

/** A count, abbreviated for the card with its full figure one hover away. */
const counted = (v: number | null | undefined): { value: string; exact?: string } => {
  if (v === null || v === undefined) return { value: '—' }
  const shown = compact(v)
  const full = fullNumber(v)

  return shown === full ? { value: shown } : { value: shown, exact: full }
}

/** A money total, same rule. A cost-per does NOT come through here — its decimals are the decision. */
const cash = (v: number | null | undefined, currency: string | null): { value: string; exact?: string } => {
  if (v === null || v === undefined) return { value: '—' }
  const shown = money(v, currency ?? undefined)
  const full = moneyExact(v, currency ?? null)

  return shown === full ? { value: shown } : { value: shown, exact: full }
}
const pct = (v: number | null | undefined): string => (v === null || v === undefined ? '—' : `${(v * 100).toLocaleString('en-US', { maximumFractionDigits: 1 })}%`)

function Kpi({ label, value, exact, delta, spark }: { label: string; value: string; exact?: string; delta?: { metric: string; current: number | null | undefined; previous: number | null | undefined }; spark?: ReactNode }) {
  return <StatCard density="compact" label={label} value={value} exact={exact} delta={delta} spark={spark} />
}

/**
 * UX-COMPACT-CHARTS-001 (second surface) — each KPI card carries the window's daily shape.
 *
 * The series is the one this tab already draws its two line charts from, so the card's sparkline and
 * the chart beneath it are one reading of one period. The daily rows are full metric rows — the
 * server computes the day's ROAS, cost per result, CTR and CPC beside its spend, results and
 * revenue, and withholds a ratio (null) where its denominator was nothing — so NOTHING is derived
 * here: a second computation of a ratio the server already states would be a second answer to one
 * question. Everything passes the product's one sparkline rule (`sparkFor`): a withheld day is a
 * hole that is left out, a series more than a third missing or flat draws nothing, and nothing is
 * written about why.
 */
function sparkOf(key: string, series: ClientAnalytics['timeseries'] | undefined): ReactNode {
  const points = sparkFor(key, series as unknown as readonly TimePoint[] | undefined, undefined)

  return points ? <div data-testid={`client-kpi-${key}-spark`}><KpiSparkline points={points} height={20} /></div> : undefined
}

function FreshnessBanner({ a, t }: { a: ClientAnalytics; t: ReturnType<typeof useT> }) {
  const f = a.freshness
  const map = {
    fresh: { icon: <CheckCircle2 size={15} />, cls: 'border-success/30 bg-success/10 text-success', label: t('an_freshness_fresh') },
    partial: { icon: <Clock size={15} />, cls: 'border-warning/30 bg-warning/10 text-warning', label: t('an_freshness_partial') },
    stale: { icon: <Clock size={15} />, cls: 'border-warning/30 bg-warning/10 text-warning', label: t('an_freshness_stale') },
    sync_failed: { icon: <XCircle size={15} />, cls: 'border-danger/30 bg-[var(--negative-background)] text-danger', label: t('an_freshness_sync_failed') },
    no_data: { icon: <AlertTriangle size={15} />, cls: 'border-border bg-surface-secondary text-text-muted', label: t('an_freshness_no_data') },
  }[f.state]
  return (
    <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border px-3 py-2 text-xs font-semibold ${map.cls}`}>
      <span className="flex items-center gap-1.5">{map.icon} {map.label}</span>
      {f.last_sync_at && <span className="font-normal opacity-80">{t('an_last_sync')}: {new Date(f.last_sync_at).toLocaleString('en-CA')}</span>}
      {f.missing_days > 0 && <span className="font-normal opacity-80">{t('an_missing_days')}: {f.missing_days}</span>}
      {a.attribution.windows.length > 0 && <span className="font-normal opacity-80">{t('an_attribution')}: {a.attribution.windows.join(', ')}</span>}
      <span className="font-normal opacity-80">{t('an_source_of_truth')}: {a.source_of_truth}</span>
    </div>
  )
}

export function TabAnalytics({ clientId, projectId = null }: { clientId: string; projectId?: string | null }) {
  const t = useT()
  const ar = useUi((s) => s.locale) === 'ar'
  const { range } = usePeriod({ opening: 'last_30' })
  const notice = useDisclaimer(projectId)
  const q = useQuery({ queryKey: ['app', 'client', clientId, 'analytics', range.from, range.to], queryFn: () => getClientAnalytics(clientId, range.from, range.to) })

  return (
    <div className="grid min-w-0 gap-2.5" data-testid="client-analytics-board">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <DateRangePicker opening="last_30" allowCompare={false} testId="client-analytics-period" />
        {q.data?.previous && <span className="text-xs text-text-muted">{ar ? 'مقارنة بالفترة السابقة المساوية' : 'Compared with the equal preceding period'}</span>}
      </div>
      {q.isLoading ? <div className="h-24 animate-pulse rounded-xl bg-surface-secondary" /> : q.isError || !q.data ? (
        <QueryFailure error={q.error} ar={ar} testId="client-analytics-failure" onRetry={() => void q.refetch()}
          fallbackTitle={ar ? 'تعذّر تحميل التحليلات.' : 'Analytics could not be loaded.'} />
      ) : <ClientAnalyticsBoard a={q.data} t={t} ar={ar} />}
      <PerformanceNotice data={notice.data} variant="footer" />
    </div>
  )
}

function ClientAnalyticsBoard({ a, t, ar }: { a: ClientAnalytics; t: ReturnType<typeof useT>; ar: boolean }) {
  const cur = labelUnit(a.currency)
  const hasMoney = a.currency_mode === 'single' && Boolean(a.currency) && a.totals !== null
  const delta = (metric: string) => a.delta?.[metric] == null ? undefined : { metric, current: a.totals?.[metric], previous: a.previous?.[metric] }
  const nameOf = (c: Record<string, unknown>) => String(c.campaign_name ?? c.client_display_name ?? '')
  const comparableRanking = a.objective_mix.length === 1 && Boolean(a.objective_mix[0].objective) && (!a.best_campaign || !a.worst_campaign || a.best_campaign.outcome === a.worst_campaign.outcome)
  const differentWorst = a.worst_campaign && (!a.best_campaign || (a.best_campaign.campaign_id && a.worst_campaign.campaign_id
    ? a.best_campaign.campaign_id !== a.worst_campaign.campaign_id
    : nameOf(a.best_campaign) !== nameOf(a.worst_campaign)))
  return (
    <div className="grid min-w-0 gap-2.5">
      <FreshnessBanner a={a} t={t} />
      {!a.roas_is_primary && a.currency_mode !== 'none' && (
        <p className="rounded-lg border border-info/25 bg-info/10 px-3 py-2 text-xs text-info">{t('an_roas_not_primary')}</p>
      )}
      {hasMoney && a.totals ? (
        <StatGrid density="compact" columns="grid-cols-2 sm:grid-cols-4 xl:grid-cols-8">
          <Kpi label={`${t('an_spend')}${cur}`} {...cash(a.totals.spend, a.currency)} delta={delta('spend')} spark={sparkOf('spend', a.timeseries)} />
          <Kpi label={t('an_results')} {...counted(a.totals.conversions)} delta={delta('conversions')} spark={sparkOf('conversions', a.timeseries)} />
          <Kpi label={`${t('an_revenue')}${cur}`} {...cash(a.totals.revenue, a.currency)} delta={delta('revenue')} spark={sparkOf('revenue', a.timeseries)} />
          <Kpi label={t('an_roas')} value={ratio(a.totals.roas)} delta={delta('roas')} spark={sparkOf('roas', a.timeseries)} />
          <Kpi label={`${t('an_cpa')}${cur}`} value={num(a.totals.cpa, 2)} delta={delta('cpa')} spark={sparkOf('cpa', a.timeseries)} />
          <Kpi label={t('an_ctr')} value={pct(a.totals.ctr)} delta={delta('ctr')} spark={sparkOf('ctr', a.timeseries)} />
          <Kpi label={`${t('an_cpc')}${cur}`} value={num(a.totals.cpc, 2)} delta={delta('cpc')} spark={sparkOf('cpc', a.timeseries)} />
          <Kpi label={`${t('an_cpm')}${cur}`} value={num(a.totals.cpm, 2)} delta={delta('cpm')} />
        </StatGrid>
      ) : a.currency_mode !== 'none' ? (
        <>
          {a.currency_mode === 'mixed' && <p className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning">{t('an_mixed_currency_note')}</p>}
          <StatGrid density="compact" columns="grid-cols-3">
            <Kpi label={t('an_impressions')} {...counted(a.counts?.impressions ?? a.totals?.impressions)} />
            <Kpi label={t('an_clicks')} {...counted(a.counts?.clicks ?? a.totals?.clicks)} />
            <Kpi label={t('an_results')} {...counted(a.counts?.conversions ?? a.totals?.conversions)} />
          </StatGrid>
          {a.currency_mode === 'mixed' && a.projects.length > 0 && (
            <ChartCard title={t('an_projects')} density="compact">
              <ul className="divide-y divide-border">
                {a.projects.map((p) => (
                  <li key={p.project_id + ':' + p.currency} className="flex min-w-0 items-center justify-between gap-2 py-2 text-sm">
                    <span className="min-w-0 truncate text-text-primary" title={p.name}>{p.name}</span>
                    <Num className="tnum shrink-0 font-semibold text-text-secondary">{p.currency ? moneyExact(p.spend, p.currency) : '—'}</Num>
                  </li>
                ))}
              </ul>
            </ChartCard>
          )}
        </>
      ) : <p className="rounded-xl border border-border bg-surface-secondary p-3 text-center text-sm text-text-muted">{t('an_no_metrics')}</p>}

      <ClientTrends a={a} t={t} ar={ar} />

      {hasMoney && a.platforms.length > 0 && (
        <ContributionBoard
          testId="client-platform-contribution" ar={ar} nameLabel={ar ? 'المنصة' : 'Platform'} title={t('an_platforms')} showShare
          rows={a.platforms.map((p) => ({ key: p.provider, label: platformLabel(p.provider, ar), color: platformColor(p.provider), mark: <ProviderMark provider={p.provider} size={15} bare />, values: { spend: p.spend, conversions: p.conversions, revenue: p.revenue, roas: p.roas, cpa: p.cpa, ctr: p.ctr } }))}
          metrics={[
            { key: 'spend', label: t('an_spend'), format: (v) => money(v, a.currency), additive: true, directional: false },
            { key: 'conversions', label: t('an_results'), format: compact, additive: true, directional: false },
            { key: 'revenue', label: t('an_revenue'), format: (v) => money(v, a.currency), additive: true, directional: false },
            { key: 'roas', label: t('an_roas'), format: (v) => ratio(v) },
            { key: 'cpa', label: t('an_cpa'), format: (v) => moneyExact(v, a.currency), lowerIsBetter: true },
            { key: 'ctr', label: t('an_ctr'), format: pct },
          ]}
          footer={a.platforms.every((p) => p.spend_share === null) ? <span data-testid="spend-share-unmeasured" className="text-xs text-text-muted">{ar ? 'لا إنفاق مقيس لحساب الحصة' : 'No measured spend for a share'}</span> : undefined}
        />
      )}

      {hasMoney && comparableRanking && (a.best_campaign || differentWorst) && (
        <div className={differentWorst && a.best_campaign ? 'grid min-w-0 gap-2 sm:grid-cols-2' : 'grid min-w-0 gap-2'}>
          {a.best_campaign && <CampaignCard title={`${t('an_best')} · ${t(a.roas_is_primary ? 'an_roas' : 'an_cpa')}`} c={a.best_campaign} good currency={a.currency} t={t} />}
          {differentWorst && a.worst_campaign && <CampaignCard title={`${t('an_worst')} · ${t(a.roas_is_primary ? 'an_roas' : 'an_cpa')}`} c={a.worst_campaign} currency={a.currency} t={t} />}
        </div>
      )}
      {hasMoney && !comparableRanking && (a.best_campaign || a.worst_campaign) && (
        <p className="text-xs text-text-muted">{ar ? 'لا ترتيب موحّد بين أهداف أو نتائج مختلفة.' : 'No common ranking across different objectives or outcomes.'}</p>
      )}
      {!a.best_campaign && !a.worst_campaign && a.campaign_ranking_state === 'withheld' && (
        <p className="text-xs leading-relaxed text-text-muted" data-testid="client-ranking-withheld">
          {ar ? 'إنفاق هذه الحملات لم يُحوَّل إلى عملة التقرير، فلا يمكن ترتيب الأفضل والأضعف بدقة.' : 'Spend on these campaigns was not converted into the report’s currency, so best and weakest cannot be ranked accurately.'}
        </p>
      )}
      {a.objective_mix.length > 0 && (
        <ChartCard title={t('an_objective_mix')} density="compact">
          <StatusMixBar testId="client-objective-mix" ar={ar} label={t('an_objective_mix')}
            total={a.objective_mix.reduce((sum, o) => sum + o.count, 0)}
            bands={a.objective_mix.map((o, i) => ({ key: o.objective || 'unspecified', label: o.objective ? objectiveLabel(o.objective, ar ? 'ar' : 'en') : (ar ? 'غير محدد' : 'Unspecified'), count: o.count, tone: OBJECTIVE_TONES[i % OBJECTIVE_TONES.length] }))}
          />
        </ChartCard>
      )}
    </div>
  )
}

/**
 * The bands' colours, cycled.
 *
 * An objective has no semantic colour — «sales» is not better or worse than «awareness» — so these
 * are the chart layer's own sequence rather than the success/warning/danger set, which would read as
 * a judgement the data is not making.
 */
const OBJECTIVE_TONES: MixTone[] = ['brand', 'info', 'success', 'warning', 'danger']

/**
 * VIZ-CLIENT-001 — the series this tab has always served, finally drawn.
 *
 * `timeseries` — date, spend, clicks, impressions, conversions, revenue — has been in this payload
 * since the tab existed, and the tab rendered eight cards of period totals over it. «Spend 108K SAR»
 * answers «how much»; it cannot answer «when», which is the question somebody opens a client's
 * analytics to ask.
 *
 * ## What «mixed» actually does to this payload, and the note that nearly got it wrong
 *
 * `money_blended` reads like «these figures mix currencies». It means the opposite: the server sets
 * it TRUE on the branch where a single currency was established and the money was safe to aggregate,
 * and FALSE on the mixed branch where it refuses to aggregate at all. Reading the name rather than
 * the service produced a page that declined to draw a money line while printing «96.1K SAR» in the
 * card beside it — caught in the browser against a real client, not by a test.
 *
 * The mixed branch also sends `timeseries: []`. So on a mixed client there is no series of ANY kind,
 * counts included, and the emptiness is a REFUSAL rather than an absence. Saying «no measured days»
 * there would report withheld data as missing data, which is the one thing this product does not do
 * — hence a note of its own, naming the currency rule as the reason.
 *
 * Where a series does arrive, both charts draw: money because a single currency was established, and
 * counts because impressions, clicks and results carry no currency at all.
 *
 * ## One shared axis, logarithmic when the series differ by orders of magnitude
 *
 * A daily impression count in the thousands beside a daily result count in single digits would be one
 * line and one flat mark along the bottom, and a line pinned to the axis reads as «this was zero».
 * The chart layer puts every series on ONE axis (Owner 2026-12-09: the larger metric sits above) and
 * turns that axis logarithmic past a 20× spread, so each line keeps its shape and the order is true.
 */
function ClientTrends({ a, t, ar }: { a: ClientAnalytics; t: ReturnType<typeof useT>; ar: boolean }) {
  const points = a.timeseries ?? []
  const [selected, setSelected] = useState<'money' | 'counts'>('money')

  if (a.currency_mode === 'mixed') {
    /*
     * Not «no data» — a refusal. `ClientAnalyticsService` returns `timeseries: []` on this branch
     * deliberately, because a daily line over two currencies would add riyals to dollars at every
     * point. The per-project figures above carry the same money, each in its own currency.
     */
    return (
      <p data-testid="client-trend-currency-withheld" className="rounded-xl border border-dashed border-warning/40 bg-warning/5 px-4 py-5 text-center text-sm text-text-secondary">
        {ar
          ? 'إنفاق هذا العميل بأكثر من عملة، فلا تُرسل سلسلة يومية مجمّعة — كل نقطة عليها ستكون جمعًا لعملات مختلفة. أرقام كل مشروع أعلاه بعملته.'
          : 'This client’s spend spans more than one currency, so no combined daily series is sent — every point on it would add one currency to another. The per-project figures above are each in their own currency.'}
      </p>
    )
  }

  if (points.length === 0) {
    return (
      <p data-testid="client-trend-empty" className="rounded-xl border border-dashed border-border px-4 py-5 text-center text-sm text-text-muted">
        {ar ? 'لا توجد أيام مقيسة في هذه الفترة لرسمها.' : 'No measured days in this period to draw.'}
      </p>
    )
  }

  if (points.length < 2) {
    /*
     * One point is not a line. Drawing it produces a single dot on an empty grid, which reads as a
     * chart that failed to load rather than as a window one day long — and a trend asserted from one
     * day is a claim about direction that one day cannot make.
     */
    return (
      <p data-testid="client-trend-too-short" className="rounded-xl border border-dashed border-border px-4 py-5 text-center text-sm text-text-muted">
        {ar
          ? 'يوم واحد مقيس فقط — الاتجاه يحتاج يومين على الأقل.'
          : 'Only one measured day — a trend needs at least two.'}
      </p>
    )
  }

  /*
   * `money_blended` is NOT consulted. It is true on exactly the branch that establishes a single
   * currency, so testing it would either be redundant with this line or, read the way its name
   * suggests, invert it.
   */
  const drawMoney = a.currency_mode === 'single' && Boolean(a.currency)

  const view = drawMoney ? selected : 'counts'
  return (
    <ChartCard title={ar ? 'الاتجاه الزمني' : 'Daily trend'} density="compact" action={
      <div className="flex flex-wrap gap-1">
        {drawMoney && <button type="button" data-testid="client-trend-money" aria-pressed={view === 'money'} onClick={() => setSelected('money')} className={`rounded-lg border px-2 py-1 text-xs font-semibold ${view === 'money' ? 'border-brand-500 bg-brand-primary-soft text-brand-700' : 'border-border text-text-secondary'}`}>{ar ? 'الإنفاق والإيراد' : 'Spend & revenue'}</button>}
        <button type="button" data-testid="client-trend-counts" aria-pressed={view === 'counts'} onClick={() => setSelected('counts')} className={`rounded-lg border px-2 py-1 text-xs font-semibold ${view === 'counts' ? 'border-brand-500 bg-brand-primary-soft text-brand-700' : 'border-border text-text-secondary'}`}>{ar ? 'النتائج والزيارات' : 'Results & traffic'}</button>
      </div>
    }>
      {!drawMoney && <p data-testid="client-money-trend-withheld" className="pb-2 text-xs text-text-muted">{ar ? 'لم تثبت عملة موحدة للبيانات المالية.' : 'No single currency established for this money series.'}</p>}
      {view === 'money' ? (
        <div data-testid="client-money-trend" className="min-w-0"><SpendRevenueAreaChart data={points} currency={a.currency ?? undefined} height={190} /></div>
      ) : (
        <div data-testid="client-count-trend" className="min-w-0">
          <MetricLineChart height={190} data={points} rightAxisFor="impressions" series={[
            { key: 'conversions', name: t('an_results'), kind: 'num' },
            { key: 'clicks', name: t('an_clicks'), kind: 'num' },
            { key: 'impressions', name: t('an_impressions'), kind: 'num' },
          ]} />
        </div>
      )}
    </ChartCard>
  )
}

function CampaignCard({ title, c, good, currency, t }: { title: string; c: Record<string, unknown>; good?: boolean; currency: string | null; t: ReturnType<typeof useT> }) {
  const name = String(c.campaign_name ?? c.client_display_name ?? '—')
  return (
    <div className={`min-w-0 rounded-xl border p-2.5 ${good ? 'border-success/30 bg-success/5' : 'border-border bg-surface'}`}>
      <div className="text-xs font-semibold text-text-muted">{title}</div>
      <div title={name} className="mt-0.5 truncate text-sm font-bold text-text-primary">{name}</div>
      <div className="mt-2 grid grid-cols-3 gap-2">
        <StatCard density="compact" label={t('an_roas')} value={ratio(c.roas as number | null | undefined)} />
        <StatCard density="compact" label={t('an_cpa')} value={moneyExact(c.cpa as number | null | undefined, currency)} />
        <StatCard density="compact" label={t('an_spend')} {...cash(c.spend as number | null | undefined, currency)} />
      </div>
    </div>
  )
}
