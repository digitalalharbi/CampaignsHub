import { Suspense, useMemo } from 'react'
import { funnelTrendInput } from '@/features/reportLogic/funnel'
import { FunnelBoard } from '@/features/analytics/FunnelBoard'
import { lazyWithReload } from '@/lib/chunkReload'
import { AlertTriangle, Clock, Globe } from 'lucide-react'
import { providerLabel } from '@/features/campaigns/labels'
import { ProviderMark, ProviderName } from '@/components/ProviderMark'
import { canonicalPlatform, isAdPlatform } from '@/lib/platforms'
import { ChartCard, hasFunnel, MetricLineChart, PlatformDonutChart } from '@/features/analytics/charts'
import { moneyState, rankableMoney, type MoneyTotals } from '@/lib/money/contract'
import { Num } from '@/components/ui/Num'
import { num, ratio } from '@/features/analytics/format'
import type { LivePayload } from '../api'
import { spendHiddenByLink, type useLiveMetricReader } from './liveMetrics'
import { sectionShown } from '../reportSections'
import { resultWords } from './leadResults'
import { withMark } from '@/lib/money/mark'

/*
 * The sections a live link composes its modes from — lifted out of the single long page so each mode
 * uses the same block rather than a copy of it. Their bodies are unchanged: every money decision, every
 * «unreported is not zero» rule and every comment stating why travelled with them.
 */

type Reader = ReturnType<typeof useLiveMetricReader>

const JourneyFunnel = lazyWithReload(() => import('@/features/analytics/JourneyFunnel').then((m) => ({ default: m.JourneyFunnel })))
const MONEY_METRICS = new Set(['cpa', 'cpc', 'cpm', 'cpl', 'cpi', 'cpe', 'cost_per_lpv'])

/**
 * The strongest and weakest PLATFORM inside each objective path — as two figures, not a sentence.
 *
 * Ranked inside a path, never across paths (a brand path is not weak for producing no revenue). The
 * figure is the path's own ranking metric in the same notation every other card uses: a cost per
 * result exact, a return as a multiplier, a rate as a percentage.
 */
