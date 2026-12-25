import { ensureCsrfCookie, getData, postData, putData } from '@/lib/api/client'

/**
 * The states one of the ad platforms can honestly be in, as a TENANT sees them (INTEG-UI-001).
 *
 * `disconnected` is not a failure: the platform is configured and simply nobody has authorised it
 * yet. Collapsing it into `awaiting_credentials` — the shape this page had before — told an operator
 * to go and find keys that were already provisioned.
 *
 * `unavailable` (PROVCFG-001) is the provider the platform operator has taken out of service. It is
 * kept apart from `awaiting_credentials` in the DATA even though the page says the same sentence for
 * both, because they are different facts and a future surface may need to tell them apart — one is
 * a setup that has not happened, the other a decision that has.
 */
export type PlatformState =
  | 'connected' | 'syncing' | 'error' | 'awaiting_credentials' | 'unavailable' | 'disconnected' | 'revoked'

/**
 * INTEGRATION-DATASOURCE-WIZARD-001 §16 — the authorisation truth. Says nothing about data.
 *
 * Separate from {@link SyncState} because the product spent a release answering both questions with
 * one word, and on Production the wrong one won: a stale `running` row outranked a refused Meta
 * grant, so the card announced «المزامنة جارية الآن» and hid the Reconnect button the same card was
 * asking the reader to press. Two fields cannot do that to each other.
 */
export type ConnectionState =
  | 'NOT_CONNECTED' | 'AWAITING_CREDENTIALS' | 'CONNECTED' | 'REAUTH_REQUIRED' | 'REVOKED'

/** The data truth. Says nothing about authorisation. */
export type SyncState = 'NEVER_SYNCED' | 'QUEUED' | 'SYNCING' | 'SUCCEEDED' | 'FAILED'

export interface Connector {
  key: string
  label: string
  status: 'awaiting_credentials' | 'connected' | 'error' | 'disconnected'
  ad_account_id: string | null
  last_synced_at: string | null
  last_sync_error: string | null
  /**
   * Which KIND of thing this is — INTEG-STORES-001.
   *
   * A store carries no `ad_account_id` and none of the five ad-platform states, so it must not be
   * rendered as an ad platform: an ad-platform card with those fields empty reads as a platform that
   * failed to connect, which is a worse lie than the store being absent was.
   */
  kind?: 'advertising' | 'commerce'
  /** Present only for the six ad platforms; the sandbox and analytics connectors keep the old shape. */
  is_ad_platform?: boolean
  state?: PlatformState
  /**
   * The two independent truths, which `state` above collapses into one word.
   *
   * `state` is kept — it is what the older surfaces read and it is still the right shape for a card
   * that shows a single chip. Anything that needs to show «the authorisation is refused» AND «the
   * last run failed» at the same time reads these instead, and neither can hide the other.
   */
  connection_state?: ConnectionState
  sync_state?: SyncState
  /*
   * There is deliberately no `missing` here any more. The list of absent SYSTEM credentials was being
   * served to tenants, and it is an instruction for `/admin` addressed to the wrong reader — see the
   * doc block on `IntegrationsPage`.
   */
  accounts?: number
  connection_error?: string | null
  token_expires_at?: string | null
  /** When DATA last arrived, which is the question a customer is actually asking. */
  data_last_synced_at?: string | null
  /**
   * INTEGRATION-SYNC-VISIBILITY-001 — when it will update itself next, or null.
   *
   * Null is not «unknown»: it means this connection is not going to sync — revoked, erroring, or
   * with no account bound — and the card says which. A time here over a connection that needs
   * re-authorising would be the most confident kind of wrong.
   */
  next_sync_at?: string | null
}

export function listConnectors(): Promise<Connector[]> {
  return getData<Connector[]>('/integrations')
}

export async function connectConnector(key: string): Promise<{ key: string; status: string }> {
  await ensureCsrfCookie()
  return postData<{ key: string; status: string }>(`/integrations/${key}/connect`)
}

/**
 * Ask where to send the customer to authorise us.
 *
 * The URL is returned rather than followed by the server, because this call is a `fetch`: a 302 to
 * facebook.com would be followed by the fetch and swallowed, and the customer would sit on a page
 * where nothing happened. The caller navigates.
 */
/**
 * Begin the customer's own authorisation (CONNECT-001).
 *
 * `clientWorkspaceId` is the `→ Client` link in the chain the architecture requires:
 *
 *     system provider configuration → user OAuth consent → external account → client → project
 *
 * It travels inside the single-use `state`, never in the callback's query string, so the workspace an
 * account lands in is the one chosen HERE by an authenticated member — not one a returning browser
 * could name for itself.
 */
export async function startPlatformOAuth(
  provider: string,
  clientWorkspaceId?: string | null,
  /*
   * INTEGRATION-DATASOURCE-WIZARD-001 §17 — the DESTINATION, decided before the consent screen.
   *
   * «Which client are these accounts for» is asked once, on the way in. It rides the verified state
   * across the provider and comes back on the callback, so the account picker opens with a client
   * already in hand instead of asking for one as a fourth step after the fact.
   */
  projectId?: string | null,
  /** META-SAAS-APP-001 — which Meta app issues this connection; absent = the platform's choice for new connections. */
  appProfile?: 'live' | 'saas' | null,
  /**
   * INTEG-PROJECT-LINK-001 — which portal's PROJECT PAGE the journey returns to. A place to land, not a
   * permission: the project itself rides the server's single-use state.
   */
  returnPortal?: 'app' | 'agency' | null,
): Promise<{ authorization_url: string }> {
  await ensureCsrfCookie()
  return postData<{ authorization_url: string }>(`/integrations/${provider}/oauth/start`, {
    ...(clientWorkspaceId ? { client_workspace_id: clientWorkspaceId } : {}),
    ...(projectId ? { project_id: projectId } : {}),
    ...(appProfile ? { app_profile: appProfile } : {}),
    ...(returnPortal ? { return_portal: returnPortal } : {}),
  })
}

