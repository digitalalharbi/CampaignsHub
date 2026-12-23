/** STORE-ANALYTICS-DEPTH-001 — what the store's endpoints answer. A null is «not stated», never zero. */
export interface Compared { current: number | null; previous: number | null; change_pct: number | null }
export interface ProductRow { name: string; image_url?: string | null; quantity: number; revenue: number; orders: number }

/** STORE-INSIGHTS-001 — one field's split of the period's orders, folded to six slices and «أخرى». */
export interface StoreMix {
  rows: Array<{ key: string; orders: number; net: number | null; share: number }>
  other: { orders: number; net: number | null; keys: number; share: number } | null
  unstated: number
  stated: number
}

export interface StoreInsightsPayload {
  status_mix: Array<{ key: string; orders: number; share: number }>
  payment_mix: StoreMix
  city_mix: StoreMix
  heatmap: { cells: number[][]; max: number; peak: { day: number; hour: number; orders: number } | null; by_day: number[]; by_hour: number[]; timezone: string }
  basket: { bands: Array<{ from: number; to: number | null; orders: number; net: number }>; median: number | null }
  coupons: { rows: Array<{ code: string; orders: number; discount: number | null; net: number | null }>; orders_with_coupon: number; share: number | null; aov_with?: number | null; aov_without?: number | null; net_with?: number | null; discount_with?: number | null; codes?: number | null }
  composition: Record<'products' | 'shipping' | 'tax' | 'discounts' | 'refunded', number | null>
}

export interface StoreDepthPayload {
  state: 'no_store' | 'empty' | 'ready'
  /** STORE-LATEST-DATA-001 — on an empty period: when the store last sold, and that month. */
  latest_order?: { date: string; from: string; to: string } | null
  period: { from: string; to: string; timezone: string }
  previous_period: { from: string; to: string }
  /** STORE-MARK-FOLLOWS-STORE-001 — the linked stores' platforms (salla, zid): the mark every store part wears. */
  stores?: string[]
  currency?: string
  basis?: { source: string; label_ar: string; label_en: string; demo_orders: number; live_orders: number; demo_excluded: boolean; kind: 'live' | 'demo' | 'mixed' }
  sales?: Record<'gross' | 'net' | 'discounts' | 'shipping' | 'tax' | 'refunded', Compared>
  orders?: { total: number; live: number; confirmed: number; pending: number; cancelled: number; refunded: number; previous_live: number | null }
  averages?: { aov: number | null; items_per_order: number | null; cancellation_rate: number; refund_rate: number | null; discount_share: number | null }
  conversion?: { value: number | null; confirmed_orders: number; visits: number | null; visits_source: 'ga4' | 'ad_platforms' | null; label_ar: string | null; label_en: string | null }
  products?: { best_by_revenue: ProductRow[]; best_by_orders: ProductRow[]; weak: ProductRow[]; unsold_active: { count: number; sample: string[] }; categories: Array<{ category: string; revenue: number; quantity: number; products: number }>; categories_note: { ar: string; en: string } | null }
  abandoned?: { carts: number; value: number | null; by_product: null; by_product_reason: { ar: string; en: string } }
  customers?: { new: number; returning: number; without_customer: number; repeat_rate: number | null; customers_in_ledger: number; ledger_since: string | null; lifetime_value: number | null; lifetime_value_reason: string | null; lifetime_value_basis: { ar: string; en: string } }
  trend?: Array<{ date: string; orders: number; net: number }>
  insights?: StoreInsightsPayload
  coverage?: { orders_with_money_withheld: number; money_withheld_currencies: string[]; duplicate_orders_collapsed: number }
}

export type SourceMethod = 'utm_campaign' | 'click_id' | 'utm_source' | 'influencer_coupon' | 'coupon' | 'referral' | 'conflict' | 'unattributed'

export interface SourceRow {
  dimension_1: string
  dimension_2: string | null
  kind: 'value' | 'unattributed' | 'conflict' | 'not_tagged' | 'method'
  orders: number
  confirmed: number
  net_revenue: number
  share: number
  money_withheld_orders: number
  methods: Partial<Record<SourceMethod, number>>
  ga4_sessions: number | null
  ga4_add_to_carts: number | null
  ga4_purchases: number | null
  ga4_revenue: number | null
  ga4_currency: string | null
  confirmed_per_session: number | null
}

export interface SourcesPage {
  state: 'no_store' | 'ready'
  rows: SourceRow[]
  total: number
  currency: string | null
  ga4_available: boolean
  totals: { orders: number | null; net_revenue: number | null; cancelled_excluded: number | null; money_withheld_orders: number | null; money_withheld_currencies: string[] }
}

