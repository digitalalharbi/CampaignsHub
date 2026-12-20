import { describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import { FunnelBoard } from './FunnelBoard'
import { funnelPreviousRate, funnelRateSeries } from './funnelStages'

/**
 * FUNNEL-TREND-001 (Owner 2026-12-19) — the overall-rate card carries its own sparkline and movement, from real data only.
 * MEASURE-RATES-001 (Owner 2026-12-20): the rate runs from the click to the result, so the previous window must state clicks too.
 */
const stages = [
  { stage: 'impressions', label: 'Impressions', count: 1000, step_rate: null, cost_per: null },
  { stage: 'clicks', label: 'Clicks', count: 100, step_rate: 0.1, cost_per: 0.5 },
  { stage: 'purchases', label: 'Purchase', count: 5, step_rate: 0.05, cost_per: 10 },
]
const day = (i: number, impressions: number, purchases: number) => ({ date: `2026-12-0${i + 1}`, impressions, clicks: impressions / 10, purchases })
const days = [day(0, 200, 1), day(1, 300, 1), day(2, 250, 2), day(3, 250, 1)] // 1,000 impressions and 5 purchases in all

describe('funnelRateSeries / funnelPreviousRate', () => {
  it('draws a day only where both stages state a figure, and only when the days add up to the funnel', () => {
    expect(funnelRateSeries(days, 'impressions', 'purchases', 1000, 5)).toEqual([1 / 200, 1 / 300, 2 / 250, 1 / 250])
    // a series that does not add up to the headline count is a different definition: withheld, never approximated
    expect(funnelRateSeries(days, 'impressions', 'purchases', 1000, 9)).toEqual([])
    expect(funnelRateSeries(days, 'impressions', 'conversions', 1000, 5)).toEqual([])
    expect(funnelRateSeries([days[0]], 'impressions', 'purchases', 200, 1)).toEqual([])
  })

  it('states the previous rate only where the previous window states both stages', () => {
    expect(funnelPreviousRate({ impressions: 1000, purchases: 4 }, 'impressions', 'purchases')).toBeCloseTo(0.004)
    expect(funnelPreviousRate({ impressions: 1000, purchases: null }, 'impressions', 'purchases')).toBeNull()
    expect(funnelPreviousRate({ impressions: 0, purchases: 4 }, 'impressions', 'purchases')).toBeNull()
    expect(funnelPreviousRate(null, 'impressions', 'purchases')).toBeNull()
  })
})

describe('FunnelBoard — the overall rate card', () => {
  it('draws a sparkline and a stock-style change when the report supplies consistent days and a comparable previous window', () => {
    renderWithProviders(<FunnelBoard stages={stages} currency="USD" series={days} previous={{ impressions: 1000, clicks: 90, purchases: 4 }} />, { locale: 'en' })

    expect(screen.getByTestId('funnel-overall-spark')).toBeInTheDocument()
    const delta = screen.getByTestId('funnel-overall-card-delta')
    expect(delta).toHaveAttribute('data-tone', 'good')
    expect(delta.textContent).toContain('13')
  })

  it('draws neither where the data does not support them — no default line, no invented change', () => {
    const { unmount } = renderWithProviders(<FunnelBoard stages={stages} currency="USD" />, { locale: 'en' })
    expect(screen.queryByTestId('funnel-overall-spark')).toBeNull()
    expect(screen.queryByTestId('funnel-overall-card-delta')).toBeNull()
    unmount()

    renderWithProviders(<FunnelBoard stages={stages} currency="USD" series={days.map((d) => ({ ...d, purchases: 9 }))} previous={{ impressions: 1000, clicks: 80, purchases: null }} />, { locale: 'en' })
    expect(screen.queryByTestId('funnel-overall-spark')).toBeNull()
    expect(screen.queryByTestId('funnel-overall-card-delta')).toBeNull()
  })

  it('draws neither when the two ends are different definitions (a rate above 100%)', () => {
    const widened = [stages[0], { ...stages[1], count: 100 }, { ...stages[2], count: 2000 }]
    renderWithProviders(<FunnelBoard stages={widened} currency="USD" series={days} previous={{ impressions: 1000, clicks: 80, purchases: 4 }} />, { locale: 'en' })
    expect(screen.queryByTestId('funnel-overall-spark')).toBeNull()
    expect(screen.queryByTestId('funnel-overall-card-delta')).toBeNull()
  })
})

describe('FunnelBoard — the side cards', () => {
  it('names every stage in the reader’s language, never the stored English', () => {
    renderWithProviders(<FunnelBoard stages={stages} currency="USD" ar />, { locale: 'ar' })

    const side = ['funnel-leak', 'funnel-costs', 'funnel-overall'].map((id) => screen.getByTestId(id).textContent ?? '').join(' ')
    expect(side).toContain('الشراء')
    expect(side).toContain('النقرات')
    expect(side).not.toMatch(/Clicks|Purchase|Impressions/)
  })

  it('draws the biggest leak: the two steps with their icons, the rate and a bar', () => {
    renderWithProviders(<FunnelBoard stages={stages} currency="USD" />, { locale: 'en' })

    const leak = screen.getByTestId('funnel-leak')
    expect(screen.getByTestId('funnel-leak-rate').textContent).toBe('95%')
    expect(screen.getByTestId('funnel-leak-stages').textContent).toContain('Clicks')
    expect(screen.getByTestId('funnel-leak-stages').textContent).toContain('Purchase')
    expect(screen.getByTestId('funnel-leak-stages').querySelectorAll('svg').length).toBeGreaterThanOrEqual(3)
    expect(leak.querySelector('.bg-warning')).not.toBeNull()
    expect(leak.className).toContain('@3xl:flex-1')
  })

  it('shares the funnel’s height: the board stretches its columns and the cards split the room', () => {
    renderWithProviders(<FunnelBoard stages={stages} currency="USD" />, { locale: 'en' })

    expect(screen.getByTestId('funnel-board').firstElementChild?.className).toContain('items-stretch')
    expect(screen.getByTestId('funnel-leak').className).toContain('@3xl:flex-1')
    expect(screen.getByTestId('funnel-costs').className).toContain('@3xl:flex-1')
  })
})
