import type { FxCoverage, SpendReading } from '@/lib/money/fx'
import type { ObjectivePathsBlock } from './ObjectivePathCards'
import type { BudgetExplanationPayload } from './BudgetReading'
import { keepPreviousData, useQueries, useQuery } from '@tanstack/react-query'
import { getEnvelope, getData, putData } from '@/lib/api/client'
import type { FilterScope } from './filterScope'

/** KPI bundle returned by every aggregation (base sums + derived ratios; nulls when undefined). */
export interface MetricTotals extends MoneyProvenance {
  impressions: number
  clicks: number
  conversions: number
  spend: number
  revenue: number
  roas: number | null
  cpa: number | null
  ctr: number | null
  cpc: number | null
  cpm: number | null
  // DASH-010-D objective-specific base + derived metrics.
  reach: number | null
  video_views: number
  video_completions: number
  landing_page_views: number
  leads: number
  qualified_leads: number
  purchases: number
  installs: number
  registrations: number
  in_app_events: number
  engagements: number
  frequency: number | null
  cpl: number | null
  cpi: number | null
  cpe: number | null
  aov: number | null
  conversion_rate: number | null
  engagement_rate: number | null
  video_completion_rate: number | null
}

/**
 * UNIFIED-001 — the connected store's own figures, beside the platforms' rather than instead of them.
 *
 * `MetricTotals.revenue` is what the ad platforms' pixels believe their clicks caused. This is the
 * merchant's ledger. They are different numbers and both are worth having, so the dashboard labels
 * which is which — and never quietly replaces one with the other.
 *
 * The page's platform and objective filters do NOT narrow these figures — spend narrows to the chosen
 * platform and an order does not, and a large share of orders carry no attribution at all. So
 * `filtered_view` is set whenever the rest of the page is narrowed and this block is not, and the card
 * says so in words. The misreading it guards against is «this is Meta's revenue».
 */
export interface CommerceSummary {
  available: boolean
  filtered_view: boolean
  unfiltered_note_ar: string
  unfiltered_note_en: string
  orders: number
  revenue: number | null
  /**
   * COMMERCE-FX-001 — the currency these figures are in, and the orders missing from them.
   *
   * Store money is converted into the project's reporting currency at import; an order whose rate
   * could not be vouched for is withheld rather than added unconverted, so the revenue can be short
   * and the strip has to be able to say so.
   */
  reporting_currency: string
  orders_with_money_withheld: number
  money_withheld_currencies: string[]
  /**
   * COMMERCE-TZ-001 — the clock this window was measured on, and how many orders had their zone
   * ASSUMED rather than stated by the store. A day is a different sixty thousand seconds in every
   * timezone, so the report says which one it used.
   */
  reporting_timezone?: string
  orders_with_assumed_timezone?: number
  attributed_orders: number
  attributed_revenue: number | null
  unattributed_orders: number
  aov: number | null
  roas: number | null
  cac: number | null
  stores: number
  store_last_synced_at: string | null
  /** STORE-MARK-FOLLOWS-STORE-001 — the linked stores' platforms (salla, zid). */
  store_providers?: string[]
}

/**
 * REPORT-OBJECTIVE-005 — what the single «conversions» figure is.
 *
 * It is the SUM of each platform's own claim, and those claims overlap: one sale clicked from two
 * platforms is reported in full by both, and no shared key exists that would prove they are the same
 * sale. `is_unique_order_count` is typed `false` rather than `boolean` — the server never sends true,
 * and a type that admitted it would let somebody write the branch that prints this as an order count.
 */
export interface ConversionsBasis {
  source: 'platform_reported'
  label_ar: string
  label_en: string
  providers: string[]
  may_double_count: boolean
  is_unique_order_count: false
  note_ar: string
  note_en: string
}

/**
 * MONEY-TRUTH-002 — provenance on breakdown rows.
 *
 * The backend's `byProvider` and `byCampaign` now carry the same withheld fields the summary does, so
 * a table row can tell «spent nothing» from «spent something we cannot convert». Declared here rather
 * than cast at the call site: a field that silently stops arriving should break the build.
 */
export interface MoneyProvenance {
  spend_withheld_rows?: number | null
  spend_original?: number | null
  revenue_withheld_rows?: number | null
  revenue_original?: number | null
  money_original_currency?: string | null
  money_original_currencies?: number | null
}

