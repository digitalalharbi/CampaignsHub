import { fireEvent, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderWithProviders } from '@/test/utils'
import { FunnelBoard } from './FunnelBoard'
import { ContributionBoard } from './ContributionBoard'
import { TrendsBoard } from './TrendsBoard'

/** BOARDS-ACCEPTANCE-001 — the three approved boards keep their core experience wherever they are drawn. */
const stages = [
  { stage: 'impressions', label: 'Impressions', count: 1000, step_rate: null, cost_per: null },
  { stage: 'clicks', label: 'Clicks', count: 100, step_rate: 0.1, cost_per: 0.5 },
  { stage: 'purchases', label: 'Purchases', count: 5, step_rate: 0.05, cost_per: 10 },
]

describe('FunnelBoard', () => {
  it('draws the bars, the overall rate, the biggest leak and the cost of each stage', () => {
    renderWithProviders(<FunnelBoard stages={stages} currency="USD" />, { locale: 'en' })

    expect(screen.getByTestId('funnel-overall').textContent).toContain('0.50%')
    expect(screen.getByTestId('funnel-leak').textContent).toContain('Purchases')
    expect(screen.getByTestId('funnel-costs').textContent).toContain('Clicks')
  })

  it('names a stage nobody reported instead of counting it as zero', () => {
    renderWithProviders(<FunnelBoard stages={[{ ...stages[0], count: null }, stages[1], stages[2]]} currency="USD" />, { locale: 'en' })

    expect(screen.getByTestId('funnel-overall').textContent).toContain('Not sent: Impressions')
  })
})

describe('ContributionBoard', () => {
  const rows = [
    { key: 'a', label: 'Alpha', color: 'red', values: { spend: 300, roas: 2 } },
    { key: 'b', label: 'Beta', color: 'blue', values: { spend: 100, roas: 5 } },
    { key: 'c', label: 'Gamma', color: 'green', values: { spend: null, roas: null } },
  ]
  const metrics = [
    { key: 'spend', label: 'Spend', format: (v: number) => `$${v}`, additive: true },
    { key: 'roas', label: 'ROAS', format: (v: number) => `${v}x` },
  ]

  it('ranks by the pressed column, never counts a missing figure as zero, and lets a part be taken out', () => {
    renderWithProviders(<ContributionBoard rows={rows} metrics={metrics} nameLabel="Platform" ar={false} />, { locale: 'en' })

    const order = () => screen.getAllByRole('row').slice(1).map((r) => r.textContent ?? '')
    expect(order()[0]).toContain('Alpha')
    expect(screen.getByTestId('contribution-board-row-c').closest('tr')?.textContent).toContain('—')

    fireEvent.click(screen.getAllByRole('button', { name: 'ROAS' })[0])
    expect(order()[0]).toContain('Beta')

    fireEvent.click(screen.getByRole('button', { name: /Alpha/, pressed: true }))
    expect(screen.queryByTestId('contribution-board-row-a')).toBeNull()
  })
})

describe('TrendsBoard', () => {
  it('draws the change as a pill, and no pill where there is nothing to compare', () => {
    renderWithProviders(
      <TrendsBoard ar={false} rows={[
        { metric: 'clicks', label: 'Clicks', now: '36.9K', before: '31.1K', change: 0.19 },
        { metric: 'impressions', label: 'Impressions', now: '2.64M', before: null, change: null },
      ]} />,
      { locale: 'en' },
    )

    expect(within(screen.getByTestId('trends-board-row-clicks').closest('tr') as HTMLElement).getByText(/19%/)).toBeTruthy()
    expect(within(screen.getByTestId('trends-board-row-impressions').closest('tr') as HTMLElement).queryByText(/%/)).toBeNull()
  })

  it('DIMENSION-STABILITY-001: a square StatCard stretches to its row, so a wrapped note never makes one card taller than its neighbour', async () => {
    const { StatCard } = await import('@/components/ui/StatCard')
    renderWithProviders(<div className="grid grid-cols-2 gap-3"><StatCard shape="square" testid="sq-a" label="A" value="1" hint="short" /><StatCard shape="square" testid="sq-b" label="B" value="2" hint="a much longer note that wraps over several lines inside the card" /></div>, { locale: 'en' })
    for (const id of ['sq-a', 'sq-b']) expect(screen.getByTestId(id).className).toMatch(/self-stretch/)
  })
})

