import { describe, expect, it } from 'vitest'
import { sameName } from './BudgetBoard'

describe('BUDGET-PROJECT-FIRST-001', () => {
  it('draws a client and a project that carry the same name once', () => {
    expect(sameName('جمعية افق', ' جمعية افق ')).toBe(true)
    expect(sameName('Club', 'club')).toBe(true)
  })

  it('keeps the commercial name when the project is another one', () => {
    expect(sameName('جمعية افق', 'رحاب الحرمين')).toBe(false)
    expect(sameName(null, 'x')).toBe(false)
  })
})