export interface Summary {
  current: MetricTotals
  previous: MetricTotals
  /** FX-APPLY-001 — what these totals were converted from («يشمل عملات محوّلة»), stale rates and withheld rows. */
  fx?: FxCoverage
  /** PROJECT-LIFECYCLE-001 §7 — the project's spend from the ONE shared aggregation (null under a platform/campaign filter). */
  spend_reading?: SpendReading | null
  delta: Partial<Record<keyof MetricTotals, number | null>>
  /**
   * UX-METRICS-001 — which of `current`'s zeros are measurements.
   *
   * The base sums coalesce to 0, so a metric no platform reports and a metric reported as zero are
   * the same number here. `reported[key] === false` means nothing was ever sent, and the card must
   * say so instead of printing a zero. Base metrics only: derived ratios are computed rather than
   * sent, and their own `null` already says «there was no denominator».
   */
  reported: Record<string, boolean>
  /**
   * METRICS-EMPTY-SCOPE-001 — whether this SCOPE holds any row at all.
   *
   * `reported` answers «which metric keys are present», which is a question about the platform —
   * and over an empty scope it answers every key false, so the strip renders «لم ترسله المنصة»
   * under each one. Narrow the objective to a family this project never bought and the dashboard
   * states the platform sends no impressions: a claim about a connector, derived from an absence of
   * campaigns.
   *
   * An empty scope has no standing to say anything about a connector. When this is false the reader
   * says one true thing about the FILTER instead.
   */
  rows_in_scope: boolean
  /**
   * ANALYTICS-COMPARE-001 — whether the comparison window holds any rows to compare against.
   *
   * A delta is null both when a metric did not move off a base of zero and when there IS no previous
   * period. The cards rendered the same «— —» for each, under a heading promising a comparison. This
   * says which, so the page can state «no previous period» once rather than six mute dashes.
   */
  previous_rows_in_scope: boolean
  previous_range: { from: string; to: string }
  /**
   * HEADLINE-SCOPE-001 — the objective families the rows in scope actually belong to.
   *
   * «كل الأهداف» describes the filter, not the data. A project whose campaigns are all Sales has one
   * objective in scope either way, and the headline row follows this rather than the filter value.
   */
  objective_families_in_scope: string[]
  commerce: CommerceSummary | null
  conversions_basis: ConversionsBasis
  /**
   * MONEY-TRUTH-001 — the currency `current`'s converted money is expressed in.
   *
   * Null when the range holds no money rows, in which case there is no currency to name. Every money
   * surface reads this instead of assuming a market's currency.
   */
  currency: string | null
  /**
   * ANALYTICS-PROVENANCE-001 — whether these figures are real, seeded, or both.
   *
   * Derived by the backend from `is_demo` on the rows actually in scope. The frontend must not infer
   * it from the environment or a constant: neither knows whose rows these are.
   */
  provenance: { source: 'live' | 'demo' | 'mixed' | 'none'; live_rows: number; demo_rows: number }
}
export interface TimePoint extends MetricTotals {
  date: string
}
export interface PlatformRow extends MetricTotals, MoneyProvenance {
  provider: string
  /** Null when no spend was recorded in the window: a share of nothing is not zero. */
  spend_share: number | null
}
export interface CampaignRow extends MetricTotals {
  campaign_id: string
  campaign_name: string | null
  provider: string
  objective: string | null
  /**
   * ANALYTICS-OBJECTIVE-VISIBLE-001 — the canonical family, computed by the BACKEND.
   *
   * Never derived here. `CampaignObjective::family()` is the one mapping, and a copy in TypeScript
   * would drift the first time an objective is added — silently grouping a campaign under a verdict
   * it was never bought for.
   */
  objective_family: string | null
  objective_source: string | null
  /**
   * ENTITY-RELEVANCE-ORDERING-001 — two facts about relevance, neither of them a verdict.
   *
   * `status` is the canonical `CampaignStatus`, normalised from each platform's own vocabulary by the
   * backend rather than guessed from a provider string here. `last_active_on` is the most recent day
   * INSIDE the requested window on which this campaign reported a positive figure — null when it
   * reported none, which is a different fact from a day of zeros.
   *
   * They exist so an operational listing can keep a campaign serving today apart from one that
   * stopped three weeks ago and still leads on spend. The rows arrive spend-first regardless, because
   * the same breakdown feeds reports and the digest, where «top campaigns» means largest spend.
   */
  status: string | null
  last_active_on: string | null
  /**
   * CAMPAIGN-INTELLIGENCE-HUB — the previous window, and the change against it.
   *
   * Both are nullable and the nulls are load-bearing. `previous_spend` is null when this campaign has
   * NO row in the comparison window — it did not exist yet, or nothing was reported — which is a
   * different fact from having spent zero. `spend_change` is additionally null for a zero baseline,
   * because every rise from nothing is infinite.
   *
   * A caller that asked for no comparison window gets null for both, and «no trend» must never be
   * rendered as «no change».
   */
  previous_spend: number | null
  spend_change: number | null
}
/**
 * One stage of the project (or campaign) funnel — FUNNEL-NULL-001.
 *
 * `count` is nullable and the null is load-bearing: it means no platform sent this key for the window,
 * which is a different fact from a platform that counted zero. `reported` states that distinction so
 * no caller has to infer it, and it is the field to branch on — `count === 0` is a real measurement.
 */
export interface FunnelStage {
  stage: string
  label: string
  /** True when at least one platform sent this key. False means never sent, and `count` is null. */
  reported: boolean
  count: number | null
  /** The stage this one's rate is measured against — the nearest reported step above, not the one
   *  above it in theory. Null on the first reported stage, and on an unreported one. */
  from_stage: string | null
  step_rate: number | null
  /**
   * FUNNEL-NOT-NESTED-001 — this stage counted MORE than the one above it.
   *
   * Production reports 3,048 checkouts against 1,806 add-to-carts. Both figures are real; the events
   * simply do not nest — a buy-now flow reaches checkout without an add-to-cart, and each event is
   * attributed on its own window. A funnel assumes every stage is a subset of the one above, and for
   * that pair the assumption is false.
   *
   * The screen used to print «166%» as a step and «-66%» as a drop-off, which is not a quantity.
   */
  exceeds_previous?: boolean
  /** Null when the stage exceeded the one above it: there was no drop to measure. */
  drop_off: number | null
  cost_per: number | null
}
/**
 * BUDGET-ACCOUNTS-001 — one ad account, and the ceiling the platform will actually enforce.
 *
 * `BudgetRow` measures a campaign against the plan somebody typed into this product. This measures
 * an account against `external_campaigns.lifetime_budget` (and a daily budget across the window's
 * days), which is the figure that stops delivery.
 */
export interface AccountBudgetRow {
  account_id: string
  /** Null when the account has been removed since these rows were ingested — its spend is still real. */
  account_name: string | null
  provider: string
  spent: number
  spent_currency: string | null
  spend_withheld: boolean
  /** Null when no campaign on this account states a ceiling — never 0, which reads as «nothing left». */
  cap: number | null
  remaining: number | null
  consumed_pct: number | null
  /** >1 means this account reaches its ceiling before the window ends, at the current rate. */
  pace: number | null
  projected_spend: number
  /** BUDGET-PACING-COVERAGE-001 — the day the pace is measured through when it is not today; null means today. */
  paced_through?: string | null
  campaigns: number
  /** How many of them stated a ceiling, so a partial cap cannot be read as a total. */
  capped_campaigns: number
  /** BUDGET-HIERARCHY-001 — the three plan figures, null wherever the account states no ceiling. */
  expected_to_date?: number | null
  daily_average?: number | null
  over_under?: number | null
}

export interface BudgetRow {
  campaign_id: string
  campaign_name: string
  status: string
  budget: number
  /** The campaign's plan is denominated in this; a spend in another currency cannot be paced against it. */
  budget_currency: string | null
  /** Null when there is no single spend figure — a partial or mixed-currency scope (see `spend_state`). */
  spent: number | null
  /** BUDGET-WITHHELD-001 — the unit `spent` is actually in, which is not always the project's. */
  spent_currency: string | null
  /** True when `spent` is the platform's own figure because no rate exists to convert it. */
  spend_withheld: boolean
  /** PARTIAL-WITHHELD-001 — the money composition behind `spent`. */
  spend_state?: 'complete_converted' | 'complete_withheld' | 'partial' | 'mixed_currency' | 'absent' | 'zero'
  /** Null when spend and budget are denominated differently — see `pacing_basis`. */
  remaining: number | null
  consumed_pct: number | null
  pace: number | null
  projected_spend: number | null
  /** BUDGET-PACING-COVERAGE-001 — the day the pace is measured through when it is not today; null means today. */
  paced_through?: string | null
  /** BUDGET-HIERARCHY-001 — what should have been spent by now, the average daily spend, and the signed projected overrun. */
  expected_to_date?: number | null
  daily_average?: number | null
  over_under?: number | null
  /**
   * BUDGET-HIERARCHY-001 — the platform's own ceiling for this campaign (lifetime budget, or daily ×
   * the window's days, summed over its linked provider campaigns) and where it sits in the hierarchy.
   * `not_sent` — no linked provider campaign states one (null, never zero); `mixed_currency` — two
   * currencies cannot be one sum. Absent from an older server.
   */
  provider_limit?: number | null
  provider_limit_currency?: string | null
  provider_limit_basis?: 'stated' | 'not_sent' | 'mixed_currency'
  providers?: string[]
  account_ids?: string[]
  /**
   * `comparable` — pacing computed. `currency_mismatch` — real spend, different unit. `no_budget` —
   * none set. `partial` / `mixed_currency` — no single spend figure exists to pace at all.
   * `nothing_measured_in_window` — the project's window holds no measured row, so a missing row is an
   * absence rather than a zero (Owner directive 2026-10-09 §19).
   */
  pacing_basis: 'comparable' | 'currency_mismatch' | 'no_budget' | 'partial' | 'mixed_currency' | 'nothing_measured_in_window'
}
/**
 * One source behind the project's figures — an ad platform OR a connected store (UNIFIED-001).
 *
 * Stores are on this list because they feed revenue, orders, AOV and ROAS. A freshness strip that
 * listed only the ad platforms was vouching for the numbers it had never checked.
 *
 * `days_with_data` and `missing_days` are null for a store: they count metric DAYS, and a shop does
 * not report a row per day. Null says «this question does not apply here», where a zero would say
 * «the shop reported nothing on any day of the window».
 */
