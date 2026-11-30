import { describe, expect, it } from 'vitest'
import { slideShownTo } from './InteractiveReport'

/** PRINT-EMPTY-PAGE-001 — a slide the audience never sees is no page: the PDF layout gate refused the empty data-quality page. */
describe('slideShownTo', () => {
  it('drops the data-quality slide from a client report', () => {
    expect(slideShownTo({ type: 'data_quality' }, { audience: 'client' })).toBe(false)
  })
  it('keeps it for an internal report, and keeps every other slide', () => {
    expect(slideShownTo({ type: 'data_quality' }, { audience: 'internal' })).toBe(true)
    expect(slideShownTo({ type: 'kpis' }, { audience: 'client' })).toBe(true)
  })
})
