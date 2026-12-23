import { describe, expect, it } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import StoreTrailBoard, { sourceWord, splitClaims } from './StoreTrailBoard'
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
  it('draws the store in four figures that add up: from ads, integrated marketing and indirect', () => {
    renderWithProviders(<StoreTrailBoard data={ready()} ar={false} />, { locale: 'en' })

    expect(screen.getByTestId('store-trail-tier-total').textContent).toContain('100')
    // 60 proven for one platform and 5 where the evidence names two: 65 came from ads.
    expect(screen.getByTestId('store-trail-tier-known').textContent).toContain('65')
    expect(screen.getByTestId('store-trail-tier-known').textContent).toContain('65%')
    // 35 orders carry no platform: 10 of them name a coupon, the other 25 carry nothing at all.
    expect(screen.getByTestId('store-trail-tier-others').textContent).toContain('10')
    expect(screen.getByTestId('store-trail-tier-unknown').textContent).toContain('25')
    // STORE-BOARD-CLEAR-001 — no platforms' total, cost, tracking or source-read chips in the strip or the head.
    expect(screen.queryByTestId('store-trail-tier-claimed')).toBeNull()
    expect(screen.queryByTestId('store-trail-tier-cpo')).toBeNull()
    expect(screen.queryByTestId('store-trail-coverage')).toBeNull()
    expect(screen.queryByTestId('store-trail-sources-read')).toBeNull()
  })

  it('groups who brought the orders as the strip does: from ads, integrated marketing, indirect — adding up to the store', () => {
    renderWithProviders(<StoreTrailBoard data={ready()} ar={false} />, { locale: 'en' })

    const groups = [...screen.getByTestId('store-trail-sources').querySelectorAll('[data-testid^="store-trail-group-"]:not([data-testid$="-change"]):not([data-testid$="-marks"])')].map((li) => li.getAttribute('data-testid')).sort()
    expect(groups).toEqual(['store-trail-group-ads', 'store-trail-group-others', 'store-trail-group-unknown'])
    // STORE-PLATFORM-DETAILS-001 — the ads group lists no platform's count: only the marks of the platforms that brought its orders.
    expect(screen.getByTestId('store-trail-group-ads').querySelectorAll('[data-testid^="store-trail-source-"]')).toHaveLength(0)
    expect(screen.getByTestId('store-trail-group-ads-marks').querySelectorAll('[data-testid="provider-mark"]')).toHaveLength(2)
    expect(screen.getByTestId('store-trail-source-other-coupon').textContent).toContain('Coupons')
    expect(screen.getByTestId('store-trail-group-unknown').textContent).toContain('Indirect')
    const sum = ['ads', 'others', 'unknown'].reduce((a, k) => a + Number((screen.getByTestId(`store-trail-group-${k}`).querySelector('b')?.textContent ?? '0').replace(/\D/g, '')), 0)
    expect(sum).toBe(ready().orders)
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
    expect(sourceWord('businesschat', true)).toBe('واتساب للأعمال')
    expect(sourceWord('chatgpt com', false)).toBe('ChatGPT')
    expect(sourceWord('الرمث', true)).toBe('الرمث')
  })

  it('each platform shows who its customers were, and the platforms compare side by side with one crowned leader (STORE-PLATFORM-PROFILE-001)', () => {
    const base = ready()
    const data = ready({ platforms: [
      { ...base.platforms[0], profile: { orders: 45, with_customer: 43, new: 30, returning: 10, coupon: 9, payments: [{ key: 'mada', orders: 20 }, { key: 'tabby_installment', orders: 12 }], cities: [{ key: 'الرياض', orders: 25 }, { key: 'جدة', orders: 8 }] } },
      { ...base.platforms[1], profile: { orders: 15, with_customer: 15, new: 14, returning: 1, coupon: 0, payments: [], cities: [{ key: 'جدة', orders: 9 }] } },
    ] })
    renderWithProviders(<StoreTrailBoard data={data} ar={false} />, { locale: 'en' })
    fireEvent.click(screen.getByTestId('store-trail-details-toggle'))

    fireEvent.click(screen.getByTestId('store-trail-platform-meta-toggle'))
    expect(screen.getByTestId('store-trail-detail-meta-customers').textContent).toContain('30')
    expect(screen.getByTestId('store-trail-detail-meta-coupon').textContent).toContain('20.0%')
    expect(screen.getByTestId('store-trail-detail-meta-city-0').textContent).toContain('الرياض')
    expect(screen.getByTestId('store-trail-detail-meta-payment-1').textContent).toContain('Tabby')

    fireEvent.click(screen.getByTestId('store-trail-details-tab-compare'))
    const meta = screen.getByTestId('store-trail-compare-meta')
    expect(meta.textContent).toContain('45')
    // Meta leads the orders; Snapchat's 93% new customers comes from 15 orders, under the 20 a rate needs, so it is not crowned.
    expect(screen.getByTestId('store-trail-compare-meta-0').querySelector('svg')).not.toBeNull()
    expect(screen.getByTestId('store-trail-compare-snapchat-3').textContent).toContain('93%')
    expect(screen.getByTestId('store-trail-compare-snapchat-3').querySelector('svg')).toBeNull()
    expect(screen.getByTestId('store-trail-compare-snapchat-city').textContent).toContain('جدة')
  })

  it('the details wear the linked store’s own mark: Zid’s on a Zid store, Salla’s on a Salla store (STORE-MARK-FOLLOWS-STORE-001)', () => {
    for (const store of ['zid', 'salla'] as const) {
      const { unmount } = renderWithProviders(<StoreTrailBoard data={{ ...ready(), stores: [store] }} ar={false} />, { locale: 'en' })
      fireEvent.click(screen.getByTestId('store-trail-details-toggle'))
      const marks = [...screen.getByTestId('store-trail-platforms-store-head').querySelectorAll('[data-store-mark]')].map((m) => m.getAttribute('data-store-mark'))
      expect(marks).toEqual([store])
      unmount()
    }
  })

  it('folds each platform’s own figures into a sub-part, closed until opened, and each platform opens downwards to its details', () => {
    renderWithProviders(<StoreTrailBoard data={ready()} ar={false} />, { locale: 'en' })

    expect(screen.getByTestId('store-trail-details-toggle')).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByTestId('store-trail-platform-meta')).toBeNull()
    fireEvent.click(screen.getByTestId('store-trail-details-toggle'))

    const meta = screen.getByTestId('store-trail-platform-meta').textContent ?? ''
    expect(meta).toContain('45')
    expect(meta).toContain('80')
    expect(screen.getByTestId('store-trail-platform-meta-indirect').getAttribute('title')).toContain('Indirect 35')
    expect(screen.queryByTestId('store-trail-platform-snapchat-indirect')).toBeNull()

    expect(screen.queryByTestId('store-trail-detail-meta')).toBeNull()
    fireEvent.click(screen.getByTestId('store-trail-platform-meta-toggle'))
    expect(screen.getByTestId('store-trail-detail-meta-store').textContent).toContain('45')
    expect(screen.getByTestId('store-trail-detail-meta-claimed').textContent).toContain('80')
    // 4,500 over 45 orders.
    expect(screen.getByTestId('store-trail-detail-meta-aov').textContent).toContain('100')
    expect(screen.getByTestId('store-trail-detail-meta-states-confirmed').textContent).toContain('45')
    expect(screen.getByTestId('store-trail-detail-meta-states-indirect').textContent).toContain('35')
    expect(screen.getByTestId('store-trail-detail-meta-link-full').textContent).toContain('30')
    expect(screen.getByTestId('store-trail-detail-meta-link-platform').textContent).toContain('15')
    expect(screen.getByTestId('store-trail-detail-meta-reasons').textContent).toMatch(/Two platforms.*5.*measured/)
    expect(screen.getByTestId('store-trail-detail-meta-reasons').textContent).toMatch(/Shared journey.*18/)
  })

  it('draws each platform’s orders by day, how they were known and its attribution window, where the server sent them', () => {
    const data = ready({ platforms: [{ ...ready().platforms[0], days: [['2026-12-03', 4], ['2026-12-10', 9]], known: { store: 30, tracker: 10, both: 5 } }, ready().platforms[1]], windows: [{ provider: 'meta', window: '7d_click_1d_view', source: 'requested' }] })
    renderWithProviders(<StoreTrailBoard data={data} ar={false} />, { locale: 'en' })
    fireEvent.click(screen.getByTestId('store-trail-details-toggle'))
    fireEvent.click(screen.getByTestId('store-trail-platform-meta-toggle'))

    expect(screen.getByTestId('store-trail-detail-meta-days-peak').textContent).toMatch(/10 Dec · 9/)
    expect(screen.getByTestId('store-trail-detail-meta-known-store').textContent).toContain('30')
    expect(screen.getByTestId('store-trail-detail-meta-known-tracker').textContent).toContain('10')
    expect(screen.getByTestId('store-trail-detail-meta-window').textContent).toContain('7-day click')
  })

  it('opens a source downwards to its details, every row on one grid so the bars line up', () => {
    renderWithProviders(<StoreTrailBoard data={ready({ others: [
      { key: 'coupon', kind: 'coupon', label: 'coupon', orders: 10, revenue: 1000 },
      { key: 'utm:waqe3 channel', kind: 'utm', label: 'waqe3 channel', orders: 4, revenue: 200 },
    ] })} ar={false} />, { locale: 'en' })

    const grids = [...screen.getByTestId('store-trail-group-others').querySelectorAll('button[data-testid$="-toggle"]')].map((b) => b.className.match(/grid-cols-\[[^\]]+\]/)?.[0])
    expect(grids).toHaveLength(2)
    expect(new Set(grids).size).toBe(1)
    fireEvent.click(screen.getByTestId('store-trail-source-other-coupon-toggle'))
    const details = screen.getByTestId('store-trail-source-other-coupon-details').textContent ?? ''
    expect(details).toContain('10')
    expect(details).toMatch(/Of all orders.*10\.0%/)
    expect(details).toMatch(/Average order.*100/)
  })

  it('reads what the platforms count beyond every unlinked order as unconfirmed, shared by each one’s excess — never denied', () => {
    const rows = [{ key: 'meta', store: 45, claimed: 80, revenue: null }, { key: 'snapchat', store: 15, claimed: 40, revenue: null }, { key: 'tiktok', store: 10, claimed: 5, revenue: null }]
    const [meta, snap, tiktok] = splitClaims(rows, 35)

    // 60 counted beyond the orders against 35 unlinked orders: 35 indirect, 25 unconfirmed, by each one's share of the 60.
    expect([meta.confirmed, meta.indirect, meta.unconfirmed]).toEqual([45, 20, 15])
    expect([snap.confirmed, snap.indirect, snap.unconfirmed]).toEqual([15, 15, 10])
    expect([tiktok.confirmed, tiktok.more]).toEqual([5, 5])
    expect(meta.indirect + snap.indirect).toBe(35)
    // Room enough: everything beyond the orders is indirect.
    expect(splitClaims(rows, 500).every((x) => x.unconfirmed === 0)).toBe(true)
  })

  it('draws only the parts it is told to: a report sends each part that names platforms on its own switch', () => {
    renderWithProviders(<StoreTrailBoard data={ready()} ar={false} show={{ platforms: false, versus: false, products: false }} />, { locale: 'en' })

    expect(screen.queryByTestId('store-trail-details')).toBeNull()
    expect(screen.queryByTestId('store-trail-source-meta')).toBeNull()
    expect(screen.getByTestId('store-trail-group-ads').textContent).toContain('65')
    expect(screen.getByTestId('store-trail-tier-total').textContent).toContain('100')
  })

  it('carries no switches of its own: what a report hides, its sections hide, and the analytics tab folds the rest', () => {
    renderWithProviders(<StoreTrailBoard data={ready()} ar={false} />, { locale: 'en' })
    expect(screen.queryByTestId('store-trail-toggle-platforms')).toBeNull()
    expect(screen.queryByTestId('store-trail-toggle-versus')).toBeNull()
    expect(screen.getByTestId('store-trail-details')).toBeInTheDocument()
  })

  it('draws where the store confirms more than a platform counted, and a platform with no trace in the store is still a row', () => {
    renderWithProviders(<StoreTrailBoard data={ready({ differences: [
      { platform: 'meta', claimed: 40, store: 45, gap: -5, reasons: [], unexplained: 0 },
      { platform: 'tiktok', claimed: 9, store: 0, gap: 9, reasons: [], unexplained: 9 },
    ] })} ar={false} />, { locale: 'en' })
    fireEvent.click(screen.getByTestId('store-trail-details-toggle'))

    expect(screen.getByTestId('store-trail-platform-meta-more').getAttribute('title')).toContain('5 more')
    expect(screen.getByTestId('store-trail-platform-tiktok').textContent).toContain('9')
    expect(screen.getByTestId('store-trail-platform-snapchat').textContent).toContain('—')
  })

  it('never reads cost, return, attribution marks or the website on the board: platforms are never drawn as falling short', () => {
    renderWithProviders(<StoreTrailBoard data={ready()} ar={false} spend={{ currency: 'SAR', byPlatform: { meta: 900, snapchat: 300 } }} />, { locale: 'en' })

    expect(screen.queryByTestId('store-trail-platform-meta-cpo')).toBeNull()
    expect(screen.queryByTestId('store-trail-platform-meta-roas')).toBeNull()
    expect(screen.queryByTestId('store-trail-reality')).toBeNull()
    expect(screen.queryByTestId('store-trail-windows')).toBeNull()
    expect(screen.getByTestId('store-trail').textContent).not.toMatch(/Website|Site/)
  })

  it('says it is still reading only while the store holds orders that have not arrived', () => {
    const { unmount } = renderWithProviders(<StoreTrailBoard data={ready({ read: { reported: 140, stored: 100, days: 19, span: 19, missing_days: ['2026-12-02'] } })} ar={false} />, { locale: 'en' })
    expect(screen.getByTestId('store-trail-read').textContent).toContain('71%')
    unmount()

    renderWithProviders(<StoreTrailBoard data={ready({ read: { reported: 100, stored: 100, days: 19, span: 19, missing_days: [] } })} ar={false} />, { locale: 'en' })
    expect(screen.queryByTestId('store-trail-read')).toBeNull()
  })

  it('compares with the window before where the server sent it, green up and red down', () => {
    renderWithProviders(<StoreTrailBoard data={ready({ previous: { period: { from: '2026-11-12', to: '2026-11-30' }, orders: 80, platforms: [{ platform: 'meta', orders: 50, revenue: null }], others: 5, unknown: 20 } })} ar={false} />, { locale: 'en' })

    expect(screen.getByTestId('store-trail-total-change').textContent).toContain('25%')
    expect(screen.getByTestId('store-trail-total-change').className).toContain('text-success')
    fireEvent.click(screen.getByTestId('store-trail-details-toggle'))
    fireEvent.click(screen.getByTestId('store-trail-platform-meta-toggle'))
    expect(screen.getByTestId('store-trail-detail-meta-change').className).toContain('text-danger')
    const { container } = renderWithProviders(<StoreTrailBoard data={ready()} ar={false} />, { locale: 'en' })
    expect(container.querySelector('[data-testid="store-trail-total-change"]')).toBeNull()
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

  it('in a report, draws a part that names platforms only where its own section sent it', () => {
    const { platforms, differences, ...trail } = ready()
    renderWithProviders(<StoreIntelligenceParts payload={{ store_trail: trail, store_trail_versus: { differences }, currency: 'SAR' }} ar={false} />, { locale: 'en' })

    fireEvent.click(screen.getByTestId('store-trail-details-toggle'))
    // The store's count comes from the part that was sent; the orders-by-platform part was not.
    expect(screen.getByTestId('store-trail-platform-meta').textContent).toContain('80')
    expect(screen.getByTestId('store-trail-platform-meta').textContent).toContain('45')
    expect(screen.queryByTestId('store-trail-source-meta')).toBeNull()
    expect(screen.queryByTestId('store-trail-details-tab-products')).toBeNull()
    expect(platforms).toHaveLength(2)
  })

  /*
   * STORE-ADS-TOTALS-001 (Owner 2026-12-23 10:15) — every ad platform's count added up, facing the store: drawn in a report with the
   * platform parts hidden, the platforms as marks only, the store as its own mark, and the ads' share of the store's orders as a range.
   */
  it('in a report, draws all ads against the store with the platform parts hidden, and no platform figure', () => {
    const { platforms, differences, ...trail } = ready()
    const totals = { claimed: 95, store: 60, confirmed: 60, indirect: 35, unconfirmed: 0, more: 0, platforms: ['snapchat', 'meta'] }
    renderWithProviders(<StoreIntelligenceParts payload={{ store_trail: { ...trail, stores: ['salla'] }, store_trail_totals: totals, currency: 'SAR' }} ar={false} />, { locale: 'en' })

    const board = screen.getByTestId('store-trail-totals')
    expect(screen.getByTestId('store-trail-totals-ads').textContent).toContain('95')
    expect(screen.getByTestId('store-trail-totals-store').textContent).toContain('100')
    // 65 of the store's 100 orders came from ads (5 of them named by two platforms); with the 35 indirect, up to 100.
    expect(screen.getByTestId('store-trail-totals-share').textContent).toContain('65%–100%')
    expect(screen.getByTestId('store-trail-totals-confirmed').textContent).toContain('60')
    expect(screen.getByTestId('store-trail-totals-indirect').textContent).toContain('35')
    expect(screen.getByTestId('store-trail-totals-ads').querySelectorAll('[data-testid="provider-mark"]')).toHaveLength(2)
    // The store's own mark, and only the store the orders came from.
    expect(screen.getByTestId('store-trail-totals-store').querySelector('[data-store-mark="salla"]')).not.toBeNull()
    expect(board.querySelector('[data-store-mark="zid"]')).toBeNull()
    // STORE-WHY-GAP-001 — why the counts differ, as a journey of this report's own platforms ending in the store, stating no figure.
    expect(screen.getByTestId('store-trail-why-journey').querySelectorAll('li')).toHaveLength(5)
    expect(screen.getByTestId('store-trail-why-order').querySelector('[data-store-mark="salla"]')).not.toBeNull()
    expect(screen.getByTestId('store-trail-why-return').textContent).toContain('Coupon')
    // No platform's own count, no return: the per-platform parts are not drawn.
    expect(screen.queryByTestId('store-trail-details')).toBeNull()
    expect(screen.queryByTestId('store-trail-source-meta')).toBeNull()
    expect(board.textContent).not.toMatch(/ROAS|×/)
    expect(platforms).toHaveLength(2)
    expect(differences).toHaveLength(2)
  })

  it('wears the mark of the store the orders came from: Zid for a Zid store, never Salla', () => {
    const { platforms: _p, differences: _d, ...trail } = ready()
    const totals = { claimed: 95, store: 60, confirmed: 60, indirect: 35, unconfirmed: 0, more: 0, platforms: ['meta'] }
    renderWithProviders(<StoreIntelligenceParts payload={{ store_trail: { ...trail, stores: ['zid'] }, store_trail_totals: totals, currency: 'SAR' }} ar={false} />, { locale: 'en' })

    const board = screen.getByTestId('store-trail-totals')
    expect(board.querySelector('[data-store-mark="zid"]')).not.toBeNull()
    expect(board.querySelector('[data-store-mark="salla"]')).toBeNull()
  })

  it('draws no totals where the report hid them or no platform counted anything', () => {
    const { platforms: _p, differences: _d, ...trail } = ready()
    renderWithProviders(<StoreIntelligenceParts payload={{ store_trail: trail, currency: 'SAR' }} ar={false} />, { locale: 'en' })
    expect(screen.queryByTestId('store-trail-totals')).toBeNull()

    renderWithProviders(<StoreTrailBoard data={ready({ ads: { claimed: null, store: 60, confirmed: 60, indirect: 0, unconfirmed: 0, more: 0, platforms: ['meta'] } })} ar={false} />, { locale: 'en' })
    expect(screen.queryByTestId('store-trail-totals')).toBeNull()
  })

  it('is one of the store parts a report draws, only where its payload carries it', () => {
    renderWithProviders(<StoreIntelligenceParts payload={{ store_trail: ready(), currency: 'SAR' }} ar={false} />, { locale: 'en' })
    expect(screen.getByTestId('report-store-trail')).toBeTruthy()
    const { container } = renderWithProviders(<StoreIntelligenceParts payload={{ currency: 'SAR' }} ar={false} />, { locale: 'en' })
    expect(container.querySelector('[data-testid="report-store-trail"]')).toBeNull()
  })

  /*
   * STORE-ADS-PRODUCTS-001 (Owner 2026-12-23 11:28) — the products the orders from ads bought, inside the platform details: each row the
   * same grid, a split bar by platform, a platform filter of marks, and a row that opens downwards to its split.
   */
  it('lists the products the orders from ads bought, filtered by platform, each opening to its split', () => {
    const products = { orders: 60, with_items: 58, count: 14, items: [
      { key: 'p1', name: 'Maamoul box', image_url: null, orders: 30, quantity: 41, revenue: 3200, by: { snapchat: 25, meta: 5 } },
      { key: 'p2', name: 'Ajwa dates', image_url: null, orders: 12, quantity: 12, revenue: 900, by: { meta: 12 } },
    ], platforms: { snapchat: [{ key: 'p1', name: 'Maamoul box', image_url: null, orders: 25 }], meta: [{ key: 'p2', name: 'Ajwa dates', image_url: null, orders: 12 }, { key: 'p1', name: 'Maamoul box', image_url: null, orders: 5 }] } }
    const { platforms: _p, differences: _d, ...trail } = ready()
    renderWithProviders(<StoreIntelligenceParts payload={{ store_trail: trail, store_trail_products: products, currency: 'SAR' }} ar={false} />, { locale: 'en' })
    fireEvent.click(screen.getByTestId('store-trail-details-toggle'))

    expect(screen.getByTestId('store-trail-products-count').textContent).toContain('14')
    expect(screen.getByTestId('store-trail-products-orders').textContent).toMatch(/60.*58/)
    expect(screen.getByTestId('store-trail-product-p1').textContent).toContain('30')
    fireEvent.click(screen.getByTestId('store-trail-product-p1-toggle'))
    expect(screen.getByTestId('store-trail-product-p1-by-snapchat').textContent).toMatch(/25.*83%/)
    expect(screen.getByTestId('store-trail-product-p1-by-meta').textContent).toMatch(/5.*17%/)

    fireEvent.click(screen.getByTestId('store-trail-products-meta'))
    expect(screen.getByTestId('store-trail-products-meta')).toHaveAttribute('aria-pressed', 'true')
    const rows = [...screen.getByTestId('store-trail-products').querySelectorAll('li[data-testid^="store-trail-product-"]')].map((li) => li.getAttribute('data-testid'))
    expect(rows).toEqual(['store-trail-product-p2', 'store-trail-product-p1'])
    expect(screen.getByTestId('store-trail-product-p1').textContent).toContain('5')
  })

  it('hides the products where the report did not send them', () => {
    renderWithProviders(<StoreTrailBoard data={ready({ products: { orders: 60, with_items: 60, count: 1, items: [{ key: 'p1', name: 'Box', image_url: null, orders: 3, quantity: 3, revenue: 30, by: { meta: 3 } }], platforms: {} } })} ar={false} show={{ products: false }} />, { locale: 'en' })
    fireEvent.click(screen.getByTestId('store-trail-details-toggle'))
    expect(screen.queryByTestId('store-trail-details-tab-products')).toBeNull()
    expect(screen.queryByTestId('store-trail-products')).toBeNull()
  })
})
