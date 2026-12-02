import { deleteData, getData, postData, putData } from '@/lib/api/client'
import type { ApprovedBudget, ApprovedBudgetTotal } from '@/features/funding/fundingApi'

/**
 * The agency portal's data layer (ADR 0002).
 *
 * Deliberately thin, mirroring `routes/api/agency.php`: the agency does not get its own copies of
 * clients, projects or campaigns — those engines live under /app and are already narrowed by the
 * membership's client scope through `ClientAccess`. Only genuinely agency-shaped reads live here.
 */

export interface AgencyScope {
  /** How many clients these figures cover. */
  client_count: number
  /** True when the operator's membership names specific clients rather than the whole agency. */
  is_restricted: boolean
}

export interface AgencyDashboard {
  scope: AgencyScope
  clients: { total: number; active: number; onboarding: number; needs_attention: number }
  projects: { total: number; active: number }
  campaigns: {
    total: number
    active: number
    paused: number
    /** Objective → count. Empty when the agency has no campaigns; never sample data. */
    by_objective: Record<string, number>
    /**
     * DASHBOARD-DRILLDOWN-001 — which projects hold the paused campaigns, most first.
     *
     * The campaigns surface is project-scoped, so the paused count (which spans clients) can only be
     * opened AS what it counted one project at a time. Optional because a dashboard served before
     * this field existed must still render.
     */
    paused_by_project?: Array<{ project_id: string; project_name: string; paused: number }>
  }
  requests: { open: number; awaiting_client: number }
}

export function fetchAgencyDashboard(): Promise<AgencyDashboard> {
  return getData<AgencyDashboard>('/agency/dashboard')
}

/* ------------------------------------------------------------------ team & scopes */

export interface AgencyTeamMember {
  id: string
  role: string
  /** TEAM-ROLES-NAMED-001 — the member's role as the workspace names it; absent from an older server. */
  role_name?: string | null
  status: string
  user: { id: string; name: string | null; email: string | null }
  client_scope_ids: string[]
  /** `name` is null for a client the reader cannot see — counted, but not named. */
  clients: { id: string; name: string | null }[]
  /** True when this membership is confined to named clients. */
  is_client_scoped: boolean
  /** Unrestricted access is a POSITIVE permission — never inferred from having no scopes. */
  has_unrestricted_permission: boolean
  /** The signed-in operator's own row. Nobody may widen their own ceiling — the server refuses it. */
  is_self: boolean
}

export interface AgencyClientCoverage {
  id: string
  name: string
  managers: string[]
  followers: string[]
  has_manager: boolean
}

export interface AgencyTeam {
  members: AgencyTeamMember[]
  can_manage: boolean
  /** Only the clients the SIGNED-IN operator may hand out. */
  assignable_clients: { id: string; name: string }[]
  /**
   * TEAM-CLIENT-COVERAGE-001 — who follows each client the reader reaches; `has_manager` false is the
   * client none of whose projects names a project manager. Absent from an older backend.
   */
  coverage?: AgencyClientCoverage[]
}

export function fetchAgencyTeam(): Promise<AgencyTeam> {
  return getData<AgencyTeam>('/agency/team')
}

/**
 * Three verbs, never one "save". Collapsing them would make "give them one more client" and
 * "redefine everything this person can see" the same request — and the second is destructive.
 */
export function grantClientScopes(membershipId: string, clientIds: string[]): Promise<{ member: AgencyTeamMember }> {
  return postData(`/agency/team/${membershipId}/scopes`, { client_ids: clientIds })
}

export function withdrawClientScope(membershipId: string, clientId: string): Promise<{ member: AgencyTeamMember }> {
  return deleteData(`/agency/team/${membershipId}/scopes/${clientId}`)
}

export function replaceClientScopes(membershipId: string, clientIds: string[]): Promise<{ member: AgencyTeamMember }> {
  return putData(`/agency/team/${membershipId}/scopes`, { client_ids: clientIds })
}

/**
 * BUDGET-GOVERNANCE-001 — the CLIENT rung of the budget hierarchy.
 *
 * One row per client the reader can reach, rolled up across that client's projects. The nulls are
 * load-bearing: `budget: null` means «nothing comparable to add», never «no budget», and `excluded`
 * counts the campaigns left out so a total can never quietly drop one.
 */
