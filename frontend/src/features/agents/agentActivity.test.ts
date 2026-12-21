import { describe, expect, it } from 'vitest'
import type { AgentThreadSummary, Proposal } from './api'
import { budgetPair, decisions, kindOf, periodWindow, tallies, workIn } from './agentActivity'
import { personaKeyOf, personaOf, PERSONAS } from './personas'

const NOW = new Date(2026, 11, 20, 15, 0) // Sunday 20 Dec 2026, 15:00 local
const at = (d: number, h = 10) => new Date(2026, 11, d, h, 0).toISOString()

const proposal = (over: Partial<Proposal> = {}): Proposal => ({
  id: 'p1', agent: 'campaign', provider: 'meta', external_account_id: 'a', target_type: 'campaign', target_external_id: 'c1', action: 'pause', payload: null,
  currency: 'SAR', reason: 'r', status: 'executed', violations: [], decided_at: at(20, 9), decision_note: null, expires_at: null, executed_at: at(20, 9),
  created_at: at(20, 8), target: { name: 'Spring', status: 'active', campaign: null, ad_set: null }, ...over,
})
const thread = (over: Partial<AgentThreadSummary> = {}): AgentThreadSummary => ({ id: 't1', agent: 'analyst', title: 'Daily analysis', status: 'idle', updated_at: at(20, 9), ...over })

/** OPS-V2-AGENTS-001 — what each agent did is read from its requests and conversations, never estimated. */
describe('the agents’ work', () => {
  it('names six agents, and the engines a specialist runs belong to his desk', () => {
    expect(PERSONAS.map((p) => p.ar)).toEqual(['راشد', 'بدر', 'فيصل', 'لمى', 'نواف', 'ريم'])
    for (const engine of ['rules', 'budget_guard', 'rebalance', 'restore']) expect(personaKeyOf(engine)).toBe('campaign')
    expect(personaOf('reports')?.ar).toBe('ريم')
    expect(personaKeyOf('person')).toBeNull()
    expect(personaKeyOf('assistant')).toBeNull()
  })

  it('measures periods on the reader’s calendar: today, yesterday whole, the week from Sunday, the month from the 1st', () => {
    expect(periodWindow('today', NOW).from).toEqual(new Date(2026, 11, 20))
    const y = periodWindow('yesterday', NOW)
    expect(y.from).toEqual(new Date(2026, 11, 19))
    expect(y.to.getDate()).toBe(19)
    expect(periodWindow('week', NOW).from).toEqual(new Date(2026, 11, 20))
    expect(periodWindow('month', NOW).from).toEqual(new Date(2026, 11, 1))
  })

  it('tells a cut from a raise by the figure it was asked on, in one currency', () => {
    const cut = proposal({ action: 'set_daily_budget', payload: { daily_budget: 240 }, current_daily_budget: 300 })
    expect(kindOf(cut)).toBe('cut')
    expect(kindOf(proposal({ action: 'set_daily_budget', payload: { daily_budget: 360 }, current_daily_budget: 300 }))).toBe('raise')
    expect(kindOf(proposal({ action: 'set_daily_budget', payload: { daily_budget: 360 }, current_daily_budget: null }))).toBe('change')
    expect(budgetPair(proposal({ action: 'set_daily_budget', payload: { daily_budget: 64 }, current_daily_budget: 80, currency: 'USD',
      display: { currency: 'SAR', daily_budget: 240, current_daily_budget: 300, converted: true, source_currency: 'USD', reason: null } }))).toEqual({ before: 300, after: 240, currency: 'SAR' })
  })

  it('counts what was carried out, what waits, and sums cuts only in one currency', () => {
    const w = periodWindow('today', NOW)
    const rows = [
      proposal({ id: 'a' }),
      proposal({ id: 'b', action: 'set_daily_budget', payload: { daily_budget: 240 }, current_daily_budget: 300 }),
      proposal({ id: 'c', status: 'pending', executed_at: null, decided_at: null }),
      proposal({ id: 'd', agent: 'rules', status: 'rejected', executed_at: null }),
      proposal({ id: 'old', created_at: at(10), decided_at: at(10), executed_at: at(10) }),
    ]
    const t = tallies(rows, [thread()], w, NOW)
    const rashid = t.find((x) => x.persona === 'campaign')!
    expect(rashid.done).toBe(2)
    expect(rashid.waiting).toBe(1)
    expect(rashid.stops).toBe(1)
    expect(rashid.dailyCut).toEqual({ amount: 60, currency: 'SAR' })
    // Today's bar counts what was finished (a, b), not what was filed, refused or still waits (c, d) — Production 2026-12-21.
    expect(rashid.week[6]).toBe(2)
    expect(tallies([...rows, proposal({ id: 'x', status: 'blocked', executed_at: null, decided_at: null })], [], w, NOW).find((x) => x.persona === 'campaign')!.week[6]).toBe(2)
    expect(t.find((x) => x.persona === 'analyst')!.done).toBe(1)

    const mixed = tallies([...rows, proposal({ id: 'e', action: 'set_daily_budget', payload: { daily_budget: 10 }, current_daily_budget: 20, currency: 'USD' })], [], w, NOW)
    expect(mixed.find((x) => x.persona === 'campaign')!.dailyCut).toBeNull()
  })

  it('lists the period’s work newest first, conversations and scheduled rounds apart', () => {
    const items = workIn([proposal()], [thread({ id: 'r', shared: true, updated_at: at(20, 11) }), thread({ id: 'q', agent: 'assistant' })], periodWindow('today', NOW))
    expect(items.map((i) => [i.persona, i.kind])).toEqual([['analyst', 'run'], ['campaign', 'stop']])
  })

  it('says how the person decided, and nothing when nothing was decided', () => {
    expect(decisions([proposal(), proposal({ id: 'x', status: 'rejected' }), proposal({ id: 'y', status: 'pending' })], 'campaign')).toEqual({ approved: 1, rejected: 1, rate: 50 })
    expect(decisions([proposal({ status: 'pending' })], 'campaign')).toBeNull()
  })
})
