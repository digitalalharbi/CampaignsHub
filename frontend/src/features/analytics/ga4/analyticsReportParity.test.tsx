import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import { getData } from '@/lib/api/client'
import { basisFor, Ga4Workbench } from './Ga4Workbench'
import type { MatchPayload } from './matchTypes'
import type { StorePayload } from './storeTypes'

vi.mock('@/lib/api/client', async (orig) => ({ ...(await orig<typeof import('@/lib/api/client')>()), getData: vi.fn() }))

/**
 * ANALYTICS-REPORT-PARITY-001 (Owner 2026-11-25) — «أجزاء تعدّلت في التقارير لكن لم تتعدل في التحليلات». The Analytics website tab
 * draws the report's «المنصة مقابل الموقع» with the same basis the report uses: the website's orders and sales, and the spend the
 * platforms reported (Karam Alnakhil 10–16 Nov: 3,426.95 USD over 1,663 orders = 2.06 USD per order, as on the shared report).
 */
const match = {
  state: 'ready', basis: 'ga4', order_level: false,
  platforms: [
    { platform: 'google', claimed: { conversions: 194, revenue_usd: null, spend_usd: 402.59 }, ga4: { sessions: 4839, purchases: 95, revenue: null, revenue_usd: null, aov_usd: null, conversion_rate: null }, matched_share: null },
    { platform: 'snapchat', claimed: { conversions: 391, revenue_usd: null, spend_usd: 1160 }, ga4: { sessions: 4314, purchases: 14, revenue: null, revenue_usd: null, aov_usd: null, conversion_rate: null }, matched_share: null },
  ],
} as unknown as MatchPayload
const store = {
  state: 'ready', period: { from: '2026-11-10', to: '2026-11-16' },
  kpis: [
    { key: 'transactions', kind: 'count', current: 1663, previous: 1840, change_pct: -0.1, currency: null },
    { key: 'revenue', kind: 'money', current: 385000, previous: 400000, change_pct: -0.04, currency: 'SAR', current_usd: 102600, previous_usd: 106000 },
  ],
} as unknown as StorePayload

describe('analytics reads the website like the report', () => {
  it('judges against the website orders, its sales in dollars, and the platforms’ reported spend', () => {
    expect(basisFor(match, store)).toEqual({ orders: 1663, ordersSource: 'site', spendUsd: 1562.59, revenueUsd: 102600 })
  })

  it('never guesses spend or orders it was not sent', () => {
    const noSpend = { ...match, platforms: match.platforms!.map((p) => ({ ...p, claimed: { conversions: p.claimed?.conversions ?? null, revenue_usd: null } })) } as MatchPayload
    expect(basisFor(noSpend, undefined)).toEqual({ orders: null, ordersSource: 'site', spendUsd: null, revenueUsd: null })
  })

  it('draws the website on one page: the sources board, then the analyst tables under «تحليل أعمق»', async () => {
    const withSources = {
      ...match,
      property: { currency: 'SAR' },
      sources: {
        total: { sessions: 12000, purchases: 300, revenue: 90000, revenue_usd: 24000 },
        groups: [
          { key: 'ads', sessions: 9153, purchases: 109, revenue: 30000, revenue_usd: 8000, rows: [{ key: 'google', kind: 'platform', label: null, sessions: 4839, purchases: 95, revenue: 25000, revenue_usd: null }, { key: 'snapchat', kind: 'platform', label: null, sessions: 4314, purchases: 14, revenue: 5000, revenue_usd: null }] },
          { key: 'others', sessions: 1500, purchases: 91, revenue: 30000, revenue_usd: 8000, rows: [{ key: 'snapchat', kind: 'social', label: 'snapchat', sessions: 900, purchases: 60, revenue: 20000, revenue_usd: null }] },
          { key: 'unknown', sessions: 1347, purchases: 100, revenue: 30000, revenue_usd: 8000, rows: [] },
        ],
      },
    } as unknown as MatchPayload
    vi.mocked(getData).mockImplementation(async (url: string) => {
      if (url.includes('/measurement/attribution')) return withSources
      if (url.includes('/measurement/store')) return store
      if (url.includes('/measurement/gap')) return { state: 'empty' }
      return { state: 'empty', groups: {}, rows: [] }
    })
    const range = { from: '2026-11-10', to: '2026-11-16' }
    renderWithProviders(<Ga4Workbench projectId="p1" range={range} ar={false} />, { route: '/agency/analytics', locale: 'en' })

    expect(await screen.findByTestId('site-sources')).toBeInTheDocument()
    expect(screen.getByTestId('site-sources-versus')).toBeInTheDocument()
    expect(screen.queryByTestId('site-views')).toBeNull()
    expect(screen.queryByTestId('ga4-match')).toBeNull()
    fireEvent.click(screen.getByTestId('site-deeper-toggle'))
    expect(await screen.findByTestId('ga4-match')).toBeInTheDocument()
    expect(screen.getByTestId('analytics-technical-details')).toContainElement(screen.getByTestId('ga4-match'))
  })
})