export interface ClientBudgetRow {
  client_id: string
  client_name: string
  projects: number
  campaigns: number
  budget: number | null
  spent: number | null
  remaining: number | null
  projected: number | null
  /** `projected / budget`. 1.0 lands on budget; above it overruns. */
  pace: number | null
  currency: string | null
  currencies: number
  excluded: number
  /**
   * Campaigns whose project's window holds no measured row — not a zero, an absence (Owner directive
   * 2026-10-09 §19). Counted by name so the dashboard can say «no measured figures in this period»
   * where it used to pace an unmeasured client at 0.00×.
   */
  unmeasured?: number
  /**
   * BUDGET-GOVERNANCE-001 — the PROJECT rung: which of the client's projects the money is in.
   *
   * The client row carried a project COUNT, so a client pacing at 1.4× named nothing responsible for
   * it. These are the same roll-up at a finer grain, so the parts add up to the row above them. A
   * project holding no campaigns is absent rather than listed empty.
   */
  projects_breakdown: ProjectBudgetRow[]
  /**
   * NAV-HOME-PLANS-001 — the client's spend for the last seven days, today last; null when there is nothing to read or
   * the roll-up mixes currencies (a sum across two units is not a trend).
   */
  daily_spend_7d?: number[] | null
  /**
   * ONE-BUDGET-001 — the client's APPROVED project budgets (/agency/budgets), added up in SAR over each budget's own
   * period. This is «the budget» on the home cards; the dashboard window never changes it.
   */
  project_budget?: ApprovedBudgetTotal
  project_budgets?: { project_id: string; project_name: string; budget: ApprovedBudget }[]
  /** «ميزانيات الحملات في المنصات» — the campaign budgets set inside the platforms. Informational only, never «the budget». */
  platform_campaign_budgets?: { budget: number | null; spent: number | null; currency: string | null; campaigns: number }
}

export interface ProjectBudgetRow {
  project_id: string
  project_name: string
  campaigns: number
  budget: number | null
  spent: number | null
  remaining: number | null
  projected: number | null
  pace: number | null
  currency: string | null
  currencies: number
  excluded: number
}

export const fetchClientBudgets = () => getData<ClientBudgetRow[]>('/agency/client-budgets')

/**
 * DASHBOARD-FIRST-SCREEN-001 — what the reachable clients spent and got, as the aggregator states it.
 *
 * `current` / `previous` are `MetricsAggregator::totals()` rows (money truth and coverage included);
 * `currency` is the window's basis — null when the rows mix currencies or there are none, and then
 * every money figure prints bare. `current` is null when the operator reaches no project at all.
 */
export interface ObjectiveResultBlock {
  family: string
  campaigns: number
  spend: number
  result: number | null
  result_key: string | null
  result_label: { ar: string; en: string } | null
  cost_per_result: number | null
  cost_per_result_label: { ar: string; en: string } | null
  missing_reason: string | null
  missing_label: { ar: string; en: string } | null
  roas: number | null
  roas_campaigns: number | null
  sales_campaigns: number | null
}

export interface AgencyOverview {
  scope: { client_count: number; project_count: number; is_restricted: boolean }
  period: { from: string; to: string }
  previous_period: { from: string; to: string }
  currency: string | null
  current: Record<string, unknown> | null
  previous: Record<string, unknown> | null
  by_provider: Array<Record<string, unknown> & { provider: string }>
  /**
   * DASH-KPI-OBJECTIVE-001 — results and cost per result PER objective family. A cost per result is only ever
   * spend ÷ result of ONE family; there is no figure across families. `roas` is the sales family's, over
   * `roas_campaigns` of its `sales_campaigns` (those with both revenue and spend).
   */
  by_objective?: ObjectiveResultBlock[]
  timeseries: Array<Record<string, unknown> & { date: string }>
  freshness: { last_synced_at: string | null }
}

export function fetchAgencyOverview(range?: { from: string; to: string }, compare?: { from: string; to: string } | null): Promise<AgencyOverview> {
  // DATE-RANGE-001 — a chosen comparison (last year, or two dates) replaces the default «same length before».
  const qs = range ? `?from=${range.from}&to=${range.to}${compare ? `&compare_from=${compare.from}&compare_to=${compare.to}` : ''}` : ''

  return getData<AgencyOverview>(`/agency/overview${qs}`)
}