/**
 * META-MULTI-APP-001 — reconnect an EXISTING Meta connection through the primary app, all-or-nothing.
 *
 * Starting writes nothing. `keeps_own_app` + `reason` say why the connection stays on its own app while the SaaS app is not primary.
 */
export async function startMetaReconnect(
  connectionId: string,
): Promise<{ authorization_url: string; app_profile: 'live' | 'saas'; keeps_own_app: boolean; reason: string | null }> {
  await ensureCsrfCookie()
  return postData(`/integrations/meta/connections/${connectionId}/reconnect`, {})
}

/** META-SAAS-APP-001 — which Meta apps a new connection may be issued by (no credential is named). */
/** META-SAAS-APP-001 — `test_workspace`: this tenant is the isolated SaaS test workspace, which connects through the SaaS app only. */
export interface MetaApps { default: 'live' | 'saas'; test_workspace?: boolean; apps: Array<{ key: 'live' | 'saas'; available: boolean; reason?: string | null }> }
export const fetchMetaApps = () => getData<MetaApps>('/integrations/meta/apps')

/**
 * INTEG-APIKEY-001 — connect a provider the advertiser holds their own key for.
 *
 * No redirect and no return trip: the key is posted from inside this session and the answer IS the
 * outcome. What comes back names the connection and how many ad accounts the key could list, so the
 * flow continues straight into the account step instead of landing on a page and asking the reader
 * to find their way back.
 *
 * The key is never stored by this client, never put in the URL, and never read back — what returns
 * is its last four characters, which is enough to recognise and useless to reuse.
 */
export async function connectWithApiKey(
  provider: string,
  apiKey: string,
  projectId?: string | null,
): Promise<{ provider: string; connection: string; accounts: number; key_hint: string }> {
  await ensureCsrfCookie()
  return postData<{ provider: string; connection: string; accounts: number; key_hint: string }>(
    `/integrations/${provider}/api-key/connect`,
    { api_key: apiKey, ...(projectId ? { project_id: projectId } : {}) },
  )
}

/*
 * ORCH-100 — the connection wizard's reads.
 *
 * These four are what turns «authorised» into «connected». An authorisation produces an INVENTORY —
 * the live Snapchat consent produced 309 ad accounts — and none of it feeds a project until somebody
 * chooses. Everything below is a read; the only write is the confirm, which goes through the
 * project's own transactional bind endpoint.
 */

export type WizardState =
  | 'authorized_no_accounts' | 'needs_selection' | 'first_sync_pending' | 'active' | 'access_revoked'

/** RUNTIME-100 §31 — what one connection's accounts add up to, as counts rather than one badge. */
export interface ConnectionHealthSummary {
  connected: number
  healthy: number
  /*
   * CONNECTION HEALTH ≠ DATA HEALTH — accounts that synced and stored nothing.
   *
   * Neither healthy nor needing attention: the authorisation works and there is nothing to repair,
   * and this is the number that answers «why is Meta connected but not in my KPIs?».
   */
  no_data?: number
  pending_first_sync: number
  needs_attention: number
  states: Record<string, number>
}

export interface ConnectionWizard {
  state: WizardState
  discovered: number
  assigned: number
  synced: number
  has_parent: boolean
  resumable: boolean
  next_step: 'parent' | 'accounts' | 'sync' | 'reconnect' | null
  /**
   * INTEGRATION-DATASOURCE-WIZARD-001 §14 — what a READER is told, decided by the server.
   *
   * `state` is a fact about the record; this is the word for it, and it is mapped in one place so
   * three surfaces cannot invent three vocabularies for one connection. Optional so a payload
   * written before it existed still renders.
   */
  connection_state?: ConnectionState
  sync_state?: SyncState
  user_state?: 'NOT_CONNECTED' | 'AUTH_REQUIRED' | 'ACCOUNT_SELECTION_REQUIRED' | 'SYNCING' | 'HEALTHY' | 'NO_DATA' | 'ATTENTION_REQUIRED' | 'REAUTH_REQUIRED'
  /**
   * WHY re-authorising is being asked for — META-INSIGHTS-GRANT-001.
   *
   * `REAUTH_REQUIRED` is one button and two situations. A withdrawn authorisation and an ad account
   * whose owner never granted `ads_read` both need the same press and need two different sentences,
   * and only one of them is something the customer can go and fix in Business Manager.
   */
  reauth_reason?: 'insights_not_authorised' | null
  /** The grant as recorded at authorisation, so «what did we actually get?» has an answer. */
  granted_scopes?: string[]
  /** When the provider last refused to read insights, or null. */
  insights_denied_at?: string | null
  /** What this connection's accounts add up to, so the card can stop claiming one state for all of them. */
  health?: ConnectionHealthSummary
}

