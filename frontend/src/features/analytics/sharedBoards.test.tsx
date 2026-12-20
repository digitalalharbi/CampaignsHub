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

    // MEASURE-RATES-001: the conversion rate runs from the click (5 of 100), not from the impression (0.50%).
    expect(screen.getByTestId('funnel-overall').textContent).toContain('5.00%')
    expect(screen.getByTestId('funnel-leak').textContent).toContain('Purchase')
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

  it('DIMENSION-STABILITY-001: a very long name is clipped to the column with its whole one hover away, and a huge figure stays one short line', () => {
    const long = 'حملة المبيعات الموسمية الكبرى لمنتجات العناية بالبشرة والشعر والعطور الفاخرة — الإصدار الثالث المحدود لموسم الشتاء 2026'
    renderWithProviders(
      <ContributionBoard
        testId="stable"
        ar
        nameLabel="الاسم"
        title="ترتيب"
        metrics={[{ key: 'spend', label: 'الإنفاق', format: (v: number) => (v >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : String(v)), additive: true }]}
        rows={[{ key: 'a', label: long, color: '#111', values: { spend: 987654321 } }, { key: 'b', label: 'Short', color: '#222', values: { spend: 5 } }]}
      />,
      { locale: 'ar' },
    )
    const name = screen.getByTestId('stable-row-a').querySelector('[title]') as HTMLElement
    expect(name.getAttribute('title')).toBe(long)
    expect(name.className).toMatch(/truncate/)
    expect(name.className).toMatch(/max-w-/)
    expect(screen.getByTestId('stable-row-a').closest('tr')?.textContent).toContain('987.65M')
  })

  it('DIMENSION-STABILITY-001: rebuilding with other data keeps the same structure (no part added or lost for the same parts)', () => {
    const rowsA = [{ key: 'a', label: 'A', color: '#111', values: { v: 10 } }, { key: 'b', label: 'B', color: '#222', values: { v: 30 } }]
    const view = renderWithProviders(<ContributionBoard testId="s2" ar nameLabel="n" title="t" metrics={[{ key: 'v', label: 'v', format: (x: number) => String(x), additive: true }]} rows={rowsA} />, { locale: 'ar' })
    const before = screen.getAllByRole('row').length
    view.rerender(<ContributionBoard testId="s2" ar nameLabel="n" title="t" metrics={[{ key: 'v', label: 'v', format: (x: number) => String(x), additive: true }]} rows={rowsA.map((r) => ({ ...r, values: { v: r.values.v * 1000 } }))} />)
    expect(screen.getAllByRole('row').length).toBe(before)
  })
})
