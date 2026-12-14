import { describe, expect, it } from 'vitest'
import { merOf, salesBeforeDiscounts } from './StoreInsightsBoard'

const c = (current: number | null, previous: number | null = null) => ({ current, previous, change_pct: null })
const sales = (over: Record<string, ReturnType<typeof c>> = {}) =>
  ({ gross: c(137937.76, 93900), net: c(109486.08), discounts: c(12555.56, 5927), shipping: c(9693.96), tax: c(17840.33), refunded: c(0), ...over }) as never

describe('STORE-SALES-LOGIC-001', () => {
  it('states the sales before discounts and coupons, the way a merchant counts them', () => {
    const r = salesBeforeDiscounts(sales())
    expect(r.current).toBeCloseTo(150493.32, 2)
    expect(r.previous).toBeCloseTo(99827, 2)
    expect(r.change).toBeCloseTo((150493.32 - 99827) / 99827, 4)
  })

  it('is absent, never zero, when the store sent no gross', () => {
    expect(salesBeforeDiscounts(sales({ gross: c(null) })).current).toBeNull()
  })

  it('MER is the sales before discounts over all ad spend, and absent without spend', () => {
    expect(merOf(sales(), 30000)).toBeCloseTo(5.0164, 3)
    expect(merOf(sales(), 0)).toBeNull()
    expect(merOf(sales(), null)).toBeNull()
  })
})