export interface FreshnessRow {
  kind: 'ad_platform' | 'store'
  provider: string
  account_id: string | null
  name: string | null
  latest_metric_date: string | null
  data_freshness_at: string | null
  days_with_data: number | null
  missing_days: number | null
  /** `fresh` | `stale` | `failed` | `awaiting_credentials` — one vocabulary, every surface. */
  last_sync_status: string | null
  /** With `partial`: which grain the last sync did not deliver. */
  missing_grain?: 'campaign' | 'ad_set' | 'ad' | null
  last_sync_at: string | null
  /**
   * ANALYTICS-SYNC-TRUTH-001 — the latest SUCCESSFUL sync (a run that reached the provider counts even when it
   * stored nothing). Absent on an install answering from before this shipped; the reader falls back to
   * `data_freshness_at` then.
   */
  last_success_at?: string | null
  last_sync_error: string | null
}

/**
 * NORM-001 — the basis of the figures, not the figures.
 *
 * Every field here answers "what was done to this number before I saw it": which currency it arrived
 * in and what it was converted to, whose day boundary defines a day, which attribution window counted
 * the conversions, and whether the row came from a platform or from demo data.
 */
export interface CurrencyBasis {
  from: string
  to: string
  converted: boolean
  rows: number
  /**
   * Rows EXCLUDED from every money total in this window, because no rate for their date could be
   * vouched for (FX-001). `SUM` skips them, so a screen that did not say this would under-report and
   * look exactly like a complete total. Zero is the normal answer.
   */
  withheld: number
  rate_min: number | null
  rate_max: number | null
  latest_date: string | null
}
export interface TimezoneBasis {
  from: string
  to: string
  shifted: boolean
  rows: number
}
export interface MetricDefinitionRow {
  key: string
  name: string
  unit: string
  aggregation: string
  is_currency: boolean
  is_additive: boolean
}
export interface Normalization {
  /** ANALYTICS-FILTER-TRUTH-001 — which requested axes this endpoint actually narrowed by. */
  filter_scope?: FilterScope
  project_currency: string | null
  project_currencies: string[]
  currencies: CurrencyBasis[]
  timezones: TimezoneBasis[]
  attribution_windows: Array<{ window: string; rows: number }>
  sources: Array<{ source_type: string; is_demo: boolean; rows: number }>
  objectives: {
    present: Array<{ objective: string; campaigns: number }>
    mixed: boolean
    comparable_metrics: string[]
    objective_specific_metrics: string[]
  }
  catalogue: { available: boolean; metrics: MetricDefinitionRow[] }
  unread_metric_keys: string[]
}

/**
 * REPORT-OBJECTIVE-005 — who is answering «كم بعنا؟».
 *
 * `total_orders` and `total_revenue` are typed `null` rather than `number | null`, on purpose. The
 * server never sends a unified platform total, and a type that admitted one would let a component be
 * written that renders it the day somebody changes the server — which is the whole defect. The type
 * is the second lock on the same rule.
 */
export interface AttributionWindowBasis {
  windows: Array<{ window: string; rows: number }>
  mixed_windows: boolean
  window_known: boolean
  click_through_days: number | null
  view_through_days: number | null
  includes_view_through: boolean | null
  unknown_ar: string | null
  unknown_en: string | null
}

export interface PlatformClaim {
  provider: string
  platform_reported_orders: number
  platform_reported_revenue: number
  store_confirmed_orders: number | null
  store_confirmed_revenue: number | null
  difference: number | null
  ratio: number | null
  attribution: AttributionWindowBasis
  currency: string | null
  /** GA4-ANALYTICS-PRODUCT-001 — GA4's view of this platform's PAID visits; null when no GA4 property is selected. */
  ga4_sessions?: number | null
  ga4_purchases?: number | null
  ga4_revenue?: number | null
  ga4_currency?: string | null
}

export interface DuplicatedShop {
  provider: string
  shop_external_id: string
  connections: number
  names: string[]
}

/** ATTRIBUTION-RECONCILIATION-001 — a ROAS always says what it was counted on. */
export interface BasedRoas {
  basis: 'platform_reported' | 'reconciled' | 'store_confirmed'
  value: number | null
}

export interface ReconciledPlatform {
  provider: string
  spend: number | null
  platform_reported_orders: number
  platform_reported_revenue: number | null
  /** Null, never 0, when there is no ledger to reconcile against. */
  reconciled_orders: number | null
  reconciled_revenue: number | null
  overclaim_orders: number | null
  roas: { platform_reported: BasedRoas; reconciled: BasedRoas }
}

export interface LedgerRow {
  reference: string
  placed_at: string | null
  platform: string | null
  /** Absent on a client link — CLIENT-REPORT-ENTITY-BOUNDARY-001. */
  campaign?: string | null
  method: string
  evidence_rank: number
  /** ATTR-EVIDENCE-INFLUENCER-COUPON-001 — the creator's code the order was placed with, when that is the evidence. */
  coupon?: string | null
  revenue: number | null
  refunded: number | null
  currency: string | null
}

