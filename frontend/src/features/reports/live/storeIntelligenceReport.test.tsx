import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, within } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import { LiveSharedReport } from '../LiveSharedReport'
import { storeOrdersOf } from '@/features/analytics/StoreIntelligenceBoards'
import { withStoreAnalyticsSlide } from '../storeSlide'

vi.mock('../api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api')>()),
  fetchLiveShared: vi.fn(),
  fetchLiveContent: vi.fn(),
}))

import { fetchLiveShared } from '../api'

/**
 * STORE-REPORT-SECTIONS-001 (Owner 2026-12-19) — the store's attribution match, customers and order match grades in a live link and a
 * saved report: each its own section, drawn by the SAME boards analytics draws, and absent unless the server named it and sent it.
 */
const cell = (orders: number | null, revenue: number | null = null) => ({ orders, revenue, currency: revenue === null ? null : 'SAR' })
const attribution = {
  period: { from: '2026-10-01', to: '2026-10-30', timezone: 'Asia/Riyadh' }, summed: false as const,
  available: { platform_reported: true, store_confirmed: true, ga4_measured: true }, sources: [],
  rows: [{ platform: 'snapchat', platform_reported: cell(100), ga4_measured: cell(80), store_confirmed: cell(70), differences: { platform_minus_store_orders: 30, material: true }, explanation: { ar: '', en: '' } }],
  store_unattributed: { orders: 30, revenue: 0 }, store_currency: null,
}
const match = {
  state: 'ready' as const, orders: 100, period: { from: '2026-10-01', to: '2026-10-30' }, duplicates_collapsed: 0,
  grades: {
    confirmed: { orders: 40, revenue: null, orders_without_money: 0 }, probable: { orders: 15, revenue: null, orders_without_money: 0 }, contested: { orders: 5, revenue: null, orders_without_money: 0 },
    other: { orders: 10, revenue: null, orders_without_money: 0 }, unmatched: { orders: 30, revenue: null, orders_without_money: 0 },
  },
  platforms: [{ platform: 'meta', confirmed: 25, probable: 10, confirmed_revenue: null, probable_revenue: null }], coverage: 0.55, confirmed_share: 0.4,
}
const customers = {
  state: 'ready' as const, as_of: '2026-10-30', customers: 40, orders_without_money: 0,
  clv: { average_revenue: null, median_revenue: null, customers_with_value: 40, repeat_customers: 9, repeat_rate: 0.225, reason: null, predictive: null },
  repurchase: { customers: 9, median_days: 26, average_days: 28, reason: null },
  retention: { cohorts: [{ month: '2026-10', size: 30, retained: [1, 0.3] }], months: 12, last_month_partial: false },
  rfm: { state: 'ready' as const, reason: null, segments: [{ key: 'champions' as const, customers: 9, share: 0.225, net_revenue: null, average_revenue: null, average_recency_days: 25 }] },
}

function payload(over: Record<string, unknown> = {}) {
  return {
    period: { from: '2026-10-01', to: '2026-10-30', days: 30 }, currency: 'SAR',
    totals: { spend: 1000, conversions: 50, impressions: 100000, clicks: 3000, revenue: 3000 }, deltas: {},
    timeseries: [{ date: '2026-10-29', spend: 500, clicks: 1500, conversions: 25, impressions: 50000 }],
    platform_series: {}, platforms: [{ provider: 'meta', spend: 1000, impressions: 100000, clicks: 3000, conversions: 50, ctr: 0.03 }],
    campaigns: [], funnel: [], ads: [], ads_weakest: [], ads_groups: [], ads_roster: [],
    results: { configured: false, total: null, cost: null, by_path: {}, events: {}, by_platform: {} },
    sections: { attribution: false }, store_funnel: null,
    freshness: [{ kind: 'ad_platform', provider: 'meta', name: null, state: 'synced' }],
    available: { providers: ['meta'], campaigns: [], earliest: '2026-01-01', latest: '2026-10-30' },
    metrics: [], applied: { from: '2026-10-01', to: '2026-10-30', providers: [], campaigns: [] },
    report_views: ['summary', 'dashboard', 'platforms', 'content', 'store', 'tables'],
    report_sections: ['kpis', 'trends', 'platform_comparison'],
    ...over,
  }
}

