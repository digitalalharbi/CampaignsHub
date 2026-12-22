import { ensureCsrfCookie, getData, patchData, postData } from '@/lib/api/client'

/**
 * COMMERCE-001 — the merchant's own Salla / Zid stores.
 *
 * The states are the SAME six the ad-platform board uses, on purpose: they are the same six
 * situations, and a customer moving between the two boards should not have to learn a second
 * vocabulary for «the platform operator has not finished setting this up».
 *
 * There is deliberately no `missing` field here either. Which system credential is absent is an
 * instruction for `/admin` addressed to the wrong reader.
 */
export type StoreState =
  | 'connected' | 'syncing' | 'error' | 'awaiting_credentials' | 'unavailable' | 'disconnected'

export interface StoreRow {
  id: string
  external_id: string
  name: string
  /** COMMERCE-ASSIGN-001 — the project this store feeds, or null while nobody has chosen one. */
  project_id: string | null
  project_name: string | null
  domain: string | null
  currency: string | null
  /** When data last arrived. Null on a store that has been discovered but never synced. */
  last_synced_at: string | null
  counts: { products: number; orders: number; abandoned_carts: number }
  last_run: { status: string; records: number; error: string | null; finished_at: string | null } | null
}

export interface StoreProvider {
  key: string
  label: string
  state: StoreState
  /**
   * SALLA-EASY-LINK-001 — how a project links this platform: `oauth` sends the browser to the platform's sign-in, `install`
   * links the store from the app the merchant installed (Salla's «easy mode» has no sign-in page to come back from).
   * Absent on an older answer reads as `oauth`.
   */
  connect?: 'oauth' | 'install'
  /** The app's page in the platform's app store, when it is listed. */
  install_url?: string | null
  connection_error: string | null
  token_expires_at: string | null
  stores: StoreRow[]
  /**
   * Whether this provider reports abandoned carts at all.
   *
   * Zid does not publish them. Showing «0 سلة متروكة» for a Zid store would claim a perfect checkout
   * rate for a merchant who is losing carts every day, so the absence is a stated capability.
   */
  supports_abandoned_carts: boolean
}

/** INTEG-PROJECT-SPACE-001 — with a project, only that project's stores and the ones nobody has taken yet. */
export function listStoreProviders(projectId?: string | null): Promise<StoreProvider[]> {
  return getData<StoreProvider[]>(typeof projectId === 'string' ? `/commerce/stores?project_id=${projectId}` : '/commerce/stores')
}

/**
 * Begin the merchant's own authorisation.
 *
 * `clientWorkspaceId` is the `→ Client` link of the chain, and it travels inside the single-use
 * `state` rather than in the callback's query string — so the workspace a store lands in is the one
 * chosen here by an authenticated member, not one a returning browser could name for itself.
 */
export async function startStoreOAuth(
  provider: string,
  clientWorkspaceId?: string | null,
  /**
   * INTEG-PROJECT-LINK-STORES-GA4-001 — the PROJECT this authorisation is opened for, and the portal whose
   * project page it returns to. Both ride the server's single-use state; the address that comes back is
   * never believed about either.
   */
  journey?: { projectId: string; returnPortal: 'app' | 'agency' } | null,
): Promise<{ authorization_url: string }> {
  await ensureCsrfCookie()
  return postData<{ authorization_url: string }>(
    `/integrations/commerce/${provider}/oauth/start`,
    {
      ...(clientWorkspaceId ? { client_workspace_id: clientWorkspaceId } : {}),
      ...(journey ? { project_id: journey.projectId, return_portal: journey.returnPortal } : {}),
    },
  )
}

/** Queue a sync. The endpoint answers 202 — a worker does the reading afterwards. */
/** STORE-JOURNEY-001 — the store's tracking snippet, to paste in its Google Tag Manager or the platform's app snippets. */
export function getStoreTracker(storeId: string): Promise<{ key: string; snippet: string }> {
  return getData<{ key: string; snippet: string }>(`/commerce/stores/${storeId}/tracker`)
}

export async function syncStore(storeId: string): Promise<{ queued: number; window_start: string }> {
  await ensureCsrfCookie()
  return postData<{ queued: number; window_start: string }>(`/commerce/stores/${storeId}/sync`)
}

/**
 * COMMERCE-ASSIGN-001 — point a store at a project, or detach it (`null`).
 *
 * A fresh assignment queues the first read on the server, so the card shows progress without a second
 * request. A store of another client's workspace is refused (403) and another company's is a 404.
 */
export async function assignStore(storeId: string, projectId: string | null): Promise<StoreRow> {
  await ensureCsrfCookie()
  return patchData<StoreRow>(`/commerce/stores/${storeId}`, { project_id: projectId })
}

/** SALLA-EASY-LINK-001 — the answer to naming a store: linked at once, or a code went to the installer's address. */
export type SallaInstallAnswer =
  | { status: 'linked'; connection_id: string; account_id: string; store_name: string }
  | { status: 'code_sent'; verification: string; email: string; store_name: string; expires_in_minutes: number }

/** Name the store the app was installed on — its link, its number or its name — for THIS project. */
export async function findSallaInstall(projectId: string, store: string): Promise<SallaInstallAnswer> {
  await ensureCsrfCookie()
  return postData<SallaInstallAnswer>(`/projects/${projectId}/integrations/link/salla-install`, { store })
}

/** The six-digit code the installer's address received. */
export async function verifySallaInstall(projectId: string, verification: string, code: string): Promise<Extract<SallaInstallAnswer, { status: 'linked' }>> {
  await ensureCsrfCookie()
  return postData<Extract<SallaInstallAnswer, { status: 'linked' }>>(`/projects/${projectId}/integrations/link/salla-install/verify`, { verification, code })
}
