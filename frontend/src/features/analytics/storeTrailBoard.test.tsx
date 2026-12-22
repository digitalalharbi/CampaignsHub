import { describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import StoreTrailBoard from './StoreTrailBoard'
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
  it('draws the totals: store orders, from ads, what the platforms claim, unknown', () => {
    renderWithProviders(<StoreTrailBoard data={ready()} ar={false} />, { locale: 'en' })

    expect(screen.getByTestId('store-trail-tier-total').textContent).toContain('100')
    expect(screen.getByTestId('store-trail-tier-known').textContent).toContain('60')
    expect(screen.getByTestId('store-trail-tier-known').textContent).toContain('60%')
    expect(screen.getByTestId('store-trail-tier-claimed').textContent).toContain('95')
    expect(screen.getByTestId('store-trail-tier-unknown').textContent).toContain('35%')
    expect(screen.getByTestId('store-trail-coverage').textContent).toContain('62%')
  })

  it('shows each platform as one card: real orders, its claim, and why the gap once for all', () => {
    renderWithProviders(<StoreTrailBoard data={ready()} ar={false} />, { locale: 'en' })

    const meta = screen.getByTestId('store-trail-platform-meta').textContent ?? ''
    expect(meta).toContain('45')
    expect(meta).toContain('80')
    expect(screen.getByTestId('store-trail-reason-meta-untraced').getAttribute('title')).toContain('No tracking trace')
    const why = screen.getByTestId('store-trail-why').textContent ?? ''
    expect(why).toContain('Platforms overlap')
    expect(why).toContain('No tracking trace')
    expect(why).toContain('Unexplained')
    expect(why).toContain('18')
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
    expect(screen.getByTestId('store-trail-platform-meta').textContent).toContain('—')
    const { container } = renderWithProviders(<StoreTrailBoard data={ready({ state: 'empty' })} ar={false} />, { locale: 'en' })
    expect(container.querySelector('[data-testid="store-trail"]')).toBeNull()
  })

  it('is one of the store parts a report draws, only where its payload carries it', () => {
    renderWithProviders(<StoreIntelligenceParts payload={{ store_trail: ready(), currency: 'SAR' }} ar={false} />, { locale: 'en' })
    expect(screen.getByTestId('report-store-trail')).toBeTruthy()
    const { container } = renderWithProviders(<StoreIntelligenceParts payload={{ currency: 'SAR' }} ar={false} />, { locale: 'en' })
    expect(container.querySelector('[data-testid="report-store-trail"]')).toBeNull()
  })
})
