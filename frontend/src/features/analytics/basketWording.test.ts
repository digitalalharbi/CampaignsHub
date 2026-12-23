import { describe, expect, it } from 'vitest'

/**
 * BASKET-WORDING-001 (Owner 2026-12-23 14:38) — «متوسط الطلب» read like a cost beside «تكلفة الطلب» (the cost of winning
 * an order from ads). The average order value is «متوسط السلة» on every screen; the old words never come back.
 */
const TREE: Record<string, string> = import.meta.glob('/src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true })

describe('the average order value reads «متوسط السلة»', () => {
  it('no screen says «متوسط الطلب» or «متوسط قيمة الطلب»', () => {
    const offenders = Object.entries(TREE)
      .filter(([path]) => !/\.test\.(ts|tsx)$/.test(path))
      .filter(([, source]) => source.includes('متوسط الطلب') || source.includes('متوسط قيمة الطلب'))
      .map(([path]) => path)
    expect(offenders).toEqual([])
  })
})
