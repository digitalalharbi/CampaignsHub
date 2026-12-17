import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { UnusualDaysChart } from './UnusualDaysChart'

const series = ['01', '02', '03', '04', '05', '06'].map((d, i) => ({ date: `2026-12-${d}`, spend: [10, 11, 40, 12, 9, 10][i] })) as never
const points = [{ date: '2026-12-03', metric: 'spend', value: 40, baseline: 11, deviation: 8, direction: 'up' as const }]

describe('UnusualDaysChart', () => {
  it('draws a marker on the unusual day and names it in the readout on hover', () => {
    render(<UnusualDaysChart metric="spend" series={series} points={points} picked={null} onPick={() => {}} format={(n) => `$${n}`} ar />)
    fireEvent.mouseEnter(screen.getByTestId('unusual-mark-2026-12-03'))
    expect(screen.getByTestId('unusual-readout').textContent).toContain('$40')
    expect(screen.getByTestId('unusual-readout').textContent).toContain('$11')
  })

  it('hands a pressed day to its owner, and a second press releases it', () => {
    const onPick = vi.fn()
    const { rerender } = render(<UnusualDaysChart metric="spend" series={series} points={points} picked={null} onPick={onPick} format={String} ar={false} />)
    fireEvent.click(screen.getByTestId('unusual-mark-2026-12-03'))
    expect(onPick).toHaveBeenLastCalledWith('2026-12-03')
    rerender(<UnusualDaysChart metric="spend" series={series} points={points} picked="2026-12-03" onPick={onPick} format={String} ar={false} />)
    fireEvent.click(screen.getByTestId('unusual-mark-2026-12-03'))
    expect(onPick).toHaveBeenLastCalledWith(null)
  })

  it('draws nothing when the series is too short to be a line', () => {
    const { container } = render(<UnusualDaysChart metric="spend" series={[] as never} points={points} picked={null} onPick={() => {}} format={String} ar />)
    expect(container.firstChild).toBeNull()
  })
})
