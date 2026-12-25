import { useQuery } from '@tanstack/react-query'
import { api, ensureCsrfCookie, getData, postData, putData } from '@/lib/api/client'
import type { ActionState, CreativeOption, CreateAccountOption } from '@/features/campaigns/providerWrites'

/**
 * LAUNCH-001 — the launcher's contract with the server.
 *
 * A plan is what the builder asked for (`spec`) and what each platform answered (`steps`). Nothing in it is a
 * provider id until the provider said so.
 */
export interface LaunchProvider {
  provider: string
  objectives: string[]
  optimization_goals: string[]
  bid_strategies: string[]
  placement_families: string[]
  ad_set_refusal: string | null
  ad_refusal: string | null
  ad_fields: 'search_ad' | 'tiktok_ad' | 'meta_ad' | 'creative'
  countries_in_ad_set: boolean
  bid_required: boolean
}

/** Absence is never «the event does not exist»: `no_data` = nothing synced at all; `not_reported` = results exist, this event was not in them. */
export type EventStatus = 'no_data' | 'not_reported' | 'proven' | 'eligible'

/** LAUNCH-READINESS-001 — what an account was seen to measure, from its own synced results. */
export interface AccountReadiness {
  provider: string | null
  tier: 'sales_ready' | 'partial' | 'none'
  data: 'synced' | 'none'
  pixel: { status: 'unavailable'; reason: string }
  events: Record<'page_views' | 'add_to_cart' | 'leads' | 'purchases', { event: string; status: EventStatus; observed: number }>
}

export type ReadyAccountOption = CreateAccountOption & { readiness?: AccountReadiness | null }

export type BudgetMode = 'manual' | 'assisted' | 'automated'

export type BusinessGoal = 'sales' | 'leads' | 'awareness' | 'traffic'

/** LAUNCH-JOURNEY-001 — the objective one account has earned for a business goal. A proposal; nothing is saved by reading it. */
export interface StrategyAccount {
  account_id: string
  provider: string
  name: string | null
  tier: 'sales_ready' | 'partial' | 'none'
  objective_kind: string
  stage: 'sales' | 'leads' | 'awareness' | 'traffic' | 'bridge' | 'measurement_first'
  objective: string | null
  objective_refusal: string | null
  optimization_event: string | null
  reasons: string[]
  measurement_plan: Array<{ event: string | null; status: EventStatus; action: string }>
  advance: { next: string | null; needs: Array<{ event: string; observed: number; needed: number }> }
}

export interface LaunchOptions {
  accounts: ReadyAccountOption[]
  readiness: { window_days: number; eligible_events: number; project: { store_linked: boolean; ga4_linked: boolean; live_conversion_destinations: string[] } } | null
  providers: LaunchProvider[]
  creatives: Record<string, CreativeOption[]>
  launch_permitted: boolean
}

export interface LaunchSpec {
  name: string
  objective: string
  objectives?: Record<string, string>
  business_goal?: BusinessGoal | null
  budget?: { mode?: BudgetMode; total?: number | null; currency?: string | null; shares?: Record<string, number> } | null
  accounts: Array<{ external_account_id: string; daily_budget?: number | null }>
  ad_set: {
    name: string
    optimization_goal?: Record<string, string>
    daily_budget?: number | null
    countries?: string[]
    bid_amount?: Record<string, number>
    starts_at?: string | null
    /** LAUNCH-STEPS-001 — the schedule's end and the audience, set when the ad group is created. */
    ends_at?: string | null
    age_min?: number | null
    age_max?: number | null
    genders?: 'all' | 'male' | 'female'
  } | null
  ad: {
    name: string
    creative_id?: Record<string, string>
    /** LAUNCH-UPLOAD-001 — one file dropped into the launcher, sent to every platform that takes it (TikTok: a video; Meta: either). */
    upload_id?: string | null
    google?: { headlines: string[]; descriptions: string[] }
    tiktok?: {
      ad_text?: string
      call_to_action: string
      /** LAUNCH-IDENTITY-001 — a Spark ad: one post of one TikTok profile, published under that profile. */
      item_id?: string | null
      identity?: TikTokIdentityRef | null
    }
    /** META-PAGES-001 — the Facebook Page a Meta ad is published under, by provider. */
    page_id?: Record<string, string>
    meta?: { message: string; call_to_action: string }
  } | null
  tracking: { url?: string; utm_source?: string; utm_medium?: string; utm_campaign?: string } | null
  launch: boolean
}

export type StepState = { status: 'pending' | 'done' | 'failed'; external_id?: string | null; entity_id?: string | null; error?: string | null; refusal?: string | null; request_id?: string | null }