export interface OrderRow {
  id: string
  reference: string | null
  placed_at: string | null
  status: string
  confirmed: boolean
  cancelled: boolean
  refunded: boolean
  original_total: number | null
  original_currency: string | null
  net: number | null
  money_withheld: boolean
  method: SourceMethod
  method_label: { ar: string; en: string }
  source: string | null
  medium: string | null
  campaign: string | null
  content: string | null
  term: string | null
  coupon: string | null
  click_id_platform: string | null
  landing_path: string | null
  is_demo: boolean
  /** STORE-BOARD-001 — what was bought, in the store's words: the first line's name and «+N» for the rest. */
  title?: string | null
  items?: Array<{ name: string; quantity: number }>
  city?: string | null
  payment?: string | null
}

export interface OrdersPage { state: 'no_store' | 'ready'; rows: OrderRow[]; total: number; currency: string | null; rates?: Partial<Record<'USD' | 'SAR', { rate: number; rate_date: string | null }>> }

export interface ThreeSourceCell { orders: number | null; revenue: number | null; currency?: string | null; sessions?: number | null }

export interface ThreeSourcesPayload {
  period: { from: string; to: string; timezone: string }
  summed: false
  available: Record<'platform_reported' | 'store_confirmed' | 'ga4_measured', boolean>
  sources: Array<{ key: 'platform_reported' | 'store_confirmed' | 'ga4_measured'; label_ar: string; label_en: string; orders: number | null; note_ar: string; note_en: string }>
  rows: Array<{
    platform: string
    platform_reported: ThreeSourceCell | null
    store_confirmed: ThreeSourceCell | null
    ga4_measured: ThreeSourceCell | null
    differences: { platform_minus_store_orders: number | null; material: boolean }
    explanation: { ar: string; en: string }
  }>
  store_unattributed: { orders: number; revenue: number } | null
  store_currency: string | null
}

/** STORE-CUSTOMER-INTELLIGENCE-001 — the store's own ledger read as customers: historical value, cohorts, RFM, repurchase timing. A null is «not stated». */
export type RfmSegmentKey = 'champions' | 'loyal' | 'new' | 'promising' | 'at_risk' | 'hibernating' | 'steady'

export interface StoreCustomersPayload {
  state: 'empty' | 'ready'
  as_of: string
  customers: number
  orders_without_money: number
  clv?: { average_revenue: number | null; median_revenue: number | null; customers_with_value: number; repeat_customers: number; repeat_rate: number; reason: 'too_few_customers' | null; predictive: null }
  repurchase?: { customers: number; median_days: number | null; average_days: number | null; reason: 'too_few_repeat_customers' | null }
  retention?: { cohorts: Array<{ month: string; size: number; retained: number[] }>; months: number; last_month_partial: boolean }
  rfm?: { state: 'ready' | 'insufficient'; reason: 'too_few_customers' | null; segments: Array<{ key: RfmSegmentKey; customers: number; share: number; net_revenue: number | null; average_revenue: number | null; average_recency_days: number | null }> }
}

/** STORE-MATCH-GRADES-001 — each confirmed order graded by the evidence its own row holds. A null amount is «not stated». */
export type MatchGrade = 'confirmed' | 'probable' | 'contested' | 'other' | 'unmatched'

export interface StoreMatchPayload {
  state: 'empty' | 'ready'
  orders: number
  period: { from: string; to: string }
  duplicates_collapsed: number
  grades: Record<MatchGrade, { orders: number; revenue: number | null; orders_without_money: number }>
  platforms: Array<{ platform: string; confirmed: number; probable: number; confirmed_revenue: number | null; probable_revenue: number | null }>
  coverage: number | null
  confirmed_share: number | null
}

/** STORE-TRAIL-001 — each order's platform → campaign → ad group → ad with its evidence, and why a platform's claim differs from the store. A null is «not stated». */
export type TrailTier = 'confirmed' | 'partial' | 'contested' | 'unknown'
export type TrailLayer = 'store' | 'tracker'
export interface TrailAd { name: string; orders: number; revenue: number | null }
export interface TrailAdSet { name: string | null; orders: number; revenue: number | null; ads: TrailAd[] }
export interface TrailCampaign { name: string | null; orders: number; revenue: number | null; ad_sets: TrailAdSet[] }
/**
 * STORE-PLATFORM-DETAILS-001 — a platform's orders by the merchant's day (`[day, orders]`, days with orders only) and how its link was
 * known: the order's own record in the store, the store's script, or both. Absent on a trail saved before they existed.
 */