export interface HierarchyParent {
  external_id: string
  /**
   * The provider's own name for it, or NULL when the provider never gave us one.
   *
   * Null rather than «fall back to the id» — RUNTIME-100 §5. An id rendered as a name claims the
   * provider called it that; the live Snapchat connection's 309 accounts were catalogued before this
   * product recorded organisation names, and the id-as-label fallback is exactly why production shows
   * a column of UUIDs. Saying «الاسم غير متاح» is true, and it points at the refresh that fixes it.
   */
  name: string | null
  account_count: number
}

export interface DiscoveredAccount {
  id: string
  external_id: string
  name: string
  parent_external_id: string | null
  parent_name: string | null
  currency: string | null
  timezone: string | null
  /**
   * How this ACCOUNT is doing — RUNTIME-100 §31.
   *
   * Per account rather than per provider, because ten accounts behind one authorisation with one
   * whose access was withdrawn used to render as a single green «متصل», and that one account is the
   * only fact on the card anybody needed.
   */
  /**
   * `insights_not_authorised` is an ASSET grant, not a failure to retry — META-INSIGHTS-GRANT-001.
   *
   * Meta decides `ads_read` per ad account in Business Manager, so one authorisation can hold this
   * account refused and its siblings working. It is listed beside the others rather than folded into
   * `failed` because the next action is different and specific: grant the scope on that asset.
   */
  health?: 'not_connected' | 'revoked' | 'access_lost' | 'failed' | 'insights_not_authorised' | 'currency_unknown' | 'pending_first_sync' | 'delayed' | 'no_data' | 'healthy'
  /** We TRIED. Distinct from `last_synced_at`, which is only written when data really arrives. */
  last_sync_attempt_at?: string | null
  /** Why it did not work, as a category — the thing that decides who has to act. */
  last_sync_error_category?: string | null
  /** When we will ask again, so «it is old» can be answered with «and it refreshes at 03:30». */
  next_sync_at?: string | null
  status: string
  assigned_project_id: string | null
  assigned: boolean
  /** Null until data has really arrived — discovery is not a sync. */
  last_synced_at: string | null
  access_lost_at: string | null
}

export interface ConnectionHierarchy {
  connection: {
    id: string
    provider: string
    label: string
    label_ar: string
    status: string
    client_workspace_id: string | null
  }
  has_parent: boolean
  parent_label: { key: string; label: string; labelAr: string } | null
  parents: HierarchyParent[]
  discovered_count: number
  assigned_count: number
  wizard: ConnectionWizard
}

export interface PlanUsage {
  limit: number | null
  used: number
  remaining: number | null
}

export function fetchConnectionHierarchy(connectionId: string): Promise<ConnectionHierarchy> {
  return getData<ConnectionHierarchy>(`/connections/${connectionId}/hierarchy`)
}

/** One page of discovered accounts, narrowed by parent and search — never the whole inventory. */
export function fetchDiscoveredAccounts(
  connectionId: string,
  params: { parent?: string | null; q?: string | null; page?: number; perPage?: number } = {},
): Promise<{ accounts: DiscoveredAccount[]; meta: { total: number; per_page: number; current_page: number; last_page: number } }> {
  const query = new URLSearchParams()
  if (params.parent) query.set('parent', params.parent)
  if (params.q) query.set('q', params.q)
  if (params.page) query.set('page', String(params.page))
  query.set('per_page', String(params.perPage ?? 25))

  return getData(`/connections/${connectionId}/accounts?${query.toString()}`)
}

/** What the plan has left, readable BEFORE anything is bound, for the review step. */
export function fetchPlanUsage(): Promise<Record<string, PlanUsage>> {
  return getData<Record<string, PlanUsage>>('/plan-usage')
}

export interface ResumableConnection extends ConnectionWizard {
  connection: { id: string; provider: string; label: string; label_ar: string; client_workspace_id: string | null }
}

export function fetchResumableConnections(): Promise<{
  connections: ResumableConnection[]
  resumable: ResumableConnection[]
}> {
  return getData('/connections/resumable')
}

/**
 * Connect one discovered account to a project.
 *
 * The transactional path: the quota is counted under a lock and the workspace fence is applied
 * server-side, so a refusal here is authoritative rather than advisory.
 */
export async function bindAccountToProject(
  projectId: string,
  externalAccountId: string,
): Promise<unknown> {
  await ensureCsrfCookie()
  return postData(`/projects/${projectId}/integrations/bindings`, {
    external_account_id: externalAccountId,
    purpose: 'advertising',
  })
}

/**
 * Confirm a WHOLE selection — RUNTIME-100 §10.
 *
 * The wizard used to call `bindAccountToProject` once per ticked account, which is not one decision
 * but a sequence of them: a plan with room for eight left somebody who chose ten with eight accounts
 * connected, two refusals, and nothing to undo — the server had done exactly as asked each time.
 *
 * One call, one transaction, all or nothing. The first sync starts on the server once it commits, so
 * there is nothing further for the interface to trigger.
 */
export async function confirmAccountSelection(input: {
  projectId: string
  connectionId: string
  externalAccountIds: string[]
  primaryExternalAccountId?: string
}): Promise<{ connected: number }> {
  await ensureCsrfCookie()
  return postData(`/projects/${input.projectId}/integrations/bindings/batch`, {
    connection_id: input.connectionId,
    external_account_ids: input.externalAccountIds,
    purpose: 'advertising',
    primary_external_account_id: input.primaryExternalAccountId ?? null,
  })
}

