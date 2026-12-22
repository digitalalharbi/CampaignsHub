import { patchData, ensureCsrfCookie, getData, getEnvelope, postData, putData } from '@/lib/api/client'
import { api } from '@/lib/api/client'
import type { ApiEnvelope } from '@/lib/api/types'
import type { ProjectLifecycleStatus } from '@/lib/projectLifecycle'
import type { SpendReading } from '@/lib/money/fx'

/**
 * PROJECT-LIST-SURFACE-001 §10 — the facts a card needs to be worth reading.
 *
 * Present on the LISTING only. `show` returns a project without one, so the field is optional and a
 * consumer that has not asked for a list cannot mistake «not requested» for «nothing to report».
 */
export interface ProjectSummary {
  /** Actively bound advertising accounts — never the tenant's whole inventory. */
  accounts: number
  /** The platforms this project actually reads, alphabetical so two loads agree. */
  providers: string[]
  /** The newest sync among THIS project's bound accounts, or null when none has ever reported. */
  data_last_synced_at: string | null
  /** GA4-HEALTH-001 — the store measurement's health: read lately, stale, or failed; when it was read; the platforms' gap as a share. Null with no property. */
  ga4?: { state: 'connected' | 'stale' | 'failed'; last_read_at: string | null; gap_share: number | null } | null
  team_members: number
  /**
   * Campaigns running in this project — canonical rows, not a guess from metrics.
   *
   * Accounts say what it is CONNECTED to; this says what is actually running in it. A directory
   * that shows the first without the second cannot tell a client being managed from one that was
   * set up and forgotten. Optional, because an older cached response has no such key and a row that
   * throws on a missing field takes the page down the first time one is replayed.
   */
  campaigns?: number
  /**
   * Three named states, never a score: nothing bound, bound and never heard from, or quiet too long.
   * Each one names something to go and do — which is what a badge has to do to stay worth seeing.
   */
  attention: 'no_accounts' | 'never_synced' | 'stale' | null
}

export interface Project {
  id: string
  client_workspace_id: string
  /** PROJECT-LIFECYCLE-001 §8 — the client's name, on the listing (every portal). */
  client_name?: string | null
  name: string
  status: string
  /** PROJECT-LIFECYCLE-001 — the stored lifecycle state; `status` is the display one (may derive «onboarding»). */
  lifecycle_status?: ProjectLifecycleStatus
  archived_at?: string | null
  previous_status?: ProjectLifecycleStatus | null
  purge_after?: string | null
  setup_completion: number
  account_manager_id: number | null
  created_at: string | null
  summary?: ProjectSummary
}

export interface ClientWorkspace {
  id: string
  name: string
  mode: string
  status: string
  projects_count?: number
  /** CLIENT-SWITCHER-LOGO-001 — the client's own logo (never the agency's in its place); null draws its initial. */
  logo_url?: string | null
  /** CLIENT-NAME-ONE-001 — set only on the list that includes archived clients. */
  archived_at?: string | null
}

export interface ExternalAccount {
  id: string
  account_type: string
  external_id: string
  name: string
  currency: string | null
  timezone: string | null
  last_synced_at: string | null
  connection_status: string | null
}

export interface Binding {
  id: string
  purpose: string
  provider: string
  is_primary: boolean
  is_active: boolean
  account: ExternalAccount | null
  created_at: string | null
  /** PROJECT-LIFECYCLE-001 §8 — other projects this account is ALSO actively linked to («مشترك»). Absent from an older server. */
  shared_with?: { id: string; name: string }[]
  /** SHARED-ACCOUNT-PROJECTS-001 — `home`: shares some campaigns out; `shared`: receives only the campaigns it picked. */
  shared_role?: 'home' | 'shared' | null
  /** For a `shared` binding: how many campaigns (and name rules) it picked; 0 means it receives nothing yet. */
  shared_campaigns?: number | null
}

/**
 * INTEGRATION-PRIMARY-ACCOUNT-001 — say which project this account's data belongs to.
 *
 * `is_primary` is not a preference. An account can be bound to several projects, and the server
 * decides which one OWNS its rows by that flag — so this is the control that settles the
 * account-scope chain for every sync the account feeds.
 *
 * A PUT because it is idempotent: naming the same account twice is the same decision. The server
 * clears the flag on the account's other bindings in the same transaction, so there is never a
 * moment with two owners or none.
 */
