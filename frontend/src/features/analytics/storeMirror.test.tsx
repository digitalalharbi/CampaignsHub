import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import { getData } from '@/lib/api/client'
import { StoreMirror, storeFunnel, storeKpis } from './StoreMirror'

vi.mock('@/lib/api/client', async (orig) => ({ ...(await orig<typeof import('@/lib/api/client')>()), getData: vi.fn() }))

/**
 * STORE-MIRROR-001 (Owner 2026-11-25) — «جزء المتجر يوازي جزء الموقع». The store tab draws the website tab's own components with the
 * store as the source: the same tiles, the same channels / second split / funnel panel, and «المنصة مقابل المتجر».
 */
const range = { from: '2026-11-01', to: '2026-11-25' }
const c = (current: number | null, previous: number | null = null, change_pct: number | null = null) => ({ current, previous, change_pct })
const depth = {
  state: 'ready', period: { ...range, timezone: 'Asia/Riyadh' }, previous_period: range, currency: 'SAR',
  basis: { source: 'store_confirmed', label_ar: 'ما أكّده المتجر', label_en: 'Store-confirmed', demo_orders: 0, live_orders: 40, demo_excluded: false, kind: 'live' },
  sales: { gross: c(12000), net: c(10000, 8000, 0.25), discounts: c(500), shipping: c(800), tax: c(1500), refunded: c(200) },
  orders: { total: 44, live: 40, confirmed: 36, pending: 4, cancelled: 4, refunded: 2, previous_live: 32 },
  averages: { aov: 250, items_per_order: 1.4, cancellation_rate: 0.09, refund_rate: 0.05, discount_share: 0.04 },
  conversion: { value: 0.02, confirmed_orders: 36, visits: 1800, visits_source: 'ga4', label_ar: null, label_en: null },
  products: { best_by_revenue: [{ name: 'Ring', image_url: null, quantity: 5, revenue: 3000, orders: 5 }], best_by_orders: [], weak: [], unsold_active: { count: 0, sample: [] }, categories: [], categories_note: null },
  abandoned: { carts: 10, value: 2000, by_product: null, by_product_reason: { ar: '', en: '' } },
  customers: { new: 30, returning: 8, without_customer: 2, repeat_rate: 0.2, customers_in_ledger: 38, ledger_since: '2026-01-01', lifetime_value: null, lifetime_value_reason: 'too_few_customers', lifetime_value_basis: { ar: '', en: '' } },
  trend: [{ date: '2026-11-01', orders: 20, net: 5000 }, { date: '2026-11-02', orders: 20, net: 5000 }],
  insights: {
    status_mix: [{ key: 'completed', orders: 40, share: 0.9 }, { key: 'cancelled', orders: 4, share: 0.1 }],
    payment_mix: { rows: [{ key: 'mada', orders: 30, net: 7000, share: 0.75 }, { key: 'cod', orders: 10, net: 3000, share: 0.25 }], other: null, unstated: 0, stated: 40 },
    city_mix: { rows: [{ key: 'Riyadh', orders: 25, net: 6000, share: 0.66 }], other: null, unstated: 2, stated: 38 },
    heatmap: { cells: Array.from({ length: 7 }, () => Array(24).fill(1)), max: 1, peak: { day: 0, hour: 0, orders: 1 }, by_day: Array(7).fill(24), by_hour: Array(24).fill(7), timezone: 'Asia/Riyadh' },
    basket: { bands: [], median: 250 }, coupons: { rows: [], orders_with_coupon: 4, share: 0.1 },
    composition: { products: 9500, shipping: 800, tax: 1500, discounts: 500, refunded: 200 },
  },
  coverage: { orders_with_money_withheld: 0, money_withheld_currencies: [], duplicate_orders_collapsed: 0 },
}
const compare = {
  period: { ...range, timezone: 'Asia/Riyadh' }, summed: false, available: { platform_reported: true, store_confirmed: true, ga4_measured: false }, sources: [],
  rows: [
    { platform: 'snapchat', platform_reported: { orders: 90, revenue: null }, store_confirmed: { orders: 18, revenue: 4500 }, ga4_measured: null, differences: { platform_minus_store_orders: 72, material: true }, explanation: { ar: '', en: '' } },
    { platform: 'tiktok', platform_reported: { orders: 30, revenue: null }, store_confirmed: { orders: 10, revenue: 2500 }, ga4_measured: null, differences: { platform_minus_store_orders: 20, material: true }, explanation: { ar: '', en: '' } },
  ],
  store_unattributed: { orders: 12, revenue: 3000 }, store_currency: 'SAR',
}

