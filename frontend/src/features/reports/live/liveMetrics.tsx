import { useMemo } from 'react'
import { readMetricValue, type MetricValue } from '@/lib/metricValue'
import { liveMoneyFromTotals, money, moneyExact, ratio, wholeMoney } from '@/features/analytics/format'
import { formatMoneyReading, readCostPer, readRoas, type MoneyTotals } from '@/lib/money/contract'
import type { LivePayload } from '../api'
import { clientKpiKeys } from '../clientKpis'
import { frequencyText, rateText } from '@/features/analyticsShared/kpiFormat'
import { landingLabel, purchaseIsLandingProxy, resultWords } from './leadResults'

/**
 * How every figure on a live client link is read — one definition, shared by every mode.
 *
 * Moved out of `LiveSharedReport` when the page became four modes: a summary card and a dashboard
 * card stating «spend» two different ways would be the MONEY-SCOPE-TRUTH-001 defect rebuilt on a new
 * surface. Each metric carries its own formatting, so «spend» is always money through the contract and
 * «ROAS» always a multiplier, wherever it appears.
 */
export type MetricMeta = {
  ar: string
  en: string
  invertGood?: boolean
  format: (
    t: LivePayload['totals'],
    p: LivePayload,
    money: (v: number | null | undefined) => string,
    count: (v: number | null | undefined) => MetricValue,
  ) => MetricValue
}

/**
 * One funnel stage's count, from the reading that belongs to no section — RESULT-STAGE-TRUTH-001.
 *
 * `result_stages` first, because `funnel` is emptied by the executive summary and by the funnel
 * section switch, and a card that reads it disappears with the chart. The funnel is still the
 * fallback: a link created before these readings existed carries one and not the other.
 *
 * `undefined` for a stage the platform never reported, which the count formatter renders as
 * unavailable. Never 0 — a basket add nobody counted is not a basket add that happened zero times.
 */
export function stageCount(payload: LivePayload, stage: string): number | null | undefined {
  const reading = payload.result_stages?.[stage]

  if (reading !== undefined) {
    return reading.reported ? reading.count : undefined
  }

  const row = payload.funnel?.find((f) => f.stage === stage)

  if (row === undefined) return undefined

  return row.reported ? row.count : undefined
}

