import { describe, expect, it } from 'vitest'
import { attributedRevenue, clvToCac, discountRate, orderFrequency, roasOf } from './storeIntelligence'
import type { ThreeSourcesPayload } from './storeAnalyticsApi'

/** STORE-INTELLIGENCE-001 — every ratio states its inputs or is null; never zero from a missing figure. */
describe('the store ratios', () => {
  it('computes ROAS, order frequency, CLV/CAC and the discount rate from stated inputs', () => {
    expect(roasOf(9000, 3000)).toBe(3)
    expect(orderFrequency(150, 90, 30)).toBeCloseTo(1.25, 6)
    expect(clvToCac(600, 150)).toBe(4)
    expect(discountRate(250, 5000)).toBe(0.05)
  })

  it('is null — not zero — when an input is missing or the denominator is not positive', () => {
    expect(roasOf(null, 3000)).toBeNull()
    expect(roasOf(9000, null)).toBeNull()
    expect(roasOf(9000, 0)).toBeNull()
    expect(orderFrequency(150, 0, 0)).toBeNull()
    expect(clvToCac(null, 150)).toBeNull()
    expect(clvToCac(600, 0)).toBeNull()
    expect(discountRate(250, 0)).toBeNull()
  })

  it('is zero only for a measured zero', () => {
    expect(roasOf(0, 3000)).toBe(0)
    expect(discountRate(0, 5000)).toBe(0)
  })
})

describe('the revenue the store confirmed to the platforms', () => {
  const compare = (currency: string | null, revenues: Array<number | null>): ThreeSourcesPayload => ({
    period: { from: '2026-12-01', to: '2026-12-19', timezone: 'Asia/Riyadh' }, summed: false,
    available: { platform_reported: true, store_confirmed: true, ga4_measured: true }, sources: [],
    rows: revenues.map((r, i) => ({ platform: `p${i}`, platform_reported: null, ga4_measured: null, store_confirmed: { orders: 1, revenue: r }, differences: { platform_minus_store_orders: null, material: false }, explanation: { ar: '', en: '' } })),
    store_unattributed: null, store_currency: currency,
  })

  it('adds the stated figures in the board’s own currency', () => {
    expect(attributedRevenue(compare('SAR', [1000, 2500, null]), 'SAR')).toBe(3500)
  })

  it('is a measured zero, not a dash, when platforms were compared and none confirmed any revenue', () => {
    const none = compare('SAR', [0, 0]) as ThreeSourcesPayload
    none.rows.forEach((r) => { r.store_confirmed = { orders: 0, revenue: 0 } })
    expect(attributedRevenue(none, 'SAR')).toBe(0)
    expect(roasOf(0, 18645)).toBe(0)
  })

  it('is a dash when the store withheld the amounts of the orders it confirmed, or nothing was compared', () => {
    const hidden = compare('SAR', [0, 0]) as ThreeSourcesPayload
    hidden.rows.forEach((r) => { r.store_confirmed = { orders: 3, revenue: null } })
    expect(attributedRevenue(hidden, 'SAR')).toBeNull()
    expect(attributedRevenue({ ...hidden, rows: [] }, 'SAR')).toBeNull()
  })

  it('is null when the currencies differ, when none is stated, or when no platform has revenue', () => {
    expect(attributedRevenue(compare('USD', [1000]), 'SAR')).toBeNull()
    expect(attributedRevenue(compare('SAR', [1000]), null)).toBeNull()
    expect(attributedRevenue(compare('SAR', [null, null]), 'SAR')).toBeNull()
    expect(attributedRevenue(undefined, 'SAR')).toBeNull()
  })
})
