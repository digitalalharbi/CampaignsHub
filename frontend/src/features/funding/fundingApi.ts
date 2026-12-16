import { formatPeriodRange } from '@/lib/period/formatPeriodLabel'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, ensureCsrfCookie, getData, getEnvelope, postData } from '@/lib/api/client'
import type { FxSpendNote } from '@/lib/money/fx'

/**
 * FIN-LOOP-001 — a project's approved budget, read from the endpoints that compute it.
 *
 * Nothing here derives a figure: approved, spent, remaining, pace, days left and the status are all
 * computed by `FundingBalance` on the server, so this page cannot disagree with the notices or the export.
 */
export type BudgetStatus = 'ok' | 'low' | 'margin' | 'over' | 'incomplete' | 'no_budget' | 'direct' | 'unset' | 'void' | 'credit' | 'credit_near' | 'credit_over' | 'performance'

/** BUDGET-MODES-001 — direct: a prepaid balance. credit: spend recorded, invoiced later by the month; the amount is only a ceiling. */
export type PaymentMode = 'direct' | 'credit' | 'performance'

/**
 * BUDGET-PERFORMANCE-OPEN-001 — credit and performance («على الأداء») are open-ended: nothing «remains», the spend is read to
 * date and by the month. Performance never has an amount or a ceiling.
 */
export function openEnded(mode: PaymentMode | null | undefined): boolean {
  return mode === 'credit' || mode === 'performance'
}

/** A platform's planned share. `amount` is derived from the budget on the server; null while the budget has no amount. */
export interface PlanShare { provider: string; percent: number; amount: number | null }

/** One platform's plan against what it spent — measured facts only, never a cause. */
export interface PlanRow {
  provider: string
  percent: number
  planned: number | null
  planned_usd: number | null
  spent: number
  spent_usd: number | null
  share_used: number | null
  pace_per_day: number | null
  projected: number | null
  expected_to_date: number | null
  variance: number | null
  flag: 'over' | 'near' | 'ahead' | 'behind' | 'unplanned' | null
  unconverted_days: number
}

export interface InvoiceMonth {
  month: string
  from: string
  to: string
  closed: boolean
  spent: number
  unconverted_days: number
  last_spend_day: string | null
  by_platform: { provider: string; spent: number }[]
}

export interface BudgetRow {
  project_id: string
  client_workspace_id: string
  project_name: string | null
  client_name: string | null
  payment_method: 'prepaid' | 'direct' | 'unset'
  payment_mode: PaymentMode
  counts_from: string | null
  /** The period: first day of spend counted (stated, else the first day of real spend) and the last (null = open). */
  period_start: string | null
  period_end: string | null
  period_start_stated: boolean
  voided_at: string | null
  void_reason: string | null
  alert_floor: number
  currency: 'SAR'
  approved: number
  payments: number
  spent: number
  remaining: number | null
  used_ratio: number | null
  pace_per_day: number | null
  days_left: number | null
  /** BUDGET-RUNOUT-001 — the last 3 full days' spend per day, and the day the balance runs out at that rate. */
  pace_3d?: number | null
  run_out_date?: string | null
  /** BUDGET-FRESHNESS-001 */
  freshness?: FreshnessInfo
  spend_without_rate: number
  complete: boolean
  last_spend_day: string | null
  /** PROJECT-LIFECYCLE-001 §7 — the parts the spend excludes (no rate, named) and the old rates it used (`SpendLedger`). */
  fx?: FxSpendNote | null
  /** `spent` in SAR (it adds up to the totals); `spent_usd` is the platform's own figure in USD, null with no rate; `unconverted` keeps days with no rate in their own currency. */
  by_platform: { provider: string; spent: number; spent_usd?: number | null; unconverted_days?: number; unconverted?: { currency: string; amount: number }[] }[]
  this_month: number | null
  usd_rate: number | null
  status: BudgetStatus
  /** credit: spend so far, the optional ceiling with its own ratio, and the closed months' spend (ready to invoice). */
  to_date: number | null
  ceiling: number | null
  ceiling_ratio: number | null
  to_invoice: number | null
  planned: boolean
  platform_plan: PlanShare[] | null
  plan: PlanRow[] | null
  plan_alerts: number
  /** BUDGET-LIVE-001 — spend AND impressions in the last 3 days: running (green) or stopped (grey); per platform too. */
  delivering?: boolean
  delivering_platforms?: Record<string, boolean>
  /** BUDGET-TOLERANCE-001 — how far under zero before «تجاوزت الميزانية» (SAR). */
  tolerance?: number
  /** BUDGET-STRICT-SPEND-001 — money went out yesterday or today under this budget. */
  running?: boolean
  over_running?: boolean
  spent_yesterday?: number
  spent_today?: number
  today_read?: boolean
  /** The part of a negative remaining that comes from the rate used rather than the 3.75 peg (0 when pegged). */
  fx_part?: number
  /** BUDGET-MONTH-STATEMENT-001 — the chosen month's figures (the board's month lens). */
  month?: BudgetMonthLens
}

