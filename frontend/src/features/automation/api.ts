import { deleteData, ensureCsrfCookie, getData, postData, putData } from '@/lib/api/client'

/** AUTO-RULES-001 — the Automated Rules API of one project. */
export type RuleMode = 'monitor' | 'recommend' | 'auto'
export type RuleLevel = 'campaign' | 'ad_set' | 'ad'
export type Operator = 'gt' | 'gte' | 'lt' | 'lte' | 'eq'

export interface RuleCondition { metric: string; operator: Operator; value: number | string; window_days: number }

export interface RuleScope { platforms?: string[]; account_ids?: string[]; campaign_ids?: string[]; ad_set_ids?: string[]; ad_ids?: string[]; objectives?: string[] }

export type RuleNotify = 'me' | 'pm' | 'finance'

export interface RuleInput {
  name: string
  enabled: boolean
  mode: RuleMode
  level: RuleLevel
  logic: 'all' | 'any'
  scope: RuleScope
  conditions: RuleCondition[]
  /** OPS-V2-RULE-NOTIFY-001 — `notify`: «يُبلَّغ», who the rule tells (`me` the person who set it, `pm` the project's managers, `finance`); absent = `me`. */
  action: { type: string; percent?: number | null; notify?: RuleNotify[] }
  schedule: { frequency: string; at?: string | null; weekday?: number | null; timezone?: string | null }
  cooldown_hours: number
  min_spend: number | null
}

export interface AutomationRule extends RuleInput {
  id: string
  /** Who set the rule: «أنت» in «يُبلَّغ» is that person. */
  created_by?: number | null
  last_run_at: string | null
  next_run_at: string | null
  /** no_change_required | acted | matched_not_acted | failed */
  last_result: string | null
  /** AUTO-RULES-AGENTS-009 — `agent` for a draft an agent saved (off, Monitor Only) until a person reviews it. */
  origin?: 'person' | 'agent'
  drafted_by_agent?: string | null
  /** FX-APPLY-001 — the currency its money limits are stated in; null = the workspace's display currency. */
  currency?: string | null
  /** OPS-V2-AUTOMATION-BOARD-001 — what it did lately; absent from an older server. */
  activity?: RuleActivity
}

/** One real run, said by the strongest thing it did. */
export type RunOutcome = 'executed' | 'proposed' | 'notified' | 'blocked' | 'failed' | 'none'

export interface RuleActivity {
  /** Its last ten real runs, newest first. */
  runs: RunOutcome[]
  /** Changes it executed on a platform in the last seven days. */
  executed_7d: number
  /** Requests it filed that still wait for a person. */
  waiting: number
}

export interface Catalog {
  metrics: Array<{ key: string; ar: string; en: string; kind: 'money' | 'ratio' | 'percent' | 'count' | 'days' | 'status'; /** The reported platform figures it is computed from; none for object facts (age, status). */ needs?: string[] }>
  operators: Operator[]
  windows: number[]
  actions: Array<{ key: string; ar: string; en: string; executable: boolean }>
  frequencies: string[]
  modes: RuleMode[]
  levels: RuleLevel[]
  /** RULES-OBJECTIVE-SCOPE-001 — the objective families a rule can be limited to. */
  objectives?: string[]
  providers: Record<string, { pause_resume: string; budget_change: string; execution_enabled: boolean }>
  autonomy: { pause: boolean; budget_decrease: boolean }
}

export interface Summary {
  days: number; all: number; turn_on: number; turn_off: number; budget: number; bid: number; notified: number
  failed: number; awaiting_approval: number; rules_enabled: number; rules_disabled: number; rules_idle_30d: number
}

export interface Targets {
  accounts: Array<{ id: string; provider: string; name: string }>
  campaigns: Array<{ id: string; provider: string; name: string | null; status: string | null; account_id: string; daily_budget: number | null; currency: string | null }>
  ad_sets: Array<{ id: string; name: string | null; status: string | null; campaign_id: string }>
}

