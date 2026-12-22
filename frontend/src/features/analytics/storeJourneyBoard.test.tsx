import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import StoreJourneyBoard from './StoreJourneyBoard'
import type { StoreJourneyPayload } from './storeAnalyticsApi'

/** STORE-JOURNEY-001 — a step the store has not reported is «—», never a zero, and the board says it is still collecting. */
const base: StoreJourneyPayload = {
  state: 'collecting', period: { from: '2026-12-01', to: '2026-12-22' }, steps_seen: { cart: false, checkout: false, order: true },
  rows: [{ platform: 'snapchat', visitors: 40, carts: 0, checkouts: 0, orders: 6, rates: { cart: 0, checkout: null, order: null } }],
}

describe('StoreJourneyBoard', () => {
  it('draws nothing for an empty journey', () => {
    const { container } = render(<StoreJourneyBoard data={{ ...base, state: 'empty', rows: [] }} ar />)
    expect(container.innerHTML).toBe('')
  })

  it('reads an unreported step as a dash and marks the board as collecting', () => {
    render(<StoreJourneyBoard data={base} ar />)
    expect(screen.getByTestId('store-journey-collecting')).toBeTruthy()
    const row = screen.getByTestId('store-journey-row')
    expect(row.textContent).toContain('40')
    expect(row.textContent).toContain('—')
    expect(row.textContent).toContain('6')
  })
})