export interface Reconciliation {
  available: boolean
  unavailable_reason: string | null
  note_ar: string
  note_en: string
  layers: Record<'platform_reported' | 'measurement' | 'commerce' | 'reconciled', { ar: string; en: string }>
  measurement: {
    available: boolean
    basis: 'measurement'
    unavailable_reason: string | null
    note_ar: string
    note_en: string
    transactions: number | null
    revenue: number | null
    currency: string | null
  }
  /** Business ROAS — the whole ledger's net revenue over the whole spend; the one basis no claim touches. */
  business_roas?: { basis: 'store_confirmed'; value: number | null; revenue: number | null; spend: number | null }
  platforms: ReconciledPlatform[]
  unattributed: { orders: number; revenue: number } | null
  conflict: { orders: number; revenue: number } | null
  /** Orders placed on a creator's discount code — their own layer, neither a platform nor unattributed. */
  influencer?: { orders: number; revenue: number; currency?: string | null; codes: { code: string; orders: number; revenue: number }[] } | null
  ledger: { total: number; truncated: boolean; cap: number; rows: LedgerRow[] } | null
}

/** ATTRIBUTION-MODELS-001 — one channel under each whole-order model; revenue is null on a link that hides it. */
export interface ModelCredit {
  orders: number
  revenue: number | null
}

export interface ModelChannel {
  channel: string
  kind: 'platform' | 'influencer' | 'unattributed'
  last_touch: ModelCredit
  first_touch: ModelCredit
  assisted: ModelCredit
  evidence: { click_id: number; utm: number; coupon: number }
  platform_claimed_orders: number | null
  claim_includes_view_through: boolean | null
  claim_click_through_days: number | null
  claim_view_through_days: number | null
  ga4_purchases: number | null
}

export interface ModelComparison {
  available: boolean
  unavailable_reason: string | null
  basis_ar: string
  basis_en: string
  lookback_days?: number
  currency?: string | null
  channels: ModelChannel[]
  paths: {
    distinct: number
    cap: number
    max_length: number
    multi_touch_orders: number
    rows: { steps: string[]; truncated: boolean; orders: number; revenue: number | null }[]
  } | null
  coverage: { orders: number; orders_with_customer: number; share_with_customer: number | null; revenue_withheld_orders: number } | null
}

/** CROSS-PLATFORM-ATTRIBUTION-DEPTH-001 — one platform's claim against the store, per period. */
export interface DisagreementPoint {
  from: string
  to: string
  claimed: number
  confirmed: number
  gap: number
  /** Null where the store confirmed nothing in the period: a gap without a ratio. */
  ratio: number | null
}

export interface AttributionDisagreement {
  available: boolean
  unavailable_reason: string | null
  note_ar: string
  note_en: string
  grain: 'day' | 'week' | null
  periods: { from: string; to: string }[]
  platforms: { provider: string; claimed: number; confirmed: number; widest_gap: DisagreementPoint | null; points: DisagreementPoint[] }[]
}

/** ATTRIB-CAMPAIGN-001 — one campaign: what the platform claimed beside what the store matched to it. */
export interface CampaignAttribution {
  id: string
  name: string | null
  provider: string | null
  spend: number
  platform_orders: number
  platform_revenue: number
  platform_roas: number | null
  store_orders: number | null
  store_revenue: number | null
  store_refunds: number | null
  store_roas: number | null
  store_cpa: number | null
  profit: number | null
  verdict: 'over' | 'under' | 'match' | null
}

export interface Attribution {
  campaigns?: CampaignAttribution[]
  /** CROSS-PLATFORM-ATTRIBUTION-DEPTH-001 — the claim-versus-store pair, split across the window. */
  disagreement?: AttributionDisagreement
  /** ATTRIBUTION-MODELS-001 — first touch, last touch, assists and paths on the store's evidence. */
  model_comparison?: ModelComparison
  reconciliation?: Reconciliation
  /** ANALYTICS-FILTER-TRUTH-001 — the campaign axis is declined here, and the response says so. */
  filter_scope?: FilterScope
  period: Range
  platform_reported: {
    label_ar: string
    label_en: string
    basis_ar: string
    basis_en: string
    platforms: PlatformClaim[]
    total_orders: null
    total_revenue: null
    total_withheld: boolean
    total_withheld_reason: string
    total_withheld_ar: string
    total_withheld_en: string
  }
  store_confirmed: {
    label_ar: string
    label_en: string
    available: boolean
    unavailable_reason: string | null
    unavailable_ar?: string
    unavailable_en?: string
    basis_ar?: string
    basis_en?: string
    orders: number | null
    revenue: number | null
    currency: string | null
    cancelled_orders?: number
    attributed_orders?: number
    duplicates_collapsed?: number
    shops_connected_more_than_once?: DuplicatedShop[]
  }
  /**
   * CROSS-PLATFORM-ATTRIBUTION-DEPTH-001 — how much of what the platforms claim is the same sale.
   *
   * A FLOOR, never a count. `at_least_duplicated` is claimed − confirmed: a claim with no confirmed
   * sale behind it may be one order two platforms both claimed, a sale that never happened, or a
   * real sale the shop cannot see, and nothing in the data tells them apart.
   */
  overlap: {
    available: boolean
    reason: string | null
    note_ar: string
    note_en: string
    platforms_claim?: number
    store_confirms?: number
    at_least_duplicated?: number
    claims_per_confirmed_sale?: number | null
    attributed_orders?: number
    /** Share of the ledger that could be attributed at all — the bound on everything above. */
    coverage?: number | null
    platforms_compared?: number
  }
  dedup: {
    platform_reported: { status: string; reason_ar: string; reason_en: string; may_be_summed: boolean }
    store_confirmed: {
      status: string
      key: string | null
      reason_ar: string
      reason_en: string
      may_be_summed: boolean
      duplicates_collapsed?: number
    }
    comparison_ar: string
    comparison_en: string
    comparable_platforms: number
  }
  models: Array<{
    model: string
    is_set: boolean
    campaigns: number
    campaign_names: string[]
    windows: string[]
  }>
  unattributed: {
    available: boolean
    orders: number | null
    revenue: number | null
    share: number | null
    by_method: Array<{ method: string; orders: number }>
    note_ar?: string
    note_en?: string
  }
}

export interface Range {
  from: string
  to: string
}

/** Inclusive range of the last `days` days ending today, as YYYY-MM-DD. */
export function lastNDays(days: number): Range {
  const to = new Date()
  const from = new Date()
  from.setDate(to.getDate() - (days - 1))
  const fmt = (d: Date) => d.toISOString().slice(0, 10)
  return { from: fmt(from), to: fmt(to) }
}

const q = (r: Range) => `from=${r.from}&to=${r.to}`
const base = (projectId: string) => `/projects/${projectId}/metrics`