/** One budget in one month: carried in, added, the month's budget (carried + added), spent, left at its end. */
export interface BudgetMonthLens {
  month: string
  from: string
  to: string
  carried: number | null
  added: number
  budget: number | null
  spent: number
  remaining_end: number | null
  by_platform: { provider: string; spent: number }[]
  fixed: boolean
  settles_on: string | null
}

/** BUDGET-WHERE-001 — where the money is going now. */
export interface WhereCampaign {
  campaign_id: string
  name: string
  status: string
  provider: string
  account_id: string
  account_name: string
  yesterday: number
  today: number
  unconverted: { date: string; currency: string | null; amount: number }[]
  cap: { by: 'campaign' | 'ad_sets' | null; left: number; currency: string | null; left_sar: number | null } | null
  ends_at: string | null
  ended: boolean
  capped: boolean
  /** SPEND-CAP-STATE-001 — none (no cap), open (a cap with room), time_bound_only (an end date, no money cap), exhausted, unreadable. */
  cap_state?: 'none' | 'open' | 'time_bound_only' | 'exhausted' | 'unreadable'
  top_ad_set: { name: string } | null
  top_ad: { name: string } | null
}

export interface BudgetWhere {
  as_of: string
  campaigns: WhereCampaign[]
  uncapped: number
  capped_room_sar: number | null
  unbounded: boolean
  without_rate: number
}

export interface BudgetPayment {
  id: string
  kind: 'initial' | 'top_up' | 'adjustment' | 'void' | 'reversal' | 'reallocation' | 'opening' | 'refund'
  amount: number
  currency: string
  amount_sar: number
  paid_on: string
  reference: string | null
  note: string | null
  reason: string | null
  reverses_id: string | null
  /** Cancelled by a later reversal. */
  reversed: boolean
  /** True on the latest entry only: the one «تراجع» can undo. */
  can_undo: boolean
  remaining_before: number | null
  remaining_after: number | null
  added_by: string | null
  added_at: string
  plan_before?: { provider: string; percent: number }[] | null
  plan_after?: { provider: string; percent: number }[] | null
  /** BUDGET-CARRY-001 — a renewal that moved the period: its new end, and the remaining it carried into it. */
  period_after?: string | null
  carried?: number | null
  /** FIN-WALLET-001 — where a deposit came from: a payment in the system (an invoice), or a manual entry with its reference. */
  source?: { type: 'invoice_payment'; invoice_number?: string; via?: 'manual' | 'gateway' } | { type: 'manual'; reference: string | null } | { type: 'spend_limit' } | null
}

export interface BudgetPoint { date: string; approved: number; spent: number; remaining: number | null; added: number }

/**
 * BUDGET-PERIOD-CARD-001 — the card's figures for ONE period (a month, or the cumulative total): the month's budget, what was
 * carried in, added, spent and left, the share used, each platform's part, the daily line, the ledger entries and — for the
 * running month only — the run-out day. All of it is read from the same date range on the server.
 */