export interface RuleRun { id: string; trigger: string; dry_run: boolean; status: string; evaluated: number; matched: number; acted: number; skipped: number; failed: number; error: string | null; started_at: string | null; finished_at: string | null }

export interface DryRunResult { provider: string; name: string | null; external_id: string; level: string; matched: boolean; status: string; metrics: Record<string, number | string | null>; before: Record<string, unknown> | null; after: Record<string, unknown> | null
  /** CONS-I-DRYRUN — each indicator by its Arabic name, the value in the display currency, and why there is none. Absent from an older server. */
  readings?: DryRunReading[]
  /** The exact «بيانات غير كافية» reason, when the object was not judged. */
  reason?: { code: string; ar: string } | null
}

export interface DryRunReading {
  metric: string; window_days: number; name_ar: string; name_en: string; kind: string
  value: number | string | null; currency: string | null; text_ar: string
  reason_code: string | null; reason_ar: string | null
}

export interface RuleActionRow {
  id: string; rule_id: string; rule: string | null; provider: string; level: string; target: string; external_id: string; action: string
  status: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null; metrics: Record<string, unknown> | null
  proposal_id: string | null; note: string | null; at: string | null
}

export interface ChangeRow { action: string; rule: string | null; rule_id: string; user_id: number | null; before: unknown; after: unknown; at: string | null }

const base = (p: string) => `/projects/${p}/automation`

export const getCatalog = (p: string) => getData<Catalog>(`${base(p)}/catalog`)
export const getSummary = (p: string, days = 7) => getData<Summary>(`${base(p)}/summary?days=${days}`)
export const getTargets = (p: string) => getData<Targets>(`${base(p)}/targets`)

/** AUTO-RULES-CONDITIONS-004 — which base figures each bound platform actually reported lately. */
export interface MetricSupport { days: number; providers: Record<string, { has_data: boolean; reported: string[] }> }
export const getMetricSupport = (p: string) => getData<MetricSupport>(`${base(p)}/metric-support`)
export const listRules = (p: string) => getData<{ rules: AutomationRule[] }>(`${base(p)}/rules`)
export const listActions = (p: string, ruleId?: string) => getData<{ actions: RuleActionRow[] }>(`${base(p)}/actions${ruleId ? `?rule_id=${encodeURIComponent(ruleId)}` : ''}`)
/** OPS-FAILED-QUEUE-001 — asked for by status, so an old failure is not lost behind 200 newer successes. */
export const listFailedActions = (p: string) => getData<{ actions: RuleActionRow[] }>(`${base(p)}/actions?status=failed`)
export const listChanges = (p: string) => getData<{ changes: ChangeRow[] }>(`${base(p)}/change-log`)

export async function saveRule(p: string, body: RuleInput, id?: string) {
  await ensureCsrfCookie()
  return id ? putData<AutomationRule>(`${base(p)}/rules/${id}`, body) : postData<AutomationRule>(`${base(p)}/rules`, body)
}
export async function toggleRule(p: string, id: string, enabled: boolean) {
  await ensureCsrfCookie()
  return postData<AutomationRule>(`${base(p)}/rules/${id}/toggle`, { enabled })
}
export async function deleteRule(p: string, id: string) {
  await ensureCsrfCookie()
  return deleteData<{ deleted: boolean }>(`${base(p)}/rules/${id}`)
}
export async function dryRunRule(p: string, id: string) {
  await ensureCsrfCookie()
  return postData<{ run: RuleRun; results: DryRunResult[] }>(`${base(p)}/rules/${id}/dry-run`)
}
export async function runRuleNow(p: string, id: string) {
  await ensureCsrfCookie()
  return postData<RuleRun>(`${base(p)}/rules/${id}/run`)
}
/** OPS-V2-RULE-PREVIEW-001 — «لو شُغّلت الآن»: the builder's rule judged like a dry run before it is saved; nothing is written. */
export async function previewRule(p: string, body: RuleInput) {
  await ensureCsrfCookie()
  return postData<{ results: DryRunResult[] }>(`${base(p)}/rules/preview`, body)
}