describe('the store tab mirrors the website tab', () => {
  it('puts the store figures in the website tiles: four primary with their trend, then money and operations', () => {
    const k = storeKpis(depth as never)
    // STORE-SALES-LOGIC-001: sales before discounts lead; MER is absent (never zero) while no ad spend is known.
    expect(k.slice(0, 4).map((x) => x.key)).toEqual(['sales_total', 'gross', 'orders', 'aov'])
    expect(k.find((x) => x.key === 'mer')).toBeUndefined()
    expect(storeKpis(depth as never, 2000).find((x) => x.key === 'mer')?.kind).toBe('ratio')
    expect(k.find((x) => x.key === 'orders')?.change_pct).toBe(0.25)
    expect(k.find((x) => x.key === 'net_sales')?.trend).toHaveLength(2)
  })

  it('builds the store funnel: carts → orders → confirmed → not refunded', () => {
    expect(storeFunnel(depth as never).map((s) => [s.stage, s.count])).toEqual([['carts', 50], ['orders', 40], ['confirmed', 36], ['kept', 38]])
  })

  /** STORE-BOARD-001 (Owner 2026-12-15) — one orders board: whole figures in dollars then riyals, no lines of explanation. */
  it('draws the orders board: whole amounts in dollars then riyals, the ladder with the net last, sources and platforms against the store', async () => {
    const withRates = { ...depth, currency: 'USD', rates: { USD: { rate: 1, rate_date: null }, SAR: { rate: 3.75, rate_date: '2026-11-25' } } }
    // STORE-SOURCE-BOARD-001 — the real-sources board reads the trail and each platform's spend beside the depth.
    const trail = {
      state: 'ready', period: { from: range.from, to: range.to }, orders: 40, currency: 'USD', duplicates_collapsed: 0, coverage: { tracked: 10, total: 40, rate: 0.25 },
      tiers: { confirmed: { orders: 10, revenue: 1000 }, partial: { orders: 8, revenue: 800 }, contested: { orders: 0, revenue: null }, unknown: { orders: 22, revenue: null } },
      platforms: [{ platform: 'snapchat', orders: 18, revenue: 1800, confirmed: 10, partial: 8 }],
      differences: [{ platform: 'snapchat', claimed: 90, store: 18, gap: 72, reasons: [], unexplained: 72 }],
      others: [{ key: 'coupon', kind: 'coupon', label: 'coupon', orders: 4, revenue: 400 }], previous: null, sources_read: { read: 30, total: 40, rate: 0.75 },
    }
    vi.mocked(getData).mockImplementation(async (url: string) => (url.includes('/measurement/compare') ? compare : url.includes('/commerce/trail') ? trail : url.includes('/platforms') ? [{ provider: 'snapchat', spend: 900 }] : url.includes('/commerce/orders') ? { state: 'ready', rows: [], total: 0, currency: 'USD' } : withRates))
    renderWithProviders(<StoreMirror projectId="p1" range={range} ar={false} spend={2000} />, { route: '/agency/analytics', locale: 'en' })

    const total = await screen.findByTestId('store-board-total')
    // 12,000 after discounts + 500 discounts = 12,500 before discounts, whole, never «12.5K», then in riyals.
    expect(total).toHaveTextContent('12,500.00')
    expect(total).toHaveTextContent('46,875.00')
    expect(total).not.toHaveTextContent('K')
    expect(screen.getByTestId('store-board-orders')).toHaveTextContent('40')
    expect(screen.getByTestId('store-board-cpo')).toHaveTextContent('50.00')
    const ladder = screen.getByTestId('store-board-ladder').querySelectorAll('li')
    expect(ladder[ladder.length - 1].getAttribute('data-testid')).toBe('store-board-ladder-net')
    // STORE-SOURCE-BOARD-001 / STORE-BOARD-CLEAR-001 — one board of real sources: the platform's orders the store confirms against what it
    // counts (18 against 90, the rest its indirect influence, never a cost or return per platform) and the coupon orders as a source of their
    // own; the separate sources ring and attribution centre are folded into it.
    // STORE-PLATFORM-DETAILS-001 — each platform's own figures sit in the board's details, closed until the reader opens them.
    fireEvent.click(await screen.findByTestId('store-trail-details-toggle'))
    const snap = await screen.findByTestId('store-trail-platform-snapchat')
    expect(snap).toHaveTextContent('18')
    expect(snap).toHaveTextContent('90')
    expect(screen.getByTestId('store-trail-platform-snapchat-indirect')).toBeInTheDocument()
    expect(screen.queryByTestId('store-trail-platform-snapchat-cpo')).toBeNull()
    expect(screen.getByTestId('store-trail-source-other-coupon')).toHaveTextContent('Coupons')
    expect(screen.queryByTestId('store-board-sources')).toBeNull()
    expect(screen.queryByTestId('store-attribution-center')).toBeNull()
    expect(screen.getByTestId('store-board-strip-intelligence')).toBeInTheDocument()
    // STORE-NO-CLAIMED-ROAS-001 (Owner 2026-12-23) — with spend known, no return on spend is drawn from what the store tied to a platform,
    // nor a customer value or CLV / CAC built on it.
    for (const id of ['store-board-roas', 'store-board-ltv', 'store-board-ltv-cac']) expect(screen.queryByTestId(id)).toBeNull()
    expect(screen.getByTestId('store-board-strip-intelligence')).not.toHaveTextContent('ROAS')
    expect(screen.getByTestId('store-board-status')).toBeInTheDocument()
    expect(screen.getByTestId('store-board-cities')).toHaveTextContent('Riyadh')
    expect(screen.getByTestId('store-board-products')).toHaveTextContent('3,000.00')
    // STORE-RANK-NAMES-PHONE-001 (Owner 2026-12-24, «اسماء المدن ماهي واضحة … بالجوال») — on a narrow card a name has a line of its
    // own and wraps; it is cut only once the card is wide enough for the three columns, and then to two lines, not one.
    for (const name of [...screen.getAllByTestId('store-board-cities-name'), ...screen.getAllByTestId('store-board-products-name')]) {
      expect(name.className).toContain('break-words')
      expect(name.className.split(' ')).not.toContain('truncate')
      expect(name.className).toContain('@md/rank:line-clamp-2')
    }
    expect(screen.getAllByTestId('store-board-cities-row')[0].className).toContain('@md/rank:grid-cols-subgrid')
  })

  it('without a dated rate states the reporting currency alone, never a guessed second figure', async () => {
    vi.mocked(getData).mockImplementation(async (url: string) => (url.includes('/measurement/compare') ? compare : url.includes('/commerce/orders') ? { state: 'ready', rows: [], total: 0, currency: 'SAR' } : depth))
    renderWithProviders(<StoreMirror projectId="p1" range={range} ar={false} spend={2000} />, { route: '/agency/analytics', locale: 'en' })

    const total = await screen.findByTestId('store-board-total')
    expect(total).toHaveTextContent('12,500.00')
    expect(total).not.toHaveTextContent('$')
  })

  it('names each order by what was bought, then its number, with source, state, payment and city', async () => {
    const order = { id: 'o1', reference: '306441663', placed_at: '2026-11-20T10:00:00Z', status: 'completed', confirmed: true, cancelled: false, refunded: false, original_total: 174, original_currency: 'SAR', net: 46.4, money_withheld: false, method: 'click_id', method_label: { ar: '', en: '' }, source: 'snapchat', medium: null, campaign: 'winter', content: null, term: null, coupon: 'SAVE10', click_id_platform: 'snapchat', landing_path: null, is_demo: false, title: 'Power Steam +1', items: [{ name: 'Power Steam', quantity: 1 }, { name: 'Brush', quantity: 2 }], city: 'Riyadh', payment: 'mada' }
    const withRates = { ...depth, currency: 'USD', rates: { USD: { rate: 1, rate_date: null }, SAR: { rate: 3.75, rate_date: null } } }
    vi.mocked(getData).mockImplementation(async (url: string) => (url.includes('/measurement/compare') ? compare : url.includes('/commerce/orders') ? { state: 'ready', rows: [order], total: 1, currency: 'USD', rates: withRates.rates } : withRates))
    renderWithProviders(<StoreMirror projectId="p1" range={range} ar={false} spend={2000} />, { route: '/agency/analytics', locale: 'en' })

    const row = await screen.findByTestId('store-order-306441663')
    expect(row).toHaveTextContent('Power Steam +1')
    expect(row).toHaveTextContent('#306441663')
    expect(row).toHaveTextContent('Snapchat')
    expect(row).toHaveTextContent('mada')
    expect(row).toHaveTextContent('Riyadh')
    expect(row).toHaveTextContent('46.40')
    expect(row).toHaveTextContent('174.00')
  })
})
