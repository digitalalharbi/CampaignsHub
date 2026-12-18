import { describe, expect, it } from 'vitest'
import { dailyOf } from './Ga4ReportBlocks'
import type { WithGa4Sections } from './Ga4ReportBlocks'

describe('dailyOf — the report\'s daily orders by source (ATTRIBUTION-BOARD-001)', () => {
  it('merges what the platforms reported with what the website measured, by day, and leaves a missing day null', () => {
    const payload = {
      timeseries: [{ date: '2026-12-01', conversions: 79 }, { date: '2026-12-02', conversions: null }, { date: '2026-12-03', conversions: 60 }],
      ga4_overview: { series: [{ date: '2026-12-01', purchases: 47 }, { date: '2026-12-03', purchases: 0 }, { date: '2026-12-04', purchases: 12 }] },
    } as unknown as WithGa4Sections
    expect(dailyOf(payload)).toEqual([
      { date: '2026-12-01', platform: 79, site: 47, store: null },
      { date: '2026-12-02', platform: null, site: null, store: null },
      { date: '2026-12-03', platform: 60, site: 0, store: null },
      { date: '2026-12-04', platform: null, site: 12, store: null },
    ])
  })

  it('answers an empty list for a payload with neither series', () => {
    expect(dailyOf({} as WithGa4Sections)).toEqual([])
  })
})
