import { describe, expect, it } from 'vitest'
import { READY_AGENTS, agentDraft, availableAgents } from './readyAgents'
import type { Catalog } from './api'

const catalog = (metrics: string[], actions: string[]) => ({ metrics: metrics.map((key) => ({ key })), actions: actions.map((key) => ({ key })) }) as unknown as Catalog

describe('ready agents (OPS-READY-AGENTS-001)', () => {
  it('has unique keys and every one starts in recommend mode, so nothing runs until a person saves it', () => {
    expect(new Set(READY_AGENTS.map((a) => a.key)).size).toBe(READY_AGENTS.length)
    for (const a of READY_AGENTS) expect(a.rule.mode).toBe('recommend')
  })
  it('offers the budget and objective agents only when the server has their metric and action', () => {
    const all = READY_AGENTS.flatMap((a) => a.rule.conditions.map((c) => c.metric))
    const full = catalog([...new Set(all)], ['pause', 'notify', 'budget_decrease', 'budget_increase'])
    expect(availableAgents(full).map((a) => a.key)).toEqual(expect.arrayContaining(['budget_ending', 'budget_ended', 'no_result_objective']))
    const old = catalog(all.filter((m) => m !== 'total_budget_utilization' && m !== 'result_count'), ['pause', 'notify', 'budget_decrease', 'budget_increase'])
    const keys = availableAgents(old).map((a) => a.key)
    expect(keys).not.toContain('budget_ending')
    expect(keys).not.toContain('no_result_objective')
  })
  it('hands the builder its own copy, named in the reader\'s language', () => {
    const a = READY_AGENTS.find((x) => x.key === 'budget_ended')!
    const draft = agentDraft(a, false)
    expect(draft.name).toBe('Budget used up')
    draft.conditions[0].value = 1
    expect(a.rule.conditions[0].value).toBe(100)
  })
})
