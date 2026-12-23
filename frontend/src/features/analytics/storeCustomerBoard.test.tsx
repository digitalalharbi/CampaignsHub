import { describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import StoreCustomerBoard from './StoreCustomerBoard'
import type { StoreCustomersPayload } from './storeAnalyticsApi'

/** STORE-CUSTOMER-INTELLIGENCE-001 — what the board draws from the server's reading, and what it refuses to draw. */
const ready = (over: Partial<StoreCustomersPayload> = {}): StoreCustomersPayload => ({
  state: 'ready', as_of: '2026-12-19', customers: 40, orders_without_money: 0,
  clv: { average_revenue: 122, median_revenue: 100, customers_with_value: 40, repeat_customers: 9, repeat_rate: 0.225, reason: null, predictive: null },
  repurchase: { customers: 9, median_days: 26, average_days: 28, reason: null },
  retention: { cohorts: [{ month: '2026-10', size: 30, retained: [1, 0.3, 0.1] }, { month: '2026-11', size: 10, retained: [1, 0] }], months: 12, last_month_partial: true },
  rfm: { state: 'ready', reason: null, segments: [
    { key: 'champions', customers: 9, share: 0.225, net_revenue: 1560, average_revenue: 173.33, average_recency_days: 25.7 },
    { key: 'new', customers: 10, share: 0.25, net_revenue: 0, average_revenue: null, average_recency_days: 29 },
    { key: 'hibernating', customers: 16, share: 0.4, net_revenue: 1600, average_revenue: 100, average_recency_days: 62.5 },
    { key: 'loyal', customers: 0, share: 0, net_revenue: 0, average_revenue: null, average_recency_days: null },
  ] },
  ...over,
})

describe('the store customers board', () => {
  it('draws the historical value, the repeat share and the days to the second order', () => {
    renderWithProviders(<StoreCustomerBoard data={ready()} ar={false} currency="SAR" />, { locale: 'en' })

    expect(screen.getByTestId('store-customers-clv').textContent).toContain('122')
    expect(screen.getByTestId('store-customers-clv').textContent).toContain('Half below')
    expect(screen.getByTestId('store-customers-repeat').textContent).toContain('22.5%')
    expect(screen.getByTestId('store-customers-repeat').textContent).toContain('9')
    expect(screen.getByTestId('store-customers-gap').textContent).toContain('26')
    // The ledger is read to the period's end, and the board says so.
    expect(screen.getByTestId('store-customers-as-of').textContent).toContain('19 December 2026')
  })

  it('draws a cohort heat map: a month that has not happened is an empty cell, never a zero', () => {
    renderWithProviders(<StoreCustomerBoard data={ready()} ar={false} currency="SAR" />, { locale: 'en' })

    const october = screen.getByTestId('store-cohort-2026-10')
    expect(october.querySelectorAll('td[data-testid]')).toHaveLength(3)
    expect(screen.getByTestId('store-cohort-2026-10-1').textContent).toContain('30%')
    // November has had one month: M2 onwards are dashed empties, not «0%»
    expect(screen.getByTestId('store-cohort-2026-11').querySelectorAll('td[data-testid]')).toHaveLength(2)
    expect(screen.getByTestId('store-cohort-2026-11-1').textContent).toContain('0%')
    expect(screen.getByTestId('store-cohort-2026-11').querySelectorAll('td.border-dashed')).toHaveLength(10)
    expect(screen.getByTestId('store-customers-retention').textContent).toContain('The last month is not complete')
  })

  it('names the segments, drops the empty ones, and shows a missing value as a dash', () => {
    renderWithProviders(<StoreCustomerBoard data={ready()} ar={false} currency="SAR" />, { locale: 'en' })

    expect(screen.getByTestId('store-rfm-champions').textContent).toContain('Champions')
    expect(screen.getByTestId('store-rfm-hibernating').textContent).toContain('16')
    expect(screen.queryByTestId('store-rfm-loyal')).toBeNull()
    expect(screen.getByTestId('store-rfm-new').textContent).toContain('—')
  })

  it('states a figure that rests on too few customers as a dash with its reason, not as a number', () => {
    const few = ready({
      clv: { average_revenue: null, median_revenue: null, customers_with_value: 5, repeat_customers: 1, repeat_rate: 0.2, reason: 'too_few_customers', predictive: null },
      repurchase: { customers: 1, median_days: null, average_days: null, reason: 'too_few_repeat_customers' },
      rfm: { state: 'insufficient', reason: 'too_few_customers', segments: [] },
    })
    renderWithProviders(<StoreCustomerBoard data={few} ar={false} currency="SAR" />, { locale: 'en' })

    expect(screen.getByTestId('store-customers-clv').textContent).toContain('—')
    expect(screen.getByTestId('store-customers-clv').textContent).toContain('Too few customers')
    expect(screen.getByTestId('store-customers-gap').textContent).toContain('Too few repeat buyers')
    expect(screen.getByTestId('store-customers-rfm').textContent).toContain('Too few customers')
  })

  it('draws nothing for an empty ledger or no answer', () => {
    const { container, rerender } = renderWithProviders(<StoreCustomerBoard data={{ state: 'empty', as_of: '2026-12-19', customers: 0, orders_without_money: 0 }} ar={false} currency="SAR" />, { locale: 'en' })
    expect(container.querySelector('[data-testid="store-customer-board"]')).toBeNull()
    rerender(<StoreCustomerBoard data={undefined} ar={false} currency="SAR" />)
    expect(container.querySelector('[data-testid="store-customer-board"]')).toBeNull()
  })
})
