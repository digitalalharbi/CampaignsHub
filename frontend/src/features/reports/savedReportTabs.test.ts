import { describe, expect, it } from 'vitest'
import { coalescePages, groupSlides, platformSplit, SAVED_VIEW_LABEL, SAVED_VIEW_ORDER, savedViewOf, slidesForPlatform } from './savedReportTabs'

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

type S = { id: string; type: string; platform?: string; range?: [number, number] }
const page = (id: string, type: string, platform?: string): S => ({ id, type, ...(platform ? { platform } : {}) })

describe('SAVED-REPORT-PLATFORM-001 — a platform at a time, inside the view', () => {
  const views = [page('a', 'platform_comparison'), page('b', 'accounts'), page('c', 'platform_performance', 'snapchat'), page('d', 'platform_notes', 'snapchat'), page('e', 'platform_performance', 'tiktok'), page('f', 'platform_screenshot', 'tiktok')]

  it('keeps the platforms’ comparison with the platforms, and their notes', () => {
    expect(savedViewOf('platform_comparison')).toBe('platforms')
    expect(savedViewOf('platform_notes')).toBe('platforms')
  })

  it('offers the platforms in the order they appear and the pages that are not one platform’s as the comparison', () => {
    const { choices, base } = platformSplit(views)

    expect(choices).toEqual(['snapchat', 'tiktok'])
    expect(base.map((s) => s.id)).toEqual(['a', 'b'])
  })

  it('shows the comparison by default, one platform’s pages when chosen, and loses no page between them', () => {
    expect(slidesForPlatform(views, null).shown.map((s) => s.id)).toEqual(['a', 'b'])
    expect(slidesForPlatform(views, 'tiktok').shown.map((s) => s.id)).toEqual(['e', 'f'])
    expect(slidesForPlatform(views, 'snapchat').shown.map((s) => s.id)).toEqual(['c', 'd'])
    expect(slidesForPlatform(views, 'unknown').active).toBeNull()
    const every = new Set([...slidesForPlatform(views, null).shown, ...['snapchat', 'tiktok'].flatMap((p) => slidesForPlatform(views, p).shown)].map((s) => s.id))
    expect([...every].sort()).toEqual(views.map((s) => s.id).sort())
  })

  it('starts on the first platform when the view has no comparison, and draws everything when fewer than two platforms are present', () => {
    const only = [page('c', 'top_creatives', 'snapchat'), page('e', 'top_creatives', 'tiktok')]
    expect(slidesForPlatform(only, null).active).toBe('snapchat')
    expect(slidesForPlatform(only, null).hasComparison).toBe(false)
    const one = [page('a', 'platform_comparison'), page('c', 'platform_performance', 'snapchat')]
    expect(slidesForPlatform(one, null)).toMatchObject({ active: null, choices: [] })
    expect(slidesForPlatform(one, null).shown).toHaveLength(2)
  })
})

describe('SAVED-REPORT-PLATFORM-001 — a paged page is one page on the screen', () => {
  it('draws the day-by-day ledger and the audience cards once, with their title once', () => {
    const pages: S[] = [
      { id: '__daily-0', type: '__daily', range: [0, 14] }, { id: '__daily-14', type: '__daily', range: [14, 28] },
      { id: '__audience_delivery:0', type: '__audience_delivery', range: [0, 6] }, { id: '__audience_delivery:6', type: '__audience_delivery', range: [6, 12] },
      { id: '__audience_targeting:0', type: '__audience_targeting', range: [0, 5] },
    ]
    const out = coalescePages(pages)

    expect(out.map((s) => s.id)).toEqual(['__daily-0', '__audience_delivery:0', '__audience_targeting:0'])
    expect(out.every((s) => s.range === undefined)).toBe(true)
  })

  it('leaves every other page — and a page without a range — as it is', () => {
    const pages: S[] = [{ id: 'x', type: 'cover' }, { id: '__evidence-0', type: '__evidence', range: [0, 1] }, { id: '__evidence-1', type: '__evidence', range: [1, 2] }, { id: '__daily-0', type: '__daily' }]

    expect(coalescePages(pages)).toEqual(pages)
  })
})