export interface LaunchStep {
  account_id: string
  provider: string | null
  campaign: StepState
  ad_set: StepState | null
  ad: StepState | null
  launched: boolean | null
  launch_message?: string | null
}

export interface LaunchReviewRow {
  account_id: string
  provider: string
  account_name: string | null
  currency: string | null
  problems: string[]
  step: LaunchStep
}

/** OPS-4-LAUNCH-READINESS-001 — informative only: publishing is still decided by `review[].problems`. */
export interface ReadinessItem {
  key: 'goal' | 'account' | 'budget' | 'content' | 'tracking' | 'approval'
  status: 'ready' | 'warning' | 'blocked' | 'unknown'
  reason: string | null
}

export type PlanStatus = 'draft' | 'publishing' | 'published' | 'partial' | 'failed'

export interface LaunchPlan {
  id: string
  name: string
  objective: string
  status: PlanStatus
  launch: boolean
  unified_campaign_id: string | null
  spec: LaunchSpec
  steps: LaunchStep[]
  published_at: string | null
  /** LAUNCH-CLAIM-RELEASE-001 — why the last publish stopped, when it stopped on an error. */
  last_error?: string | null
  created_at: string | null
  review?: LaunchReviewRow[]
  launch_readiness?: ReadinessItem[]
  spend?: SpendSummary
}

/** LAUNCH-SPEND-001 — what a launch commits to, and the token a publish must echo to prove it was seen. */
export interface SpendSummary {
  launch: boolean
  ack_required: boolean
  lines: Array<{ account_id: string; daily_budget: number | null; currency: string }>
  daily_by_currency: Record<string, number>
  ad_set_daily_budget: number | null
  mode: BudgetMode
  limit_checks: LimitCheck[]
  ack_token: string
}

/** LAUNCH-SPEND-LIMIT-001 — a spend limit read against what this launch commits. It warns; it never blocks. */
export interface LimitCheck {
  limit_id: string
  scope: 'project' | 'platform' | 'account'
  scope_id: string | null
  currency: string
  period_ends_on: string
  days_left: number
  remaining: number | null
  daily_commitment: number
  committed_until_period_end: number
  over_by: number | null
  status: 'within' | 'exceeds' | 'not_comparable'
  enforcement: string
}

/** LAUNCH-BUDGET-001 — one daily budget split over accounts; amounts total the budget to the cent. */
export interface BudgetAllocation {
  ok: boolean
  total: number
  currency: string
  slots: Array<{ id: string; share_pct: number; amount: number; currency: string; amount_in_account_currency: number | null; account_currency: string }>
  violations: Array<{ id: string; kind: 'missing_rate' | 'below_min' | 'above_max' }>
}

export async function splitBudget(projectId: string, body: { total: number; currency: string; accounts: Array<{ external_account_id: string; share?: number | null }> }): Promise<BudgetAllocation> {
  await ensureCsrfCookie()
  return postData<BudgetAllocation>(`${base(projectId)}/budget-split`, body)
}

const base = (projectId: string) => `/projects/${projectId}/launch`

export const useLaunchOptions = (projectId: string | null) => useQuery({
  queryKey: ['launch', 'options', projectId],
  queryFn: () => getData<LaunchOptions>(`${base(projectId!)}/options`),
  enabled: Boolean(projectId),
  retry: false,
})

export const useLaunchStrategy = (projectId: string | null, goal: BusinessGoal | null) => useQuery({
  queryKey: ['launch', 'strategy', projectId, goal],
  queryFn: () => getData<{ goal: BusinessGoal; accounts: StrategyAccount[] }>(`${base(projectId!)}/strategy?goal=${goal}`),
  enabled: Boolean(projectId) && goal !== null,
  retry: false,
})

/** META-PAGES-001 — a Facebook Page the connected Meta user manages, read live from Meta. */
export interface MetaPage { id: string; name: string; category: string | null; picture_url: string | null; followers: number | null; link: string | null }

export const useMetaPages = (projectId: string | null, accountId: string | null) => useQuery({
  queryKey: ['launch', 'meta-pages', projectId, accountId],
  queryFn: () => getData<{ pages: MetaPage[]; message?: string | null }>(`${base(projectId!)}/meta-pages?account=${encodeURIComponent(accountId!)}`),
  enabled: Boolean(projectId) && Boolean(accountId),
  retry: false,
  staleTime: 60_000,
})

