import type { WordKey } from './strings'

/**
 * SETTINGS-NOTIF-ROUTING-002 — an event belongs to the family its key starts with (`budget.threshold_75` → budget), so a
 * new event joins its family with no change here; a family not listed reads «أخرى».
 */
const FAMILY: Record<string, WordKey> = {
  budget: 'gBudget', spend_limit: 'gBudget', campaign: 'gPerformance', sync: 'gIntegrations', connection: 'gIntegrations', data: 'gIntegrations',
  automation: 'gAgents', recommendation: 'gAgents', content: 'gContent', project: 'gProjects', plan: 'gProjects', followup: 'gFollowup',
  external: 'gExternal', report: 'gExternal',
}

export const FAMILY_ORDER: WordKey[] = ['gBudget', 'gPerformance', 'gIntegrations', 'gAgents', 'gContent', 'gProjects', 'gFollowup', 'gExternal', 'gOther']

/** A project with no budget for its period is a budget matter, whatever its key starts with. */
export const familyOf = (key: string): WordKey => (key === 'project.no_budget_for_period' ? 'gBudget' : FAMILY[key.split('.')[0]] ?? 'gOther')
