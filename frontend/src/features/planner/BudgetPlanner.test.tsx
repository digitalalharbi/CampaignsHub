import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { BudgetPlanner } from './BudgetPlanner'
import { PLAN_NOTE } from './copy'

describe('BUDGET-PLANNER-001 — the planner', () => {
  it('shows the three levels side by side, the note word for word, and every money figure with its mark', () => {
    render(<BudgetPlanner ar />)
    for (const l of ['conservative', 'expected', 'ambitious']) expect(screen.getByTestId(`budget-planner-level-${l}`)).toBeTruthy()
    expect(screen.getByTestId('budget-planner-note').textContent).toContain(PLAN_NOTE)
    const result = screen.getByTestId('budget-planner-result').textContent ?? ''
    expect(result).toContain('ر.س')
    expect(result).not.toContain('$')
  })

  it('switching the currency reads the same money in the other currency, never a different budget', () => {
    render(<BudgetPlanner ar />)
    const amount = screen.getByTestId('budget-planner-amount') as HTMLInputElement
    expect(amount.value).toBe('30000')
    fireEvent.click(screen.getByTestId('budget-planner-currency-USD'))
    expect((screen.getByTestId('budget-planner-amount') as HTMLInputElement).value).toBe('8000')
    const result = screen.getByTestId('budget-planner-result').textContent ?? ''
    expect(result).toContain('$')
    expect(result).not.toContain('ر.س')
    expect(screen.getByTestId('budget-planner').getAttribute('data-currency')).toBe('USD')
  })

  it('the guided mode asks four plain questions and lands on the result', () => {
    render(<BudgetPlanner ar={false} guidedDefault />)
    expect(screen.getByTestId('budget-planner-wizard')).toBeTruthy()
    fireEvent.click(screen.getByTestId('budget-planner-industry-real_estate'))
    fireEvent.click(screen.getByTestId('budget-planner-objective-leads'))
    fireEvent.click(screen.getByTestId('budget-planner-next'))
    fireEvent.click(screen.getByTestId('budget-planner-next'))
    const factors = within(screen.getByTestId('budget-planner-factors'))
    expect(factors.getByText('Speed of reply')).toBeTruthy()
    expect(screen.getByTestId('budget-planner-result').textContent).toContain('Qualified')
  })
})
