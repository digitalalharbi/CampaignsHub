import { describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import { FunnelBoard } from './FunnelBoard'
import type { FunnelStageRow } from './charts'

/**
 * MEASURE-RATES-001 (Owner 2026-12-20) — a rate is stated from its own base. Purchases ÷ impressions reads 0.01% for a campaign that
 * returns well, so the funnel's conversion rate starts at the first VISIT-or-later stage, and a thin impression → click step is the
 * click-through rate, never the «biggest leak».
 */
const stage = (over: Partial<FunnelStageRow> & { stage: string; label: string; count: number | null }): FunnelStageRow =>
  ({ reported: over.count !== null, step_rate: null, drop_off: null, cost_per: null, ...over }) as FunnelStageRow

const FUNNEL: FunnelStageRow[] = [
  stage({ stage: 'impressions', label: 'Impressions', count: 1_000_000 }),
  stage({ stage: 'clicks', label: 'Clicks', count: 12_000, step_rate: 0.012, drop_off: 0.988 }),
  stage({ stage: 'add_to_cart', label: 'Add to Cart', count: 600, step_rate: 0.05, drop_off: 0.95 }),
  stage({ stage: 'conversions', label: 'Purchase', count: 120, step_rate: 0.2, drop_off: 0.8 }),
]

describe('the funnel states each rate from its own base', () => {
  it('measures the conversion rate from the click, not from the impression', () => {
    renderWithProviders(<FunnelBoard stages={FUNNEL} ar={false} />, { locale: 'en' })

    expect(screen.getByTestId('funnel-overall-card').textContent).toContain('1.00%')
    expect(screen.getByTestId('funnel-overall-card').textContent).not.toContain('0.01%')
    expect(screen.getByTestId('funnel-overall-card').textContent).toContain('Ad conversion rate')
    expect(screen.getByTestId('funnel-overall').getAttribute('title')).toContain('Clicks')
  })

  it('does not call the impression → click step a leak', () => {
    renderWithProviders(<FunnelBoard stages={FUNNEL} ar={false} />, { locale: 'en' })

    // The widest loss in the funnel is impressions → clicks (98.8%), yet the leak card names a later step.
    expect(screen.getByTestId('funnel-leak-stages').textContent).toContain('Add to Cart')
    expect(screen.getByTestId('funnel-leak-stages').textContent).not.toContain('Impressions')
    expect(screen.getByTestId('funnel-leak-rate').textContent).toContain('95%')
  })

  it('names a rate that starts at checkout a completion rate', () => {
    renderWithProviders(<FunnelBoard stages={[
      stage({ stage: 'impressions', label: 'Impressions', count: 100_000 }),
      stage({ stage: 'checkout', label: 'Checkout', count: 200, step_rate: 0.002 }),
      stage({ stage: 'conversions', label: 'Purchase', count: 150, step_rate: 0.75 }),
    ]} ar={false} />, { locale: 'en' })

    expect(screen.getByTestId('funnel-overall-card').textContent).toContain('Checkout completion rate')
    expect(screen.getByTestId('funnel-overall-card').textContent).toContain('75.00%')
  })
})