export interface BudgetPeriod {
  key: string
  kind: 'month' | 'all'
  from: string
  to: string
  current: boolean
  closed: boolean
  future: boolean
  fixed: boolean
  settles_on: string | null
  carried_in: number | null
  added: number
  budget: number | null
  spent: number
  remaining: number | null
  used_ratio: number | null
  by_platform: BudgetRow['by_platform']
  series: BudgetPoint[]
  history: BudgetPayment[]
  run_out_date: string | null
  pace_3d: number | null
  pace_per_day: number | null
  days_left: number | null
  spend_without_rate: number
  complete: boolean
}

export interface BudgetDetail extends BudgetRow {
  /** The card read through the chosen period; absent from an older server (the card then reads the budget's whole life). */
  period?: BudgetPeriod | null
  history: BudgetPayment[]
  undo_entry_id: string | null
  series: BudgetPoint[]
  months: string[]
  invoice_months: InvoiceMonth[]
  where?: BudgetWhere
}

export interface BudgetMonth {
  month: string
  from: string
  to: string
  remaining_start: number | null
  added: number
  spent: number
  remaining_end: number | null
  approved_total: number
  by_platform: { provider: string; spent: number }[]
  movements: { date: string; kind: string; amount: number; currency: string; amount_sar: number; reference: string | null; added_by: string | null }[]
  spend_without_rate: number
  fixed: boolean
  fixed_at: string | null
}

export interface BudgetTotals {
  approved: number
  spent: number
  remaining: number
  needs_attention: number
  credit_count?: number
  credit_spent?: number
  credit_to_invoice?: number
  over_running?: number
  month?: string
  month_carried?: number
  month_added?: number
  month_spent?: number
  month_remaining_end?: number
  currency: 'SAR'
}

export type BudgetLedgerResult = { entry_id: string } & BudgetRow

/**
 * BUDGETS-LIVE-REFRESH-001 — a change made by someone else (finance adding an amount from another browser) reaches an open
 * budgets page without a reload. The app's default never refetches on focus, so the budgets board and its card ask again every
 * 30 seconds while the tab is visible (TanStack pauses it in a background tab) and at once when the reader returns to it.
 * Only the budgets page and its card opt in; the project chooser and the other pages that read a budget keep the default.
 */
export const FUNDING_LIVE = { refetchInterval: 30_000, refetchOnWindowFocus: 'always', staleTime: 5_000 } as const

/** `deleted` reads the deleted budgets instead (the «المحذوفة» view): hidden by default, never removed. */
/** CLIENT-SCOPE-001 — `client` narrows the board and its totals to one client (the agency portal's top filter). */
export function useBudgets(deleted = false, client: string | null = null, enabled = true, month: string | null = null, live = false) {
  return useQuery({
    queryKey: ['funding', { deleted, client, month }],
    ...(live ? FUNDING_LIVE : {}),
    /* PROJECT-CHOOSER-VISUAL-001 — a reader without the money key does not ask (no 403 in the console). */
    enabled,
    queryFn: async () => {
      const q = new URLSearchParams()
      if (deleted) q.set('deleted', '1')
      if (client) q.set('client', client)
      if (month) q.set('month', month)
      const env = await getEnvelope<BudgetRow[]>(q.toString() === '' ? '/funding' : `/funding?${q.toString()}`)
      const meta = (env.meta ?? {}) as { totals?: BudgetTotals; can_manage?: boolean; deleted_count?: number }
      return { rows: env.data, totals: meta.totals ?? null, canManage: meta.can_manage === true, deletedCount: meta.deleted_count ?? 0 }
    },
  })
}

/** BUDGET-PERIOD-CARD-001 — `month` (YYYY-MM, or `all`) is the page's period: the card follows it, so it can never read another one. */
export function useBudget(projectId: string | null, month: string | null = null, live = false) {
  return useQuery({
    queryKey: ['funding', projectId, { month }],
    ...(live ? FUNDING_LIVE : {}),
    enabled: projectId !== null,
    queryFn: () => getData<BudgetDetail>(month ? `/funding/projects/${projectId}?month=${encodeURIComponent(month)}` : `/funding/projects/${projectId}`),
  })
}