export async function setPrimaryAccount(projectId: string, externalAccountId: string): Promise<void> {
  await ensureCsrfCookie()
  await putData(`/projects/${projectId}/integrations/primary`, { external_account_id: externalAccountId })
}

export interface ProjectTask {
  id: string
  title: string
  status: string
  priority: string
  is_overdue: boolean
}

export function listProjects(includeArchived = false): Promise<Project[]> {
  return getData<Project[]>(`/projects${includeArchived ? '?include_archived=1' : ''}`)
}

/**
 * Create a project.
 *
 * `client_workspace_id` is OPTIONAL — PROJECT-CREATE-WORKSPACE-001. A client workspace is an agency's
 * client, and an advertiser running their own campaigns has none; requiring one made project creation
 * impossible for them, which the connection wizard worked around with `workspaces[0]` and which
 * reached production as «حدث خطأ غير متوقع.»
 *
 * Omit it and the server resolves the advertiser's own container, or answers 422 naming this field
 * when the choice is genuinely the customer's — which is a question the interface can ask, rather
 * than a guess either side makes on their behalf.
 */
export async function createProject(input: { client_workspace_id?: string; name: string }): Promise<Project> {
  await ensureCsrfCookie()
  return postData<Project>('/projects', input)
}

export async function updateProject(
  projectId: string,
  input: { name?: string; status?: string; setup_completion?: number },
): Promise<Project> {
  await ensureCsrfCookie()
  const res = await api.patch<ApiEnvelope<Project>>(`/projects/${projectId}`, input)
  return res.data.data
}

export async function projectAction(
  projectId: string,
  action: 'archive' | 'restore' | 'pause' | 'resume' | 'clone',
): Promise<Project> {
  await ensureCsrfCookie()
  // PROJECT-LIFECYCLE-001 — un-archiving needs the explicit confirmation server-side (the restore window is N2's).
  return postData<Project>(`/projects/${projectId}/${action}`, action === 'restore' ? { confirm: true } : undefined)
}

export async function archiveProject(projectId: string): Promise<Project> {
  return projectAction(projectId, 'archive')
}

/**
 * PROJECT-DELETE-001 — what «حذف المشروع» will reach, asked before anything is reached.
 *
 * A confirmation dialog that can only say «Are you sure?» is asking a question nobody can answer
 * about a project: the interesting part is which of the rungs around it move with it, and two of
 * those rungs — the authorisation and the advertising account — are SHARED with other clients. The
 * server counts what it is about to touch and states the two guarantees it keeps, so the dialog
 * describes the code rather than a translator's belief about it.
 */
export interface ProjectDeletionImpact {
  project: { id: string; name: string; status: string; client: string | null }
  counts: {
    integration_bindings: number
    campaigns: number
    ad_sets: number
    ads: number
    creatives: number
    reports: number
    report_exports: number
    tasks: number
    team_members: number
    metric_rows: number
    report_schedules: number
    active_shares: number
    /** FORMS-PDPL-001 — published lead forms and live conversion destinations the deletion switches off. Absent from an older server. */
    live_forms?: number
    live_conversion_destinations?: number
  }
  /** Always false — deleting one consumer of an authorisation must not revoke it for the others. */
  revokes_provider_authorisation: boolean
  /** Always false — the ad account belongs to the platform and to the tenant's inventory, never here. */
  deletes_advertising_accounts: boolean
}

/**
 * PORTFOLIO-SCOPE-001 — the agency-wide answer, asked for by name.
 *
 * Its own endpoint, because choosing the portfolio is a decision and the URL is where that decision
 * is recorded. A portfolio served from the project endpoint with the id left out would be the
 * fallback the whole unit forbids: nobody would have chosen it, and no surface downstream — including
 * the one drawing the heading — could tell it from a project nobody picked.
 */
