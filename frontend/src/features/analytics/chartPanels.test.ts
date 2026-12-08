import { describe, expect, it } from 'vitest'
import { chartPanels } from './charts'

describe('CHART-NO-DUAL-AXIS-001 — one scale, one panel', () => {
  const s = [{ key: 'spend' }, { key: 'impressions' }]
  it('draws two different scales in two panels, never in one plot', () => {
    expect(chartPanels(s, 'impressions')).toEqual([[{ key: 'spend' }], [{ key: 'impressions' }]])
  })
  it('keeps one panel when nothing asks for its own scale', () => {
    expect(chartPanels(s)).toEqual([s])
  })
  it('keeps one panel when the named series is the only one or is absent', () => {
    expect(chartPanels([{ key: 'a' }], 'a')).toEqual([[{ key: 'a' }]])
    expect(chartPanels(s, 'zzz')).toEqual([s])
  })
})
