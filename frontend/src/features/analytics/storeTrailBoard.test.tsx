import { describe, expect, it } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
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
  it('draws every tier with its count and share, and the tracking coverage', () => {
    renderWithProviders(<StoreTrailBoard data={ready()} ar={false} />, { locale: 'en' })

    expect(screen.getByTestId('store-trail-tier-confirmed').textContent).toContain('40')
    expect(screen.getByTestId('store-trail-tier-confirmed').textContent).toContain('40%')
    expect(screen.getByTestId('store-trail-tier-unknown').textContent).toContain('35%')
    expect(screen.getByTestId('store-trail-coverage').textContent).toContain('62%')
    expect(screen.getByTestId('store-trail-tier-unknown').getAttribute('title')).toContain('no source is guessed')
  })

  it('clips a long name and keeps the whole name on hover, and opens a campaign down to its ads', () => {
    renderWithProviders(<StoreTrailBoard data={ready()} ar={false} />, { locale: 'en' })

    const name = screen.getByTitle('Ramadan sale with a very long campaign name that must be clipped')
    expect(name.className).toContain('truncate')
    expect(screen.queryByText('Video 1')).toBeNull()
    fireEvent.click(screen.getAllByTestId('store-trail-campaign')[0].querySelector('button')!)
    expect(screen.getByText('Riyadh women')).toBeTruthy()
    expect(screen.getByText('Video 1')).toBeTruthy()
  })

  it('narrows the path to one platform when its pill is pressed', () => {
    renderWithProviders(<StoreTrailBoard data={ready()} ar={false} />, { locale: 'en' })

    expect(screen.getAllByTestId('store-trail-campaign')).toHaveLength(2)
    fireEvent.click(screen.getByTestId('store-trail-platforms').querySelectorAll('button')[2])
    expect(screen.getAllByTestId('store-trail-campaign')).toHaveLength(1)
  })

  it('shows the difference from a platform as measured, estimated and unexplained, never spread', () => {
    renderWithProviders(<StoreTrailBoard data={ready()} ar={false} />, { locale: 'en' })

    const meta = screen.getByTestId('store-trail-diff-meta').textContent ?? ''
    expect(meta).toContain('Measured')
    expect(meta).toContain('Estimated')
    expect(meta).toContain('Unexplained')
    expect(meta).toContain('18')
    expect(screen.getByTestId('store-trail-diff-snapchat').textContent).toContain('In agreement')
  })

  it('opens an order to its whole trail and the layers behind it; an order with no evidence says so', () => {
    renderWithProviders(<StoreTrailBoard data={ready()} ar={false} />, { locale: 'en' })

    const [first, second] = screen.getAllByTestId('store-trail-order')
    fireEvent.click(first.querySelector('button')!)
    expect(first.textContent).toContain('Ramadan sale')
    expect(first.textContent).toContain('10234')
    expect(first.textContent).toContain('Tracking script')
    fireEvent.click(second.querySelector('button')!)
    expect(second.textContent).toContain('No trace')
  })

  it('reads a withheld amount as a dash and draws nothing for an empty or missing trail', () => {
    renderWithProviders(<StoreTrailBoard data={ready({ currency: null })} ar={false} />, { locale: 'en' })
    expect(screen.getAllByTestId('store-trail-order')[0].textContent).toContain('—')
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
