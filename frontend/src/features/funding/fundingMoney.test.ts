import { describe, expect, it } from 'vitest'

/**
 * BUDGET-CURRENCY-001 — every money output of the budgets surfaces goes through `money.tsx` (the number, then its short currency
 * mark). A funding file that formats a figure on its own is the next «1,234» with no unit.
 */
const files = import.meta.glob('./*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const own = new Set(['./money.tsx'])

describe('money in the budgets surfaces', () => {
  it('no funding component formats a number itself', () => {
    for (const [path, src] of Object.entries(files)) {
      if (own.has(path) || path.endsWith('.test.tsx')) continue
      expect(src, `${path} must use Money / formatMoney`).not.toMatch(/toLocaleString\(/)
      expect(src, `${path} must use Money / formatMoney`).not.toMatch(/\bL\.sar\b/)
    }
  })
})

import { formatMoney } from './money'
describe('a figure under one riyal keeps its halalas', () => {
  it('never reads «−0» or «0» for a real difference', () => {
    expect(formatMoney(-0.22)).toBe('−0.22 ر.س')
    expect(formatMoney(0.21)).toBe('0.21 ر.س')
    expect(formatMoney(-0.01)).toBe('−0.01 ر.س')
    expect(formatMoney(-0.001)).toBe('0 ر.س')
    expect(formatMoney(0)).toBe('0 ر.س')
    expect(formatMoney(65_449.4)).toBe('65,449 ر.س')
  })
})
