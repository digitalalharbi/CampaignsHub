import type { ThreeSourcesPayload } from './storeAnalyticsApi'

/**
 * STORE-INTELLIGENCE-001 (Owner 2026-12-19) — the e-commerce reading's ratios, each one only where its inputs are stated.
 * A ratio with a missing or non-positive denominator is null — rendered as a dash, never as zero and never from a guessed cost.
 */
const ratio = (a: number | null | undefined, b: number | null | undefined): number | null =>
  a !== null && a !== undefined && b !== null && b !== undefined && Number.isFinite(a) && Number.isFinite(b) && b > 0 ? a / b : null

/** ROAS: the revenue the store confirmed to the ad platforms ÷ the ad spend. */
export const roasOf = (attributedRevenue: number | null, spend: number | null): number | null => ratio(attributedRevenue, spend)

/** How many orders each buying customer placed in the period: orders ÷ customers who bought. */
export const orderFrequency = (orders: number, newCustomers: number, returning: number): number | null => ratio(orders, newCustomers + returning)

/** CLV ÷ CAC — the customer's historical value against what winning a new one cost this period. */
export const clvToCac = (clv: number | null, cac: number | null): number | null => ratio(clv, cac)

/** What share of the sales before discounts was given away; the server's own share when it states one. */
export const discountRate = (discounts: number | null, beforeDiscounts: number | null): number | null => ratio(discounts, beforeDiscounts)

/**
 * The revenue of the orders the store confirmed to a platform, in the store's own currency — null when no platform has any, or when
 * the answer's currency is not the currency the board states its sales in (a mixed pair is never added or compared).
 */
export function attributedRevenue(compare: ThreeSourcesPayload | undefined, boardCurrency: string | null | undefined): number | null {
  if (!compare || !boardCurrency || (compare.store_currency ?? null) !== boardCurrency) return null
  // A dash is for a figure that cannot be computed: no platform was compared, or the store withheld the amounts of the orders it confirmed.
  // A comparison that was made and found NO confirmed revenue is a measured zero — with spend, a real 0.00× — never a dash.
  if (compare.rows.length === 0) return null
  const cells = compare.rows.map((r) => r.store_confirmed?.revenue).filter((v): v is number => v !== null && v !== undefined)
  const withheld = compare.rows.some((r) => (r.store_confirmed?.orders ?? 0) > 0 && (r.store_confirmed?.revenue ?? null) === null)
  if (withheld && cells.length === 0) return null

  return cells.reduce((a, b) => a + b, 0)
}