export interface PortfolioOverview {
  /** Always `portfolio`. Carried in the payload so a caller cannot draw it as one project's figures. */
  scope: 'portfolio'
  period: { from: string; to: string }
  projects: {
    total: number
    by_status: Record<string, number>
    items: Array<{
      id: string
      name: string
      status: string
      client_workspace_id: string
      /** Whose project it is, readable. Null only if the workspace row is gone. */
      client_name: string | null
      accounts: number
      providers: string[]
      data_last_synced_at: string | null
      attention: 'no_accounts' | 'never_synced' | 'stale' | null
    }>
  }
  spend: {
    /** One entry per currency. There is deliberately no total — see `comparable`. */
    by_currency: Array<{ currency: string; spend: number; projects: number }>
    /**
     * Whether a single total would mean anything.
     *
     * 100 SAR beside 100 USD is not 200, and the sum is worse than useless because it looks precise.
     * The server offers no `total` key at all, so there is nothing here to print by accident.
     */
    comparable: boolean
    /** PROJECT-LIFECYCLE-001 §7 — the shared aggregation's reading: what was excluded (no rate, named) and old rates used. */
    reading?: SpendReading
  }
  attention: { total: number; by_state: Record<string, number> }
  /**
   * PORTFOLIO-VISUAL-001 §9 — what HAPPENED and where it came from, per currency.
   *
   * Per currency for the same reason the totals are: a line whose points are two currencies added
   * together is a shape, not a measurement. A day with no row is ABSENT from `points` rather than
   * drawn as zero — a missing measurement is not a measured nothing, and on a portfolio the usual
   * cause is a sync that has not landed.
   */
  trend: {
    by_currency: Array<{ currency: string; points: Array<{ date: string; spend: number }> }>
  }
  /** Ranked, so «who moved it» is answered by the first rows rather than by reading all of them. */
  contribution: {
    by_currency: Array<{ currency: string; projects: Array<{ id: string; name: string; spend: number }> }>
  }
  /** Canonical campaign rows, so «spend but no campaign» is a state the page can show honestly. */
  campaigns: { total: number; by_project: Record<string, number> }
}

export function fetchPortfolioOverview(range?: { from: string; to: string }, clientId?: string | null): Promise<PortfolioOverview> {
  const params = new URLSearchParams({ ...(range ?? {}), ...(clientId ? { client_id: clientId } : {}) }).toString()
  const qs = params === '' ? '' : `?${params}`

  return getData<PortfolioOverview>(`/portfolio/overview${qs}`)
}

export function fetchProjectDeletionImpact(projectId: string): Promise<ProjectDeletionImpact> {
  return getData<ProjectDeletionImpact>(`/projects/${projectId}/deletion-impact`)
}

/**
 * Delete a project, naming it.
 *
 * The typed name travels to the SERVER and is checked there. A confirmation the browser enforces is
 * a confirmation an API call skips, and this is the request that cannot be taken back.
 */
export async function deleteProject(projectId: string, confirmName: string): Promise<ProjectDeletionImpact> {
  await ensureCsrfCookie()
  const res = await api.delete<ApiEnvelope<ProjectDeletionImpact>>(`/projects/${projectId}`, {
    data: { confirm_name: confirmName },
  })
  return res.data.data
}

export interface TenantUser {
  id: number
  name: string
  email: string
}

export function listUsers(): Promise<TenantUser[]> {
  return getData<TenantUser[]>('/users')
}

export interface ProjectMember {
  id: string
  user_id: number
  name: string | null
  email: string | null
  role: string
  status: string
  /** MEMBER-VISIBILITY-001 — capabilities this membership withholds (e.g. `money.view`); absent from an older server. */
  denied?: string[]
}

/** MEMBER-VISIBILITY-001 — change what one membership withholds; the server subtracts it from the role. */
export async function updateProjectMember(projectId: string, membershipId: string, input: { denied: string[] }): Promise<{ id: string }> {
  await ensureCsrfCookie()
  return patchData(`/projects/${projectId}/team/${membershipId}`, input)
}

/** MEMBER-VISIBILITY-001 — what one member may actually do here, resolved by the server's one authorisation engine. */
export interface MemberEffective {
  id: string
  role: string
  denied: string[]
  effective: string[]
  withheld: string[]
}

export function fetchMemberEffective(projectId: string, membershipId: string): Promise<MemberEffective> {
  return getData<MemberEffective>(`/projects/${projectId}/team/${membershipId}/effective`)
}

export function listProjectTeam(projectId: string): Promise<ProjectMember[]> {
  return getData<ProjectMember[]>(`/projects/${projectId}/team`)
}

export async function addProjectMember(
  projectId: string,
  input: { user_id: number; role: string },
): Promise<{ id: string; role: string }> {
  await ensureCsrfCookie()
  return postData(`/projects/${projectId}/team`, input)
}