/** Dashboard command-center filters. Backend-supported (sent as query params) — never a React-only filter. */
export interface MetricFilters {
  provider?: string[]
  objective?: string[]
  /** UX-DASH-001 — the dashboard's campaign control. Absent means every campaign, never none. */
  campaign?: string[]
  /**
   * CAMPAIGN-OUTCOME-DIMENSION-001 — the ACTION bought, which is not the objective.
   *
   * «Show me the lead work» and «show me what actually collected forms» are two different questions
   * about the same set of campaigns, and only this axis can ask the second.
   */
  outcome?: string[]
}
export const qf = (f?: MetricFilters) =>
  (f?.provider?.length ? `&provider=${f.provider.join(',')}` : '') +
  (f?.objective?.length ? `&objective=${f.objective.join(',')}` : '') +
  (f?.campaign?.length ? `&campaign=${f.campaign.join(',')}` : '') +
  (f?.outcome?.length ? `&outcome=${f.outcome.join(',')}` : '')

/**
 * ANALYTICS-FILTER-TRUTH-001 — every axis that narrows the REQUEST also keys the cache.
 *
 * `useEntities` built its key by hand and left `campaign` out of it, so drilling into one campaign's
 * ad squads was served the response cached for every campaign: a narrowed heading over unnarrowed
 * rows. One builder now feeds every metrics query, so an axis added to `MetricFilters` cannot be
 * carried by the URL and forgotten by the key.
 */
export const filterKeyParts = (f?: MetricFilters): string[] => [
  f?.provider?.join(',') ?? '',
  f?.objective?.join(',') ?? '',
  f?.campaign?.join(',') ?? '',
  f?.outcome?.join(',') ?? '',
]

function useMetric<T>(key: string, projectId: string | null, range: Range, path: string, filters?: MetricFilters) {
  return useQuery({
    queryKey: ['metrics', key, projectId, range.from, range.to, ...filterKeyParts(filters)],
    queryFn: () => getData<T>(`${base(projectId!)}/${path}?${q(range)}${qf(filters)}`),
    enabled: Boolean(projectId),
  })
}

/**
 * ANALYTICS-FILTER-TRUTH-001 — the same request, keeping the envelope the panel needs to be honest.
 *
 * `useMetric` returns `getData`, which is the payload with the envelope discarded. That is right for
 * an endpoint that narrows by every axis it is sent: there is nothing to report. It is wrong for one
 * that DECLINES an axis, because the server states the refusal in `meta.filter_scope` and a reader
 * who never receives it sits under a lit chip in front of an answer to a wider question.
 *
 * `useFreshness` was fixed for exactly this and kept its own copy of the reading. This is that
 * reading, named, so the next endpoint to decline an axis has somewhere to be plugged in rather than
 * a third hand-rolled envelope reader.
 *
 * `scope` is undefined against an install answering from before the server said anything, which
 * renders precisely as it did.
 */
function useScopedMetric<T>(key: string, projectId: string | null, range: Range, path: string, filters?: MetricFilters) {
  return useQuery({
    queryKey: ['metrics', key, projectId, range.from, range.to, ...filterKeyParts(filters)],
    queryFn: async () => {
      const envelope = await getEnvelope<T>(`${base(projectId!)}/${path}?${q(range)}${qf(filters)}`)

      return {
        value: envelope.data ?? undefined,
        scope: (envelope.meta as { filter_scope?: FilterScope } | null)?.filter_scope,
      }
    },
    enabled: Boolean(projectId),
  })
}

/**
 * ANALYTICS-DRILLDOWN-001 — one row per ad squad or ad, from `entity_daily_metrics`.
 *
 * Extends `MoneyProvenance` for the same reason every other row shape does: the canonical money
 * reader keys off those field names, so an ad squad's withheld spend renders through the identical
 * code path as a dashboard KPI rather than a second implementation that agrees by luck.
 */
export interface EntityRow extends MoneyProvenance {
  entity_id: string
  external_id: string
  /** Null when the structure sweep has since removed the entity — a real state, not a placeholder. */
  name: string | null
  status: string | null
  campaign_id: string | null
  ad_set_id: string | null
  /**
   * The objective of the unified campaign this entity belongs to — OBJECTIVE-ANALYTICS-DEPTH-001.
   *
   * From `unified_campaigns`, not from what the provider said: the two diverge the moment an operator
   * corrects a misclassification, and the correction is the whole point of the unified record. Null
   * where the entity is not linked to a unified campaign, which is «no answer» rather than the
   * `unknown` family — a caller choosing a column set has to tell those apart.
   */
  objective: string | null
  /** ADV-CAMPAIGN-TABLES-001 — the platform, and the unified campaign whose write controls govern this row. */
  provider?: string | null
  unified_campaign_id?: string | null
  active_days: number
  last_active_on: string | null
  spend: number | null
  impressions: number | null
  reach: number | null
  frequency: number | null
  clicks: number | null
  landing_page_views: number | null
  engagements: number | null
  video_views: number | null
  video_p25: number | null
  video_p50: number | null
  video_p75: number | null
  video_p100: number | null
  video_watch_seconds: number | null
  conversions: number | null
  purchases: number | null
  leads: number | null
  installs: number | null
  revenue: number | null
  ctr: number | null
  cpc: number | null
  cpm: number | null
  cpa: number | null
  cpl: number | null
  cpi: number | null
  cpe: number | null
  cost_per_view: number | null
  cost_per_lpv: number | null
  roas: number | null
  aov: number | null
  conversion_rate: number | null
  engagement_rate: number | null
  completion_rate: number | null
  view_rate: number | null
  /*
   * Read by key, because the COLUMNS are chosen at runtime now.
   *
   * `entityMetricCell` is handed a metric key from `entityColumnPlan` and has to look it up; without
   * this every call site would cast to `Record<string, unknown>`, which is the same laundering that let
   * `CreativeMetrics` deny the money-truth fields for months. The named fields above stay exactly as
   * they are — this widens what may be READ, not what the contract promises.
   */
  [key: string]: string | number | boolean | null | undefined
}

export interface EntityPage {
  /** ANALYTICS-FILTER-TRUTH-001 — the drill-down applies all three axes; this states that it did. */
  filter_scope?: FilterScope
  entities: EntityRow[]
  entity_type: string
  period: { from: string; to: string }
  currency: string | null
  attribution_window: string | null
  /**
   * The pinned parents, named by the server — so a RELOADED breadcrumb still knows what it is
   * narrowed to. `NAMES` in `drilldown.ts` is a session map filled from clicked rows, and a refresh
   * empties it: the address survived and the name did not, leaving the crumb showing a raw uuid.
   *
   * Still not in the URL, and still not part of any query: the id remains the linkable truth and the
   * name remains a courtesy — this just gives the courtesy a source that outlives a reload.
   */
  parent_names?: Record<string, string>
}

/**
 * The ad-squad or ad level, optionally narrowed to one parent.
 *
 * `parent` is part of the query key AND the request: it changes the DATABASE scope, so a cached
 * unfiltered response must never be handed back for a drilled-down request.
 */
