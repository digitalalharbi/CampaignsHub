import { beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { BudgetPlanner } from './BudgetPlanner'
import { PLAN_NOTE } from './copy'

describe('BUDGET-PLANNER-STEPS-001 — the calculator walks steps, then shows the outputs', () => {
  beforeEach(() => window.history.replaceState(null, '', '/agency/planner'))

  it('each step says it is an input and whether it is required; a required step cannot be passed empty', () => {
    render(<BudgetPlanner ar />)
    expect(screen.getByTestId('budget-planner-inputs').textContent).toContain('مدخل')
    expect(screen.getByTestId('budget-planner-required').textContent).toBe('إلزامي')
    expect((screen.getByTestId('budget-planner-next') as HTMLButtonElement).disabled).toBe(true)
    expect(screen.queryByTestId('budget-planner-result')).toBeNull()
    fireEvent.click(screen.getByTestId('budget-planner-industry-food'))
    fireEvent.click(screen.getByTestId('budget-planner-next'))
    expect((screen.getByTestId('budget-planner-next') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByTestId('budget-planner-objective-sales'))
    fireEvent.click(screen.getByTestId('budget-planner-next'))
    expect(screen.getByTestId('budget-planner-amount')).toBeTruthy()
    fireEvent.click(screen.getByTestId('budget-planner-next'))
    expect(screen.getByTestId('budget-planner-required').textContent).toBe('اختياري')
    fireEvent.click(screen.getByTestId('budget-planner-next'))
    const result = screen.getByTestId('budget-planner-result')
    expect(result.textContent).toContain('خطة الإعلانات المدفوعة')
    expect(result.querySelectorAll('input').length).toBe(0)
    expect(screen.getByTestId('budget-planner-plan').textContent).toContain('Total Paid Media Plan')
    expect(screen.getByTestId('budget-planner-note').textContent).toContain(PLAN_NOTE)
    expect(result.textContent).toContain('ر.س')
    expect(result.textContent).not.toContain('$')
  })

  it('switching the currency reads the same money in the other currency, never a different budget', () => {
    window.history.replaceState(null, '', '/agency/planner?industry=general&objective=sales')
    render(<BudgetPlanner ar />)
    fireEvent.click(screen.getByTestId('budget-planner-step-2'))
    expect((screen.getByTestId('budget-planner-amount') as HTMLInputElement).value).toBe('30000')
    fireEvent.click(screen.getByTestId('budget-planner-currency-USD'))
    expect((screen.getByTestId('budget-planner-amount') as HTMLInputElement).value).toBe('8000')
    expect(screen.getByTestId('budget-planner').getAttribute('data-currency')).toBe('USD')
  })

  it('a copied link opens on the outputs; my own cost per result sets them: 200,000 at 50 reads 4,000', () => {
    window.history.replaceState(null, '', '/agency/planner?industry=general&objective=sales&amount=200000&level=expected&p_snapchat=100&c_snapchat=50')
    render(<BudgetPlanner ar={false} />)
    const total = screen.getByTestId('budget-planner-plan-total').textContent ?? ''
    expect(total).toContain('50 ر.س')
    expect(total).toContain('4,000')
  })

  it('BUDGET-PLANNER-ONE-TABLE-001 — two goals read as one table; only the sales goal adds a result column; the address carries both', () => {
    window.history.replaceState(null, '', '/agency/planner?industry=general&objective=sales&objective2=branches&share=30&amount=30000')
    render(<BudgetPlanner ar />)
    fireEvent.click(screen.getByTestId('budget-planner-step-4'))
    const result = screen.getByTestId('budget-planner-result')
    expect(screen.queryByTestId('budget-planner-second-title')).toBeNull()
    expect(screen.queryByTestId('budget-planner-b-plan')).toBeNull()
    expect(result.querySelectorAll('table').length).toBe(1)
    const head = result.querySelector('thead')!.textContent ?? ''
    expect(head).toContain('الظهور التقديري')
    expect(head).toContain('النقرات التقديرية')
    expect(head).toContain('طلب')
    expect(head).not.toContain('زيارة صفحة هبوط')
    expect(window.location.search).toContain('objective2=branches')
  })

  it('BUDGET-PLANNER-TWO-GOALS-001 — the goal step offers an optional second goal, never the same as the first', () => {
    render(<BudgetPlanner ar />)
    fireEvent.click(screen.getByTestId('budget-planner-industry-food'))
    fireEvent.click(screen.getByTestId('budget-planner-next'))
    fireEvent.click(screen.getByTestId('budget-planner-objective-sales'))
    expect(screen.queryByTestId('budget-planner-second-sales')).toBeNull()
    expect(screen.queryByTestId('budget-planner-share')).toBeNull()
    fireEvent.click(screen.getByTestId('budget-planner-second-branches'))
    expect(screen.getByTestId('budget-planner-share')).toBeTruthy()
    fireEvent.click(screen.getByTestId('budget-planner-second-branches'))
    expect(screen.queryByTestId('budget-planner-share')).toBeNull()
  })
})

import { render as renderPlain } from '@testing-library/react'
import { PlanPrint } from './PlanPrint'
import { computePlan } from './engine'

describe('BUDGET-PLANNER-PDF-DATE-ORDER-001', () => {
  it('the issue date is not forced left to right in Arabic, so day, month, year read in order', () => {
    const plan = computePlan({ objective: 'sales', industry: 'general', mode: 'budget', budget: 30000, target: 500, split: { snapchat: 100 }, start: '2026-10-01', end: '2026-10-30', aov: 250, margin: 0.3 })
    const { container } = renderPlain(<PlanPrint ar plan={plan} level="expected" currency="SAR" objective="sales" industry="general" mode="budget" start="2026-10-01" end="2026-10-30" />)
    const issued = [...container.querySelectorAll('b')].find((b) => b.querySelectorAll('bdi').length === 2)!
    const dates = [...issued.querySelectorAll('bdi')]
    expect(dates[0].getAttribute('dir')).toBe('rtl')
    expect(dates[1].getAttribute('dir')).toBe('ltr')
    expect(dates[1].textContent).toMatch(/^\d\d:\d\d$/)
  })
})
