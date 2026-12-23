import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { CouponsBoard, WhenBuyPanels } from './StoreHighlights'
import { StoreIcon, onlyStore } from '@/components/brand/StoreMark'
import type { StoreInsightsPayload } from './storeAnalyticsApi'

const pair = (n: number | null | undefined) => ({ main: n == null ? '—' : `${n.toFixed(2)} SAR`, second: null })

const heatmap: StoreInsightsPayload['heatmap'] = {
  cells: Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0)),
  max: 9,
  peak: { day: 4, hour: 21, orders: 9 },
  by_day: [10, 12, 8, 9, 30, 14, 11],
  by_hour: Array.from({ length: 24 }, (_, h) => (h === 21 ? 20 : 2)),
  timezone: 'Asia/Riyadh',
}

const coupons: StoreInsightsPayload['coupons'] = {
  rows: [{ code: 'RAMADAN', orders: 40, discount: 400, net: 4000 }, { code: 'D-BOUSLA', orders: 10, discount: 100, net: 900 }],
  orders_with_coupon: 50, share: 0.25, aov_with: 98, aov_without: 120, net_with: 4900, discount_with: 500, codes: 2,
}

describe('STORE-WHEN-BUY-001 — the busiest days, the week and the hours', () => {
  it('ranks the busiest dates, crowns the best weekday and names the best hour', () => {
    render(<WhenBuyPanels h={heatmap} ar={false} pair={pair} trend={[
      { date: '2026-12-10', orders: 5, net: 500 },
      { date: '2026-12-11', orders: 42, net: 4200 },
      { date: '2026-12-12', orders: 17, net: null },
      { date: '2026-12-13', orders: 0, net: 0 },
    ]} />)
    expect(screen.getByTestId('store-when-top-0').textContent).toContain('11 December')
    expect(screen.getByTestId('store-when-top-0').textContent).toContain('42')
    expect(screen.getByTestId('store-when-top-0').textContent).toContain('4200.00 SAR')
    // A day with no money stated shows no amount, never a zero; a day with no order is not on the podium.
    expect(screen.getByTestId('store-when-top-1').textContent).not.toContain('SAR')
    expect(screen.queryByTestId('store-when-top-3')).toBeNull()
    expect(screen.getByTestId('store-when-day-4').querySelector('svg')).not.toBeNull()
    expect(screen.getByTestId('store-when-best-hour').textContent).toBe('9pm')
  })
})

describe('STORE-COUPONS-BOARD-001 — coupon sales as one board', () => {
  it('draws the share, the sales, the discount, the basket with against without, and the codes', () => {
    render(<CouponsBoard c={coupons} live={200} ar={false} pair={pair} />)
    expect(screen.getByTestId('store-coupons-share').textContent).toBe('25.0%')
    expect(screen.getByTestId('store-coupons-orders').textContent).toContain('50 of 200 orders used a coupon')
    expect(screen.getByTestId('store-coupons-sales').textContent).toContain('4900.00 SAR')
    expect(screen.getByTestId('store-coupons-discount').textContent).toContain('500.00 SAR')
    expect(screen.getByTestId('store-coupons-codes').textContent).toContain('2 codes used')
    expect(screen.getByTestId('store-coupons-lift').textContent).toContain('18%')
    expect(screen.getByTestId('store-coupons-row-0').textContent).toContain('RAMADAN')
  })

  it('in a report: no code, and money withheld leaves the money parts out rather than drawing a dash', () => {
    render(<CouponsBoard c={{ ...coupons, rows: [], net_with: null, discount_with: null, aov_with: null, aov_without: null }} live={200} ar={false} pair={pair} />)
    expect(screen.queryByTestId('store-coupons-rows')).toBeNull()
    expect(screen.queryByTestId('store-coupons-sales')).toBeNull()
    expect(screen.queryByTestId('store-coupons-basket')).toBeNull()
    expect(screen.getByTestId('store-coupons-share').textContent).toBe('25.0%')
  })

  it('a coupon order that states no discount leaves the discount tile out, never a dash beside the sales', () => {
    render(<CouponsBoard c={{ ...coupons, discount_with: null }} live={200} ar={false} pair={pair} />)
    expect(screen.getByTestId('store-coupons-sales').textContent).toContain('4900.00 SAR')
    expect(screen.queryByTestId('store-coupons-discount')).toBeNull()
  })

  it('draws nothing when no order used a coupon', () => {
    const { container } = render(<CouponsBoard c={{ ...coupons, orders_with_coupon: 0 }} live={200} ar={false} pair={pair} />)
    expect(container.innerHTML).toBe('')
  })
})

describe('STORE-MARK-FOLLOWS-STORE-001 — the store wears its own platform’s mark', () => {
  it('a Salla store is Salla’s, a Zid store is Zid’s, and two or none get the plain store glyph', () => {
    expect(onlyStore(['salla'])).toBe('salla')
    expect(onlyStore(['Zid', 'zid'])).toBe('zid')
    expect(onlyStore(['salla', 'zid'])).toBeNull()
    expect(onlyStore([])).toBeNull()

    const { container, rerender } = render(<StoreIcon stores={['salla']} />)
    expect(container.querySelector('[data-store-mark]')?.getAttribute('data-store-mark')).toBe('salla')
    rerender(<StoreIcon stores={['zid']} />)
    expect(container.querySelector('[data-store-mark]')?.getAttribute('data-store-mark')).toBe('zid')
    rerender(<StoreIcon stores={['salla', 'zid']} />)
    expect(container.querySelector('[data-store-mark]')).toBeNull()
  })
})
