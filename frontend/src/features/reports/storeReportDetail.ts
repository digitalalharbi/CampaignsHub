import type { StoreDepthPayload, StoreInsightsPayload, StoreMix } from '@/features/analytics/storeAnalyticsApi'

/**
 * STORE-REPORT-TAB-001 — the store's own depth as a report carries it (the server's allow-list: counts, shares and money, never
 * identity, order reference or coupon code), and the one mapping that lets the report draw it with the analytics page's own board.
 */
type Mix = { rows: Array<{ key: string; orders: number; net?: number | null; share: number | null }>; other: { orders: number; keys: number; net?: number | null; share: number | null } | null; unstated: number }

export interface StoreReportDetailPayload {
  /** STORE-MARK-FOLLOWS-STORE-001 — the linked stores' platforms, so the report draws Salla's or Zid's own mark. */
  stores?: string[]
  orders: { total: number | null; pending: number | null }
  averages: { cancellation_rate: number | null; refund_rate: number | null; discount_share: number | null }
  conversion: { value: number | null; visits_source: 'ga4' | 'ad_platforms' | null }
  abandoned: { carts: number | null; value: number | null }
  customers: { lifetime_value: number | null }
  categories: Array<{ category: string; quantity: number | null; products: number | null; revenue: number | null }>
  most_ordered: Array<{ name: string; orders: number | null; quantity: number | null }>
  unsold_count: number | null
  insights: null | {
    status_mix: Array<{ key: string; orders: number; share: number | null }>
    payment_mix: Mix | null
    city_mix: Mix | null
    heatmap: { cells: number[][]; max: number; peak: { day: number; hour: number; orders: number } | null; by_day: number[]; by_hour: number[]; timezone: string | null } | null
    basket: { bands: Array<{ from: number; to: number | null; orders: number }>; median: number | null } | null
    coupons: { orders_with_coupon: number; share: number | null; aov_with: number | null; aov_without: number | null; net_with?: number | null; discount_with?: number | null; codes?: number | null } | null
    composition: Record<'products' | 'shipping' | 'tax' | 'discounts' | 'refunded', number | null> | null
  }
}

interface Compared { current: number | null; previous: number | null; change_pct: number | null }

/** The `store` block of a report's `store_analytics` (the part the depth board needs). */
export interface StoreBlockForBoard {
  currency: string | null
  orders: { live: number; confirmed: number; cancelled: number; refunded: number }
  sales: Record<'gross' | 'net' | 'discounts' | 'shipping' | 'tax' | 'refunded', Compared>
  averages: { aov: number | null; items_per_order: number | null }
  customers: { new: number; returning: number; repeat_rate: number | null }
  top_products: Array<{ name: string; quantity: number; orders: number; revenue: number | null }>
  trend: Array<{ date: string; orders: number; net: number | null }>
  money_withheld_orders: number
  detail?: StoreReportDetailPayload | null
}

const mix = (m: Mix | null): StoreMix => ({
  // REPORT-CITY-MONEY-001 — a city's and a payment's sales, where the server sent them (a link that hides revenue sends null).
  rows: (m?.rows ?? []).map((r) => ({ key: r.key, orders: r.orders, net: r.net ?? null, share: r.share ?? 0 })),
  other: m?.other ? { orders: m.other.orders, net: m.other.net ?? null, keys: m.other.keys, share: m.other.share ?? 0 } : null,
  unstated: m?.unstated ?? 0,
  stated: (m?.rows ?? []).reduce((a, r) => a + r.orders, 0) + (m?.other?.orders ?? 0),
})

