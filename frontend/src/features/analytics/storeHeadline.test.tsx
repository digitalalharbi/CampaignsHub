import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { StoreHeadline, type StoreHeadlineData } from './StoreHeadline'

const store: StoreHeadlineData = {
  currency: 'USD',
  orders: { live: 180, confirmed: 150, cancelled: 15, refunded: 5 },
  sales: { gross: { current: 1000, previous: 800 } },
  averages: { aov: 50 },
  customers: { new: 60, returning: 40, repeat_rate: 0.4 },
  trend: [{ date: '2026-12-01', orders: 3, net: 100 }, { date: '2026-12-02', orders: 9, net: 300 }, { date: '2026-12-03', orders: 5, net: 150 }],
}

describe('StoreHeadline', () => {
  it('reads the store ledger: orders with a daily line, sales before discounts, the average order, customers and cancellations', () => {
    const open = vi.fn()
    render(<StoreHeadline store={store} ar={false} onOpen={open} />)
    expect(screen.getByTestId('store-headline-orders')).toHaveTextContent('180')
    expect(screen.getByTestId('store-headline-spark')).toBeInTheDocument()
    expect(screen.getByTestId('store-headline-gross')).toHaveTextContent('Sales before discounts')
    expect(screen.getByTestId('store-headline-aov')).toHaveTextContent('50')
    expect(screen.getByTestId('store-headline-customers')).toHaveTextContent('60')
    // 20 of 195 cancelled or refunded.
    expect(screen.getByTestId('store-headline-cancelled')).toHaveTextContent('10%')
    screen.getByTestId('store-headline-open').click()
    expect(open).toHaveBeenCalledTimes(1)
  })

  it('offers no way in when the link has no store tab, and never draws net sales on the headline', () => {
    render(<StoreHeadline store={store} ar={false} />)
    expect(screen.queryByTestId('store-headline-open')).toBeNull()
    expect(screen.getByTestId('store-headline').textContent).not.toMatch(/net/i)
  })
})