const serve = (over: Record<string, unknown> = {}) => vi.mocked(fetchLiveShared).mockImplementation(async () => ({ status: 200, envelope: { data: payload(over) } }) as never)

describe('the store parts of a live link', () => {
  beforeEach(() => serve())
  afterEach(() => vi.clearAllMocks())

  it('draws each part the server named and sent, in the store tab, and nothing it did not', async () => {
    serve({ report_sections: ['kpis', 'trends', 'store_attribution', 'store_match', 'store_customers'], store_attribution: attribution, store_match: match, store_customers: customers })
    renderWithProviders(<LiveSharedReport token="tok" currency="SAR" form="detailed" />, { locale: 'en' })
    await screen.findByTestId('live-mode-summary')

    fireEvent.click(screen.getByTestId('live-mode-tab-store'))
    const view = await screen.findByTestId('live-mode-store')
    expect(await within(view).findByTestId('store-attribution-center')).toBeInTheDocument()
    expect(await within(view).findByTestId('store-match-grades')).toBeInTheDocument()
    expect(await within(view).findByTestId('store-customer-board')).toBeInTheDocument()
    // no revenue was sent: a switch to revenue is refused, and no amount is drawn
    expect(within(view).getByTestId('store-center-measure-revenue')).toBeDisabled()
    expect(within(view).getByTestId('store-customers-clv').textContent).toContain('—')
  })

  it('draws only the parts the server sent: a part whose section is hidden is absent from the payload', async () => {
    serve({ report_sections: ['kpis', 'trends', 'store_match'], store_match: match })
    renderWithProviders(<LiveSharedReport token="tok" currency="SAR" form="detailed" />, { locale: 'en' })
    await screen.findByTestId('live-mode-summary')

    fireEvent.click(screen.getByTestId('live-mode-tab-store'))
    const view = await screen.findByTestId('live-mode-store')
    expect(await within(view).findByTestId('store-match-grades')).toBeInTheDocument()
    expect(within(view).queryByTestId('store-attribution-center')).toBeNull()
    expect(within(view).queryByTestId('store-customer-board')).toBeNull()
  })

  it('offers the store tab for a link whose only store part is one of these', async () => {
    serve({ report_sections: ['kpis', 'trends', 'store_match'], store_match: match })
    renderWithProviders(<LiveSharedReport token="tok" currency="SAR" form="detailed" />, { locale: 'en' })
    await screen.findByTestId('live-mode-summary')

    expect(screen.getByTestId('live-mode-tab-store')).toBeInTheDocument()
  })

  it('offers no store tab when the server sent none of the store parts', async () => {
    serve({ report_sections: ['kpis', 'trends'] })
    renderWithProviders(<LiveSharedReport token="tok" currency="SAR" form="detailed" />, { locale: 'en' })
    await screen.findByTestId('live-mode-summary')

    expect(screen.queryByTestId('live-mode-tab-store')).toBeNull()
  })
})

describe('the saved report’s store page', () => {
  const slide = (type: string) => ({ id: type, type, order: 1, visible: true })

  it('is one page for the store and its three new parts, present when any of them was named and sent', () => {
    const only = (key: string, value: unknown) => withStoreAnalyticsSlide<ReturnType<typeof slide>>([], { report_sections: [key] as never, [key]: value } as never)

    expect(only('store_match', match).map((s) => s.type)).toEqual(['__store_analytics'])
    expect(only('store_customers', customers)).toHaveLength(1)
    expect(only('store_attribution', attribution)).toHaveLength(1)
  })

  it('never gains a page for a snapshot that predates the sections, or that holds no figures for one', () => {
    expect(withStoreAnalyticsSlide<ReturnType<typeof slide>>([], { report_sections: ['kpis'] as never })).toEqual([])
    expect(withStoreAnalyticsSlide<ReturnType<typeof slide>>([], { report_sections: ['store_match'] as never, store_match: null })).toEqual([])
  })
})

describe('the parts on their own', () => {
  it('count the store’s orders as what carries evidence of a platform plus what carries none', () => {
    expect(storeOrdersOf(attribution)).toBe(100)
  })
})
