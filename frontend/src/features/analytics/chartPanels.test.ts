import { describe, expect, it } from 'vitest'
import { linePlot } from './charts'

const row = (date: string, impressions: number, spend: number) => ({ date, impressions, spend })

describe('linePlot — one shared axis, the larger metric on top (CHART-SHARED-AXIS-001)', () => {
  const series = [{ key: 'spend' }, { key: 'impressions' }]

  it('goes logarithmic when the series differ by orders of magnitude, and keeps impressions above spend every day', () => {
    const p = linePlot([row('2026-12-01', 100000, 175), row('2026-12-02', 60000, 240), row('2026-12-03', 180000, 120)], series)
    expect(p.log).toBe(true)
    for (const d of p.data) expect(d['__plot_impressions'] as number).toBeGreaterThan(d['__plot_spend'] as number)
    expect(p.ticks).toEqual([100, 1000, 10000, 100000])
    expect(p.lo).toBeLessThan(120)
    expect(p.hi).toBeGreaterThan(180000)
  })

  it('keeps every series above the smaller one (impressions, clicks, spend)', () => {
    const p = linePlot([{ date: 'a', impressions: 90000, clicks: 1800, spend: 150 }, { date: 'b', impressions: 70000, clicks: 900, spend: 240 }], [{ key: 'spend' }, { key: 'clicks' }, { key: 'impressions' }])
    for (const d of p.data) {
      expect(d['__plot_impressions'] as number).toBeGreaterThan(d['__plot_clicks'] as number)
      expect(d['__plot_clicks'] as number).toBeGreaterThan(d['__plot_spend'] as number)
    }
  })

  it('stays linear when the series share a scale (revenue vs spend)', () => {
    const p = linePlot([{ date: 'a', spend: 100, revenue: 400 }, { date: 'b', spend: 120, revenue: 500 }], [{ key: 'spend' }, { key: 'revenue' }])
    expect(p.log).toBe(false)
  })

  it('holds a zero at the axis floor instead of dropping it, and a missing value stays missing', () => {
    const p = linePlot([row('a', 100000, 0), row('c', 80000, 150), { date: 'b', impressions: 90000, spend: null }], series)
    expect(p.data[0]['__plot_spend']).toBe(p.lo)
    expect(p.data[2]['__plot_spend']).toBeNull()
  })

  it('reads numeric strings, so a series the API sends as «101234» is not dropped from the axis', () => {
    const p = linePlot(
      [
        { date: 'a', spend: '175.4', impressions: '100000' },
        { date: 'b', spend: '240', impressions: '60000' },
      ],
      series,
    )
    expect(p.log).toBe(true)
    expect(p.hi).toBeGreaterThan(100000)
    for (const d of p.data) expect(d['__plot_impressions'] as number).toBeGreaterThan(d['__plot_spend'] as number)
  })
})