/** LAUNCH-IDENTITY-001 — a TikTok profile a new ad can be published under, read live from TikTok. */
export interface TikTokIdentity { type: 'TT_USER' | 'BC_AUTH_TT' | 'AUTH_CODE'; id: string; bc: string | null; name: string | null; avatar: string | null }
export interface TikTokIdentityRef { type: TikTokIdentity['type']; id: string; bc?: string | null }
export interface TikTokPost { item_id: string; text: string | null; poster: string | null; duration: number | null }

export const useTikTokIdentities = (projectId: string | null, accountId: string | null) => useQuery({
  queryKey: ['launch', 'tiktok-identities', projectId, accountId],
  queryFn: () => getData<{ identities: TikTokIdentity[]; message?: string | null }>(`${base(projectId!)}/tiktok-identities?account=${encodeURIComponent(accountId!)}`),
  enabled: Boolean(projectId) && Boolean(accountId),
  retry: false,
  staleTime: 60_000,
})

export const useTikTokPosts = (projectId: string | null, accountId: string | null, identity: TikTokIdentityRef | null) => useQuery({
  queryKey: ['launch', 'tiktok-posts', projectId, accountId, identity?.type, identity?.id, identity?.bc],
  queryFn: () => getData<{ posts: TikTokPost[]; message?: string | null }>(`${base(projectId!)}/tiktok-posts?account=${encodeURIComponent(accountId!)}&type=${identity!.type}&id=${encodeURIComponent(identity!.id)}${identity!.bc ? `&bc=${encodeURIComponent(identity!.bc)}` : ''}`),
  enabled: Boolean(projectId) && Boolean(accountId) && identity !== null,
  retry: false,
  staleTime: 60_000,
})

export const useLaunchPlans = (projectId: string | null) => useQuery({
  queryKey: ['launch', 'plans', projectId],
  queryFn: () => getData<LaunchPlan[]>(`${base(projectId!)}/plans`),
  enabled: Boolean(projectId),
  retry: false,
})

export async function savePlan(projectId: string, spec: LaunchSpec, planId?: string | null): Promise<LaunchPlan> {
  await ensureCsrfCookie()
  // LAUNCH-OBJECTIVE-PROPOSAL-001 — an objective applied from a proposal is per platform only; the plan's own objective
  // is required by the server, so it falls back to the first platform objective chosen rather than being sent empty.
  const body: LaunchSpec = spec.objective !== '' ? spec : { ...spec, objective: Object.values(spec.objectives ?? {}).find((o) => o !== '') ?? '' }
  return planId ? putData<LaunchPlan>(`${base(projectId)}/plans/${planId}`, body) : postData<LaunchPlan>(`${base(projectId)}/plans`, body)
}

/** 200 published, 207 partial, 422 failed — all three carry the plan, so none of them is thrown away. */
export async function publishPlan(projectId: string, planId: string, spendAck?: string | null): Promise<LaunchPlan> {
  await ensureCsrfCookie()
  const res = await api.post<{ data?: LaunchPlan; message?: string }>(`${base(projectId)}/plans/${planId}/publish`, { confirm: true, ...(spendAck ? { spend_ack: spendAck } : {}) }, { validateStatus: (s) => s === 200 || s === 207 || s === 422 })
  if (!res.data?.data) throw new Error(res.data?.message ?? 'The plan could not be published.')
  return res.data.data
}

export const accountState = (a: CreateAccountOption): ActionState => a.state

/** LAUNCH-UPLOAD-001 — a file dropped into the launcher, as the server holds it. */
export interface LaunchUpload { id: string; status: 'uploading' | 'ready'; kind: 'image' | 'video'; name: string; size: number; received: number; has_poster: boolean }

/**
 * Sends a file in the pieces the server asks for (a video is larger than one request may carry), then finishes it with the
 * video's cover. `onProgress` hears the share sent, 0 to 1.
 */
export async function uploadLaunchFile(projectId: string, file: File, poster: Blob | null, onProgress?: (share: number) => void): Promise<LaunchUpload> {
  await ensureCsrfCookie()
  const started = await postData<LaunchUpload & { chunk_size: number }>(`${base(projectId)}/uploads`, { name: file.name, mime: file.type, size: file.size })
  const size = started.chunk_size
  for (let i = 0, at = 0; at < file.size; i++, at += size) {
    const form = new FormData()
    form.append('index', String(i))
    form.append('chunk', file.slice(at, at + size), file.name)
    await api.post(`${base(projectId)}/uploads/${started.id}/chunks`, form)
    onProgress?.(Math.min(1, (at + size) / file.size))
  }
  const form = new FormData()
  if (poster) form.append('poster', poster, 'cover.jpg')
  const res = await api.post<{ data: LaunchUpload }>(`${base(projectId)}/uploads/${started.id}/finish`, form)
  return res.data.data
}
