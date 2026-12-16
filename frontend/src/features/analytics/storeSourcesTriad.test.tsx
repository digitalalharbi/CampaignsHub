import { describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import { PlatformVsSite, SourcesSideBySide, reasonsOf } from './StoreSourcesTriad'
import type { ThreeSourcesPayload } from './storeAnalyticsApi'

/** STORE-SOURCES-TRIAD-001 (Owner 2026-12-16) — the three counts side by side, and why the platform and the website part. */
const base = (site: boolean): ThreeSourcesPayload => ({
  period: { from: '2026-12-01', to: '2026-12-16', timezone: 'Asia/Riyadh' }, summed: false,
  available: { platform_reported: true, store_confirmed: true, ga4_measured: site }, sources: [],
  rows: [
    { platform: 'snapchat', platform_reported: { orders: 75, revenue: null }, store_confirmed: { orders: 1, revenue: 10 }, ga4_measured: site ? { orders: 20, revenue: null, sessions: 900 } : null, differences: { platform_minus_store_orders: 74, material: true }, explanation: { ar: '', en: '' } },
    { platform: 'tiktok', platform_reported: { orders: 73, revenue: null }, store_confirmed: { orders: 0, revenue: 0 }, ga4_measured: site ? { orders: 5, revenue: null, sessions: 300 } : null, differences: { platform_minus_store_orders: 73, material: true }, explanation: { ar: '', en: '' } },
  ],
  store_unattributed: { orders: 24, revenue: 800 }, store_currency: 'USD',
})

describe('the platforms, the website and the store side by side', () => {
  it('draws the relay and a trio per platform; the website reads «غير مربوط» when it is not linked', () => {
    renderWithProviders(<SourcesSideBySide compare={base(false)} ar storeOrders={25} />)
    expect(screen.getByTestId('store-station-platforms')).toHaveTextContent('148')
    expect(screen.getByTestId('store-station-site')).toHaveTextContent('غير مربوط')
    expect(screen.getByTestId('store-station-store')).toHaveTextContent('25')
    expect(screen.getByTestId('store-trio-snapchat')).toBeInTheDocument()
    expect(screen.getByTestId('store-trio-tiktok')).toBeInTheDocument()
  })

  it('names only the reasons the period makes true', () => {
    const off = reasonsOf(base(false), 25, 0).map((r) => r.key)
    expect(off).toEqual(['window', 'view', 'devices', 'overlap', 'no-source', 'no-site'])
    const on = reasonsOf(base(true), 30, 2).map((r) => r.key)
    expect(on).toContain('blocked')
    expect(on).toContain('cancelled')
    expect(on).not.toContain('no-site')
  })

  it('holds each platform against the website, its reasons as chips with their sentence for readers', () => {
    renderWithProviders(<PlatformVsSite compare={base(true)} ar storeOrders={30} cancelled={0} />)
    expect(screen.getByTestId('store-pvs-snapchat')).toHaveTextContent('75 : 20')
    expect(screen.getByTestId('store-pvs-snapchat')).toHaveTextContent('×3.8')
    expect(screen.getByTestId('store-reason-window')).toHaveAttribute('title')
  })
})