/**
 * ONE-BUDGET-001 — the approved project budget as every other surface reads it (`ProjectBudgetReader` on the server):
 * SAR, over the budget's OWN period, never a dashboard window. `has_budget: false` means «بدون ميزانية».
 */
export type ApprovedBudget =
  | { has_budget: false; withheld?: boolean }
  | {
      has_budget: true
      project_id: string
      currency: 'SAR'
      payment_mode: PaymentMode
      payment_method: 'prepaid' | 'direct' | 'unset'
      status: BudgetStatus
      approved: number
      deposits: number
      settlements: number
      spent: number
      remaining: number | null
      used_ratio: number | null
      pace_per_day: number | null
      cover_days: number | null
      run_out_date: string | null
      projected: number | null
      period_start: string | null
      period_end: string | null
      thresholds: number[]
      crossed_threshold: number | null
      complete: boolean
      last_spend_day: string | null
      fx?: FxSpendNote
    }

/** Several projects' approved budgets added (SAR). `approved`/`remaining` are null when none has a balance. */
export interface ApprovedBudgetTotal {
  currency: 'SAR'
  budgeted: number
  unbudgeted: number
  without_balance: number
  approved: number | null
  spent: number | null
  remaining: number | null
  used_ratio: number | null
  pace_per_day: number | null
  cover_days: number | null
  fx?: FxSpendNote
}

export function useApprovedBudget(projectId: string | null) {
  return useQuery({
    queryKey: ['funding', 'approved', projectId],
    enabled: projectId !== null,
    retry: false,
    queryFn: () => getData<ApprovedBudget>(`/projects/${projectId}/approved-budget`),
  })
}

export function useBudgetMonth(projectId: string | null, month: string | null) {
  return useQuery({
    queryKey: ['funding', projectId, 'month', month],
    enabled: projectId !== null && month !== null,
    queryFn: () => getData<BudgetMonth>(`/funding/projects/${projectId}/months/${month}`),
  })
}

export interface NewBudget {
  client_workspace_id?: string
  client_name?: string
  project_id?: string
  project_name?: string
  /** Optional on a credit budget (no ceiling); required on a direct one. */
  amount?: number
  payment_mode?: PaymentMode
  platform_plan?: PlanInput[]
  paid_on: string
  period_start?: string | null
  period_end?: string | null
  /** BUDGET-CARRY-001 — on a renewal: move a closed period's end to this day, so the remaining carries into the new month. */
  extend_to?: string
  reference?: string
  idempotency_key: string
}

/** FINANCE-FULL-REACH-001 — every client and project of the workspace, for whoever adds budgets (not the Clients and Projects pages' own, narrower lists). */
export interface BudgetOptions {
  clients: { id: string; name: string }[]
  projects: { id: string; name: string; client_workspace_id: string }[]
}

export async function getBudgetOptions(): Promise<BudgetOptions> {
  return getData<BudgetOptions>('/funding/options')
}

export function useAddBudget() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (body: NewBudget) => {
      await ensureCsrfCookie()
      return postData<BudgetRow & { payment_id: string; created: boolean }>('/funding/payments', body)
    },
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: ['funding'] }), qc.invalidateQueries({ queryKey: ['me', 'dashboard'] }), qc.invalidateQueries({ queryKey: ['followup'] })]),
  })
}

/** A plan row as typed: an amount OR a percentage for every row, never mixed. */
export interface PlanInput { provider: string; amount?: number; percent?: number }

export interface BudgetEdit {
  amount?: number
  payment_mode?: PaymentMode
  /** null removes the plan. */
  platform_plan?: PlanInput[] | null
  period_start?: string | null
  period_end?: string | null
  note?: string | null
}