/** A reading shaped like the analytics page's, so the report draws the same board. Nothing is computed here. */
export function depthFromStoreBlock(s: StoreBlockForBoard): StoreDepthPayload & Required<Pick<StoreDepthPayload, 'sales' | 'orders' | 'averages' | 'conversion' | 'products' | 'customers' | 'abandoned'>> {
  const d = s.detail ?? null
  const i = d?.insights ?? null
  const live = s.orders.live
  const insights: StoreInsightsPayload | undefined = i
    ? {
      status_mix: i.status_mix.map((r) => ({ key: r.key, orders: r.orders, share: r.share ?? 0 })),
      payment_mix: mix(i.payment_mix),
      city_mix: mix(i.city_mix),
      heatmap: { cells: i.heatmap?.cells ?? [], max: i.heatmap?.max ?? 0, peak: i.heatmap?.peak ?? null, by_day: i.heatmap?.by_day ?? [], by_hour: i.heatmap?.by_hour ?? [], timezone: i.heatmap?.timezone ?? '' },
      basket: { bands: (i.basket?.bands ?? []).map((b) => ({ from: b.from, to: b.to, orders: b.orders, net: 0 })), median: i.basket?.median ?? null },
      coupons: { rows: [], orders_with_coupon: i.coupons?.orders_with_coupon ?? 0, share: i.coupons?.share ?? null, aov_with: i.coupons?.aov_with ?? null, aov_without: i.coupons?.aov_without ?? null, net_with: i.coupons?.net_with ?? null, discount_with: i.coupons?.discount_with ?? null, codes: i.coupons?.codes ?? null },
      composition: i.composition ?? { products: null, shipping: null, tax: null, discounts: null, refunded: null },
    }
    : undefined

  return {
    state: 'ready',
    period: { from: '', to: '', timezone: i?.heatmap?.timezone ?? '' },
    previous_period: { from: '', to: '' },
    stores: d?.stores ?? [],
    currency: s.currency ?? undefined,
    sales: s.sales,
    orders: { total: d?.orders.total ?? live + s.orders.cancelled, live, confirmed: s.orders.confirmed, pending: d?.orders.pending ?? Math.max(0, live - s.orders.confirmed), cancelled: s.orders.cancelled, refunded: s.orders.refunded, previous_live: null },
    averages: { aov: s.averages.aov, items_per_order: s.averages.items_per_order, cancellation_rate: d?.averages.cancellation_rate ?? 0, refund_rate: d?.averages.refund_rate ?? null, discount_share: d?.averages.discount_share ?? null },
    conversion: { value: d?.conversion.value ?? null, confirmed_orders: s.orders.confirmed, visits: null, visits_source: d?.conversion.visits_source ?? null, label_ar: null, label_en: null },
    products: {
      best_by_revenue: s.top_products.map((p) => ({ name: p.name, quantity: p.quantity, orders: p.orders, revenue: p.revenue ?? 0 })),
      best_by_orders: (d?.most_ordered ?? []).map((p) => ({ name: p.name, quantity: p.quantity ?? 0, orders: p.orders ?? 0, revenue: 0 })),
      weak: [],
      unsold_active: { count: d?.unsold_count ?? 0, sample: [] },
      categories: (d?.categories ?? []).map((c) => ({ category: c.category, revenue: c.revenue ?? 0, quantity: c.quantity ?? 0, products: c.products ?? 0 })),
      categories_note: null,
    },
    abandoned: { carts: d?.abandoned.carts ?? 0, value: d?.abandoned.value ?? null, by_product: null, by_product_reason: { ar: '', en: '' } },
    customers: { new: s.customers.new, returning: s.customers.returning, without_customer: 0, repeat_rate: s.customers.repeat_rate, customers_in_ledger: 0, ledger_since: null, lifetime_value: d?.customers.lifetime_value ?? null, lifetime_value_reason: null, lifetime_value_basis: { ar: '', en: '' } },
    trend: s.trend.map((t) => ({ date: t.date, orders: t.orders, net: t.net ?? 0 })),
    insights,
    coverage: { orders_with_money_withheld: s.money_withheld_orders, money_withheld_currencies: [], duplicate_orders_collapsed: 0 },
  }
}