export interface ProjectBinding {
  id: string
  provider: string
  is_active: boolean
  /** `connection_id` is the authorisation the account came through (ACCOUNT-SELECTION-SCOPE-001). */
  account: { id: string; external_id: string; name: string; connection_id?: string } | null
}

/**
 * What this project holds right now — the starting point «Manage accounts» opens on.
 *
 * The picker needs it before the first page of the catalogue loads: a bound account on page four
 * must open ticked, and a selection seeded from whatever page happens to be on screen would silently
 * unbind everything the reader has not scrolled to.
 */
export function listProjectBindings(projectId: string): Promise<ProjectBinding[]> {
  return getData<ProjectBinding[]>(`/projects/${projectId}/integrations`)
}

/**
 * INTEGRATION-DATASOURCE-WIZARD-001 §8 — «Manage accounts» sends the DESIRED SET.
 *
 * Not «add these and remove those»: that describes a state the browser read some seconds ago, and
 * two operators managing the same project would each undo the other's change. The server compares
 * the desired set with what is bound now and returns the diff it applied, so sending the same set
 * twice is the same decision and changes nothing the second time.
 *
 * An EMPTY list is a legitimate answer here — «this project keeps none of them» — and is refused by
 * `confirmAccountSelection`, which answers a different question: which accounts shall this project
 * START with.
 *
 * It asks for no new authorisation: the token that discovered these accounts is the token that
 * binds them.
 */
export async function applyAccountSelection(input: {
  projectId: string
  connectionId: string
  externalAccountIds: string[]
}): Promise<{ added: string[]; unchanged: string[]; removed: string[] }> {
  await ensureCsrfCookie()
  return putData(`/projects/${input.projectId}/integrations/selection`, {
    connection_id: input.connectionId,
    external_account_ids: input.externalAccountIds,
    purpose: 'advertising',
  })
}

/**
 * Re-read this connection's catalogue with the token already held — RUNTIME-100 §5.
 *
 * No second consent screen. The live Snapchat connection shows organisation UUIDs where names
 * belong because its 309 accounts were catalogued before the product recorded `parent_name`; the
 * authorisation never lapsed, so repairing our own omission must not cost the customer a re-auth.
 */
export async function refreshDiscoveredAccounts(connectionId: string): Promise<{
  discovered: number
  created: number
  named: number
  access_lost: number
  /** GADS-DISCOVERY-PARTIAL-001 — accessible customers the provider refused, each with its own reason. */
  inaccessible?: number
  warnings?: Array<{ customer: string; reason: string }>
}> {
  await ensureCsrfCookie()
  return postData(`/connections/${connectionId}/refresh`)
}

/**
 * COMMAND-CENTER §26 — end the authorisation, and say what that costs before it happens.
 *
 * Not a local flag. The server marks the connection revoked AND disables every project binding that
 * used any of its accounts, across every project — because leaving them active would leave projects
 * pointing at a source nothing can read, reporting a stale number as a current one.
 *
 * That is why the caller must confirm with the count in front of them: «قطع الاتصال» sounds like
 * undoing a setting and is actually the end of the data flow for however many accounts.
 */
export async function revokeConnection(connectionId: string): Promise<{ status: string }> {
  await ensureCsrfCookie()
  return postData(`/connections/${connectionId}/revoke`)
}

// ── The tenant's discovered accounts ─────────────────────────────────────────────────────────────

/**
 * INTEG-RUNTIME §3 §5 — one account, and the one thing that is true of it.
 *
 * `is_linked` is read on the server from `ProjectIntegrationBinding` where `is_active`. There is no
 * curation state here and there must not be: an earlier cut carried discovered / enabled / excluded
 * as well, and «enabled» named a decision that changed nothing — it did not sync, attach or cost a
 * quota slot. Only the binding ever did.
 */
export interface AccountRow {
  id: string
  provider: string
  provider_label: string
  account_type: 'ad_account' | 'store'
  account_type_label: string
  /** What to READ. Never an identifier — the server substitutes words when the provider gave none. */
  name: string
  /** What to MATCH against the provider's own console. Always the raw external id. */
  reference: string
  named_by_provider: boolean
  parent_name: string | null
  parent_external_id: string | null
  currency: string | null
  timezone: string | null
  connection_id: string
  connection_name: string | null
  is_linked: boolean
  assigned_project_id: string | null
  /** The project's NAME. An id is not an answer to «where does this go». */
  assigned_project_name: string | null
  /** Null where nothing has ever tried to sync — an absent badge, never a green one. */
  health: string | null
  last_synced_at: string | null
  last_sync_attempt_at: string | null
  last_sync_error_category: string | null
  next_sync_at: string | null
  access_lost_at: string | null
  counts_toward_ad_account_quota: boolean
  /** INTEG-STATUS-MODEL-001 — the five independent statuses of this resource and its link. */
  statuses?: IntegrationStatuses | null
}

export type LinkFilter = 'linked' | 'unlinked'

export interface AccountsSummary {
  linked: number
  unlinked: number
  total: number
}

export interface AccountsPage {
  accounts: AccountRow[]
  /** Counts the WHOLE inventory, deliberately unaffected by the filters that cut the list. */
  summary: AccountsSummary
  meta: { total: number; per_page: number; current_page: number; last_page: number }
}