export function useLiveMetricReader(currency: string, ar: boolean) {
  /*
   * `asMoney`, not `money`: this closure already carries the payload's currency, and a second thing
   * called `money` in a file that also formats money is how a missing currency hides in plain sight.
   *
   * ## Why it delegates rather than formatting its own way — MONEY-SCOPE-TRUTH-001
   *
   * It used `Intl` with `style: 'currency'`, which printed «$7,420» — while every table on the SAME
   * page, drawn by `MetricTable` through the money contract, printed «7.75K USD». One document, two
   * notations for one currency, observed on the owner's live link. A reader comparing the strip to
   * the table below it has to decide whether they are looking at the same units, and that is a
   * question a report must never make them ask.
   *
   * Two further things the symbol form got wrong and this does not: a currency the scope cannot
   * state comes back bare rather than under a guessed symbol, and `$` is the symbol of a dozen
   * currencies — «USD» spelled out is the one form that cannot be misread.
   */
  const asMoney = useMemo(() => (v: number | null | undefined) => money(v, currency || null), [currency])
  /*
   * A cost-per is stated EXACTLY — §58, and found by reading the page rather than the code.
   *
   * Every cost-per here went through `asMoney`, which compacts: a CPC of about one and a half dollars
   * printed «2 USD» on a client's link. On a total the fraction is noise; on a cost-per it IS the
   * figure, and «2» instead of «1.50» is a different decision about the same campaign.
   */
  /*
   * The figure behind an abbreviation, or undefined when the abbreviation IS the figure.
   *
   * `title` takes undefined rather than null, and a tooltip repeating the cell teaches a reader to
   * stop opening them — so it is only set where compacting actually hid something.
   */
  const revealed = useMemo(() => (v: number | null | undefined): string | undefined => {
    if (v === null || v === undefined) return undefined
    const shown = money(v, currency || null)
    const whole = wholeMoney(v, currency || undefined)

    return shown === whole ? undefined : whole
  }, [currency])

  const asExactMoney = useMemo(() => (v: number | null | undefined) => moneyExact(v, currency || null), [currency])
  /*
   * A count, through the product's one value law — §58.
   *
   * This formatted every count in full: the owner's screenshot shows «29,210», «4,127,676» and
   * «1,723,184» beside «5.54K USD» in one row of six cards. Three notations for one idea, on the page
   * a client reads, and the client has to decide for themselves whether four million one hundred
   * twenty-seven thousand is a lot. A figure read for SCALE is read faster compact, and the exact one
   * stays a hover away rather than being lost.
   */
  const count = (v: number | null | undefined) => readMetricValue('number', v)

  /** A reading that is already final — money through the contract, a percentage, a ratio. */
  const plain = (text: string): MetricValue => ({ text, exact: null, value: null })

  /*
   * A money card reveals its exact amount, exactly as the counts beside it already do.
   *
   * NUMBER-PRESENTATION-001. Measured on production: «الظهور 7.08M» revealed 7,077,158 and «النقرات
   * 42.7K» revealed 42,738, while «الإنفاق 10.8K USD» revealed nothing — the one card on the block
   * whose figure is the reader's own money. `plain()` drops whatever the reading knew, and the money
   * reading has carried its own exact figure since the detail table was fixed for the same defect.
   */
  const asReading = (r: { text: string; exact: string | null }): MetricValue =>
    ({ text: r.text, exact: r.exact, value: null })

  /*
   * How each chosen metric is rendered.
   *
   * A table rather than a chain of conditionals, because the SET is chosen by the operator at link
   * time and the page must be able to render any subset in the order they picked. Formatting lives
   * with the metric so «spend» is always money and «ROAS» is always a multiplier, wherever it appears.
   */
  const METRIC_META: Record<string, MetricMeta> = {
    // PARTIAL-WITHHELD-001 — a client link is the one place the reader has no other view, so money
    // goes through the contract: partial/mixed ⇒ «—», withheld ⇒ the original in its own currency,
    // never the coalesced 0 or the converted subset.
    spend: { ar: 'الإنفاق', en: 'Spend', invertGood: true, format: (t, p) => asReading(liveMoneyFromTotals(t as MoneyTotals, 'spend', ar, p.currency)) },
    impressions: { ar: 'الظهور', en: 'Impressions', format: (t, _p, _m, count) => count(t.impressions) },
    clicks: { ar: 'النقرات', en: 'Clicks', format: (t, _p, _m, count) => count(t.clicks) },
    ctr: { ar: 'معدل النقر', en: 'CTR', format: (t) => plain(rateText(t.ctr)) },
    // The platform's own optimised-for conversion. Never called «Results»: that name belongs to an event the link defined (RESULT-EVENTS-001).
    conversions: { ar: 'تحويلات المنصة', en: 'Platform conversions', format: (t, _p, _m, count) => count(t.conversions) },
    /*
     * RESULT-STAGE-TRUTH-001 — read the STAGE, not the section that happens to draw it.
     *
     * A basket add is a funnel stage rather than a total, and it is read from the stage reading
     * because the totals pivot coalesces every stage to zero: «never counted» and «counted none»
     * would be the same 0 on a client's page.
     *
     * It used to read `payload.funnel`, which is a SECTION's data. An executive summary empties that
     * list and so does an operator who switches the funnel off, so the card read `undefined` and the
     * figure disappeared — «الإضافة إلى السلة لا تظهر في التقارير» — even from reports whose operator
     * had ticked it by name. `result_stages` belongs to no section; the funnel stays as the fallback
     * for a link created before it existed.
     */
    add_to_cart: { ar: 'الإضافات للسلة', en: 'Add to cart', format: (_t, p, _m, count) => count(stageCount(p, 'add_to_cart')) },
    checkout: { ar: 'بدء الدفع', en: 'Checkout', format: (_t, p, _m, count) => count(stageCount(p, 'checkout')) },
    purchases: { ar: 'الطلبات', en: 'Purchases', format: (t, _p, _m, count) => count(t.purchases) },
    revenue: { ar: 'الإيرادات', en: 'Revenue', format: (t, p) => asReading(liveMoneyFromTotals(t as MoneyTotals, 'revenue', ar, p.currency)) },
    roas: { ar: 'معدل العائد', en: 'ROAS', format: (t) => { const r = readRoas(t as MoneyTotals, ar); return plain(ratio(r.value)) } },
    // NASEL 2026-10-29 — Results and their cost as the link DEFINED them (`results`), never the platform's generic conversion.
    results: { ar: 'النتائج', en: 'Results', format: (_t, p, _m, count) => (p.results?.configured !== true || p.results.total == null ? plain(ar ? 'غير متاح' : 'Not available') : count(p.results.total)) },
    cost_per_result: { ar: 'تكلفة النتيجة', en: 'Cost per result', invertGood: true, format: (_t, p) => (p.results?.configured !== true || p.results.cost == null ? plain(ar ? 'غير متاح' : 'Not available') : plain(asExactMoney(p.results.cost))) },
    cpa: { ar: 'تكلفة تحويل المنصة', en: 'Cost per platform conversion', invertGood: true, format: (t, p) => plain(formatMoneyReading(readCostPer(t as MoneyTotals, 'cpa', 'conversions', p.currency, ar), (v) => asExactMoney(v))) },
    /*
     * The rest of what a marketing path is judged on — ANALYTICS-OBJECTIVE-SYSTEM-001.
     *
     * `objective_performance` names these per path (`headline_metrics`), and the client block could
     * render none of them: an awareness report is judged on reach, frequency and CPM, and the block
     * offered impressions and add-to-cart. Every cost-per goes through the money contract, exactly as
     * `cpa` does — a rate whose numerator is partly withheld is «—», never the converted subset.
     */
    reach: { ar: 'الوصول', en: 'Reach', format: (t, _p, _m, count) => count(t.reach) },
    frequency: { ar: 'التكرار', en: 'Frequency', format: (t) => plain(frequencyText(t.frequency)) },
    cpm: { ar: 'تكلفة الألف ظهور', en: 'CPM', invertGood: true, format: (t, p) => plain(formatMoneyReading(readCostPer(t as MoneyTotals, 'cpm', (Number(t.impressions ?? 0)) / 1000, p.currency, ar), (v) => asExactMoney(v))) },
    cpc: { ar: 'تكلفة النقرة', en: 'CPC', invertGood: true, format: (t, p) => plain(formatMoneyReading(readCostPer(t as MoneyTotals, 'cpc', 'clicks', p.currency, ar), (v) => asExactMoney(v))) },
    // LEAD-EVIDENCE-001 / LEAD-EVENTS-001 — a lead is a submission a platform REPORTED as one. Where lead events are configured for the project,
    // Leads is the verified landing-page forms plus the verified native forms (each on its own below); otherwise it is the platform's `leads`
    // metric, and «غير متاح» where none was sent. It never borrows the platform's optimised-for `conversions`, and never prints a measured zero.
    leads: { ar: 'العملاء المحتملون', en: 'Leads', format: (t, p, _m, count) => (p.results?.leads?.configured ? (p.results.leads.total == null ? plain(ar ? 'غير متاح' : 'Not available') : count(p.results.leads.total)) : p.reported?.leads === false ? plain(ar ? 'غير متاح' : 'Not available') : count(t.leads)) },
    // The funnel steps the platforms report for a landing form: InitiateCheckout is a form start, a landing page view is a visit.
    // NASEL 2026-10-29 — with verified leads configured, the landing-page funnel (landing campaigns only) is the one reading of these two.
    form_starts: { ar: 'بدء تعبئة النموذج', en: 'Form starts', format: (t, p, _m, count) => (p.results?.leads?.landing_funnel ? (p.results.leads.landing_funnel.form_starts == null ? plain(ar ? 'غير متاح' : 'Not available') : count(p.results.leads.landing_funnel.form_starts)) : p.reported?.checkout === false ? plain(ar ? 'غير متاح' : 'Not available') : count(t.checkout)) },
    page_views: { ar: 'زيارات الصفحة', en: 'Page views', format: (t, p, _m, count) => (p.results?.leads?.landing_funnel ? (p.results.leads.landing_funnel.page_views == null ? plain(ar ? 'غير متاح' : 'Not available') : count(p.results.leads.landing_funnel.page_views)) : p.reported?.landing_page_views === false ? plain(ar ? 'غير متاح' : 'Not available') : count(t.landing_page_views)) },
    landing_leads: { ar: 'عملاء صفحة الهبوط', en: 'Landing-page leads', format: (_t, p, _m, count) => (p.results?.leads?.landing == null ? plain(ar ? 'غير متاح' : 'Not available') : count(p.results.leads.landing)) },
    native_leads: { ar: 'عملاء النموذج الأصلي', en: 'Native-form leads', format: (_t, p, _m, count) => (p.results?.leads?.native == null ? plain(ar ? 'غير متاح' : 'Not available') : count(p.results.leads.native)) },
    cpl: { ar: 'تكلفة العميل المحتمل', en: 'CPL', invertGood: true, format: (t, p) => (p.results?.leads?.configured ? (p.results.leads.cost == null ? plain(ar ? 'غير متاح' : 'Not available') : plain(asExactMoney(p.results.leads.cost))) : p.reported?.leads === false ? plain(ar ? 'غير متاح' : 'Not available') : plain(formatMoneyReading(readCostPer(t as MoneyTotals, 'cpl', 'leads', p.currency, ar), (v) => asExactMoney(v)))) },
    installs: { ar: 'التثبيتات', en: 'Installs', format: (t, _p, _m, count) => count(t.installs) },
    cpi: { ar: 'تكلفة التثبيت', en: 'CPI', invertGood: true, format: (t, p) => plain(formatMoneyReading(readCostPer(t as MoneyTotals, 'cpi', 'installs', p.currency, ar), (v) => asExactMoney(v))) },
    engagements: { ar: 'التفاعلات', en: 'Engagements', format: (t, _p, _m, count) => count(t.engagements) },
    cpe: { ar: 'تكلفة التفاعل', en: 'CPE', invertGood: true, format: (t, p) => plain(formatMoneyReading(readCostPer(t as MoneyTotals, 'cpe', 'engagements', p.currency, ar), (v) => asExactMoney(v))) },
    landing_page_views: { ar: 'زيارات الصفحة', en: 'Landing page views', format: (t, _p, _m, count) => count(t.landing_page_views) },
    cost_per_lpv: { ar: 'تكلفة الزيارة', en: 'Cost per visit', invertGood: true, format: (t, p) => plain(formatMoneyReading(readCostPer(t as MoneyTotals, 'cost_per_lpv', 'landing_page_views', p.currency, ar), (v) => asExactMoney(v))) },
    conversion_rate: { ar: 'معدل التحويل', en: 'Conversion rate', format: (t) => plain(rateText(t.conversion_rate)) },
    /*
     * Average order value is deliberately NOT here yet.
     *
     * Its numerator is REVENUE, and every money reading on this block runs through `readCostPer`,
     * which is built around SPEND: a withheld amount falls back to spend ÷ denominator, so an AOV
     * routed through it would state the average order as a figure derived from what we PAID. The card
     * needs a revenue-numerator reading of its own, and inventing one here — on the page a client
     * cannot cross-check — is the fabrication the money contract exists to prevent.
     */
  }


  return useMemo(() => ({
    meta: METRIC_META,
    asMoney,
    asExactMoney,
    revealed,
    count,
    /* Which cards this report shows — decided by what it is ABOUT, not by a fixed list (`clientKpis.ts`). */
    keys: (payload: LivePayload | null | undefined) => gateResultKeys(clientKpiKeys(
      { metrics: payload?.metrics, objective_performance: payload?.objective_performance, totals: payload?.totals },
      new Set(Object.keys(METRIC_META)),
    ), payload),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [currency, ar])
}

/**
 * The card's name. Always the metric's OWN canonical term — «النتائج», «تكلفة النتيجة».
 *
 * REPORT-RESULT-KIND-001 first renamed the result card by destination («الرسائل»), and the Owner
 * ruled that wrong: the destination decides which provider metric IS the result, internally, and
 * never what the card is called — otherwise one campaign's messages, leads and results become three
 * names for one number. `result_kind` stays on the payload for calculation, diagnostics and context.
 */
export function metricLabel(meta: MetricMeta, key: string, payload: LivePayload | null | undefined, ar: boolean): string {
  // The operator's own name for this card on this link, when they gave one.
  const custom = payload?.kpi_labels?.[key]
  if (custom !== undefined && custom.trim() !== '') return custom
  // NASEL 2026-10-29 — where the landing-page result IS the purchase event, it stands in for a form completion and is not called «Purchases».
  if (payload && (key === 'purchases' || key === 'landing_leads') && purchaseIsLandingProxy(payload)) return landingLabel(payload, ar)
  // The report's own word for Results («الاهتمام») on the two cards that ARE its Results.
  if (payload && key === 'results') return resultWords(payload, ar).result
  if (payload && key === 'cost_per_result') return resultWords(payload, ar).cost

  return ar ? meta.ar : meta.en
}

/**
 * LEADS-ONLY-IN-LEAD-CAMPAIGNS-001 — a lead figure belongs to lead-generation campaigns only.
 *
 * A sales campaign's platforms report events that read as «leads» (sign-ups, form opens); drawing them as «العملاء المحتملون» beside
 * orders makes a sales report talk about a goal it never had. Leads are in scope only when the report's own evidence says a lead
 * objective ran in it: the headline result IS leads, verified leads are configured, the objective analytics holds a leads family,
 * or a delivering ad belongs to a leads campaign. Anything else (a sales or traffic report) never offers them.
 */
export function leadsInScope(payload: LivePayload | null | undefined, result?: string): boolean {
  if (!payload) return false
  if (result === 'leads') return true
  if (payload.results?.leads?.configured === true) return true
  if ((payload.objective_analytics?.families ?? []).some((f) => f.family === 'leads')) return true

  return (payload.ads ?? []).some((a) => a.objective === 'leads' && Number(a.spend ?? 0) > 0)
}

/**
 * RESULT-EVENTS-001 — which result cards a client report may draw.
 *
 * `results` / `cost_per_result` exist only where a result event is configured. And where the operator chose no KPIs, the platform's raw
 * `conversions` / `cpa` are not offered as a default at all unless the platform also reported purchases — a conversion with no purchase
 * behind it is whatever event the campaign was optimised for (a page load, a form open), not an order and not a lead. An operator's explicit
 * choice of them (a link made before Results were configurable) is still honoured.
 */
export function gateResultKeys(keys: string[], payload: LivePayload | null | undefined): string[] {
  const configured = payload?.results?.configured === true
  const chosen = (payload?.metrics?.length ?? 0) > 0

  // NASEL-KPI-ORDER-001 — a KPI the operator CHOSE is never gated away: unconfigured or unreported, its card reads «غير متاح».
  if (chosen) return keys

  return keys.filter((key) => {
    if ((key === 'leads' || key === 'cpl') && !leadsInScope(payload)) return false
    if (key === 'results' || key === 'cost_per_result') return configured
    if (key === 'landing_leads' || key === 'native_leads' || key === 'form_starts' || key === 'page_views') return payload?.results?.leads?.configured === true
    // A payload that does not say what was reported (an older one) is left exactly as it was.
    if ((key === 'conversions' || key === 'cpa') && !chosen && payload?.reported !== undefined) return payload.reported.purchases === true

    return true
  })
}

/** What kind of result the card counts — context for a tooltip, never a replacement name. */
export function resultContext(payload: LivePayload | null | undefined, ar: boolean): string | undefined {
  const kind = payload?.result_kind

  return kind ? (ar ? kind.result.ar : kind.result.en) : undefined
}

/** Money and cost-per keys: a null here is a figure the link hides or the platform did not give. */
export const MONEY_KEYS = new Set(['spend', 'revenue', 'roas', 'cpa', 'cpc', 'cpm', 'cpl', 'cpi', 'cpe', 'cost_per_lpv', 'aov'])

/**
 * Whether a card has anything to say. A card whose reading is «—» is a hole in the grid: a spend the
 * link hides, a cost-per over withheld money, a stage the platform never sent. The reason is the
 * operator's, so the client's page omits the card rather than drawing an empty one.
 */
export function cardHasFigure(key: string, text: string, payload: LivePayload): boolean {
  const trimmed = text.trim()
  if (trimmed === '' || trimmed === '—') return false
  if (MONEY_KEYS.has(key)) {
    const v = (payload.totals ?? {})[key]
    if (v === null || v === undefined) {
      // A withheld amount is shown in its own currency by the money contract; anything else is hidden.
      return /[A-Za-z]{3}|[\u0600-\u06FF]/.test(trimmed) && trimmed !== '—'
    }
  }

  return true
}

/**
 * Whether the LINK hides spend — as opposed to spend being withheld or partial.
 *
 * A hidden spend arrives as null with no withheld rows and no original amount; a withheld one carries
 * the original amount (money contract). Only the first means «this link does not show money», and a
 * client page must then omit every spend surface instead of explaining an absence it chose.
 */
export function spendHiddenByLink(payload: LivePayload): boolean {
  const t = (payload.totals ?? {}) as Record<string, unknown>
  // REPORT-FILTERS-FUNCTIONAL-001 — a link whose KPI list leaves spend out sends no spend key at all: the same «no money here».
  if (payload.totals && !('spend' in t)) return true

  return t.spend === null && (t.spend_withheld_rows === null || t.spend_withheld_rows === undefined || t.spend_withheld_rows === 0)
    && (t.spend_original === null || t.spend_original === undefined)
}
