import { describe, expect, it } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import StoreAttributionCenter, { boardCurrency, gapShare } from './StoreAttributionCenter'
import type { ThreeSourcesPayload } from './storeAnalyticsApi'

/** STORE-ATTRIBUTION-CENTER-001 — the owner's own example: platforms 180, website 145, store 156 → +15.4% and −7.1%. */
const cell = (orders: number | null, revenue: number | null, currency: string | null = 'SAR') => ({ orders, revenue, currency })
const payload = (over: Partial<ThreeSourcesPayload> = {}): ThreeSourcesPayload => ({
  period: { from: '2026-12-01', to: '2026-12-19', timezone: 'Asia/Riyadh' },
  summed: false,
  available: { platform_reported: true, store_confirmed: true, ga4_measured: true },
  sources: [],
  rows: [
    { platform: 'snapchat', platform_reported: cell(100, 5000), ga4_measured: cell(80, 4000), store_confirmed: cell(70, 3500), differences: { platform_minus_store_orders: 30, material: true }, explanation: { ar: '', en: '' } },
    { platform: 'tiktok', platform_reported: cell(80, 4000), ga4_measured: cell(65, 3000), store_confirmed: cell(50, 2500), differences: { platform_minus_store_orders: 30, material: true }, explanation: { ar: '', en: '' } },
  ],
  store_unattributed: { orders: 36, revenue: 1800 },
  store_currency: 'SAR',
  ...over,
})

describe('the gap arithmetic', () => {
  it('reads a source above or below the store as a share of the store figure (the owner’s example)', () => {
    expect(gapShare(180, 156)!).toBeCloseTo(0.1538, 3)
    expect(gapShare(145, 156)!).toBeCloseTo(-0.0705, 3)
  })

  it('has no gap without a store figure to stand on, and none from an unstated source', () => {
    expect(gapShare(180, 0)).toBeNull()
    expect(gapShare(180, null)).toBeNull()
    expect(gapShare(null, 156)).toBeNull()
  })

  it('compares revenue only in one stated currency', () => {
    expect(boardCurrency(payload())).toBe('SAR')
    expect(boardCurrency(payload({ rows: [{ ...payload().rows[0], platform_reported: cell(100, 5000, 'USD') }] }))).toBeNull()
    expect(boardCurrency(payload({ rows: [{ ...payload().rows[0], platform_reported: cell(100, 5000, null) }] }))).toBeNull()
  })
})

describe('the attribution match center', () => {
  it('draws the three sources, the two gaps against the store, each platform with its three bars and the coverage', () => {
    renderWithProviders(<StoreAttributionCenter compare={payload()} ar={false} storeOrders={156} />, { locale: 'en' })

    expect(screen.getByTestId('store-center-card-platform').textContent).toContain('180')
    expect(screen.getByTestId('store-center-card-site').textContent).toContain('145')
    expect(screen.getByTestId('store-center-card-store').textContent).toContain('156')
    expect(screen.getByTestId('store-center-gap-platform').textContent).toContain('+15.4%')
    expect(screen.getByTestId('store-center-gap-site').textContent).toContain('−7.1%')
    expect(screen.getByTestId('store-center-row-snapchat').querySelectorAll('span.h-2\\.5')).toHaveLength(3)
    expect(screen.getByTestId('store-center-row-gap-snapchat').textContent).toContain('+42.9%')
    // 120 of the store's 156 orders carry a source (70 + 50), 36 carry none
    expect(screen.getByTestId('store-center-coverage').textContent).toContain('77%')
  })

  it('names each colour with a key that is also a filter, and never hides the last source', () => {
    renderWithProviders(<StoreAttributionCenter compare={payload()} ar={false} storeOrders={156} />, { locale: 'en' })
    const row = () => screen.getByTestId('store-center-row-snapchat')

    expect(screen.getByTestId('store-center-legend-site').getAttribute('title')).toBe('What the website analytics measured')
    fireEvent.click(screen.getByTestId('store-center-legend-site'))
    expect(screen.getByTestId('store-center-legend-site')).toHaveAttribute('aria-pressed', 'false')
    expect(row().querySelectorAll('span.h-2\\.5')).toHaveLength(2)

    fireEvent.click(screen.getByTestId('store-center-legend-store'))
    fireEvent.click(screen.getByTestId('store-center-legend-platform'))
    expect(screen.getByTestId('store-center-legend-platform')).toHaveAttribute('aria-pressed', 'true')
  })

  it('moves the whole board to revenue in the one shared currency, and refuses it when the currencies differ', () => {
    const { unmount } = renderWithProviders(<StoreAttributionCenter compare={payload()} ar={false} storeOrders={156} />, { locale: 'en' })
    fireEvent.click(screen.getByTestId('store-center-measure-revenue'))
    expect(screen.getByTestId('store-center-card-platform').textContent).toMatch(/9,000/)
    unmount()

    renderWithProviders(<StoreAttributionCenter compare={payload({ rows: [{ ...payload().rows[0], platform_reported: cell(100, 5000, 'USD') }, payload().rows[1]] })} ar={false} storeOrders={156} />, { locale: 'en' })
    expect(screen.getByTestId('store-center-measure-revenue')).toBeDisabled()
  })

  it('shows a source that did not report as a dash, and no gap for it', () => {
    renderWithProviders(<StoreAttributionCenter compare={payload({ available: { platform_reported: true, store_confirmed: true, ga4_measured: false } })} ar={false} storeOrders={156} />, { locale: 'en' })

    expect(screen.getByTestId('store-center-card-site').textContent).toContain('—')
    expect(screen.getByTestId('store-center-card-site').textContent).toContain('Not connected')
    expect(screen.getByTestId('store-center-gap-site').textContent).toContain('—')
  })

  it('draws nothing when there is no comparison to draw', () => {
    const { container } = renderWithProviders(<StoreAttributionCenter compare={undefined} ar={false} storeOrders={0} />, { locale: 'en' })
    expect(container.querySelector('[data-testid="store-attribution-center"]')).toBeNull()
  })
})
