import { describe, expect, it } from 'vitest'
import { depthFromStoreBlock, type StoreBlockForBoard } from './storeReportDetail'

/** REPORT-CITY-MONEY-001 — the report's city and payment rows keep the sales the server sent, and a withheld sum stays null. */
describe('the report store detail keeps each city sales', () => {
  it('maps net through, never inventing a zero', () => {
    const c = { current: null, previous: null, change_pct: null }
    const mixed = { rows: [{ key: 'الرياض', orders: 441, net: 31250.5, share: 0.4 }, { key: 'جدة', orders: 148, net: null, share: 0.13 }], other: { orders: 30, keys: 9, net: 2100, share: 0.03 }, unstated: 12 }
    const block = {
      currency: 'SAR', orders: { live: 619, confirmed: 600, cancelled: 0, refunded: 0 },
      sales: { gross: c, net: c, discounts: c, shipping: c, tax: c, refunded: c },
      averages: { aov: null, items_per_order: null }, customers: { new: 1, returning: 1, repeat_rate: null }, top_products: [], trend: [], money_withheld_orders: 0,
      detail: { stores: ['salla'], orders: { total: 619, pending: 0 }, averages: { cancellation_rate: 0, refund_rate: null, discount_share: null }, conversion: { value: null, visits_source: null }, abandoned: { carts: 0, value: null }, customers: { lifetime_value: null }, categories: [], most_ordered: [], unsold_count: 0, insights: { status_mix: [], payment_mix: mixed, city_mix: mixed, heatmap: null, basket: null, coupons: null, composition: null } },
    } as unknown as StoreBlockForBoard
    const out = depthFromStoreBlock(block)
    expect(out.insights?.city_mix.rows.map((r) => r.net)).toEqual([31250.5, null])
    expect(out.insights?.city_mix.other?.net).toBe(2100)
    expect(out.insights?.payment_mix.rows[0].net).toBe(31250.5)
  })
})