export async function removeProjectMember(projectId: string, membershipId: string): Promise<null> {
  await ensureCsrfCookie()
  const res = await api.delete<ApiEnvelope<null>>(`/projects/${projectId}/team/${membershipId}`)
  return res.data.data
}

export interface ProjectTaskCard {
  tasks: ProjectTask[]
  /** How many the project actually has, so a card showing five never reads as a project with five. */
  total: number
}

/**
 * Project-scoped tasks (change when the active project changes).
 *
 * TASKS-LEDGER-001 — the tasks endpoint is paginated now, and this is a CARD, not the ledger. It
 * asks for a handful deliberately and is told the total, because a list that quietly stops at the
 * page boundary is indistinguishable from a project with that many tasks.
 */
export async function listProjectTasks(projectId: string): Promise<ProjectTaskCard> {
  const res = await getEnvelope<ProjectTask[]>(`/projects/${projectId}/tasks?per_page=5`)
  const tasks = res.data ?? []

  return { tasks, total: Number((res.meta as { total?: number } | undefined)?.total ?? tasks.length) }
}

/** CLIENT-NAME-ONE-001 — the live clients only: an archived client is not a choice in any picker. */
export function listClientWorkspaces(): Promise<ClientWorkspace[]> {
  return getData<ClientWorkspace[]>('/client-workspaces')
}

/** Every client, archived ones included — only for a page that shows the archive (the clients portfolio's logos). */
export function listClientWorkspacesWithArchived(): Promise<ClientWorkspace[]> {
  return getData<ClientWorkspace[]>('/client-workspaces?include_archived=1')
}

/** Bindings for a specific project (project-scoped on the server). */
export function listProjectBindings(projectId: string): Promise<Binding[]> {
  return getData<Binding[]>(`/projects/${projectId}/integrations`)
}

export interface ConnectResult {
  connection: { id: string; name: string; status: string }
  accounts: ExternalAccount[]
}

export async function connectSandbox(projectId: string): Promise<ConnectResult> {
  await ensureCsrfCookie()
  return postData<ConnectResult>(`/projects/${projectId}/integrations/connect`)
}

export async function bindAccount(
  projectId: string,
  input: { external_account_id: string; purpose: string; confirm?: boolean },
): Promise<Binding> {
  await ensureCsrfCookie()
  const res = await api.post<ApiEnvelope<Binding>>(`/projects/${projectId}/integrations/bindings`, input)
  return res.data.data
}

export async function syncBinding(projectId: string, bindingId: string): Promise<{ status: string; records: number }> {
  await ensureCsrfCookie()
  return postData(`/projects/${projectId}/integrations/bindings/${bindingId}/sync`)
}

export async function detachBinding(projectId: string, bindingId: string): Promise<null> {
  await ensureCsrfCookie()
  const res = await api.delete<ApiEnvelope<null>>(`/projects/${projectId}/integrations/bindings/${bindingId}`)
  return res.data.data
}

/**
 * SYNC-001 — one row per attempt the pipeline made for this project's accounts.
 *
 * `provider_rows`, `parsed_rows` and `mapped_rows` are NULLABLE on purpose: the migration that added
 * them says a 0 would be a claim about a stage that never reported. A reader must be able to tell
 * «the provider returned nothing» from «we never got that far», so the type keeps the distinction.
 */
export interface SyncRun {
  id: string
  provider: string
  status: string
  trigger: string | null
  account: string | null
  account_external_id: string | null
  window_start: string | null
  window_end: string | null
  provider_rows: number | null
  parsed_rows: number | null
  mapped_rows: number | null
  metrics_imported: number
  duration_seconds: number | null
  attempts: number
  started_at: string | null
  finished_at: string | null
  error: string | null
  /** X-NO-ACTIVITY-001 — success where every stored figure was zero. */
  no_activity?: boolean
  is_demo: boolean
  /** §8 — consecutive identical answers are said once, with how many times they were said. */
  repeats: number
  repeats_since: string | null
}

export interface SyncRunLog {
  runs: SyncRun[]
  summary: Record<string, number>
  /** Every run that matched, not the page of them below — OPS-LEDGER-001. */
  runs_total: number
  runs_withheld: number
}

export function listSyncRuns(projectId: string): Promise<SyncRunLog> {
  return getData<SyncRunLog>(`/projects/${projectId}/sync-runs`)
}
