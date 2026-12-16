import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, within } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import { LiveSharedReport } from '../LiveSharedReport'

vi.mock('../api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api')>()),
  fetchLiveShared: vi.fn(),
  fetchLiveContent: vi.fn(),
}))

import { fetchLiveShared } from '../api'

/**
 * STORE-REPORT-TAB-001 (Owner 2026-12-14) — «ابنِ تصنيف المتجر في تقرير رابط … لا تدمج بين الموقع والمتجر».
 * The store is its own tab, with its own board, and nothing of the website is drawn in it (or of the store in the website's).
 */
const money = (current: number | null) => ({ current, previous: null, change_pct: null })
const store = {
  label_ar: 'ما أكّده المتجر', label_en: 'Store-confirmed', currency: 'SAR', demo_excluded: false,
  orders: { live: 40, confirmed: 36, cancelled: 3, refunded: 1 },
  sales: { gross: money(9000), net: money(8000), discounts: money(500), shipping: money(300), tax: money(1200), refunded: money(100) },
  averages: { aov: 200, items_per_order: 1.6 },
  customers: { new: 25, returning: 10, repeat_rate: 0.28 },
  top_products: [{ name: 'Tee', quantity: 12, orders: 9, revenue: 1800 }],
  trend: [{ date: '2026-10-29', orders: 20, net: 4000 }, { date: '2026-10-30', orders: 20, net: 4000 }],
  money_withheld_orders: 0,
  evidence: null,
  detail: {
    orders: { total: 43, pending: 4 },
    averages: { cancellation_rate: 0.07, refund_rate: 0.025, discount_share: 0.05 },
    conversion: { value: 0.012, visits_source: 'ga4' },
    abandoned: { carts: 15, value: 3000 },
    customers: { lifetime_value: 410 },
    categories: [{ category: 'Shirts', quantity: 30, products: 4, revenue: 6000 }],
    most_ordered: [{ name: 'Tee', orders: 9, quantity: 12 }],
    unsold_count: 2,
    insights: {
      status_mix: [{ key: 'completed', orders: 30, share: 0.7 }, { key: 'cancelled', orders: 3, share: 0.07 }],
      payment_mix: { rows: [{ key: 'mada', orders: 25, share: 0.6 }, { key: 'cod', orders: 15, share: 0.4 }], other: null, unstated: 0 },
      city_mix: { rows: [{ key: 'Riyadh', orders: 20, share: 0.5 }], other: null, unstated: 2 },
      heatmap: { cells: Array.from({ length: 7 }, () => Array.from({ length: 24 }, (_, h) => (h === 20 ? 3 : 0))), max: 3, peak: { day: 4, hour: 20, orders: 3 }, by_day: [1, 1, 1, 1, 3, 1, 1], by_hour: Array.from({ length: 24 }, (_, h) => (h === 20 ? 21 : 0)), timezone: 'Asia/Riyadh' },
      basket: { bands: [{ from: 0, to: 100, orders: 10 }, { from: 100, to: null, orders: 30 }], median: 190 },
      coupons: { orders_with_coupon: 8, share: 0.2, aov_with: 150, aov_without: 215 },
      composition: { products: 8500, shipping: 300, tax: 1200, discounts: 500, refunded: 100 },
    },
  },
}

function payload(over: Record<string, unknown> = {}) {
  return {
    period: { from: '2026-10-01', to: '2026-10-30', days: 30 },
    currency: 'SAR',
    totals: { spend: 1000, conversions: 50, impressions: 100000, clicks: 3000, revenue: 3000 },
    deltas: {},
    timeseries: [{ date: '2026-10-29', spend: 500, clicks: 1500, conversions: 25, impressions: 50000 }, { date: '2026-10-30', spend: 500, clicks: 1500, conversions: 25, impressions: 50000 }],
    platform_series: {},
    platforms: [{ provider: 'meta', spend: 1000, impressions: 100000, clicks: 3000, conversions: 50, ctr: 0.03 }],
    campaigns: [], funnel: [], ads: [], ads_weakest: [], ads_groups: [], ads_roster: [],
    results: { configured: false, total: null, cost: null, by_path: {}, events: {}, by_platform: {} },
    sections: { attribution: false }, store_funnel: null,
    freshness: [{ kind: 'ad_platform', provider: 'meta', name: null, state: 'synced' }],
    available: { providers: ['meta'], campaigns: [], earliest: '2026-01-01', latest: '2026-10-30' },
    metrics: [], applied: { from: '2026-10-01', to: '2026-10-30', providers: [], campaigns: [] },
    report_views: ['summary', 'dashboard', 'platforms', 'content', 'website', 'store', 'tables'],
    report_sections: ['kpis', 'trends', 'platform_comparison', 'store_analytics'],
    store_analytics: { title_ar: 'تحليلات المتجر والزيارات', title_en: 'Store & traffic analytics', not_summed: true, note_ar: '', note_en: '', store, site: { label_ar: 'ما قاسه الموقع', label_en: 'Site-measured', currency: 'SAR', totals: { sessions: 900, users: 800, transactions: 12, revenue: 2400 }, engagement_rate: 0.5, channels: [] } },
    ...over,
  }
}

const serve = (over: Record<string, unknown> = {}) => vi.mocked(fetchLiveShared).mockImplementation(async () => ({ status: 200, envelope: { data: payload(over) } }) as never)

describe('the «المتجر» tab', () => {
  beforeEach(() => serve())
  afterEach(() => vi.clearAllMocks())

  it('is its own tab after the website, drawn with the analytics board and none of the website', async () => {
    renderWithProviders(<LiveSharedReport token="tok" currency="SAR" form="detailed" />, { locale: 'en' })
    await screen.findByTestId('live-mode-summary')

    const tabs = within(screen.getByTestId('live-modes')).getAllByRole('tab').map((t) => t.getAttribute('data-testid'))
    expect(tabs).toContain('live-mode-tab-store')
    expect(tabs.indexOf('live-mode-tab-website')).toBe(-1)

    fireEvent.click(screen.getByTestId('live-mode-tab-store'))
    const view = await screen.findByTestId('live-mode-store')
    expect(await within(view).findByTestId('store-report-tab')).toBeInTheDocument()
    // STORE-BOARD-001 — the same orders board as analytics.
    expect(await within(view).findByTestId('store-orders-board')).toBeInTheDocument()
    expect(within(view).getByTestId('store-board-total')).toBeInTheDocument()
    expect(within(view).getByTestId('store-board-ladder')).toBeInTheDocument()
    // The website half of the old block is never drawn here, and the website tab no longer carries the store.
    expect(within(view).queryByTestId('store-analytics-site')).toBeNull()
    expect(screen.queryByTestId('store-analytics-section')).toBeNull()
  })

  it('is not offered where the link carries no store', async () => {
    serve({ store_analytics: null, report_sections: ['kpis', 'trends', 'platform_comparison'] })
    renderWithProviders(<LiveSharedReport token="tok" currency="SAR" form="detailed" />, { locale: 'en' })
    await screen.findByTestId('live-mode-summary')

    expect(screen.queryByTestId('live-mode-tab-store')).toBeNull()
  })
})
