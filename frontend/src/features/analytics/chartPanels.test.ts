import { describe, expect, it } from 'vitest'
import { niceAxis } from './charts'

describe('niceAxis — two zero-based axes whose marks share the same gridlines (CHART-NO-DUAL-AXIS-001)', () => {
  it('starts at zero, has four equal round steps and covers the peak', () => {
    for (const peak of [240, 180000, 7, 0.83, 1773886, 4253.5]) {
      const { max, ticks } = niceAxis(peak)
      expect(ticks).toHaveLength(5)
      expect(ticks[0]).toBe(0)
      expect(ticks[4]).toBe(max)
      expect(max).toBeGreaterThanOrEqual(peak)
      const step = ticks[1] - ticks[0]
      ticks.forEach((t, i) => expect(t).toBeCloseTo(step * i, 9))
    }
  })

  it('gives the spend axis 0–240 and the impressions axis 0–200K for the page that was wrong', () => {
    expect(niceAxis(240).ticks).toEqual([0, 60, 120, 180, 240])
    expect(niceAxis(180000).ticks).toEqual([0, 50000, 100000, 150000, 200000])
  })

  it('answers a usable axis for an empty series', () => {
    expect(niceAxis(0).ticks).toEqual([0, 1, 2, 3, 4])
  })
})
