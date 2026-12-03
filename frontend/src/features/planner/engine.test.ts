import { describe, expect, it } from 'vitest'
import { computePlan, fromCurrency, money, seasonFactor, seasonsOn, toCurrency, type PlanInput } from './engine'

const base: PlanInput = {
  objective: 'sales', industry: 'general', mode: 'budget', budget: 30000, target: 500,
  split: { snapchat: 50, tiktok: 50 }, start: '2026-10-01', end: '2026-10-30', aov: 250, margin: 0.3,
}

describe('BUDGET-PLANNER-001 engine', () => {
  it('never gives one number: every level is a range around its base, and the levels are ordered by risk', () => {
    const p = computePlan(base)
    for (const l of ['conservative', 'expected', 'ambitious'] as const) {
      const r = p.levels[l].results
      expect(r.low).toBeLessThan(r.base)
      expect(r.high).toBeGreaterThan(r.base)
    }
    expect(p.levels.conservative.results.base).toBeLessThan(p.levels.expected.results.base)
    expect(p.levels.ambitious.results.base).toBeGreaterThan(p.levels.expected.results.base)
    const width = (l: 'conservative' | 'ambitious') => p.levels[l].results.high / p.levels[l].results.low
    expect(width('ambitious')).toBeGreaterThan(width('conservative'))
  })

  it('spends exactly the budget across the chosen platforms', () => {
    const p = computePlan(base)
    expect(p.levels.expected.platforms.reduce((s, x) => s + x.budget, 0)).toBeCloseTo(30000, 6)
    expect(p.levels.expected.platforms.map((x) => x.platform)).toEqual(['snapchat', 'tiktok'])
  })

  it('solves the budget from a target and lands back on the target', () => {
    const p = computePlan({ ...base, mode: 'target', target: 400 })
    expect(p.levels.expected.results.base).toBeCloseTo(400, 0)
    expect(p.levels.expected.budget).toBeGreaterThan(0)
  })

  it('history outranks every default and raises confidence', () => {
    const a = computePlan(base)
    const b = computePlan({ ...base, history: { snapchat: 20, tiktok: 20 } })
    expect(a.confidence).toBe('medium')
    expect(b.confidence).toBe('high')
    expect(b.levels.expected.platforms[0].source).toBe('history')
  })

  it('warns when a platform gets less than its daily minimum, and when results are too few to learn', () => {
    const p = computePlan({ ...base, budget: 600, split: { tiktok: 100 } })
    expect(p.levels.expected.platforms[0].warnings).toEqual(expect.arrayContaining(['min_daily', 'learning']))
  })

  it('reads revenue, ROAS, break-even and profit for sales, and the lead funnel for leads', () => {
    const p = computePlan(base)
    expect(p.levels.expected.revenue?.base).toBeCloseTo(p.levels.expected.results.base * 250, 6)
    expect(p.breakevenRoas).toBeCloseTo(1 / 0.3, 6)
    expect(p.levels.expected.profit).not.toBeNull()
    const l = computePlan({ ...base, objective: 'leads', industry: 'real_estate', split: { meta: 100 } })
    expect(l.funnel?.qualified).toBeLessThan(l.levels.expected.results.base)
    expect(l.funnel?.deals).toBeLessThan(l.funnel!.qualified)
  })

  it('makes Ramadan dearer than an ordinary month (Umm al-Qura), and White Friday too', () => {
    expect(seasonsOn(new Date('2026-03-01T00:00:00Z'))).toContain('ramadan')
    expect(seasonFactor('2026-02-20', '2026-03-15').factor).toBeGreaterThan(1.2)
    expect(seasonFactor('2026-11-20', '2026-11-30').seasons).toContain('white_friday')
    expect(seasonFactor('2026-10-01', '2026-10-30').factor).toBe(1)
    const ordinary = computePlan(base).levels.expected.results.base
    const ramadan = computePlan({ ...base, start: '2026-02-20', end: '2026-03-15' }).levels.expected.results.base
    expect(ramadan).toBeLessThan(ordinary)
  })

  it('one currency at a time: every money figure carries its mark, and the peg converts both ways exactly', () => {
    expect(money(3750, 'USD')).toBe('1,000 $')
    expect(money(3750, 'SAR')).toBe('3,750 ر.س')
    expect(toCurrency(fromCurrency(1234.56, 'USD'), 'USD')).toBeCloseTo(1234.56, 9)
  })

  it('a default cost never promises more results than its clicks can give', () => {
    const plan = computePlan({ objective: 'sales', industry: 'food', mode: 'budget', budget: 30000, target: 0,
      split: { google: 100 }, start: '2027-01-01', end: '2027-01-31' })
    const g = plan.levels.expected.platforms[0]
    expect(g.results.base).toBeLessThanOrEqual(g.clicks * 0.05 + 1e-6)
    const own = computePlan({ objective: 'sales', industry: 'food', mode: 'budget', budget: 30000, target: 0,
      split: { google: 100 }, start: '2027-01-01', end: '2027-01-31', fixed: { google: 5 } })
    expect(Math.round(own.levels.expected.results.base)).toBe(6000)
  })

  it('solving from a target lands on the target once the click ceiling applies', () => {
    const plan = computePlan({ objective: 'sales', industry: 'food', mode: 'target', budget: 0, target: 500,
      split: { google: 50, snapchat: 50 }, start: '2027-01-01', end: '2027-01-31' })
    expect(Math.abs(plan.levels.expected.results.base - 500)).toBeLessThan(25)
  })
})