export const useEntities = (
  p: string | null,
  r: Range,
  level: 'ad_set' | 'ad',
  parent?: string | null,
  f?: MetricFilters,
) =>
  useQuery({
    queryKey: ['metrics', 'entities', level, p, r.from, r.to, parent ?? '', ...filterKeyParts(f)],
    queryFn: () =>
      getData<EntityPage>(
        `${base(p!)}/entities/${level}?${q(r)}${qf(f)}${parent === undefined || parent === null ? '' : `&parent=${encodeURIComponent(parent)}`}`,
      ),
    enabled: Boolean(p),
  })

/**
 * ANALYTICS-DIFFERENTIATION-001 — «what changed, and which entity moved it».
 *
 * The one request behind the Analytics diagnosis. Both halves — the per-entity decomposition and the
 * timeline of days that departed from their own baseline — come back together because they share the
 * window and its comparison, and two requests could not be made to agree about which days «previous»
 * meant.
 */
export interface DriverRow {
  key: string
  name: string | null
  /** The platform this driver sits on — the part still known when an account has lost its name. */
  provider?: string | null
  current: number
  previous: number
  change: number
  /** This entity's share of the total DISTANCE travelled, not of the net — null when nothing moved. */
  share: number | null
  direction: 'up' | 'down'
}
export interface Decomposition {
  metric: string
  by: string
  /** False for every ratio: one campaign's CPA and another's do not add to the account's. */
  decomposable: boolean
  /** Why there is nothing to show, when there is nothing — never an empty list on its own. */
  reason: string | null
  current: number
  previous: number
  change: number
  change_pct: number | null
  drivers: DriverRow[]
  /** Entities whose figure the money contract refused to state — named, never counted as zero. */
  unquantifiable: string[]
}
export interface TimelinePoint {
  date: string
  metric: string
  value: number
  baseline: number
  deviation: number
  direction: 'up' | 'down'
}
export interface DriversPayload {
  window: { from: string; to: string; days: number }
  previous: { from: string; to: string }
  drivers: Decomposition
  /** The other additive metrics, so the surface can lead with the one that MOVED rather than a default. */
  also: Decomposition[]
  timeline: { points: TimelinePoint[]; reason: string | null; days: number }
}

export const useDrivers = (
  p: string | null,
  r: Range,
  by: 'provider' | 'account' | 'campaign' | 'objective' | 'ad_set' = 'provider',
  metric = 'spend',
  f?: MetricFilters,
) =>
  useQuery({
    queryKey: ['metrics', 'drivers', p, r.from, r.to, by, metric, ...filterKeyParts(f)],
    queryFn: () => getData<DriversPayload>(`${base(p!)}/drivers?${q(r)}${qf(f)}&by=${by}&metric=${metric}`),
    enabled: Boolean(p),
  })

export const useSummary = (p: string | null, r: Range, f?: MetricFilters) => useMetric<Summary>('summary', p, r, 'summary', f)
export const useTimeseries = (p: string | null, r: Range, f?: MetricFilters) => useMetric<TimePoint[]>('timeseries', p, r, 'timeseries', f)
export const usePlatforms = (p: string | null, r: Range, f?: MetricFilters) => useMetric<PlatformRow[]>('platforms', p, r, 'platforms', f)

/**
 * ANALYTICS-DAILY-MEASURE-001 — one daily line per platform, for the stacked «القياس اليومي» chart. The same
 * timeseries endpoint and the same cache key `useTimeseries` writes, narrowed to one platform each, so a platform's
 * line here and its line anywhere else are one request.
 */
export function usePlatformTimeseries(p: string | null, r: Range, providers: string[], f?: MetricFilters) {
  return useQueries({
    queries: providers.map((provider) => {
      const narrowed: MetricFilters = { ...f, provider: [provider] }

      return {
        queryKey: ['metrics', 'timeseries', p, r.from, r.to, ...filterKeyParts(narrowed)],
        queryFn: () => getData<TimePoint[]>(`${base(p!)}/timeseries?${q(r)}${qf(narrowed)}`),
        enabled: Boolean(p),
      }
    }),
  })
}
export interface AccountRow extends MetricTotals {
  account_id: string | null
  provider: string
  /** Null when the account has been removed since these rows were ingested — its spend is still real. */
  account_name: string | null
}

/** ANALYTICS-DRILLDOWN-001 — the ad accounts beneath a platform. */
export const useAccounts = (p: string | null, r: Range, f?: MetricFilters) =>
  useMetric<AccountRow[]>('accounts', p, r, 'accounts', f)

/** ACCOUNTS-PULSE-001 — the state the server decided, by priority: a broken connection first, never hidden. */
export type AccountState = 'error' | 'disabled' | 'running' | 'stopped'

export interface AccountPulse {
  account_id: string | null
  provider: string
  state: AccountState
  /** One point per reported day inside the window — the SHAPE of the account's days; the money is `AccountRow`'s. */
  daily: Array<{ date: string; spend: number; clicks: number; impressions: number }>
  last_spend_date: string | null
  active_campaigns: number
  paused_campaigns: number
  ended_campaigns: number
  platform_status: string | null
  external_id: string | null
  account_currency: string | null
  timezone: string | null
  last_synced_at: string | null
  last_sync_attempt_at: string | null
  sync_error: string | null
}

/** ACCOUNTS-PULSE-001 — running or stopped, per ad account, over the same scope as `useAccounts`. */
export const useAccountPulse = (p: string | null, r: Range) =>
  useMetric<AccountPulse[]>('account-pulse', p, r, 'accounts/pulse')

/**
 * ENTITY-POPUP-CARDS-001 — one campaign's own days and its previous period, for the cards of its popup (a curve and a
 * movement under each figure). The same requests, under the same keys, as the analytics hooks narrowed to that campaign;
 * asked only when there is a campaign.
 */
export function useCampaignTrend(projectId: string | null, range: Range, campaignId: string | null) {
  const filters: MetricFilters | undefined = campaignId ? { campaign: [campaignId] } : undefined
  const enabled = Boolean(projectId && campaignId)
  const series = useQuery({
    queryKey: ['metrics', 'timeseries', projectId, range.from, range.to, ...filterKeyParts(filters)],
    queryFn: () => getData<TimePoint[]>(`${base(projectId!)}/timeseries?${q(range)}${qf(filters)}`),
    enabled,
  })
  const summary = useQuery({
    queryKey: ['metrics', 'summary', projectId, range.from, range.to, ...filterKeyParts(filters)],
    queryFn: () => getData<Summary>(`${base(projectId!)}/summary?${q(range)}${qf(filters)}`),
    enabled,
  })
  return { series: enabled ? series.data ?? null : null, previous: enabled ? summary.data?.previous ?? null : null }
}

