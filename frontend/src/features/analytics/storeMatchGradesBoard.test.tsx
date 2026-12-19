import { describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import StoreMatchGradesBoard from './StoreMatchGradesBoard'
import type { StoreMatchPayload } from './storeAnalyticsApi'

/** STORE-MATCH-GRADES-001 — what the board draws from the server's grading, and nothing it cannot support. */
const ready = (over: Partial<StoreMatchPayload> = {}): StoreMatchPayload => ({
  state: 'ready', orders: 100, period: { from: '2026-12-01', to: '2026-12-19' }, duplicates_collapsed: 0,
  grades: {
    confirmed: { orders: 40, revenue: 4000, orders_without_money: 0 },
    probable: { orders: 15, revenue: 1500, orders_without_money: 0 },
    contested: { orders: 5, revenue: 500, orders_without_money: 0 },
    other: { orders: 10, revenue: 900, orders_without_money: 0 },
    unmatched: { orders: 30, revenue: null, orders_without_money: 30 },
  },
  platforms: [
    { platform: 'meta', confirmed: 25, probable: 10, confirmed_revenue: 2500, probable_revenue: 1000 },
    { platform: 'google', confirmed: 15, probable: 5, confirmed_revenue: 1500, probable_revenue: 500 },
  ],
  coverage: 0.55, confirmed_share: 0.4,
  ...over,
})

describe('the order match grades board', () => {
  it('draws every grade with its count and share, and the coverage', () => {
    renderWithProviders(<StoreMatchGradesBoard data={ready()} ar={false} />, { locale: 'en' })

    expect(screen.getByTestId('store-match-grade-confirmed').textContent).toContain('40')
    expect(screen.getByTestId('store-match-grade-confirmed').textContent).toContain('40%')
    expect(screen.getByTestId('store-match-grade-contested').textContent).toContain('5')
    expect(screen.getByTestId('store-match-grade-unmatched').textContent).toContain('30%')
    expect(screen.getByTestId('store-match-coverage').textContent).toContain('55%')
  })

  it('names what each grade means on hover, and marks a contested order as needing a look', () => {
    renderWithProviders(<StoreMatchGradesBoard data={ready()} ar={false} />, { locale: 'en' })

    expect(screen.getByTestId('store-match-grade-confirmed').getAttribute('title')).toBe('Platform proven by a click id or a matched campaign')
    expect(screen.getByTestId('store-match-grade-contested').getAttribute('title')).toContain('given to neither')
    expect(screen.getByTestId('store-match-grade-unmatched').getAttribute('title')).toContain('no source is guessed')
  })

  it('shows each platform’s proven and merely named orders side by side', () => {
    renderWithProviders(<StoreMatchGradesBoard data={ready()} ar={false} />, { locale: 'en' })

    expect(screen.getByTestId('store-match-platform-meta').textContent).toContain('25 + 10')
    expect(screen.getByTestId('store-match-platform-google').textContent).toContain('15 + 5')
  })

  it('draws no platform list when no platform carries evidence, and nothing for an empty window', () => {
    const { container, rerender } = renderWithProviders(<StoreMatchGradesBoard data={ready({ platforms: [] })} ar={false} />, { locale: 'en' })
    expect(container.querySelector('[data-testid="store-match-platforms"]')).toBeNull()
    rerender(<StoreMatchGradesBoard data={{ ...ready(), state: 'empty', orders: 0, coverage: null }} ar={false} />)
    expect(container.querySelector('[data-testid="store-match-grades"]')).toBeNull()
    rerender(<StoreMatchGradesBoard data={undefined} ar={false} />)
    expect(container.querySelector('[data-testid="store-match-grades"]')).toBeNull()
  })

  it('states a missing coverage as a dash, never as zero', () => {
    renderWithProviders(<StoreMatchGradesBoard data={ready({ coverage: null })} ar={false} />, { locale: 'en' })

    expect(screen.getByTestId('store-match-coverage').textContent).toContain('—')
  })
})
