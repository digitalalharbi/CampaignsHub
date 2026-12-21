import { describe, expect, it } from 'vitest'
import { budgetNeed } from './budgetNeed'

const row = (over: Record<string, unknown> = {}) => ({
  status: 'ok', payment_mode: 'direct', spent: 4_000, remaining: 6_000, alert_floor: 2_000, plan_alerts: 0, plan: null,
  running: false, over_running: false, delivering: true, ...over,
}) as never

describe('BUDGETS-CARDS-001 — what a budget asks of finance, read from its own status', () => {
  it('a budget over its amount while campaigns still spend asks for a budget, in red', () => {
    const n = budgetNeed(row({ status: 'over', over_running: true, remaining: -300 }))
    expect([n.key, n.tone, n.ar, n.subAr]).toEqual(['add', 'bg-danger', 'أضف ميزانية', 'تجاوزت والحملات تصرف'])
  })

  it('running low asks to prepare one; under the alert floor once money went out it turns red', () => {
    expect(budgetNeed(row({ status: 'low', remaining: 2_500 })).tone).toBe('bg-warning')
    const floor = budgetNeed(row({ status: 'low', remaining: 1_000 }))
    expect([floor.key, floor.tone, floor.ar]).toEqual(['prepare', 'bg-danger', 'جهّز ميزانية'])
  })

  it('a used-up budget inside the tolerance asks for nothing once spend has stopped', () => {
    expect(budgetNeed(row({ status: 'margin', running: true })).key).toBe('add')
    const stopped = budgetNeed(row({ status: 'margin', running: false }))
    expect([stopped.key, stopped.tone]).toEqual(['none', 'bg-text-muted'])
  })

  it('credit near or over its limit, a missing rate and an unset mode each name their own step', () => {
    expect(budgetNeed(row({ status: 'credit_over', payment_mode: 'credit' })).ar).toBe('راجع حد الأجل')
    expect(budgetNeed(row({ status: 'credit_near', payment_mode: 'credit' })).tone).toBe('bg-warning')
    expect(budgetNeed(row({ status: 'incomplete' })).ar).toBe('راجع سعر الصرف')
    expect(budgetNeed(row({ status: 'unset' })).ar).toBe('حدّد طريقة الدفع')
    expect(budgetNeed(row({ status: 'no_budget', remaining: null })).ar).toBe('أضف ميزانية')
  })

  it('on track asks for nothing, unless a platform is off its planned share', () => {
    const ok = budgetNeed(row())
    expect([ok.key, ok.tone, ok.ar]).toEqual(['none', 'bg-success', 'لا شيء الآن'])
    const off = budgetNeed(row({ plan_alerts: 1 }))
    expect([off.key, off.ar]).toEqual(['plan', 'راجع توزيع المنصات'])
    expect(budgetNeed(row({ status: 'credit', payment_mode: 'credit', remaining: null })).key).toBe('none')
    expect(budgetNeed(row({ status: 'direct' })).tone).toBe('bg-text-muted')
  })
})