export const useCampaigns = (p: string | null, r: Range, f?: MetricFilters) => useMetric<CampaignRow[]>('campaigns', p, r, 'campaigns', f)
/**
 * UX-MULTISELECT-SCALE-002 — the campaign selector's options come from the SERVER.
 *
 * The selector used to read `useCampaigns`, the breakdown. That is the wrong source twice over.
 *
 * It is windowed by the chosen period, so a campaign that reported nothing in the range is absent
 * from the control — and «this campaign went quiet» is frequently the exact question the reader
 * opened the filter to ask. And it carries a full metrics row per campaign to populate a list that
 * needs an id and a name, so the wire cost of opening a filter scales with the estate.
 *
 * `q` is the reader's term, sent to the server. The endpoint answers a bounded page and states
 * `has_more` as a fact rather than leaving the client to infer it from a full page.
 */
export interface CampaignOption {
  id: string
  name: string
}

export interface CampaignOptionPage {
  options: CampaignOption[]
  /** The server matched more than it returned. NOT a count — the endpoint deliberately never counts. */
  has_more: boolean
  limit: number
}

/**
 * The NAMES of campaigns the reader has already chosen.
 *
 * The selection lives in the URL, so a shared link arrives carrying ids and nothing else — and the
 * option page is the first 120 campaigns by name, which very often does not contain them. Without
 * this the control and the applied-filter chips render the reader's own choice as a bare uuid on
 * exactly the deep link somebody sent a colleague.
 *
 * A separate query rather than a widened one: it is keyed by the ids, so it is cached per selection
 * and is not refetched by every keystroke in the search box.
 */
export const useCampaignNames = (projectId: string | null, ids: string[]) =>
  useQuery({
    queryKey: ['metrics', 'campaign-names', projectId, [...ids].sort().join(',')],
    queryFn: () =>
      getData<CampaignOptionPage>(
        `${base(projectId!)}/campaign-options?ids=${encodeURIComponent(ids.join(','))}`,
      ),
    enabled: Boolean(projectId) && ids.length > 0,
    /* Names do not change while a page is open, and a re-render must not re-ask. */
    staleTime: 5 * 60_000,
  })

export const useCampaignOptions = (projectId: string | null, term: string) =>
  useQuery({
    queryKey: ['metrics', 'campaign-options', projectId, term],
    queryFn: () =>
      getData<CampaignOptionPage>(
        `${base(projectId!)}/campaign-options${term === '' ? '' : `?q=${encodeURIComponent(term)}`}`,
      ),
    enabled: Boolean(projectId),
    /*
     * The previous page stays on screen while the next term is in flight. Without this every
     * keystroke empties the list for the duration of a round trip, and an empty list is how the
     * control tells a reader their campaign does not exist — so it would say that, repeatedly and
     * wrongly, to anyone who types at a normal speed.
     */
    placeholderData: keepPreviousData,
  })

export const useFunnel = (p: string | null, r: Range, f?: MetricFilters) => useMetric<FunnelStage[]>('funnel', p, r, 'funnel', f)
export const useBudget = (p: string | null, r: Range, f?: MetricFilters) => useMetric<BudgetRow[]>('budget', p, r, 'budget', f)
/**
 * FUNNEL-ANALYTICAL-PATTERN-001 — the pacing table's other four steps, over the same rows.
 *
 * A second query rather than a second computation: the server reads one set of pacing rows for both,
 * so the table and the reading cannot disagree about which line is spending fastest.
 */
export const useBudgetExplanation = (p: string | null, r: Range, f?: MetricFilters) =>
  useMetric<BudgetExplanationPayload>('budget-explanation', p, r, 'budget-explanation', f)
/**
 * BUDGET-GOVERNANCE-001 — the PLATFORM rung, between the project total and the accounts.
 *
 * `budgetPacingByProvider()` has fed the daily digest, the generated report and the client's live
 * link since each needed it; the product itself had no route to it, so «which platform is
 * overspending» was a question the client could answer from their report and the operator could not.
 *
 * The same row shape as the campaign rung, deliberately: one table reads both.
 */
export interface PlatformBudgetRow {
  provider: string
  budget: number
  budget_currency: string | null
  spent: number | null
  spent_currency: string | null
  spend_withheld: boolean
  remaining: number | null
  consumed_pct: number | null
  pace: number | null
  projected_spend: number | null
  /** BUDGET-PACING-COVERAGE-001 — the day the pace is measured through when it is not today; null means today. */
  paced_through?: string | null
  /** What should have been spent by today — the figure `pace` divides by. Null wherever pacing is refused. */
  expected_to_date: number | null
  /** Spend over the days elapsed, for multiplying by the days that remain. */
  daily_average: number | null
  /** Projected end spend minus the plan, signed: positive is an overrun. */
  over_under: number | null
  /** The server's own verdict on whether these two figures may be compared at all. */
  pacing_basis: 'comparable' | 'currency_mismatch' | 'no_budget' | 'partial' | 'mixed_currency' | 'nothing_measured_in_window'
  refusal: string | null
}

export const useBudgetPlatforms = (p: string | null, r: Range, f?: MetricFilters) =>
  useMetric<PlatformBudgetRow[]>('budget-platforms', p, r, 'budget-platforms', f)

export const useAccountBudgets = (p: string | null, r: Range, f?: MetricFilters) =>
  useMetric<AccountBudgetRow[]>('budget-accounts', p, r, 'budget-accounts', f)
/**
 * PLATFORM-DECISION-ANALYTICS-001 — each platform's contribution to each marketing path.
 *
 * Separate from `usePlatforms`, which answers «how is each platform doing» with one row per platform
 * over every objective at once. That row cannot answer «which platform is contributing most to THIS
 * objective», and the comparison it invites — one number per platform across a mixed programme — is
 * the one that must never be made.
 */
export interface PlatformPathRow {
  provider: string
  spend: number
  impressions: number
  clicks: number
  landing_page_views: number
  orders: number
  revenue: number
  campaigns: number
  /** Share of THIS PATH's spend, never of the account's. Null when the path spent nothing. */
  spend_share: number | null
}

export interface PlatformPath {
  path: string
  label_ar: string
  label_en: string
  headline_metrics: string[]
  platforms: PlatformPathRow[]
  spend: number
  /** True only where two or more platforms actually SPENT on this path. */
  comparable: boolean
  comparable_reason: 'two_or_more_platforms_spent' | 'only_one_platform_spent' | 'nothing_spent_on_this_path'
}

export interface PlatformObjectives {
  paths: PlatformPath[]
  cross_path_comparison: false
  cross_path_reason_ar: string
  cross_path_reason_en: string
}

