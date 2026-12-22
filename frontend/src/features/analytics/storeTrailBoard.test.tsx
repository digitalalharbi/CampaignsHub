import { describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import StoreTrailBoard, { sourceWord } from './StoreTrailBoard'
import { StoreIntelligenceParts } from './StoreIntelligenceBoards'
import type { StoreTrailPayload } from './storeAnalyticsApi'

/** STORE-TRAIL-001 — what the board draws from the server's trail, and nothing it cannot support. */
const ready = (over: Partial<StoreTrailPayload> = {}): StoreTrailPayload => ({
  state: 'ready', period: { from: '2026-12-01', to: '2026-12-19' }, orders: 100, currency: 'SAR', duplicates_collapsed: 0,
  tiers: { confirmed: { orders: 40, revenue: 4000 }, partial: { orders: 20, revenue: 2000 }, contested: { orders: 5, revenue: 500 }, unknown: { orders: 35, revenue: null } },
  platforms: [{
    platform: 'meta', orders: 45, revenue: 4500, confirmed: 30, partial: 15,
    campaigns: [{ name: 'Ramadan sale with a very long campaign name that must be clipped', orders: 30, revenue: 3000, ad_sets: [{ name: 'Riyadh women', orders: 20, revenue: 2000, ads: [{ name: 'Video 1', orders: 12, revenue: 1200 }] }] }],
  }, { platform: 'snapchat', orders: 15, revenue: null, confirmed: 10, partial: 5, campaigns: [{ name: 'Snap lens', orders: 15, revenue: null, ad_sets: [] }] }],
  coverage: { tracked: 62, total: 100, rate: 0.62 },
  sources_read: { read: 90, total: 100, rate: 0.9 },
  others: [{ key: 'coupon', kind: 'coupon', label: 'coupon', orders: 10, revenue: 1000 }],
  differences: [
    { platform: 'meta', claimed: 80, store: 45, gap: 35, reasons: [{ key: 'overlap', kind: 'measured', orders: 5, ar: 'تداخل', en: 'Overlap' }, { key: 'untraced', kind: 'estimated', orders: 12, ar: 'بلا أثر', en: 'No trace' }], unexplained: 18 },
    { platform: 'snapchat', claimed: 15, store: 15, gap: 0, reasons: [], unexplained: 0 },
  ],
  recent: [
    { placed_on: '2026-12-18', platform: 'meta', campaign: 'Ramadan sale', ad_set: 'Riyadh women', ad: 'Video 1', tier: 'confirmed', layers: ['store', 'tracker'], revenue: 250, reference: '10234' },
    { placed_on: '2026-12-17', platform: null, campaign: null, ad_set: null, ad: null, tier: 'unknown', layers: [], revenue: null },
  ],
  ...over,
})

describe('the order source trail board', () => {
  it('draws the totals: store orders, from ads, other sources, no evidence, what the platforms claim', () => {
    renderWithProviders(<StoreTrailBoard data={ready()} ar={false} />, { locale: 'en' })

    expect(screen.getByTestId('store-trail-tier-total').textContent).toContain('100')
    expect(screen.getByTestId('store-trail-tier-known').textContent).toContain('60')
    expect(screen.getByTestId('store-trail-tier-known').textContent).toContain('60%')
    expect(screen.getByTestId('store-trail-tier-claimed').textContent).toContain('95')
    // 35 orders carry no platform: 10 of them name a coupon, the other 25 carry nothing at all.
    expect(screen.getByTestId('store-trail-tier-others').textContent).toContain('10')
    expect(screen.getByTestId('store-trail-tier-unknown').textContent).toContain('25')
    expect(screen.getByTestId('store-trail-coverage').textContent).toContain('62%')
    expect(screen.getByTestId('store-trail-sources-read').textContent).toContain('90%')
  })

  it('ranks who brought the orders: platforms, the named other sources and the orders with no evidence, last', () => {
    renderWithProviders(<StoreTrailBoard data={ready()} ar={false} />, { locale: 'en' })

    const rows = [...screen.getByTestId('store-trail-sources').querySelectorAll('li')].map((li) => li.getAttribute('data-testid'))
    expect(rows).toEqual(['store-trail-source-meta', 'store-trail-source-snapchat', 'store-trail-source-other-coupon', 'store-trail-source-contested', 'store-trail-source-unknown'])
    expect(screen.getByTestId('store-trail-source-other-coupon').textContent).toContain('Coupons')
  })

  it('names a merchant source in words a reader knows, never a raw tag', () => {
    renderWithProviders(<StoreTrailBoard data={ready({ others: [
      { key: 'utm:affiliate', kind: 'utm', label: 'affiliate', orders: 6, revenue: 600 },
      { key: 'ref:chatgpt.com', kind: 'referral', label: 'chatgpt.com', orders: 2, revenue: 200 },
      { key: 'utm:waqe3', kind: 'utm', label: 'waqe3', orders: 1, revenue: 100 },
    ] })} ar />)

    expect(screen.getByTestId('store-trail-source-other-utm:affiliate').textContent).toContain('التسويق بالعمولة')
    expect(screen.getByTestId('store-trail-source-other-ref:chatgpt.com').textContent).toContain('ChatGPT')
    expect(screen.getByTestId('store-trail-source-other-utm:waqe3').textContent).toContain('Waqe3')
    expect(sourceWord('businesschat', true)).toBe('محادثة الأعمال')
    expect(sourceWord('chatgpt com', false)).toBe('ChatGPT')
    expect(sourceWord('الرمث', true)).toBe('الرمث')
  })

  it('draws no tracking-code coverage for a store whose code has tied no order to a visit', () => {
    renderWithProviders(<StoreTrailBoard data={ready({ coverage: { tracked: 0, total: 100, rate: 0 } })} ar={false} />, { locale: 'en' })

    expect(screen.queryByTestId('store-trail-coverage')).toBeNull()
  })

  it('sets what the platforms claim against the store: proven, possible at most the rest, and what is beyond every store sale', () => {
    // 100 store orders, 60 proven to ad platforms, 10 from a coupon; the platforms claim 130 together.
    renderWithProviders(<StoreTrailBoard data={ready({ differences: [
      { platform: 'meta', claimed: 90, store: 45, gap: 45, reasons: [], unexplained: 45 },
      { platform: 'snapchat', claimed: 40, store: 15, gap: 25, reasons: [], unexplained: 25 },
    ] })} ar={false} />, { locale: 'en' })

    expect(screen.getByTestId('store-trail-reality-multiple').textContent).toContain('1.3×')
    expect(screen.getByTestId('store-trail-reality-proven').textContent).toContain('60')
    // Only the store's other 40 orders can still be the platforms': that is the ceiling of the rest of the claim.
    expect(screen.getByTestId('store-trail-reality-indirect').textContent).toContain('31%')
    // 130 claimed against 100 sold: 30 cannot be orders of this store.
    expect(screen.getByTestId('store-trail-reality-shared').textContent).toContain('30')
    expect(screen.getByTestId('store-trail-reality-shared').textContent).toContain('23%')
  })

  it('reads nothing beyond the store when the platforms claim less than it sold', () => {
    renderWithProviders(<StoreTrailBoard data={ready({ differences: [{ platform: 'meta', claimed: 70, store: 45, gap: 25, reasons: [], unexplained: 25 }] })} ar={false} />, { locale: 'en' })

    expect(screen.getByTestId('store-trail-reality-shared').textContent).toContain('0')
    expect(screen.getByTestId('store-trail-reality-shared').querySelectorAll('li')).toHaveLength(0)
    expect(screen.getByTestId('store-trail-reality-indirect').textContent).toContain('10')
  })

  it('matches the attribution as marks only: what the unproven orders carry, and why claims exceed the store where the data says so', () => {
    renderWithProviders(<StoreTrailBoard data={ready({
      differences: [
        { platform: 'meta', claimed: 90, store: 45, gap: 45, reasons: [{ key: 'voided', kind: 'measured', orders: 3, ar: 'ملغاة', en: 'Voided' }], unexplained: 42 },
        { platform: 'snapchat', claimed: 40, store: 15, gap: 25, reasons: [], unexplained: 25 },
      ],
      windows: [{ provider: 'meta', window: '7d_click_1d_view', source: 'requested' }, { provider: 'snapchat', window: '28d_click_1d_view', source: 'requested' }, { provider: 'tiktok', window: 'platform_setting', source: 'platform' }],
    })} ar={false} />, { locale: 'en' })

    // The evidence grades and the 40 store orders with no ad evidence: 25 with nothing, 10 with a coupon, 5 contested.
    expect(screen.getByTestId('store-trail-match-proven-full').textContent).toContain('40')
    expect(screen.getByTestId('store-trail-match-indirect-untraced').textContent).toContain('25')
    expect(screen.getByTestId('store-trail-match-indirect-others-coupon').textContent).toContain('10')
    expect(screen.getByTestId('store-trail-match-indirect-contested').textContent).toContain('5')
    // Beyond the store: two platforms claiming, both counting views, a 28-day window over a 19-day period, 3 cancelled orders still counted.
    expect(screen.getByTestId('store-trail-match-shared-overlap').getAttribute('title')).toContain('Meta')
    expect(screen.getByTestId('store-trail-match-shared-views').getAttribute('title')).toContain('without a click')
    expect(screen.getByTestId('store-trail-match-shared-window').textContent).toContain('28/19')
    expect(screen.getByTestId('store-trail-match-shared-voided').textContent).toContain('3')
    // How each counts an order, drawn: the store once, each platform's click and view days, a platform's own setting by its mark.
    expect(screen.getByTestId('store-trail-window-store').textContent).toContain('×1')
    expect(screen.getByTestId('store-trail-window-meta').textContent).toContain('7')
    expect(screen.getByTestId('store-trail-window-meta').getAttribute('title')).toContain('7-day click')
    expect(screen.getByTestId('store-trail-window-tiktok').getAttribute('title')).toContain('own setting')
    // No sentence is written on the part: every explanation is a tooltip.
    expect(screen.getByTestId('store-trail-reality').querySelectorAll('p')).toHaveLength(0)
  })

  it('names no cause beyond the store when nothing is beyond it, and no view window it was not told of', () => {
    renderWithProviders(<StoreTrailBoard data={ready({ differences: [{ platform: 'meta', claimed: 70, store: 45, gap: 25, reasons: [], unexplained: 25 }], windows: [{ provider: 'meta', window: '7d_click', source: 'platform' }] })} ar={false} />, { locale: 'en' })

    expect(screen.queryByTestId('store-trail-match-shared-overlap')).toBeNull()
    expect(screen.queryByTestId('store-trail-match-shared-views')).toBeNull()
    expect(screen.getByTestId('store-trail-window-meta').textContent).toContain('7')
  })

  it('measures against what the store says it holds: orders not read yet are the store’s, never set down to the platforms', () => {
    renderWithProviders(<StoreTrailBoard data={ready({
      differences: [
        { platform: 'meta', claimed: 90, store: 45, gap: 45, reasons: [], unexplained: 45 },
        { platform: 'snapchat', claimed: 40, store: 15, gap: 25, reasons: [], unexplained: 25 },
      ],
      read: { reported: 140, stored: 100, days: 19, span: 19, missing_days: ['2026-12-02'] },
    })} ar={false} />, { locale: 'en' })

    // The store says 140 for the days read; 100 reached the matching: 71% read, 40 not read yet.
    expect(screen.getByTestId('store-trail-read').textContent).toContain('71%')
    expect(screen.getByTestId('store-trail-reality-unread')).toBeInTheDocument()
    expect(screen.getByTestId('store-trail-match-indirect-unread').textContent).toContain('40')
    // 130 claimed against the store's own 140: nothing is beyond the store, the rest is indirect (140 − 60 proven, capped by the claim).
    expect(screen.getByTestId('store-trail-reality-shared').querySelectorAll('li')).toHaveLength(0)
    expect(screen.getByTestId('store-trail-reality-indirect').textContent).toContain('70')
  })

  it('claims nothing about the store’s whole before it reported a count', () => {
    renderWithProviders(<StoreTrailBoard data={ready()} ar={false} />, { locale: 'en' })
    expect(screen.queryByTestId('store-trail-read')).toBeNull()
    expect(screen.queryByTestId('store-trail-reality-unread')).toBeNull()
  })

  it('says a window under a week is read before the platforms’ claims settle', () => {
    const { unmount } = renderWithProviders(<StoreTrailBoard data={ready({ period: { from: '2026-12-18', to: '2026-12-20' } })} ar={false} />, { locale: 'en' })
    expect(screen.getByTestId('store-trail-reality-short')).toBeInTheDocument()
    unmount()
    renderWithProviders(<StoreTrailBoard data={ready()} ar={false} />, { locale: 'en' })
    expect(screen.queryByTestId('store-trail-reality-short')).toBeNull()
  })

  it('compares with the window before where the server sent it, green up and red down', () => {
    renderWithProviders(<StoreTrailBoard data={ready({ previous: { period: { from: '2026-11-12', to: '2026-11-30' }, orders: 80, platforms: [{ platform: 'meta', orders: 50, revenue: null }], others: 5, unknown: 20 } })} ar={false} />, { locale: 'en' })

    expect(screen.getByTestId('store-trail-total-change').textContent).toContain('25%')
    expect(screen.getByTestId('store-trail-total-change').className).toContain('text-success')
    expect(screen.getByTestId('store-trail-source-meta-change').className).toContain('text-danger')
    const { container } = renderWithProviders(<StoreTrailBoard data={ready()} ar={false} />, { locale: 'en' })
    expect(container.querySelector('[data-testid="store-trail-total-change"]')).toBeNull()
  })

  it('reads the real cost per order and return where the spend is known, and a claim with no trace is still a card', () => {
    renderWithProviders(<StoreTrailBoard data={ready({ differences: [...ready().differences, { platform: 'tiktok', claimed: 9, store: 0, gap: 9, reasons: [], unexplained: 9 }] })} ar={false}
      spend={{ currency: 'SAR', byPlatform: { meta: 900, snapchat: 300 } }} />, { locale: 'en' })

    expect(screen.getByTestId('store-trail-platform-meta-cpo').textContent).toContain('20')
    expect(screen.getByTestId('store-trail-platform-meta-roas').textContent).toContain('5.00×')
    expect(screen.getByTestId('store-trail-tier-cpo').textContent).toContain('20')
    expect(screen.getByTestId('store-trail-platform-tiktok-untraced')).toBeTruthy()
  })

  it('never compares spend in another currency', () => {
    renderWithProviders(<StoreTrailBoard data={ready()} ar={false} spend={{ currency: 'USD', byPlatform: { meta: 900 } }} />, { locale: 'en' })
    expect(screen.queryByTestId('store-trail-platform-meta-cpo')).toBeNull()
  })

  it('shows each platform as one card: real orders, its claim, and why the gap on the card', () => {
    renderWithProviders(<StoreTrailBoard data={ready()} ar={false} />, { locale: 'en' })

    const meta = screen.getByTestId('store-trail-platform-meta').textContent ?? ''
    expect(meta).toContain('45')
    expect(meta).toContain('80')
    expect(screen.getByTestId('store-trail-reason-meta-untraced').getAttribute('title')).toContain('No tracking trace')
    // The per-platform reasons stay on each platform's card; no separate «why» block.
    expect(screen.queryByTestId('store-trail-why')).toBeNull()
    expect(screen.getByTestId('store-trail-diff-snapchat').textContent).toContain('In agreement')
  })

  it('never draws campaign, ad group, ad or order rows: those stay in the backend answer', () => {
    renderWithProviders(<StoreTrailBoard data={ready()} ar={false} />, { locale: 'en' })

    const board = screen.getByTestId('store-trail').textContent ?? ''
    expect(board).not.toContain('Ramadan sale')
    expect(board).not.toContain('Riyadh women')
    expect(board).not.toContain('Video 1')
    expect(board).not.toContain('10234')
    expect(screen.queryByTestId('store-trail-orders')).toBeNull()
    expect(screen.queryByTestId('store-trail-paths')).toBeNull()
  })

  it('reads a withheld amount as a dash and draws nothing for an empty or missing trail', () => {
    renderWithProviders(<StoreTrailBoard data={ready({ currency: null })} ar={false} />, { locale: 'en' })
    expect(screen.getByTestId('store-trail-tier-total').textContent).toContain('—')
    const { container } = renderWithProviders(<StoreTrailBoard data={ready({ state: 'empty' })} ar={false} />, { locale: 'en' })
    expect(container.querySelector('[data-testid="store-trail"]')).toBeNull()
  })

  it('in a report, the attribution match and the grades are drawn inside it, never again beside it', () => {
    renderWithProviders(<StoreIntelligenceParts payload={{ store_trail: ready(), store_attribution: { rows: [], available: {}, sources: [] }, store_match: { state: 'ready', orders: 1, grades: {}, platforms: [] }, currency: 'SAR' }} ar={false} />, { locale: 'en' })
    expect(screen.getByTestId('report-store-trail')).toBeTruthy()
    expect(screen.queryByTestId('report-store-attribution')).toBeNull()
    expect(screen.queryByTestId('report-store-match')).toBeNull()
  })

  it('is one of the store parts a report draws, only where its payload carries it', () => {
    renderWithProviders(<StoreIntelligenceParts payload={{ store_trail: ready(), currency: 'SAR' }} ar={false} />, { locale: 'en' })
    expect(screen.getByTestId('report-store-trail')).toBeTruthy()
    const { container } = renderWithProviders(<StoreIntelligenceParts payload={{ currency: 'SAR' }} ar={false} />, { locale: 'en' })
    expect(container.querySelector('[data-testid="report-store-trail"]')).toBeNull()
  })
})
