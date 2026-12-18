import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { MetricTable } from './MetricTable'

describe('MetricTable performance bar', () => {
  it('draws a bar in the sorted numeric column, proportional to its maximum', () => {
    render(
      <MetricTable
        head={['Name', 'Spend']}
        rows={[['A', '100'], ['B', '50'], ['C', '—']]}
        values={[['A', 100], ['B', 50], ['C', null]]}
        initialSort={{ column: 1, dir: 'desc' }}
      />,
    )

    const bars = screen.getAllByTestId('metric-bar')

    expect(bars).toHaveLength(2)
    expect((bars[0].firstElementChild as HTMLElement).style.width).toBe('100%')
    expect((bars[1].firstElementChild as HTMLElement).style.width).toBe('50%')
  })

  it('draws no bar when the table is not sorted by a number', () => {
    render(<MetricTable head={['Name', 'Spend']} rows={[['A', '100']]} values={[['A', 100]]} />)
    expect(screen.queryAllByTestId('metric-bar')).toHaveLength(0)
  })
})