export interface AccountsQuery {
  provider?: string
  connection?: string
  account_type?: 'ad_account' | 'store'
  link?: LinkFilter
  /**
   * INTEGRATION-DATASOURCE-WIZARD-001 §17 — «this client's accounts».
   *
   * The estate's expanded row asks this endpoint rather than a second one, so the health, ordering
   * and paging a reader meets there are the ones they already know from the inventory.
   */
  project?: string
  q?: string
  page?: number
  per_page?: number
}

/**
 * INTEGRATION-UNLINK-001 — take ONE account off the project it feeds, by the account.
 *
 * The same deactivation «Manage accounts» performs: the history is kept, new data stops being filed under the project, and linking the
 * account again restores it. The provider authorisation is untouched.
 */
export const unlinkAccount = (projectId: string, accountId: string) =>
  postData<{ account_id: string; project_id: string; history_rows_kept: number }>(`/projects/${projectId}/integrations/accounts/${accountId}/unlink`, {})

/** INTEGRATION-ESTATE-001 — project-first: what feeds each project, in one glance. */
export interface EstateProject {
  project_id: string
  project_name: string
  providers: string[]
  accounts: number
  last_synced_at: string | null
  needs_attention: number
}
export const fetchEstate = () => getData<{ projects: EstateProject[] }>('/estate')

export function listAccounts(query: AccountsQuery = {}): Promise<AccountsPage> {
  const params = new URLSearchParams()
  Object.entries(query).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value))
  })

  return getData<AccountsPage>(`/accounts?${params.toString()}`)
}

/** One run as `MetricSyncRun::logRow()` states it — see `CampaignSyncRun`, which is the same shape. */
export interface AccountSyncRun {
  id: string
  provider: string
  status: string
  trigger: 'automatic' | 'manual' | 'backfill'
  /**
   * INTEG-RUNTIME §9 — what ASKED for this run, in the vocabulary a reader acts on.
   *
   * Finer than `trigger`, which only separates «a person» from «the schedule». The next move differs
   * for every value here: a failed `first_sync` is a setup that never worked, a failed `scheduled`
   * is something that used to work and stopped, and a failed `reconnect` is an authorisation
   * somebody has just renewed to no effect.
   */
  source?: 'first_sync' | 'manual' | 'scheduled' | 'reconnect' | 'backfill'
  /** When it was asked for, and how long it waited. Null on runs recorded before this was kept. */
  queued_at?: string | null
  waited_seconds?: number | null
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
  /** Consecutive identical runs this row stands for — see `CampaignSyncRun`. */
  repeats: number
  repeats_since: string | null
}

/**
 * OPS-LEDGER-001 — the log states how much history exists, not how much arrived.
 *
 * Two caps stand between a reader and an account's history: two hundred runs are read, collapsed,
 * then cut to fifty. An account synced every half hour passes two hundred runs in four days, so a
 * list that simply stops reads as «this is what it has been doing» rather than «this is the most
 * recent fifty».
 */
export function getAccountLogs(id: string): Promise<{
  account: AccountRow
  runs: AccountSyncRun[]
  runs_total?: number
  runs_withheld?: number
}> {
  return getData(`/accounts/${id}/logs`)
}

/**
 * INTEGRATION-FIRST-SYNC-VISIBILITY-001 — what the confirmation's first sync has done, for the
 * WHOLE selection.
 *
 * The dialog used to poll one account's log — the first of the selection — and say what that one run
 * did. For a single account it was right; for every other case it was a sentence about a stranger:
 * «اكتملت — ٩٣٦ صفًا» while the other four accounts of the same confirmation were still queued, or
 * refused. Somebody who ticks five accounts and presses «تأكيد الربط» asked one question.
 *
 * One request rather than five polls every two seconds, because the server can apply the rules once
 * and the browser cannot apply them at all without asking five times.
 */
export type FirstSyncAccountState =
  | 'queued' | 'running' | 'imported' | 'no_data' | 'partial' | 'failed' | 'awaiting_assignment'

export interface FirstSyncStatus {
  connection: { id: string; provider: string }
  since: string
  accounts: Array<{
    id: string
    external_id: string
    name: string
    state: FirstSyncAccountState
    rows: number
    error: string | null
    last_synced_at: string | null
  }>
  summary: {
    total: number
    queued: number
    running: number
    imported: number
    no_data: number
    partial: number
    failed: number
    awaiting_assignment: number
    rows: number
    /**
     * The ONLY success signal a caller may act on.
     *
     * A selection with one account still queued is not finished however good the other four look,
     * and refreshing the rest of the product on a premature `true` is the defect re-armed: the card
     * refetches the pre-sync world and stays there.
     */
    settled: boolean
    state: 'queued' | 'running' | 'imported' | 'no_data' | 'partial' | 'failed'
    succeeded: number
    needs_attention: number
  }
}

export function fetchFirstSyncStatus(
  connectionId: string,
  accountIds: string[],
  since: string,
): Promise<FirstSyncStatus> {
  const params = new URLSearchParams()
  for (const id of accountIds) params.append('accounts[]', id)
  params.append('since', since)

  return getData<FirstSyncStatus>(`/connections/${connectionId}/first-sync?${params.toString()}`)
}

/**
 * Queue a sync for ONE selected account, now.
 *
 * Goes through the project the account feeds — the same call the project page's «sync now» makes —
 * so there is one way to start a run and one place the server decides whether it may.
 */
export async function syncAccountNow(
  projectId: string,
  accountId: string,
): Promise<{ queued: boolean; will_fetch: boolean }> {
  await ensureCsrfCookie()
  return postData(`/projects/${projectId}/sync-runs`, { external_account_id: accountId })
}

