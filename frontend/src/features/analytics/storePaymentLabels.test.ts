import { describe, expect, it } from 'vitest'
import { PAYMENT, label } from './StoreInsightsBoard'

describe('store payment labels', () => {
  it('names Salla’s instalment plans by their service, never by the raw key', () => {
    // SALLA-PAYMENT-LABELS-001 — Karam Alnakhil's report printed «tamara_installment» and «tabby_installment».
    expect(label(PAYMENT, 'tamara_installment', true)).toBe('تمارا')
    expect(label(PAYMENT, 'tabby_installment', true)).toBe('تابي')
    expect(label(PAYMENT, 'Tabby_Installment', false)).toBe('Tabby')
  })
})