/** Edit, delete and undo are entries on the ledger, never changes of it; every answer carries the new figures. */
export function useAdjustBudget() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ projectId, body }: { projectId: string; body: BudgetEdit }) => {
      await ensureCsrfCookie()
      return postData<BudgetLedgerResult>(`/funding/projects/${projectId}/adjust`, body)
    },
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: ['funding'] }), qc.invalidateQueries({ queryKey: ['me', 'dashboard'] }), qc.invalidateQueries({ queryKey: ['followup'] })]),
  })
}

/** «أعد التوزيع»: with no plan it is the one-click rebalance on what was spent; with a plan it is that plan. Undoable like any entry. */
export function useReallocateBudget() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ projectId, reason, platform_plan }: { projectId: string; reason?: string; platform_plan?: PlanInput[] }) => {
      await ensureCsrfCookie()
      return postData<BudgetLedgerResult>(`/funding/projects/${projectId}/reallocate`, { reason, platform_plan })
    },
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: ['funding'] }), qc.invalidateQueries({ queryKey: ['me', 'dashboard'] }), qc.invalidateQueries({ queryKey: ['followup'] })]),
  })
}

/** BUDGET-DISCLAIMER-001 — the one financial disclaimer, read from the server so no surface carries its own wording. */
export function useFinancialDisclaimer() {
  return useQuery({
    queryKey: ['funding', 'disclaimer'],
    staleTime: Infinity,
    retry: 1,
    queryFn: () => getData<{ ar: string; en: string }>('/funding/disclaimer'),
  })
}

/**
 * FX-ENGINE-001 — the platform's USD→SAR rate as a workspace reads it. Managed only at /admin/settings/currency-rates:
 * `can_manage` is always false here, and the old PUT answers 410.
 */
export interface FundingRate {
  usd_sar: number | null
  custom: false
  peg: number
  can_manage: false
  managed_by: 'platform'
  rates_page: string
  kind: 'manual' | 'pegged' | 'automatic' | 'cross' | 'identity' | null
  source: string | null
  rate_date: string | null
  stale: boolean
  withheld: boolean
}

export function useFundingRate() {
  return useQuery({ queryKey: ['funding', 'rate'], retry: 1, queryFn: () => getData<FundingRate>('/funding/rate') })
}

/** BUDGET-FRESHNESS-001 — a platform behind this figure failed to sync, or its data is older than 2 hours. */
export interface FreshnessInfo { stale: boolean; items: { provider: string; account: string | null; reason: 'failed' | 'access_lost' | 'old' | 'never'; error_category: string | null; last_synced_at: string | null }[] }

/**
 * BUDGET-FIX-POPUP-001 — the budgets that need someone now: past the tolerance while the campaigns still spend, or used up
 * inside it while spending, each with where the money goes. Polled every 5 minutes on staff pages.
 */
export interface AttentionItem {
  project_id: string
  project_name: string | null
  client_name: string | null
  status: BudgetStatus
  over_running: boolean
  remaining: number
  tolerance: number
  fx_part: number
  spent_yesterday: number
  spent_today: number
  last_spend_day: string | null
  where: BudgetWhere
}

export function useBudgetAttention(enabled = true) {
  return useQuery({
    queryKey: ['funding', 'attention'],
    enabled,
    retry: false,
    refetchInterval: 5 * 60_000,
    queryFn: async () => {
      const env = await getEnvelope<AttentionItem[]>('/funding/attention')
      return { items: env.data, canManage: (env.meta as { can_manage?: boolean } | undefined)?.can_manage === true }
    },
  })
}

/** BUDGET-OPENING-001 / BUDGET-REFUND-001 — two ledger entries with a required reference; undoable like any entry. */
export function useLedgerEntry(kind: 'opening' | 'refund') {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ projectId, amount, reference }: { projectId: string; amount: number; reference: string }) => {
      await ensureCsrfCookie()
      return postData<BudgetLedgerResult>(`/funding/projects/${projectId}/${kind}`, { amount, reference, idempotency_key: `${kind}-${projectId}-${Date.now()}` })
    },
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: ['funding'] }), qc.invalidateQueries({ queryKey: ['me', 'dashboard'] }), qc.invalidateQueries({ queryKey: ['followup'] })]),
  })
}