/** STORE-PLATFORM-PROFILE-001 — who a platform's orders were, inside the window: counts only, no name, contact or code. */
export interface TrailProfile { orders: number; with_customer: number; new: number; returning: number; coupon: number; payments: Array<{ key: string; orders: number }>; cities: Array<{ key: string; orders: number }> }
export interface TrailPlatform { platform: string; orders: number; revenue: number | null; confirmed: number; partial: number; days?: Array<[string, number]>; known?: { store: number; tracker: number; both: number }; profile?: TrailProfile | null; campaigns: TrailCampaign[] }
/** STORE-ADS-PRODUCTS-001 — a product the orders from ads bought: the orders that held it (each once), by platform. */
export interface TrailProduct { key: string; name: string; image_url: string | null; orders: number; quantity: number; revenue: number | null; by: Record<string, number> }
export interface TrailProducts { orders: number; with_items: number; count: number; items: TrailProduct[]; platforms: Record<string, Array<{ key: string; name: string; image_url: string | null; orders: number }>> }
export interface TrailReason { key: 'overlap' | 'voided' | 'untraced'; kind: 'measured' | 'estimated'; orders: number; ar: string; en: string }
export interface TrailDifference { platform: string; claimed: number; store: number; gap: number; reasons: TrailReason[]; unexplained: number }
export interface TrailOrder {
  placed_on: string | null; platform: string | null; campaign: string | null; ad_set: string | null; ad: string | null
  tier: TrailTier; layers: TrailLayer[]; revenue: number | null; reference?: string | null
}
/** STORE-SOURCE-BOARD-001 — a source an order with no ad platform still names: coupons (one source), a merchant UTM, a referring site. */
export interface TrailOther { key: string; kind: 'coupon' | 'utm' | 'referral' | 'rest'; label: string; orders: number; revenue: number | null }
/** STORE-SOURCE-BOARD-001 — the equal window before, compact. */
/** STORE-TRAIL-PARTS-001 — in a report whose orders-by-platform part is hidden, the window before carries its total from ads (`ads`), never its platforms. */
export interface TrailPrevious { period: { from: string; to: string }; orders: number; platforms?: Array<{ platform: string; orders: number; revenue: number | null }>; ads?: number; others: number; unknown: number }

/** STORE-TRAIL-PARTS-001 — the trail's two parts that name platforms, as a report sends them: each its own section, absent when hidden. */
export interface TrailPlatformsPart { platforms: StoreTrailPayload['platforms']; previous: TrailPrevious['platforms'] | null }
export interface TrailVersusPart { differences: TrailDifference[]; windows?: TrailWindow[] }
/**
 * STORE-ADS-TOTALS-001 — every ad platform's count added up against the store: confirmed, indirect, unconfirmed and where the store
 * confirms more, after each platform is split on its own. Which platforms counted, and no platform's own figure.
 */
export interface AdsTotals { claimed: number | null; store: number; confirmed: number; indirect: number; unconfirmed: number; more: number; platforms: string[] }
/** STORE-ATTRIBUTION-WHY-001 — `{n}d_click_{m}d_view`, or the platform's own setting / conversion action where the product asks nothing. */
export interface TrailWindow { provider: string; window: string; source: string }

export interface StoreTrailPayload {
  state: 'empty' | 'ready'
  period: { from: string; to: string }
  orders: number
  currency: string | null
  tiers: Record<TrailTier, { orders: number; revenue: number | null }>
  /** STORE-SOURCE-CLIENT-001 — absent on a report: the campaign names stay in the backend. */
  platforms: Array<Omit<TrailPlatform, 'campaigns'> & { campaigns?: TrailCampaign[] }>
  coverage: { tracked: number; total: number; rate: number | null }
  /** SALLA-SOURCE-BACKLOG-001 — of the window's Salla orders, how many had their source read; null for a platform with nothing to read. */
  sources_read?: { read: number; total: number; rate: number | null } | null
  differences: TrailDifference[]
  others?: TrailOther[]
  /** STORE-ATTRIBUTION-WHY-001 — the window each claiming platform counts under (the reports' one policy). */
  windows?: TrailWindow[]
  /** STORE-READ-COMPLETE-001 — the store's own count for the days read against the orders stored for them; null until a day has one. */
  read?: { reported: number; stored: number; days: number; span: number; missing_days: string[] } | null
  previous?: TrailPrevious | null
  /** STORE-SOURCE-CLIENT-001 — absent on a report. */
  recent?: TrailOrder[]
  duplicates_collapsed: number
  /** STORE-ADS-TOTALS-001 — on the analytics endpoint; a report sends it as `store_trail_totals`. */
  ads?: AdsTotals | null
  /** STORE-MARKS-001 — the commerce platforms the window's orders came from (salla, zid). */
  stores?: string[]
  /** STORE-ADS-PRODUCTS-001 — on the analytics endpoint; a report sends it as `store_trail_products`. */
  products?: TrailProducts | null
}


/** STORE-JOURNEY-001 — the shopper's steps by the source that brought each one, from the store's own script. Counts only. */
export interface StoreJourneyRow {
  platform: string | null
  visitors: number
  carts: number
  checkouts: number
  orders: number
  rates: { cart: number | null; checkout: number | null; order: number | null }
}
export interface StoreJourneyPayload {
  state: 'empty' | 'collecting' | 'ready'
  period: { from: string; to: string }
  steps_seen: { cart: boolean; checkout: boolean; order: boolean }
  rows: StoreJourneyRow[]
}
