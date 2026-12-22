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

    const groups = [...screen.getByTestId('store-trail-sources').querySelectorAll('[data-testid^="store-trail-group-"]:not([data-testid$="-change"])')].map((li) => li.getAttribute('data-testid')).sort()
    expect(groups).toEqual(['store-trail-group-ads', 'store-trail-group-others', 'store-trail-group-unknown'])
    const rows = [...screen.getByTestId('store-trail-group-ads').querySelectorAll('li')].map((li) => li.getAttribute('data-testid'))
    expect(rows).toEqual(['store-trail-source-meta', 'store-trail-source-snapchat', 'store-trail-source-contested'])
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
    expect(sourceWord('businesschat', true)).toBe('محادثة الأعمال')
    expect(sourceWord('chatgpt com', false)).toBe('ChatGPT')
    expect(sourceWord('الرمث', true)).toBe('الرمث')
  })

  it('sets each platform against the store: what the store confirms, and what it counts beyond that as its indirect influence', () => {
    renderWithProviders(<StoreTrailBoard data={ready()} ar={false} />, { locale: 'en' })

    const meta = screen.getByTestId('store-trail-platform-meta').textContent ?? ''
    expect(meta).toContain('45')
    expect(meta).toContain('80')
    expect(screen.getByTestId('store-trail-platform-meta-indirect').getAttribute('title')).toContain('Indirect influence 35')
    expect(screen.queryByTestId('store-trail-platform-snapchat-indirect')).toBeNull()
    expect(screen.getByTestId('store-trail-versus-store').textContent).toContain('60')
    expect(screen.getByTestId('store-trail-versus-claimed').textContent).toContain('95')
  })

  it('draws where the store confirms more than a platform counted, and a platform with no trace in the store is still a row', () => {
    renderWithProviders(<StoreTrailBoard data={ready({ differences: [
      { platform: 'meta', claimed: 40, store: 45, gap: -5, reasons: [], unexplained: 0 },
      { platform: 'tiktok', claimed: 9, store: 0, gap: 9, reasons: [], unexplained: 9 },
    ] })} ar={false} />, { locale: 'en' })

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
    expect(screen.getByTestId('store-trail-source-meta-change').className).toContain('text-danger')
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

  it('is one of the store parts a report draws, only where its payload carries it', () => {
    renderWithProviders(<StoreIntelligenceParts payload={{ store_trail: ready(), currency: 'SAR' }} ar={false} />, { locale: 'en' })
    expect(screen.getByTestId('report-store-trail')).toBeTruthy()
    const { container } = renderWithProviders(<StoreIntelligenceParts payload={{ currency: 'SAR' }} ar={false} />, { locale: 'en' })
    expect(container.querySelector('[data-testid="report-store-trail"]')).toBeNull()
  })
})