/** A window the scheduled sweep will never cover — refused for an account no project owns. */
export async function backfillAccount(
  id: string,
  from: string,
  to: string,
): Promise<{ account_id: string; from: string; to: string; queued: boolean }> {
  await ensureCsrfCookie()
  return postData(`/accounts/${id}/backfill`, { from, to })
}


/**
 * INTEG-STATUS-MODEL-001 (contract §1.13) — one status, as the server states it.
 *
 * The words (`label_ar` / `label_en`) and the remedy (`action`) are the SERVER's: a surface that
 * retyped them would be a second vocabulary for the same fact. `state` is only read here to pick a
 * colour.
 */
export interface IntegrationStatus {
  state: string
  label_ar: string
  label_en: string
  since: string | null
  as_of: string | null
  /** A category code, never a provider's own message. */
  detail: string | null
  action: { code: string; label_ar: string; label_en: string } | null
}

/** The five, in the order the contract names them. None implies another; there is no combined «healthy». */
export const STATUS_DIMENSIONS = ['authorisation', 'binding', 'sync', 'freshness', 'error'] as const
export type StatusDimension = typeof STATUS_DIMENSIONS[number]
export type IntegrationStatuses = Record<StatusDimension, IntegrationStatus>

/**
 * INTEGRATION-DATASOURCE-WIZARD-001 §17 — the Connection Hub: one row per AUTHORISATION.
 *
 * Not one per provider. Two Meta authorisations — the agency's own and a client's, granted by two
 * different people — expire, fail and get reconnected independently, and the card that merged them
 * could not say which of the two had gone stale.
 */
export interface HubConnection {
  /** The ONE project a link journey opened this connection for; null or absent is a workspace-wide connection. */
  project_id?: string | null
  /** What the reader's projects read through this source, by name — what tells two rows of one platform apart. */
  accounts?: Array<{ id: string; name: string; organisation: string | null; external_id: string; currency: string | null; campaigns?: number }>
  /** Campaigns THIS reader's projects run through the linked accounts of this source. */
  campaigns?: number
  /** The stored status word. `disconnected` with a live link is listed in a project's space, to be linked again. */
  status?: string
  id: string
  provider: string
  label: string
  label_ar: string
  connection_name: string
  /** The CampaignsHub user who authorised it. Null is «nobody recorded it», never an invented email. */
  authorised_by: { name: string; email: string } | null
  /**
   * INTEG-PROVIDER-IDENTITY-001 — the PROVIDER login the grant was made with (Google / Meta / Snapchat…),
   * as the provider reported it at connect time. Null is «not recorded»; the workspace email is never a substitute.
   */
  provider_account?: { label: string | null; email: string | null; fetched_at: string | null } | null
  /** INTEG-SOURCE-REMOVAL-001 — set once the source was removed; only listed under «show removed». */
  removed_at?: string | null
  /** Started in the wizard more than a day ago and never finished: the row offers «إلغاء/إزالة». */
  abandoned?: boolean
  authorised_at: string | null
  /** Chosen of reachable — «1 of 17 accounts», which is ACCOUNT-SCOPE-ISOLATION-001 in four words. */
  selected_accounts: number
  discovered_accounts: number
  connection_state: ConnectionState
  sync_state: SyncState
  /** At least one reachable account carries a sync error category of its own. */
  needs_attention: boolean
  /** SOURCE-FAILURE-REASON-001 — the sync's recorded category for an account that failed (a closed word, never a provider sentence). */
  last_error_category?: string | null
  last_success_at: string | null
  next_sync_at: string | null
  /** The clients this authorisation feeds — the answer to «who breaks if it lapses». */
  projects: Array<{ id: string; name: string }>
  has_parent: boolean
  discovery_blocked_reason: string | null
  token_expires_at: string | null
  /**
   * LINKEDIN-SCOPES-001 — scopes this product asks for that the provider's RETURNED grant lacks. Non-empty only when the
   * grant was recorded and proven short; an unknown grant is empty. The remedy is a reconnect (a new consent).
   */
  missing_scopes?: string[]
  /** The client this sign-in is filed under. Null is tenant-shared; otherwise it can only feed that client's projects. */
  client_workspace_id?: string | null
  /** INTEG-STATUS-MODEL-001 — five independent statuses of this authorisation, resolved on the server. */
  statuses?: IntegrationStatuses | null
  /** What this provider can and cannot do, stated rather than hidden (an API-key source has no consent screen). */
  status_profile?: { kind?: string; auth: string | null; refresh: boolean | null; token_expiry: boolean | null; webhooks: string | null; freshness_mode: string } | null
}

/** A provider a NEW authorisation can be started for: enabled, and with its system keys present. */
export interface ConnectableProvider {
  key: string
  label: string
  label_ar: string
  kind: 'advertising' | 'commerce' | 'measurement'
  has_parent: boolean
  /**
   * Which of the two ways this provider is connected — the catalogue's answer, never inferred.
   *
   * `oauth` leaves for the provider's consent screen and returns through the callback. `api_key`
   * never leaves: the advertiser holds their own key and pastes it inside this session. Reading
   * «provider, therefore consent screen» was safe while every provider was OAuth and is how a card
   * comes to promise a redirect that never happens.
   */
  auth: 'oauth' | 'api_key'
}