export const usePlatformObjectives = (p: string | null, r: Range, f?: MetricFilters) =>
  useScopedMetric<PlatformObjectives>('platform-objectives', p, r, 'platform-objectives', f)

/**
 * ANALYTICS-FILTER-TRUTH-001 — freshness answers for the WHOLE project, and says so.
 *
 * This endpoint APPLIES the platform axis, and the sentence here used to say the opposite.
 *
 * Measured against a live project: unfiltered it answers three sources (meta, google, tiktok);
 * `provider=meta` answers one meta row; `provider=snapchat` answers one snapchat row — a source
 * absent from the unfiltered list, because the reader asked about snapchat and its sync state is the
 * honest answer to that question even when it carries no metrics. `filter_scope` reports
 * `applied: ["provider"]` in each case, which is what the panel reads.
 *
 * So `ScopeNote` renders NOTHING here, and that is correct rather than missing: the note exists to
 * warn that a chip did not narrow, and every chip did. It appears the moment an axis comes back
 * `unapplied`.
 *
 * The comment this replaces described an intention the code had outgrown — the exact failure
 * ANALYTICS-FILTER-TRUTH-001 is named for, and the reason its `entities` gap survived a reading.
 *
 * The envelope, then, rather than the rows alone. `scope` is undefined for an install answering
 * from before this shipped, which reads exactly as it did.
 */
export const useFreshness = (p: string | null, r: Range, f?: MetricFilters) =>
  useQuery({
    queryKey: ['metrics', 'freshness', p, r.from, r.to, ...filterKeyParts(f)],
    queryFn: async () => {
      const envelope = await getEnvelope<FreshnessRow[]>(`${base(p!)}/freshness?${q(r)}${qf(f)}`)

      return {
        rows: envelope.data ?? [],
        scope: (envelope.meta as { filter_scope?: FilterScope } | null)?.filter_scope,
      }
    },
    enabled: Boolean(p),
  })
export const useNormalization = (p: string | null, r: Range, f?: MetricFilters) => useMetric<Normalization>('normalization', p, r, 'normalization', f)
export const useAttribution = (p: string | null, r: Range, f?: MetricFilters) => useMetric<Attribution>('attribution', p, r, 'attribution', f)

export interface PathLeader {
  id: string
  name: string
  objective: string
  metric: string
  value: number | null
}

export interface PathLeaders {
  path: string
  label_ar: string
  label_en: string
  metric: string
  comparable: boolean
  comparable_reason: string
  strongest: PathLeader | null
  weakest: PathLeader | null
  campaigns: number
}

export interface ObjectiveLeaders {
  paths: PathLeaders[]
  cross_path_comparison: boolean
}

/** The funnel's shape — signal, context, explanation, evidence, action — applied to a path. */
export interface PathExplanation {
  path: string
  label_ar: string
  label_en: string
  signal: {
    metric: string
    best: { campaign: string; value: number | null }
    worst: { campaign: string; value: number | null }
  } | null
  context: { scope: string; campaigns: number; from: string; to: string } | null
  explanation: { ar: string; en: string } | null
  evidence: string[]
  action: { ar: string; en: string } | null
  /** Why there is nothing to say, when there is nothing to say. */
  silent_reason: string | null
}

export const useObjectiveLeaders = (p: string | null, r: Range, f?: MetricFilters) =>
  useScopedMetric<ObjectiveLeaders>('objective-leaders', p, r, 'objective-leaders', f)

/** One day of a path's trend. A day nobody reported carries nulls and `reported: false`. */
export interface PathTrendDay {
  date: string
  reported: boolean
  spend: number | null
  results: number | null
  revenue: number | null
  cost_per_result: number | null
  cpm: number | null
}

export interface PathTrend {
  path: string
  label_ar: string
  label_en: string
  headline_metrics: string[]
  days: PathTrendDay[]
  days_reported: number
  days_in_window: number
}

/**
 * OBJECTIVE-ANALYTICS-DEPTH-001 — each path's own trend, in the metric that path was buying.
 *
 * Separate from `useTimeseries`, which is one line over a mixed programme: awareness rising while
 * sales falls is a flat line, and the reader concludes the account is doing nothing.
 */
export const useObjectiveTrend = (p: string | null, r: Range, f?: MetricFilters) =>
  useScopedMetric<{ paths: PathTrend[] }>('objective-trend', p, r, 'objective-trend', f)

/** OBJECTIVE-PATHS-001 — one total spend, its split by objective path, one card per objective. */
export const useObjectivePaths = (p: string | null, r: Range, f?: MetricFilters) =>
  useScopedMetric<ObjectivePathsBlock>('objective-paths', p, r, 'objective-paths', f)

export const useObjectiveExplanations = (p: string | null, r: Range, f?: MetricFilters) =>
  useScopedMetric<{ paths: PathExplanation[] }>('objective-explanations', p, r, 'objective-explanations', f)

/**
 * ATTRIB-PRESETS-001 — this project's attribution preset over the one credit engine.
 *
 * `presets` is the server's catalogue (BASIC / STANDARD / ADVANCED / CUSTOM); `current` is null until
 * the Owner chose, in which case the engine runs the default preset (`default_preset`). `versions`
 * are every change, newest first, so a comparison can be named with the configuration it ran under.
 * The endpoint answers 403 when the attribution module is off for this project.
 */
export interface AttributionPreset { label_ar: string; label_en: string; models: string[]; advanced: boolean }
export interface AttributionAdvanced { honour_consent: boolean; exclude_refunds: boolean; eligible_channels: string[] | null }
export interface AttributionSettingsData {
  configured: boolean
  models_available: string[]
  defaults: { models: string[]; lookback_days: number; half_life_days: number; weights: Record<string, number> }
  current: null | { models: string[]; lookback_days: number; half_life_days: number; weights: Record<string, number>; version: string; preset: string; advanced: AttributionAdvanced | null }
  current_version: string
  presets: Record<string, AttributionPreset>
  default_preset: string
  advanced_defaults: AttributionAdvanced
  versions: Array<{ number: number; preset: string; models: string[]; lookback_days: number; half_life_days: number; weights: Record<string, number>; advanced: AttributionAdvanced | null; version: string; changed_by: number | null; created_at: string | null }>
}
export interface AttributionSettingsUpdate {
  preset: string
  lookback_days?: number
  half_life_days?: number
  weights?: Record<string, number>
  models?: string[]
  advanced?: Partial<AttributionAdvanced>
}
export const getAttributionSettings = (p: string) => getData<AttributionSettingsData>(`/projects/${p}/attribution-settings`)
export const updateAttributionSettings = (p: string, body: AttributionSettingsUpdate) => putData<AttributionSettingsData>(`/projects/${p}/attribution-settings`, body)