export function useVoidBudget() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ projectId, reason }: { projectId: string; reason: string }) => {
      await ensureCsrfCookie()
      return postData<BudgetLedgerResult>(`/funding/projects/${projectId}/void`, { reason })
    },
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: ['funding'] }), qc.invalidateQueries({ queryKey: ['me', 'dashboard'] }), qc.invalidateQueries({ queryKey: ['followup'] })]),
  })
}

export function useUndoBudget() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ projectId, entryId }: { projectId: string; entryId?: string | null }) => {
      await ensureCsrfCookie()
      return postData<BudgetLedgerResult>(`/funding/projects/${projectId}/undo`, entryId ? { entry_id: entryId } : {})
    },
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: ['funding'] }), qc.invalidateQueries({ queryKey: ['me', 'dashboard'] }), qc.invalidateQueries({ queryKey: ['followup'] })]),
  })
}

/** The month (YYYY-MM) as the reader says it: «نوفمبر 2026» / «November 2026». */
function monthWords(ym: string, ar: boolean): string {
  const [y, m] = ym.split('-').map(Number)
  return new Date(y!, (m ?? 1) - 1, 1).toLocaleDateString(ar ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', { month: 'long', year: 'numeric' }).replace(/[\u200e\u200f]/g, '')
}

/**
 * EXPORT-FILE-NAME-001 — Owner 2026-12-01: a downloaded file is named «اسم الملف - الفترة», e.g. «البيان المالي - نوفمبر 2026».
 * The name says who the file is for (the accountant's statement or the projects team's budgets) and the period it covers.
 */
export function budgetsFileName(filters: { month?: string; from?: string; to?: string; history?: string; lang?: string; audience?: 'finance'; project_id?: string; title?: string }): string {
  const ar = filters.lang !== 'en'
  const name = filters.audience === 'finance'
    ? (ar ? 'البيان المالي' : 'Financial statement')
    : filters.project_id
      ? `${ar ? 'ميزانية' : 'Budget'} ${filters.title || (ar ? 'المشروع' : 'project')}`
      : filters.history
        ? (ar ? 'ميزانيات المشاريع مع السجل' : 'Project budgets with history')
        : (ar ? 'ميزانيات المشاريع' : 'Project budgets')
  const period = filters.month === 'all'
    ? (ar ? 'الإجمالي التراكمي' : 'Cumulative total')
    : filters.month
      ? monthWords(filters.month, ar)
      : filters.from && (!filters.to || filters.from.slice(0, 7) === filters.to.slice(0, 7))
        ? monthWords(filters.from.slice(0, 7), ar)
        : filters.from && filters.to
          ? formatPeriodRange(filters.from, filters.to, ar ? 'ar' : 'en').replace(/[\u200e\u200f]/g, '')
          : monthWords(new Date().toISOString().slice(0, 7), ar)

  return `${name} - ${period}`.replace(/[\\/:*?"<>|]/g, ' ')
}

/**
 * Downloads the budgets file the server builds; the server applies the reader's reach. Resolves false
 * when the file could not be fetched, so the caller can say so instead of failing silently.
 */
export async function downloadBudgets(
  format: 'xlsx' | 'csv' | 'pdf',
  filters: { client_id?: string; project_id?: string; from?: string; to?: string; history?: string; lang?: string; sheet?: string; month?: string; audience?: 'finance'; title?: string } = {},
): Promise<boolean> {
  const params = new URLSearchParams({ format })
  // `title` names the downloaded file only; it is not a filter the server reads.
  for (const [k, v] of Object.entries(filters)) if (v && k !== 'title') params.set(k, v)
  try {
    const res = await api.get(`/funding/export?${params.toString()}`, { responseType: 'blob' })
    const url = URL.createObjectURL(res.data as Blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${budgetsFileName(filters)}.${format}`
    a.click()
    // Revoked a moment later: some browsers cancel a download whose address is revoked at once.
    setTimeout(() => URL.revokeObjectURL(url), 30_000)

    return true
  } catch {
    return false
  }
}