export interface ConnectionHub {
  connections: HubConnection[]
  connectable: ConnectableProvider[]
}

/**
 * INTEG-PROJECT-SPACE-001 — with a project, the hub is THAT project's own space: the server reads nothing
 * of another project into the answer. Without one it is the workspace-wide board the older callers use.
 */
export function fetchConnectionHub(projectId?: string | null): Promise<ConnectionHub> {
  return getData<ConnectionHub>(typeof projectId === 'string' ? `/integrations/hub?project_id=${projectId}` : '/integrations/hub')
}

/** The same board with removed and revoked sources listed (the hub's «show removed» toggle). */
export function fetchConnectionHubWithRemoved(projectId?: string | null): Promise<ConnectionHub> {
  return getData<ConnectionHub>(`/integrations/hub?include_removed=1${typeof projectId === 'string' ? `&project_id=${projectId}` : ''}`)
}

/**
 * INTEG-SOURCE-REMOVAL-001 — take a source out of the hub.
 *
 * The server disables every binding, stops its syncs, clears the stored credential and hides the row. It
 * keeps every stored figure, report row and audit entry. `unconfirmedOnly` is the wizard's «إلغاء»: the
 * server removes the connection only if nothing was ever selected or synced on it.
 */
export async function removeConnection(
  connectionId: string,
  options: { unconfirmedOnly?: boolean } = {},
): Promise<{ removed: boolean; disabled_bindings: number }> {
  await ensureCsrfCookie()
  return postData(`/connections/${connectionId}/remove`, options.unconfirmedOnly ? { unconfirmed_only: true } : {})
}

/**
 * INTEG-UNIFIED-002 — one row of the centre's «التدقيق» log.
 *
 * The tenant's own read of the existing audit trail. The server returns no payload, address or
 * agent, and names the actor by NAME: a workspace email is not this page's business.
 */
export interface IntegrationAuditEntry {
  id: string
  action: string
  category: 'authorisation' | 'binding' | 'sync' | null
  actor_name: string | null
  provider: string | null
  provider_label: string | null
  provider_label_ar: string | null
  subject_kind: 'connection' | 'account' | 'project' | 'binding' | null
  subject_name: string | null
  created_at: string | null
}

export interface IntegrationAuditPage {
  entries: IntegrationAuditEntry[]
  page_sizes: number[]
  meta: { total: number; per_page: number; current_page: number; last_page: number }
}

export function fetchIntegrationAudit(query: {
  category?: 'authorisation' | 'binding' | 'sync' | null
  page?: number
  perPage?: number
  /** INTEG-PROJECT-SPACE-001 — the selected project's own log; the server lists nothing of another project. */
  projectId?: string | null
} = {}): Promise<IntegrationAuditPage> {
  const params = new URLSearchParams()
  if (query.projectId) params.set('project_id', query.projectId)
  if (query.category) params.set('category', query.category)
  if (query.page) params.set('page', String(query.page))
  if (query.perPage) params.set('per_page', String(query.perPage))
  const qs = params.toString()
  return getData<IntegrationAuditPage>(`/integrations/audit${qs === '' ? '' : `?${qs}`}`)
}

/**
 * INTEG-PROJECT-LINK-001 — one project's view of one authorisation.
 *
 * `pending` is the SERVER's answer to «did this user open this connection for this project» — the
 * return from a provider is resumed on it and never on anything in the address. `accounts` are the
 * accounts of this connection linked to THIS project, and only those.
 */
export type LinkMoneyState = 'reporting' | 'converted' | 'withheld_no_rate' | 'withheld_unknown'

export interface ProjectLinkAccount {
  id: string
  name: string
  external_id: string
  account_type: string
  organisation: string | null
  currency: string | null
  money: { state: LinkMoneyState; rate: number | null; rate_date: string | null }
  health: string | null
  last_synced_at: string | null
}

export interface ProjectLink {
  pending: boolean
  project: { id: string; name: string }
  connection: {
    id: string
    provider: string
    label: string
    label_ar: string
    status: string
    /** INTEG-PROJECT-LINK-STORES-GA4-001 — which journey resumes: an ad platform's, a store's or a property's. */
    kind?: 'advertising' | 'commerce' | 'measurement' | null
    has_parent: boolean
    platform_account: { label: string | null; email: string | null } | null
  }
  reporting_currency: string
  accounts: ProjectLinkAccount[]
}

export function fetchProjectLink(projectId: string, connectionId: string): Promise<ProjectLink> {
  return getData<ProjectLink>(`/projects/${projectId}/integrations/link/${connectionId}`)
}

/**
 * INTEG-ON-DEMAND-DISCOVERY-001 (Owner 2026-11-06) — the steps after the platform sign-in, asked of the
 * provider when the reader reaches them: the organisations, then the CHOSEN organisation's accounts, then
 * one confirmation. Nothing is stored until the confirmation, and it stores one account.
 *
 * `id` null is «no organisation»: the accounts the signed-in identity holds directly.
 */
export interface LinkOrganisation { id: string | null; name: string | null }

export interface LinkAccountOption {
  external_id: string
  name: string
  currency: string | null
  status: string
  /**
   * `here` — already linked to this project; `elsewhere` — another project of this workspace reads it. Since
   * SHARED-ACCOUNT-PROJECTS-001 an `elsewhere` ad account can still be chosen: it is SHARED, split by campaign.
   */
  linked: 'here' | 'elsewhere' | null
  /** The other projects that read it now (only for `elsewhere`). */
  linked_projects?: { id: string; name: string }[]
}