export function ObjectiveLeaders({ payload, ar, reader }: { payload: LivePayload; ar: boolean; reader: Reader }) {
  const paths = (payload.objective_leaders?.paths ?? []).filter((p) => p.comparable && p.strongest && p.weakest)
  if (paths.length === 0) return null

  const value = (metric: string, v: number | null | undefined): string => {
    if (v === null || v === undefined) return '—'
    if (MONEY_METRICS.has(metric)) return reader.asExactMoney(v)
    if (metric === 'roas') return ratio(v)
    if (metric === 'ctr' || metric.endsWith('_rate')) return `${(v * 100).toFixed(2)}%`
    return reader.count(v).text
  }
  const label = (metric: string) => (reader.meta[metric] ? (ar ? reader.meta[metric].ar : reader.meta[metric].en) : metric)

  return (
    <section data-testid="live-objective-leaders">
      <div className="mb-3">
        <h3 className="text-base font-bold tracking-tight text-text-primary">
          {ar ? 'الأقوى والأضعف لكل هدف' : 'Strongest and weakest, per objective'}
        </h3>
      </div>
      <div className={`grid gap-3 ${paths.length > 1 ? 'md:grid-cols-2' : ''}`}>
        {paths.map((path) => (
          <div key={path.path} data-testid={`live-leaders-${path.path}`} className="rounded-2xl border border-border bg-surface p-4">
            <div className="mb-3 flex items-baseline justify-between gap-2">
              <span className="font-semibold text-text-primary">{ar ? path.label_ar : path.label_en}</span>
              <span className="text-xs text-text-muted">{label(path.strongest?.metric ?? path.metric)}</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {([['strongest', path.strongest, 'text-success', '▲'], ['weakest', path.weakest, 'text-danger', '▼']] as const).map(([kind, leader, tone, mark]) => {
                const key = canonicalPlatform(leader?.name ?? '')

                return (
                  <div key={kind} data-testid={`live-leaders-${path.path}-${kind}`} className="min-w-0 rounded-xl bg-surface-secondary p-3">
                    <div className={`text-[11px] font-semibold ${tone}`}>
                      <span aria-hidden>{mark} </span>{kind === 'strongest' ? (ar ? 'الأقوى' : 'Strongest') : (ar ? 'الأضعف' : 'Weakest')}
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 truncate text-sm font-bold text-text-primary">
                      <ProviderName provider={key} locale={ar ? 'ar' : 'en'} size={18} />
                    </div>
                    <div className="tnum mt-1 text-lg font-extrabold text-text-primary">
                      <Num>{value(leader?.metric ?? path.metric, leader?.value)}</Num>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

export function ObjectiveSplit({ payload, ar, reader }: { payload: LivePayload; ar: boolean; reader: Reader }) {
  const { asMoney, asExactMoney, revealed } = reader

  return (
    <>
        {payload.objective_performance && (
          <div data-testid="live-objective-split" className="mt-6 rounded-2xl border border-border bg-surface p-4">
            <h3 className="text-base font-bold text-text-primary">
              {ar ? 'المباشر مقابل المخلوط' : 'Direct against blended'}
            </h3>

            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              {([['direct', payload.objective_performance.direct], ['blended', payload.objective_performance.blended]] as const).map(([kind, block]) => (
                <div key={kind} data-testid={`live-objective-${kind}`} className="rounded-xl border border-border p-3">
                  {/* The definition is a hover away rather than a paragraph under every figure — the client came for the figures. */}
                  <div
                    className="text-sm font-semibold text-text-primary"
                    title={kind === 'direct'
                      ? (ar ? 'إنفاق مسار المبيعات وحده، مقسومًا على طلباته.' : 'The sales path’s spend alone, over the orders it produced.')
                      : (ar ? 'كل الإنفاق في الفترة، بما فيه ما لم يكن يشتري طلبًا.' : 'All the spend in the window, including what was not buying an order.')}
                  >
                    {ar ? block.label_ar : block.label_en}
                  </div>
                  <dl className="mt-1 grid grid-cols-2 gap-1.5 text-xs">
                    <div>
                      <dt className="text-text-muted">{ar ? 'الإنفاق' : 'Spend'}</dt>
                      {/*
                        NUMBER-PRESENTATION-001 — the last two abbreviations on this page.
                        A census of the rendered report found six compact money figures; the KPI
                        cards and both detail tables revealed theirs, and these two did not. They
                        are the same «10.8K USD» the reader sees above, and a client comparing
                        direct against blended is doing arithmetic on figures the page rounded.
                      */}
                      <dd
                       
                        className="text-start tnum font-semibold text-text-primary"
                        title={revealed(block.spend)}
                      >
                        <Num>{asMoney(block.spend)}</Num>
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-muted">{ar ? 'تكلفة الطلب' : 'Cost per order'}</dt>
                      <dd className="tnum font-semibold text-text-primary">
                        <Num>{/*
                          Null stays «—». A cost per order that nobody could compute is not a cost of
                          zero, and this is the figure a client acts on.
                        */}
                        {/*
                          NUMBER-PRESENTATION-001 — a cost per order keeps its decimals.
                        
                          `asMoney()` is the COMPACT reader: it rounds 17.62 to «18 USD». Production
                          printed «تكلفة الطلب 17 USD» in this block beside «17.62» on the KPI card
                          above it — the same figure, twice, differently, on one page. And the whole
                          point of this panel is the COMPARISON between direct and blended: rounded to
                          whole units, 17.62 against 18.40 reads as «17 vs 18», a gap a third bigger
                          than the real one, on the one number a merchant decides from.
                        
                          Every other cost-per on this page already goes through `asExactMoney` —
                          `cpa`, `cpm`, `cpc`, `cpl`, `cpi`, `cpe` and cost per visit all do. This
                          block was the exception.
                        */}
                        {kind === 'direct'
                          ? (block as typeof payload.objective_performance.direct).cpa === null
                            ? '—'
                            : asExactMoney((block as typeof payload.objective_performance.direct).cpa)
                          : (block as typeof payload.objective_performance.blended).blended_cpa === null
                            ? '—'
                            : asExactMoney((block as typeof payload.objective_performance.blended).blended_cpa)}</Num>
                      </dd>
                    </div>
                  </dl>
                </div>
              ))}
            </div>
          </div>
        )}
    </>
  )
}

/** Whether a money chart may draw the scope's spend — PARTIAL-WITHHELD-001 (client charts). */
export function useSpendCharting(payload: LivePayload, currency: string) {
  return useMemo(() => {
    const spendState = moneyState(payload.totals as MoneyTotals, 'spend').state
    return {
      spendChartable: spendState === 'complete_converted' || spendState === 'zero',
      platformSpendRank: rankableMoney((payload.platforms ?? []) as MoneyTotals[], 'spend', currency),
    }
  }, [payload, currency])
}

export function TrendAndDistribution({ payload, ar, currency }: { payload: LivePayload; ar: boolean; currency: string }) {
  const { spendChartable, platformSpendRank } = useSpendCharting(payload, currency)
  // One card per section: the trend belongs to `trends`, the spend split to `platform_comparison`.
  const trend = sectionShown(payload, 'trends')
  // A link that hides spend has no spend split to draw, and no spend line to apologise for.
  const noSpend = spendHiddenByLink(payload)
  const split = sectionShown(payload, 'platform_comparison') && !noSpend
  if (!trend && !split) return null
  const words = resultWords(payload, ar)

  return (
    <>
        <div className="mt-3 grid gap-3 lg:grid-cols-3" data-testid="live-platforms">
          {trend && (
          <ChartCard title={ar ? 'الأداء بمرور الوقت' : 'Performance over time'} className={split ? 'lg:col-span-2' : 'lg:col-span-3'}>
            <MetricLineChart
              data={payload.timeseries ?? []}
              currency={currency}
              height={220}
              /* Results on their own axis: on the spend axis a few hundred orders draw as a flat line at zero. */
              rightAxisFor={words.series?.key ?? 'clicks'}
              series={[
                // The spend line is drawn only when spend is in the report currency; otherwise it would
                // label a withheld/partial figure with a currency it is not in.
                ...(spendChartable ? [{ key: 'spend', name: ar ? 'الإنفاق' : 'Spend', color: 'var(--brand-600)', kind: 'money' as const }] : []),
                { key: 'clicks', name: ar ? 'النقرات' : 'Clicks', color: 'var(--info)', kind: 'num' as const },
                // NASEL 2026-10-29 — the daily result is the resolver's own (native submissions), never the platform's generic conversion.
                ...(words.series ? [{ key: words.series.key, name: words.series.name, color: 'var(--purple)', kind: 'num' as const }] : []),
              ]}
            />
            {!spendChartable && !noSpend && (
              <p className="mt-1 text-center text-[11px] text-text-muted">{ar ? 'خط الإنفاق غير معروض: المبالغ بانتظار سعر صرف أو بعملات متعددة' : 'Spend line hidden: amounts await an exchange rate or span currencies'}</p>
            )}
          </ChartCard>
          )}
          {split && (
          <ChartCard title={ar ? 'توزيع الإنفاق' : 'Spend by platform'} className={trend ? undefined : 'lg:col-span-3'}>
            {platformSpendRank === null ? (
              <p className="flex h-[220px] items-center justify-center text-center text-sm text-text-muted">{ar ? 'توزيع الإنفاق غير متاح — مبالغ بانتظار سعر صرف أو بعملات متعددة لا تُجمع' : 'Spend share unavailable — amounts await a rate or span currencies'}</p>
            ) : (
              <>
                <PlatformDonutChart
                  data={(payload.platforms ?? []).flatMap((p, i) => {
                    const value = platformSpendRank.values[i]
                    // The platform's NAME, not its key: «snapchat» is a database value, «سناب شات» is a platform.
                    return value === null ? [] : [{ name: providerLabel(canonicalPlatform(p.provider), ar ? 'ar' : 'en'), value, key: canonicalPlatform(p.provider) }]
                  })}
                  currency={platformSpendRank.currency ?? currency}
                  height={220}
                />
                {platformSpendRank.dropped > 0 && (
                  <p className="mt-1 text-center text-[11px] text-text-muted">
                    {ar
                      ? `${platformSpendRank.dropped} منصة غير مُدرجة: مبالغ بانتظار سعر صرف أو بعملات متعددة`
                      : `${platformSpendRank.dropped} platform(s) not included: amounts await a rate or span currencies`}
                  </p>
                )}
              </>
            )}
          </ChartCard>
          )}
        </div>
    </>
  )
}

export function FunnelSection({ payload, ar, currency }: { payload: LivePayload; ar: boolean; currency: string }) {
  return (
    <>
        {hasFunnel(payload.funnel ?? []) && (
        <div className="mt-3 grid gap-3" data-testid="live-funnel">
          <div>
            <FunnelBoard title={ar ? 'قمع المنصات الإعلانية' : 'Ad platforms funnel'} stages={payload.funnel ?? []} currency={currency} ar={ar} {...funnelTrendInput(payload)} />
            {/* FUNNEL-NULL-001 — said once in a sentence as well as drawn. The client has no second
                view of their account to check a gap against, so the gap must explain itself. */}
            {(payload.funnel ?? []).some((s) => !s.reported) && (
              <p className="mt-3 text-xs text-text-muted" data-testid="shared-funnel-unreported">
                {ar
                  ? `لم ترسل أي منصة هذه المراحل في هذه الفترة: ${(payload.funnel ?? []).filter((s) => !s.reported).map((s) => s.label).join('، ')}. الفراغ ليس صفرًا.`
                  : `No platform reported these stages in this period: ${(payload.funnel ?? []).filter((s) => !s.reported).map((s) => s.label).join(', ')}. A gap is not a zero.`}
              </p>
            )}
          </div>
        </div>
        )}
    </>
  )
}

/**
 * GA4-INTEGRATION-001 — the client's own site, measured by their own Analytics.
 *
 * ## Why it is a section of its own and not another row of KPIs
 *
 * An ad platform reports what IT believes its ads caused. GA4 reports what happened on the client's
 * site, attributed by GA4's own model, in the property's own calendar. The two are not addable, and
 * a reader shown two revenue figures on one page will add them unless the page says not to. So this
 * block says it, in one line, every time it is drawn.
 *
 * ## What it never does
 *
 * No ratio is computed between these figures and the campaigns'. No «return» appears here, because a
 * return needs a spend and GA4 has none — and the spend one section up was paid to platforms whose
 * attribution is not this one's.
 *
 * ## Absent, withheld and zero are three different things
 *
 * `absent` is «this property does not measure it» — a site with no ecommerce reports no revenue, and
 * «‏0.00 ر.س» would tell a client their site earned nothing. `withheld` is «the operator hid it on
 * this link». Both are said in their own words, and neither is a zero.
 */
const MEASURED_COUNTS = ['sessions', 'users', 'new_users', 'page_views', 'key_events', 'transactions'] as const

const MEASURED_LABELS: Record<string, { ar: string; en: string }> = {
  sessions: { ar: 'الجلسات', en: 'Sessions' },
  users: { ar: 'المستخدمون', en: 'Users' },
  new_users: { ar: 'مستخدمون جدد', en: 'New users' },
  page_views: { ar: 'مشاهدات الصفحات', en: 'Page views' },
  key_events: { ar: 'الأحداث الرئيسية', en: 'Key events' },
  transactions: { ar: 'العمليات', en: 'Transactions' },
  revenue: { ar: 'إيراد الموقع', en: 'Site revenue' },
  engagement_rate: { ar: 'معدل التفاعل', en: 'Engagement rate' },
}

export function SiteMeasurementSection({ payload, ar }: { payload: LivePayload; ar: boolean }) {
  const measured = payload.site_measurement

  if (measured == null) return null

  const withheld = measured.withheld ?? []
  const absentNames = measured.absent
    .map((key) => (ar ? MEASURED_LABELS[key]?.ar : MEASURED_LABELS[key]?.en) ?? key)

  return (
    <div data-testid="shared-site-measurement" className="rounded-2xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-bold text-text-primary">{ar ? 'قياس موقعك' : 'Your site, measured'}</h3>
          {/*
            The one sentence this block exists to say. Drawn every time, not once in a footnote:
            without it two revenue numbers on one page are an invitation to add them.
          */}
          <p data-testid="site-measurement-not-blended" className="mt-1 text-xs leading-relaxed text-text-secondary">
            {ar
              ? 'أرقام القياس الرقمي لموقعك لا تُجمع مع أرقام المنصات الإعلانية — لكلٍّ نموذج إسناده.'
              : 'Your website’s digital measurement, never added to the platforms’ figures — each has its own attribution.'}
          </p>
        </div>
        {measured.property.timezone && (
          <p className="shrink-0 text-[11px] text-text-muted">
            {ar ? 'بتوقيت' : 'Measured on'} <Num className="tnum">{measured.property.timezone}</Num>
          </p>
        )}
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
        {MEASURED_COUNTS.filter((key) => measured.totals[key] != null).map((key) => (
          <div key={key} data-testid={`site-metric-${key}`} className="rounded-lg bg-surface-secondary px-3 py-2">
            <dt className="text-[11px] text-text-muted">{ar ? MEASURED_LABELS[key]!.ar : MEASURED_LABELS[key]!.en}</dt>
            <dd className="font-extrabold text-text-primary">
              <Num className="tnum">
                {measured.totals[key]!.toLocaleString(ar ? 'ar-SA-u-nu-latn' : 'en-GB', { maximumFractionDigits: 0 })}
              </Num>
            </dd>
          </div>
        ))}

        {measured.totals.revenue != null && (
          <div data-testid="site-metric-revenue" className="rounded-lg bg-surface-secondary px-3 py-2">
            <dt className="text-[11px] text-text-muted">{ar ? MEASURED_LABELS.revenue!.ar : MEASURED_LABELS.revenue!.en}</dt>
            <dd className="font-extrabold text-text-primary">
              <Num className="tnum">
                {/* The PROPERTY's currency, which is frequently not the report's. Stated, never converted. */}
                {withMark(measured.totals.revenue.toLocaleString(ar ? 'ar-SA-u-nu-latn' : 'en-GB', { maximumFractionDigits: 2 }), measured.currency)}
              </Num>
            </dd>
          </div>
        )}

        {measured.rates.engagement_rate != null && (
          <div data-testid="site-metric-engagement_rate" className="rounded-lg bg-surface-secondary px-3 py-2">
            <dt className="text-[11px] text-text-muted">{ar ? MEASURED_LABELS.engagement_rate!.ar : MEASURED_LABELS.engagement_rate!.en}</dt>
            <dd className="font-extrabold text-text-primary">
              {/* Averaged by each day's sessions on the server — a week of fractions is not a sum. */}
              <Num className="tnum">{(measured.rates.engagement_rate * 100).toFixed(1)}%</Num>
            </dd>
          </div>
        )}
      </dl>

      {withheld.length > 0 && (
        /* Said as withheld, so it is not read as unmeasured. */
        <p data-testid="site-measurement-withheld" className="mt-2 text-[11px] text-text-muted">
          {ar
            ? `أُخفيت من هذا الرابط: ${withheld.map((k) => MEASURED_LABELS[k]?.ar ?? k).join('، ')}.`
            : `Hidden on this link: ${withheld.map((k) => MEASURED_LABELS[k]?.en ?? k).join(', ')}.`}
        </p>
      )}

      {absentNames.length > 0 && (
        /* «This property does not measure it» — a different sentence from the one above, on purpose. */
        <p data-testid="site-measurement-absent" className="mt-1 text-[11px] text-text-muted">
          {ar
            ? `لا تقيس هذه الخاصية: ${absentNames.join('، ')}. الفراغ ليس صفرًا.`
            : `This property does not measure: ${absentNames.join(', ')}. A gap is not a zero.`}
        </p>
      )}

      <p className="mt-2 text-[11px] text-text-muted">
        {ar ? 'أيام مقروءة في الفترة' : 'Days read in the period'}: <Num className="tnum">{measured.days}</Num>
      </p>
    </div>
  )
}

/** A reporting clock said as its city — «بتوقيت الرياض» — with the zone itself kept in the chip's title. */
const ZONE_CITY: Record<string, { ar: string; en: string }> = {
  'Asia/Riyadh': { ar: 'الرياض', en: 'Riyadh' }, 'Asia/Dubai': { ar: 'دبي', en: 'Dubai' }, 'Asia/Kuwait': { ar: 'الكويت', en: 'Kuwait' },
  'Asia/Qatar': { ar: 'الدوحة', en: 'Doha' }, 'Asia/Bahrain': { ar: 'المنامة', en: 'Manama' }, 'Asia/Muscat': { ar: 'مسقط', en: 'Muscat' },
  'Africa/Cairo': { ar: 'القاهرة', en: 'Cairo' }, 'Asia/Amman': { ar: 'عمّان', en: 'Amman' }, UTC: { ar: 'UTC', en: 'UTC' },
}
function zoneWords(zone: string, ar: boolean): string {
  const city = ZONE_CITY[zone]?.[ar ? 'ar' : 'en'] ?? zone.split('/').pop()?.replace(/_/g, ' ') ?? zone

  return ar ? `بتوقيت ${city}` : `${city} time`
}

export function StoreFunnelSection({ payload, ar }: { payload: LivePayload; ar: boolean }) {
  return (
    <>
        {payload.store_funnel && (
          <div data-testid="shared-store-funnel" className="rounded-2xl border border-border bg-surface p-4">
            <h3 className="font-bold text-text-primary">{ar ? 'طلبات المتجر' : 'Store orders'}</h3>
            {/* The bars follow the creative funnel of the content page: one bar a stage, the source beside its name, a withheld stage drawn as an outline. Widths are on a log scale because impressions and orders are orders of magnitude apart. */}
            {/* DESIGN-CONSTITUTION-001 — the journey as one funnel: two sources, rates only inside a source, revenue closing it (JourneyFunnel). */}
            <div className="mt-3">
              <Suspense fallback={null}>
              <JourneyFunnel
                ar={ar}
                stages={payload.store_funnel.stages}
                revenue={payload.store_funnel.totals.revenue}
                currency={payload.store_funnel.coverage.reporting_currency}
                aov={payload.store_funnel.derived.aov}
                roas={payload.store_funnel.derived.roas}
                platforms={(payload.platforms ?? []).map((p) => String(p.provider)).filter((p, i, a) => a.indexOf(p) === i)}
                stores={payload.store_funnel.coverage.store_providers ?? []}
              />
              </Suspense>
            </div>
            {/* Facts about the period, as marks: a withheld-money count, the assumed clock, the clock and the order count. Each keeps its full sentence as a tooltip, never as a line of text. */}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {payload.store_funnel.coverage.orders_with_money_withheld > 0 && (
                <span data-testid="shared-money-withheld" title={ar
                  ? `${payload.store_funnel.coverage.orders_with_money_withheld} طلبًا بعملة (${payload.store_funnel.coverage.money_withheld_currencies.join('، ')}) لا يوجد لها سعر صرف مؤرّخ، فلم تُحتسب ضمن الإيرادات.`
                  : `${payload.store_funnel.coverage.orders_with_money_withheld} order(s) in ${payload.store_funnel.coverage.money_withheld_currencies.join(', ')} have no dated exchange rate and are not included in revenue.`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-warning/40 bg-warning/10 px-2.5 py-1 text-xs font-semibold text-warning">
                  <AlertTriangle size={12} aria-hidden />
                  <Num className="tnum">{payload.store_funnel.coverage.orders_with_money_withheld} · {payload.store_funnel.coverage.money_withheld_currencies.join(' ')}</Num>
                </span>
              )}
              {(payload.store_funnel.coverage.orders_with_assumed_timezone ?? 0) > 0 && (
                <span data-testid="shared-assumed-timezone" title={ar
                  ? `${payload.store_funnel.coverage.orders_with_assumed_timezone} طلبًا لم يذكر متجرها المنطقة الزمنية، فاعتُبرت UTC.`
                  : `${payload.store_funnel.coverage.orders_with_assumed_timezone} order(s) come from a store that states no timezone, so UTC was assumed.`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-warning/40 bg-warning/10 px-2.5 py-1 text-xs font-semibold text-warning">
                  <Clock size={12} aria-hidden />
                  <Num className="tnum">{payload.store_funnel.coverage.orders_with_assumed_timezone} · UTC</Num>
                </span>
              )}
              {/* JOURNEY-FOOTER-001 (Owner 2026-12-23 21:15): the store's own mark and its orders in words, as the analytics footer says
                  them; the clock as a city, never a raw «Asia/Riyadh» beside a bare count. */}
              <span data-testid="shared-store-orders" title={ar ? 'الطلبات في الفترة' : 'Orders in the period'} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-secondary px-2.5 py-1 text-xs font-semibold text-text-secondary">
                {(payload.store_funnel.coverage.store_providers ?? []).map((p) => <ProviderMark key={p} provider={p} size={14} bare />)}
                <Num className="tnum">{ar ? `${num(payload.store_funnel.coverage.orders_in_window)} طلبًا` : `${num(payload.store_funnel.coverage.orders_in_window)} orders`}</Num>
              </span>
              {payload.store_funnel.coverage.reporting_timezone && (
                <span data-testid="shared-reporting-timezone" title={payload.store_funnel.coverage.reporting_timezone} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-secondary px-2.5 py-1 text-xs font-semibold text-text-secondary">
                  <Globe size={12} aria-hidden />{zoneWords(payload.store_funnel.coverage.reporting_timezone, ar)}
                </span>
              )}
            </div>
          </div>
        )}
    </>
  )
}

export function FreshnessStrip({
  freshness,
  ar,
}: {
  freshness: LivePayload['freshness']
  ar: boolean
}) {
  /*
   * CLIENT-DIAGNOSTIC-SEPARATION-001 — what a client can act on, and nothing else.
   *
   * This printed a sync clock per platform — «ميتا: 18 أغسطس 23:59» — and, for an unconnected one,
   * «بانتظار بيانات الاعتماد». Both are facts about US. A client cannot act on the timestamp,
   * cannot ask anyone to change it, and «credentials» is a word from our side of the wall.
   *
   * The fact underneath is theirs and must NOT be lost: a total that silently omits a platform is
   * worse than any diagnostic. So the sentence survives, in their vocabulary — these figures do not
   * include Snapchat — and everything about our plumbing goes. The platform is NAMED rather than
   * keyed, because `snapchat` is a database value and «سناب شات» is a platform they buy on.
   */
  // REPORT-WEBSITE-TAB-001 — the website is not an excluded ad platform: it has its own tab and its own empty state.
  const excluded = freshness.filter((f) => f.state === 'awaiting_credentials' && isAdPlatform(f.provider))

  // REPORT-FRESHNESS-DATE-001 — no banner over the figures: a late platform holds the footer's date back instead (`reportStamp`).
  const stamp = null

  if (excluded.length === 0) return stamp

  const names = excluded
    .map((f) => providerLabel(canonicalPlatform(f.provider), ar ? 'ar' : 'en'))
    .join(ar ? '، ' : ', ')

  return (
    <>
      {stamp}
      <p
        data-testid="live-freshness"
        className="flex items-start gap-1.5 rounded-xl border border-border bg-[var(--warning-background)] px-3 py-2 text-xs text-warning"
      >
        <AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden />
        <span>
          {ar
            ? `الأرقام في هذا التقرير لا تشمل: ${names}.`
            : `The figures in this report do not include: ${names}.`}
        </span>
      </p>
    </>
  )
}

