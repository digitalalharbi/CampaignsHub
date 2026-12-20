import { describe, expect, it } from 'vitest'
import { groupSlides, SAVED_VIEW_LABEL, SAVED_VIEW_ORDER, savedViewOf } from './savedReportTabs'

/** SAVED-REPORT-TABS-001 (Owner 2026-12-20) — the saved report's views follow the live link's, and no page can fall out of them. */
describe('the saved report is read one view at a time', () => {
  it('uses the live link’s views, in its order, each with both names', () => {
    expect(SAVED_VIEW_ORDER).toEqual(['summary', 'dashboard', 'platforms', 'content', 'website', 'store', 'tables'])
    for (const v of SAVED_VIEW_ORDER) expect(SAVED_VIEW_LABEL[v].ar.length).toBeGreaterThan(0)
  })

  it('places every page of a deck in one view, in the deck’s order, and offers only the views that have a page', () => {
    const slides = ['cover', 'executive_summary', 'comparison', 'platform_performance', 'top_creatives', '__ga4_overview', '__store_analytics', '__ga4_tables', '__daily'].map((type, id) => ({ id, type }))
    const groups = groupSlides(slides)

    expect(groups.map((g) => g.view)).toEqual(['summary', 'dashboard', 'platforms', 'content', 'website', 'store', 'tables'])
    expect(groups.flatMap((g) => g.slides).map((s) => s.id).sort()).toEqual(slides.map((s) => s.id).sort())
    expect(groupSlides(slides.filter((s) => s.type === 'cover')).map((g) => g.view)).toEqual(['summary'])
  })

  it('never loses a page whose type it does not know: it falls into the summary', () => {
    expect(savedViewOf('some_future_page')).toBe('summary')
    expect(groupSlides([{ type: 'some_future_page' }])).toEqual([{ view: 'summary', slides: [{ type: 'some_future_page' }] }])
  })
})