export function fetchLinkOrganisations(projectId: string, connectionId: string): Promise<{ organisations: LinkOrganisation[] }> {
  return getData(`/projects/${projectId}/integrations/link/${connectionId}/organisations`)
}

export function fetchLinkAccounts(
  projectId: string,
  connectionId: string,
  params: { organisation: string | null; q?: string; page?: number },
): Promise<{ accounts: LinkAccountOption[]; total: number; page: number; per_page: number }> {
  const query = new URLSearchParams()
  if (params.organisation !== null) query.set('organisation', params.organisation)
  if (params.q) query.set('q', params.q)
  if (params.page && params.page > 1) query.set('page', String(params.page))
  const qs = query.toString()

  return getData(`/projects/${projectId}/integrations/link/${connectionId}/accounts${qs === '' ? '' : `?${qs}`}`)
}

/**
 * INTEG-PROJECT-LINK-STORES-GA4-001 (Owner 2026-11-06) — the step after the platform's own page when the
 * source is a STORE or a GA4 PROPERTY: what this project's own sign-in reaches (asked of the platform,
 * stored nowhere), then one confirmation, which stores and binds exactly that one.
 */
export interface LinkSourceOption {
  external_id: string
  name: string
  /** A store's domain, a property's Analytics account: what tells two names apart. */
  detail: string | null
  currency: string | null
  /** `here` — already linked to this project; `elsewhere` — feeds another project and cannot be chosen. */
  linked: 'here' | 'elsewhere' | null
}

export function fetchLinkSources(
  projectId: string,
  connectionId: string,
  params: { q?: string; page?: number } = {},
): Promise<{ kind: 'commerce' | 'measurement'; sources: LinkSourceOption[]; total: number; page: number; per_page: number }> {
  const query = new URLSearchParams()
  if (params.q) query.set('q', params.q)
  if (params.page && params.page > 1) query.set('page', String(params.page))
  const qs = query.toString()

  return getData(`/projects/${projectId}/integrations/link/${connectionId}/sources${qs === '' ? '' : `?${qs}`}`)
}

export async function confirmLinkSource(input: {
  projectId: string
  connectionId: string
  externalId: string
}): Promise<{ account_id: string; relinked: boolean }> {
  await ensureCsrfCookie()
  return postData(`/projects/${input.projectId}/integrations/link/${input.connectionId}/sources`, { external_id: input.externalId })
}

export async function confirmLinkAccount(input: {
  projectId: string
  connectionId: string
  externalId: string
  organisation: string | null
}): Promise<{ account_id: string; relinked: boolean; shared?: boolean }> {
  await ensureCsrfCookie()
  return postData(`/projects/${input.projectId}/integrations/link/${input.connectionId}/accounts`, {
    external_id: input.externalId,
    organisation: input.organisation,
  })
}


/** INTEGRATIONS-ALL-CLIENTS-001 — one row per project the reader reaches (its client beside it), with what its sources are doing; a client with no project has a row with no project. */
export interface ClientIntegrationRow {
  client_id: string
  client_name: string
  project_id: string | null
  project_name: string | null
  sources: number
  platforms: string[]
  needs_action: boolean
  issues: { provider: string; account: string | null; reason: 'failed' | 'access_lost' | 'old' | 'never'; error_category: string | null; last_synced_at: string | null }[]
  /** INTEGRATIONS-ALL-CLIENTS-002 — every source of the project, healthy ones too (`reason` null), so the row can sync each in place. */
  accounts?: { id: string; provider: string; name: string | null; reason: 'failed' | 'access_lost' | 'old' | 'never' | null; error_category: string | null; last_synced_at: string | null }[]
  last_success_at: string | null
}

export function fetchClientsIntegrationOverview(): Promise<ClientIntegrationRow[]> {
  return getData<ClientIntegrationRow[]>('/integrations/clients-overview')
}

/**
 * SHARED-ACCOUNT-PROJECTS-001 (Owner 2026-11-26) — one ad account read by several projects, split by campaign.
 * Every campaign is in exactly ONE project; `home` is the project the account was linked to first, `shared` a project
 * that receives only the campaigns it picked.
 */
export interface SharedCampaignsSplit {
  account: { id: string; name: string | null; provider: string; external_id: string }
  role: 'home' | 'shared'
  editable: boolean
  scope: { campaign_external_ids: string[]; name_contains: string[] } | null
  projects: { id: string; name: string; role: 'home' | 'shared'; is_this: boolean; campaigns: number }[]
  campaigns: {
    external_id: string
    name: string
    status: string
    project_id: string
    project_name: string | null
    here: boolean
    /** Another shared project already picked it — it cannot be picked here too. */
    locked_by: string | null
  }[]
}

export function fetchSharedCampaigns(projectId: string, accountId: string): Promise<SharedCampaignsSplit> {
  return getData(`/projects/${projectId}/integrations/accounts/${accountId}/shared-campaigns`)
}

export async function saveSharedCampaigns(input: {
  projectId: string
  accountId: string
  campaignExternalIds: string[]
  nameContains: string[]
}): Promise<SharedCampaignsSplit> {
  await ensureCsrfCookie()
  return putData(`/projects/${input.projectId}/integrations/accounts/${input.accountId}/shared-campaigns`, {
    campaign_external_ids: input.campaignExternalIds,
    name_contains: input.nameContains,
  })
}
