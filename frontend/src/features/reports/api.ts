import { sharedBase, sharedPath } from '@/features/reports/sharedBase'
import { takePrefetched } from '@/features/reports/sharedPrefetch'
import type { AdGroup, AdPlatformGroup, AdsReading, ReportAd } from './ReportAdsSection'
import type { RosterRow } from './ReportCreativeRoster'
import type { ObjectivePerformance } from './InteractiveReport'
import type { PathLeaders } from '@/features/analytics/api'
import type { ObjectiveAnalytics } from './objectiveAnalytics'

import { deleteData, getData, patchData, postData, putData } from '@/lib/api/client'
import type { FormatComparisonPayload, FormatIntelligencePayload } from '@/features/content/api'
import type { AttentionItem } from './attention'
import type { SharedBranding } from './sharedBranding'
import type { BusinessStreamRow } from './BusinessStreamsSection'
import { api } from '@/lib/api/client'

export type ReportStatus = 'draft' | 'processing' | 'completed' | 'failed'
export type ReportFormat = 'pdf' | 'xlsx' | 'csv'

export interface ReportExportRow {
  id: string
  format: ReportFormat
  status: string
  size: number | null
  token: string | null
  /**
   * REPORT-EXPORT-FUNCTIONAL-001 — WHY a failed export failed, as a code this interface translates.
   *
   * Never the renderer's own message: that carries stderr, binary names and absolute server paths.
   * Null while an export is healthy or still running.
   */
  failure_reason: string | null
  /**
   * REPORT-EXPORT-STALE-DEADEND-001 — why this file may no longer be handed over, or null.
   *
   * The download endpoint refuses a stale export with 409, and the list used to draw one as a plain
   * link: a chip that looks ready, one click, and the browser navigating away to a JSON error body.
   * The server states the reason here so the interface can offer «إعادة إنشاء» BEFORE anybody
   * clicks. A code rather than a sentence, translated in `exportFailureCopy`.
   */
  stale_reason: 'validation_failed' | 'renderer_changed' | 'template_changed' | null
}
export interface ReportRow {
  id: string
  name: string
  type: string
  /** REPORTS-BY-CLIENT-001 — what the report is (summary or detailed) and where its numbers come from; both are on the list row. */
  form?: string | null
  mode?: string | null
  status: ReportStatus
  /** REPORT-DUPLICATE-001 — saved from the editor and not published. The status `draft` alone is also the column's default. */
  is_draft?: boolean
  /** REPORT-DUPLICATE-001 — the link switches a copy was started with. The share dialog opens filled from them; it is not a link. */
  share_preferences?: SharePreferences | null
  /** Sent by the list payload; an `internal` report cannot be shared by link. */
  audience?: string | null
  period: { from: string | null; to: string | null }
  currency: string
  is_demo: boolean
  generated_at: string | null
  last_sent_at: string | null
  created_at: string | null
  error: string | null
  exports: ReportExportRow[]
  /** REPORT-DRILLDOWN-001 — only the part of the config this list reads: the PDF's optional sections. */
  config?: { breakdowns?: { pdf?: { platform_drilldown?: boolean } }; branding?: { prepared_for_name?: string; prepared_by_name?: string }; period_mode?: string } | null
}
export interface ReportsIndex {
  reports: ReportRow[]
  summary: { total: number; completed: number; processing: number; failed: number; draft?: number }
}
export interface ReportDetail extends ReportRow {
  /**
   * REPORT-PARITY-FOUR-SURFACES-001 — what the operator's pickers choose from. The body below is the client's document and carries
   * no campaign roster, so the link builder reads the report's campaigns and platforms from here.
   */
  scope_options?: { campaigns: Array<{ campaign_id: string; campaign_name: string }>; platforms: string[] }
  data: {
    period: { from: string; to: string }
    currency: string
    kpis: Record<string, number | null>
    delta: Record<string, number | null>
    /** REPORT-SNAPSHOT-COMPARABILITY-001 — why every delta is null when it is: which window stopped short, who, through when. */
    comparison?: { comparable: boolean; window: 'current' | 'previous' | null; contributors: string[]; through: string | null }
    platforms: Array<Record<string, unknown>>
    campaigns: Array<Record<string, unknown>>
    funnel: Array<Record<string, unknown>>
    timeseries: Array<Record<string, unknown>>
    summary: string[]
  } | null
}

/**
 * Report type labels are no longer hardcoded here — they are served by the central taxonomy engine
 * (definition `report.type`, is_system) and consumed via `useTaxonomyOptions('report.type')`.
 */

const base = (p: string) => `/projects/${p}/reports`

export const listReports = (p: string, params = '') => getData<ReportsIndex>(`${base(p)}${params ? `?${params}` : ''}`)
export const getReport = (p: string, id: string) => getData<ReportDetail>(`${base(p)}/${id}`)
export const createReport = (p: string, body: Record<string, unknown>) => postData<ReportRow>(base(p), body)

/** REPORT-IDENTITY-NAMES-001 — change the two printed names of an existing report; blank returns to the stored names. */
export const updateReportNames = (p: string, id: string, body: { prepared_for_name?: string | null; prepared_by_name?: string | null }) => patchData<ReportRow>(`${base(p)}/${id}`, body)

/** REPORT-CREATION-UX-001 — the sections an audience implies, so the builder can SAY what it is about to make. */
export interface ReportSectionChoice {
  key: string
  title_ar: string
  title_en: string
  default_client: boolean
  default_internal: boolean
}

export const listReportSections = (p: string) =>
  getData<{ sections: ReportSectionChoice[] }>(`${base(p)}/sections`)
export const regenerateReport = (p: string, id: string) => postData<ReportRow>(`${base(p)}/${id}/regenerate`, { confirm: true })
export const exportReport = (p: string, id: string, format: ReportFormat) =>
  postData<{ id: string; format: string; status: string }>(`${base(p)}/${id}/export`, { format })
/** REPORT-DRILLDOWN-001 — switch a report's optional PDF drill-down section on or off (reports.manage). */
export const setReportPdfBreakdowns = (p: string, id: string, pdf: { platform_drilldown: boolean }) =>
  putData<{ pdf: { platform_drilldown: boolean; content_drilldown: boolean } }>(`${base(p)}/${id}/breakdowns`, { pdf })
export const deleteReport = (p: string, id: string) => api.delete(`${base(p)}/${id}`)

/** Public, signed, expiring download link for a finished export. */
export const downloadUrl = (token: string) => `/api/v1/reports/download/${token}`

// ---- Secure client share links -----------------------------------------------------------------

export interface ShareRow {
  id: string
  active: boolean
  allow_download: boolean
  hide_spend: boolean
  hide_revenue: boolean
  hide_campaign_names: boolean
  watermark: boolean
  /** LINK-EDIT-CAMPAIGN-BREAKDOWN-001 — whether the client sees the campaign table. Absent from an older server. */
  campaign_breakdown?: boolean
  password_protected: boolean
  view_count: number
  last_viewed_at: string | null
  expires_at: string | null
  revoked_at: string | null
  /** REPORT-LINK-PAUSE-001 — set while the link is switched off; the link keeps its URL, settings and history. */
  paused_at?: string | null
  logs_count: number | null
  created_at: string | null
  /** REPORT-TABLES-OWNER-COLUMNS-001 — what the link publishes per table; `{}` means every column. */
  columns?: Record<string, string[]>
  /** LIVEREP-001 — `live` recomputes inside `scope`; `snapshot` serves the generated document. */
  mode: 'live' | 'snapshot'
  /** How much of the report this link is; null means the report's own. */
  form?: 'executive_summary' | 'detailed' | null
  sections?: { previous_comparison?: boolean } & Record<string, boolean | undefined>
  /** REPORT-LINK-EDIT-ADS-001 — the ad section as the link publishes it now (resolved), and its listing policy (null: never chosen). */
  creatives?: Record<string, boolean>
  creative_display?: { policy: 'activity' | 'all' | 'selected'; include_zero_activity: boolean; auto_refresh: boolean } | null
  scope: {
    project_id?: string
    campaign_ids?: string[]
    providers?: string[]
    earliest?: string
    latest?: string
  } | null
}
export interface CreatedShare extends ShareRow {
  url: string
  token: string
}

export const listShares = (p: string, reportId: string) => getData<ShareRow[]>(`${base(p)}/${reportId}/shares`)
export const createShare = (p: string, reportId: string, opts: Record<string, unknown>) =>
  postData<CreatedShare>(`${base(p)}/${reportId}/shares`, opts)
export const pauseShare = (p: string, reportId: string, shareId: string) =>
  postData<ShareRow>(`${base(p)}/${reportId}/shares/${shareId}/pause`)
export const resumeShare = (p: string, reportId: string, shareId: string) =>
  postData<ShareRow>(`${base(p)}/${reportId}/shares/${shareId}/resume`)
export const revokeShare = (p: string, reportId: string, shareId: string) =>
  postData<ShareRow>(`${base(p)}/${reportId}/shares/${shareId}/revoke`)

// ---- REPORT-LIFECYCLE-MENU-001 / REPORT-DUPLICATE-001 / REPORT-LIVE-SNAPSHOT-CONVERT-001 ----------

export const renameReport = (p: string, id: string, name: string) => patchData<ReportRow>(`${base(p)}/${id}`, { name })

/**
 * REPORT-DUPLICATE-001 (Owner correction 2026-11-04) — a report as the editor's fields.
 *
 * What «تكرار» starts from and what a saved draft reopens with: settings only. It carries no link, token, password or stored
 * document, and `id` is null until «حفظ كمسودة» has stored the draft.
 */
export interface ReportEditorState {
  id: string | null
  name: string | null
  description: string | null
  type: string
  mode: 'live' | 'snapshot'
  form: string
  detail_level: 'summary' | 'standard' | 'detailed'
  audience: string
  campaign_objective: string | null
  period_start: string | null
  period_end: string | null
  period_mode: string
  period_kind: string
  branding_identity: 'client' | 'agency' | null
  prepared_for_name: string | null
  prepared_by_name: string | null
  columns: Record<string, string[]>
  sections: Record<string, boolean>
  scope: ReportScopeShape | null
  /** The original link's switches, carried as preferences only: no token, password, expiry or scope ids. Null when it had no link. */
  share_preferences?: SharePreferences | null
}
/**
 * REPORT-DUPLICATE-001 — what a copy remembers of its original's link. Switches only; `was_locked` says a password was asked
 * for and never what it was. The share dialog starts from these, and a link exists only once someone makes one there.
 */
export interface SharePreferences {
  allow_download?: boolean
  hide_spend?: boolean
  hide_revenue?: boolean
  hide_campaign_names?: boolean
  watermark?: boolean
  mode: 'live' | 'snapshot'
  form: string | null
  generic_names: GenericNameKind[]
  sections: Record<string, boolean>
  creatives: Record<string, boolean>
  was_locked: boolean
}
export interface DuplicateStart {
  source: { id: string; name: string; status: ReportStatus }
  suggested_name: { ar: string; en: string }
  draft: ReportEditorState
}
/** «تكرار»: stores NOTHING. It answers with the editor's starting state; the copy exists only after a save or a publish. */
export const startDuplicate = (p: string, id: string) => postData<DuplicateStart>(`${base(p)}/${id}/duplicate`, {})
/** A saved draft, as the editor's state, to carry on editing it. */
export const getReportDraft = (p: string, id: string) => getData<{ draft: ReportEditorState }>(`${base(p)}/${id}/draft`)
/** «حفظ كمسودة» on a draft that already exists; it stays a draft. */
export const saveReportDraft = (p: string, id: string, body: Record<string, unknown>) => putData<ReportRow>(`${base(p)}/${id}/draft`, body)
/** «نشر التقرير»: the settings and the scope are validated again, then the report is queued. No link is made. */
export const publishReportDraft = (p: string, id: string, body: Record<string, unknown>) => postData<ReportRow>(`${base(p)}/${id}/publish`, body)
/** The editor's preview, through the published report's own engine. Nothing is stored and no link exists. */
export const previewReportDraft = (p: string, body: Record<string, unknown>) =>
  postData<{ name: string; data: Record<string, unknown>; platforms: string[] }>(`${base(p)}/draft-preview`, body)

export interface ShareConversion {
  changed: boolean
  requires_confirmation: boolean
  from: 'live' | 'snapshot'
  to: 'live' | 'snapshot'
  notice: { ar: string; en: string }
  link: ShareRow
}
/** Without `confirm` nothing is written and the notice says what will happen; with it the same URL changes mode. */
export const convertShare = (p: string, reportId: string, shareId: string, to: 'live' | 'snapshot', confirm: boolean) =>
  postData<ShareConversion>(`${base(p)}/${reportId}/shares/${shareId}/convert`, { to, confirm })

export interface CurrentShareLink {
  available: boolean
  reason: 'revoked' | 'created_before_copy_support' | null
  url: string | null
  path: string | null
  mode: 'live' | 'snapshot'
  active: boolean
}
/**
 * REPORTS-BY-CLIENT-001 (Owner 2026-12-24) — a project's client links in one read, per report: what a card states about each.
 * No token and no address: copying still asks for the one link chosen.
 */
export interface ReportLinkSummary {
  id: string
  state: 'active' | 'paused' | 'expired'
  mode: 'live' | 'snapshot'
  form: string | null
  view_count: number
  last_viewed_at: string | null
  expires_at: string | null
  created_at: string | null
  /** Set when the person who sent it marked it as the link the client holds. */
  shared_with_client_at: string | null
  /** REPORT-LINK-ACTIVITY-001 — human views in the last five days (previews left out), and the distinct devices that viewed it. */
  recent_views?: number
  visitors?: number
}
export const listReportLinks = (p: string) => getData<{ links: Record<string, ReportLinkSummary[]> }>(`/projects/${p}/report-links`)
/** Mark a link as the one the client holds, or take the mark back. Nothing else on the link changes. */
export const markLinkSharedWithClient = (p: string, reportId: string, shareId: string, shared: boolean) =>
  postData<{ id: string; shared_with_client_at: string | null }>(`${base(p)}/${reportId}/shares/${shareId}/shared-with-client`, { shared })

/**
 * REPORT-LINK-INSIGHTS-001 — a link's opens in aggregates and anonymous labels: no address, no browser string, no identity
 * (`ShareInsights` on the server). `hours` are 24 counts on the report's own clock; `weekdays` start on Sunday.
 */
export interface LinkInsights {
  visitors: number
  returning: number
  opens: number
  downloads: number
  denied: number
  bot_opens: number
  devices: { phone: number; tablet: number; desktop: number; unknown: number }
  hours: number[]
  weekdays: number[]
  /** The last 30 days on the report's clock, oldest first; a view is a page opened, never a part a live page fetched after it. */
  days?: Array<{ date: string; opens: number }>
  /** Views in the 30 days before `days`, for the change beside the chart. */
  previous_opens?: number
  first_at?: string | null
  last_at?: string | null
  timezone: string
  /** REPORT-LINK-REGION-001 — visitors by country and city (ISO country code, the city's English name), from the server's own geo file. */
  places?: Array<{ country: string | null; city: string | null; visitors: number }>
  places_available?: boolean
  events: Array<{ action: 'view' | 'download' | 'denied'; at: string; visitor: number | null; device: 'phone' | 'tablet' | 'desktop' | 'unknown'; browser: string; reason: 'password' | 'out_of_scope' | 'other' | null; place?: { country: string; city: string | null } | null }>
}

/** REPORT-MAIL-NOW-001 — who a report can be emailed to now, and each address's outcome after sending. */
export interface ReportMailLink {
  id: string
  mode: 'live' | 'snapshot'
  /** The address can be put in a message (a link made before copy support cannot). */
  available: boolean
  /** Marked «عند العميل». */
  with_client: boolean
  views: number
  trace_mark: string
  created_at: string | null
}
/** REPORT-MAIL-SCHEDULE-001 — a report's summary on a rhythm. */
export type ReportMailCadence = 'daily' | 'weekly' | 'monthly'
export interface ReportMailScheduleItem {
  id: string
  cadence: ReportMailCadence
  /** 0 = Sunday … 6 = Saturday, for a weekly rhythm. */
  weekday: number | null
  recipients: string[]
  share_id: string
  active: boolean
  next_run_at: string | null
  last_run_at: string | null
  last_result: { at?: string; state?: string; reason?: string | null; from?: string; to?: string } | null
  created_by: string | null
}
export interface ReportMailOptions {
  members: Array<{ id: string; name: string; email: string; is_self: boolean }>
  /** REPORT-MAIL-SUMMARY-001 — the report's open links; the message's button opens the one picked. */
  links: ReportMailLink[]
  /** REPORT-MAIL-SCHEDULE-001 — the rhythms this report is already sent on. Absent from older servers. */
  schedules?: ReportMailScheduleItem[]
  mail_ready: boolean
  outside_allowed: boolean
  ready: boolean
}
export interface ReportMailResult { email: string; state: 'sending' | 'refused' | 'failed'; reason: string | null }

export const reportMailOptions = (p: string, reportId: string) => getData<ReportMailOptions>(`${base(p)}/${reportId}/mail`)
export const sendReportMail = (p: string, reportId: string, recipients: string[], shareId: string, subject?: string) =>
  postData<{ results: ReportMailResult[] }>(`${base(p)}/${reportId}/mail`, { recipients, subject, share_id: shareId })
export const createReportMailSchedule = (p: string, reportId: string, body: { recipients: string[]; share_id: string; cadence: ReportMailCadence; weekday?: number | null; subject?: string }) =>
  postData<ReportMailScheduleItem>(`${base(p)}/${reportId}/mail/schedules`, body)
export const deleteReportMailSchedule = (p: string, reportId: string, scheduleId: string) =>
  deleteData<null>(`${base(p)}/${reportId}/mail/schedules/${scheduleId}`)

export const linkInsights = (p: string, reportId: string, shareId: string) =>
  getData<LinkInsights>(`${base(p)}/${reportId}/shares/${shareId}/insights`)

/** The existing link, to copy: creates nothing and never changes the link's type. */
export const getCurrentShareLink = (p: string, reportId: string, shareId: string) =>
  getData<CurrentShareLink>(`${base(p)}/${reportId}/shares/${shareId}/link`)

// ---- LIVEREP-002: build a live link from a choice, not from a document ---------------------------

export interface LiveBuilderOptions {
  /**
   * REPORT-SCOPE-SELECTION-001 — `last_active_on` is answered for the REPORT'S WINDOW.
   *
   * The last day inside the requested period on which the campaign reported a positive figure, or
   * null when it reported none. Null also means «no period was asked about», and the builder makes
   * no claim in that case rather than sorting campaigns against a window nobody named.
   */
  campaigns: Array<{
    id: string
    name: string
    status: string | null
    last_active_on: string | null
    /**
     * REPORT-SCOPE-SELECTION-001 — which platforms this campaign ran on.
     *
     * The picker was a flat column of names, so a project with four bound ad accounts offered four
     * accounts' campaigns with nothing to tell them apart. Canonical keys, resolved on the server:
     * the client cannot know a campaign's platform from its name, and a renamed campaign would make
     * any guess wrong.
     */
    platforms?: string[]
    /** REPORT-SETUP-001 — the native canonical objective and where the results happen. */
    objective?: string | null
    destination?: string | null
    /**
     * REPORT-SCOPE-SELECTION-001 — which AD ACCOUNT this campaign's spend came from.
     *
     * The platform keys do not finish the job the owner asked for: two Meta ad accounts under one
     * project are one platform pill, and «all the accounts' campaigns at once» is exactly what that
     * leaves. Usually one entry; more when a unified campaign gathers externals from several
     * accounts, which is listed rather than reduced because every rule for picking a winner would
     * misstate where the spend came from.
     */
    accounts?: AdAccountRef[]
  }>
  providers: string[]
  metrics: Array<{ key: string; ar: string; en: string }>
  /** Every ad account the project's campaigns came from — the accounts the filter may offer. */
  ad_accounts?: AdAccountRef[]
}

/** An ad account as the picker needs it: something to show, something to filter by. */
export interface AdAccountRef {
  id: string
  /** The provider's own name for the account, or its id when the provider gave no name. */
  name: string
  provider: string
  /** REPORT-BOUND-ACCOUNTS-001 — what has arrived for a bound account: figures, a sync with none, or no sync yet. */
  state?: 'data' | 'no_data' | 'unsynced'
}

export const liveBuilderOptions = (p: string, period?: { from: string; to: string }) =>
  getData<LiveBuilderOptions>(
    `${base(p)}/live/options${period ? `?from=${encodeURIComponent(period.from)}&to=${encodeURIComponent(period.to)}` : ''}`,
  )

/** REPORT-SCOPE-HIERARCHY-001 — the ads under the chosen campaigns, fetched when campaigns are ticked. */
export interface LiveBuilderAd { id: string; name: string; status: string | null; campaign_id: string }
export const liveBuilderAds = (p: string, campaignIds: string[]) =>
  getData<{ ads: LiveBuilderAd[] }>(`${base(p)}/live/options/ads?${campaignIds.map((id) => `campaign_ids[]=${encodeURIComponent(id)}`).join('&')}`)

export const createLiveLink = (p: string, body: Record<string, unknown>) =>
  postData<{ report_id: string; share_id: string; url: string; token: string }>(`${base(p)}/live`, body)

/** Public (unauthenticated) shared report fetch. Sends the optional password via header. */
export async function fetchSharedReport(token: string, password?: string) {
  // REPORT-LINK-PREFETCH-001 — the first load takes the answer `index.html` already asked for; a password always asks again.
  const asked = password ? null : takePrefetched(token, 'meta')
  if (asked) {
    const got = await asked
    if (got) return { status: got.status, envelope: got.envelope as Awaited<ReturnType<Response['json']>> }
  }
  const res = await fetch(`${sharedBase(token)}`, {
    headers: { Accept: 'application/json', ...(password ? { 'X-Report-Password': password } : {}) },
  })
  const body = await res.json()
  return { status: res.status, envelope: body }
}
/**
 * BRANDING-HIERARCHY-001 — the identity this link carries, addressed by the TOKEN alone.
 *
 * No asset id, tenant id or scope is sent, because none is accepted: an endpoint that takes one is
 * an endpoint somebody will enumerate, and a shared report link is exactly where a stranger has a
 * URL and time.
 */
export const sharedBranding = async (token: string): Promise<SharedBranding> => {
  // REPORT-LINK-PREFETCH-001 — taken once from the answer `index.html` asked for; anything else asks the server.
  const asked = takePrefetched(token, 'branding')
  const got = asked ? await asked : null
  return got ? (got as SharedBranding) : getData<SharedBranding>(`${sharedPath(token)}/branding`)
}

/**
 * REPORT-IDENTITY-001 — the two identities a report for this project WILL carry.
 *
 * The shared endpoint above is addressed by a token, which only exists once a link has been made.
 * The builder is the screen where somebody decides what to send, and it had no way to ask — so it
 * showed neither the company that prepares the report nor the client it is for.
 *
 * Same resolver, same answer, nothing written: the server resolves it from an unsaved report
 * carrying only the project.
 */
/**
 * Where each mark would be stored, for an operator who has none yet — present only when the caller
 * may manage branding. An interface that offers an upload and then answers 403 is worse than one
 * that does not offer it.
 */
export interface ReportIdentityPayload extends SharedBranding {
  upload?: {
    company: { scope: string; scope_id: string | null }
    client: { scope: string; scope_id: string | null } | null
  } | null
}

export const projectReportIdentity = (projectId: string) =>
  getData<ReportIdentityPayload>(`/projects/${encodeURIComponent(projectId)}/report-identity`)

/**
 * Put one role back to its NAME — REPORT-IDENTITY-CONTROLS-001.
 *
 * Addressed by ROLE, like the logo itself: there is no asset id in the URL, so there is nothing to
 * edit into another client's mark. The server derives the slot from the project and deletes only
 * that role's report marks.
 */
export const removeReportIdentityLogo = (projectId: string, role: 'agency' | 'client') =>
  deleteData<{ removed: number; role: string }>(
    `/projects/${encodeURIComponent(projectId)}/report-identity/logo/${role}`,
  )


export const sharedDownloadUrl = (token: string, format: ReportFormat) =>
  `${sharedBase(token)}/download/${format}`

/**
 * SHARED-DOWNLOAD-PASSWORD-001 — the file of a password-protected link, taken with the password.
 *
 * A plain address cannot carry a header, and the password does not belong in an address (history,
 * referrers, server logs). So a protected link fetches the file with the header the page already
 * uses and hands the bytes to the browser under the name the server gave it.
 */
export async function downloadSharedFile(token: string, format: ReportFormat, password: string): Promise<void> {
  const response = await fetch(sharedDownloadUrl(token, format), { headers: { 'X-Report-Password': password } })
  if (!response.ok) throw new Error(`download_failed_${response.status}`)
  const disposition = response.headers.get('content-disposition') ?? ''
  const starred = /filename\*=UTF-8''([^;]+)/i.exec(disposition)
  const plain = /filename="?([^";]+)"?/i.exec(disposition)
  const name = starred ? decodeURIComponent(starred[1]) : plain ? plain[1] : `report.${format}`
  const url = URL.createObjectURL(await response.blob())
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export const renewShare = (p: string, reportId: string, shareId: string, expiresAt: string) =>
  postData<ShareRow>(`${base(p)}/${reportId}/shares/${shareId}/renew`, { expires_at: expiresAt })

export const shareLogs = (p: string, reportId: string, shareId: string) =>
  getData<ShareAccessLog[]>(`${base(p)}/${reportId}/shares/${shareId}/logs`)

/**
 * REPORT-LINK-EDIT-IN-PLACE-001 — change a published link without changing its URL.
 *
 * The server keeps the token, the URL and the mode; what is sent here replaces only what is named.
 */
export interface ShareEdit {
  allow_download?: boolean
  watermark?: boolean
  hide_spend?: boolean
  hide_revenue?: boolean
  hide_campaign_names?: boolean
  /** LINK-EDIT-CAMPAIGN-BREAKDOWN-001 — show or hide the campaign table on a published link. */
  campaign_breakdown?: boolean
  form?: 'executive_summary' | 'detailed' | null
  password?: string
  clear_password?: boolean
  expires_at?: string
  clear_expiry?: boolean
  /** Named switches only; the server merges them over the link's existing ones. */
  sections?: Record<string, boolean>
  /** REPORT-TABLES-OWNER-COLUMNS-001 — the whole column choice per table; a table absent means every column. */
  columns?: Record<string, string[]>
  /** REPORT-LINK-EDIT-ADS-001 — the ad section's fifteen switches, sent whole; the server resolves the dependencies. */
  creatives?: Record<string, boolean>
  /** REPORT-LINK-EDIT-ADS-001 — which ads the link lists. */
  creative_display?: { policy: 'activity' | 'all' | 'selected'; include_zero_activity: boolean; auto_refresh: boolean }
}

export const updateShare = (p: string, reportId: string, shareId: string, body: ShareEdit) =>
  patchData<ShareRow>(`${base(p)}/${reportId}/shares/${shareId}`, body)

/**
 * REPORT-BEST-NOT-SPEND-001 — the metric the headline lists rest on and, when the scope mixed
 * objectives, the family they were taken from. Never spend: a spend order is no judgement.
 */
export interface AdsBasis {
  family: string | null
  metric: string | null
  label_ar: string | null
  label_en: string | null
  family_label_ar: string | null
  family_label_en: string | null
  /**
   * CHATGPT-ADS-CONTENT-RANKABLE-001 — the objective's own result is not reported by the platform, so the ads are
   * ordered on the volume it did report; `note_*` is the plain sentence that says so.
   */
  fallback?: boolean
  note_ar?: string | null
  note_en?: string | null
}

export interface ShareAccessLog {
  action: string
  ip: string | null
  user_agent: string | null
  detail: string | null
  created_at: string
}

/** The live payload — every figure recomputed inside the link's ceiling (LIVEREP-001). */
export interface StoreFunnelPayload {
  stages: Array<{
    key: string
    label_ar: string
    label_en: string
    value: number | null
    state: 'measured' | 'partial' | 'unavailable'
    source: { kind: 'stores' | 'ad_platforms' | 'none'; ar: string; en: string }
    note_ar?: string | null
    note_en?: string | null
  }>
  totals: { orders: number; revenue: number | null; attributed_orders: number }
  derived: { roas: number | null; aov: number | null; cpa: number | null }
  coverage: {
    stores: number
    orders_in_window: number
    store_last_synced_at: string | null
    /** STORE-MARK-FOLLOWS-STORE-001 — the linked stores' platforms (salla, zid): the strip wears Salla's or Zid's own mark. */
    store_providers?: string[]
    /**
     * COMMERCE-FX-001 — orders whose money could not be converted into the reporting currency, and
     * are therefore absent from the revenue on this link.
     *
     * It matters more here than on the operator's own page: a client has no other view of their
     * account, so a total that is quietly short is one they cannot possibly check.
     */
    reporting_currency: string
    reporting_timezone?: string
    orders_with_assumed_timezone?: number
    orders_with_money_withheld: number
    money_withheld_currencies: string[]
  }
}

export interface LiveCampaignRow {
  name: string
  platform: string
  status: string | null
  objective: string | null
  /** reported · zero (rows that measured nothing) · no_data (nothing in the window yet) · disconnected (its account's connection is not connected) */
  data_state?: 'reported' | 'zero' | 'no_data' | 'disconnected'
  spend: number | null
  impressions: number | null
  clicks: number | null
  native_leads: number | null
  landing_leads: number | null
}

/** REPORT-FRESHNESS-STAMP-001 */
export type DataStatus = 'fresh' | 'delayed' | 'stale' | 'failed' | 'unknown'

/** SPEND-RECONCILE-RECORD-001 */
export type ReconcileStatus = 'matched' | 'drifted' | 'failed' | 'never'

/**
 * PERF-RECOVERY-001 — how this answer was obtained, present only when the server's last-build store is on.
 * `last_confirmed` is a complete earlier build of THIS link, never older than `max_age_seconds`; `built_at` is when it ran.
 */
export interface LiveDelivery {
  source: 'fresh' | 'last_confirmed'
  built_at: string | null
  refreshing: boolean
  max_age_seconds: number
}

/** ATTRIBUTION-WINDOW-DEFAULT-001 — `{n}d_click_{m}d_view`, `platform_setting` or `conversion_action`. */
export interface AttributionWindowEntry {
  provider: string
  window: string
  source: 'requested' | 'platform'
}

export interface LivePayload {
  delivery?: LiveDelivery
  /** LEAD-EVIDENCE-001 — which base metrics any platform actually sent; a `false` is «not reported», never zero. */
  reported?: Record<string, boolean>
  /** LIVE-LINK-BEFORE-CAMPAIGNS-001 — nothing has synced for this window yet: say so, never print zeros. */
  no_data_yet?: boolean
  /** ATTRIBUTION-WINDOW-DEFAULT-001 — the window each platform's figures were measured under. */
  attribution_windows?: AttributionWindowEntry[]
  /** The operator's own names for KPI cards on this link. */
  kpi_labels?: Record<string, string>
  /** NASEL 2026-10-29 — the link's own word for «Results»; null = «النتائج». */
  results_label?: string | null
  /** Every Results path set to «none»: clicks stand wherever Results would. */
  results_off?: boolean
  /** RESULT-EVENTS-001 — Results as configured for the project / this link; `configured: false` means none are drawn. */
  results?: {
    configured: boolean
    total: number | null
    cost: number | null
    by_platform: Record<string, { results: number; metric: string; spend?: number; cost?: number | null }>
    by_path: Record<string, number>
    events: Record<string, Record<string, string>>
    /** LEAD-EVENTS-001 — verified Leads by source; the total is platform-attributed, not unique people. */
    leads?: {
      configured: boolean
      total: number | null
      landing: number | null
      native: number | null
      /** NASEL 2026-10-29 — `native` and `landing` per platform, from the same resolver, so platform cards add up to them. */
      native_by_platform?: Record<string, number>
      landing_by_platform?: Record<string, number>
      /** NASEL 2026-10-29 — the landing-page funnel over landing-path campaigns only; null = not reported. Platform-attributed, not unique submissions. */
      landing_funnel?: {
        campaigns: number
        page_views: number | null
        form_starts: number | null
        contacts: number | null
        completions: number | null
        completion_rate: number | null
        spend: number | null
        cost_per_completion: number | null
        coverage?: Record<string, string[]>
        basis: string
      }
      cost: number | null
      by_platform: Record<string, { results: number; metric: string; spend?: number; cost?: number | null }>
      by_path: Record<string, number>
      events: Record<string, Record<string, string>>
      basis?: string
    }
  }
  /** REPORT-SECTION-SURFACES-001 — the visible sections, in order; a hidden section's data is absent. */
  report_sections?: string[]
  /** REPORT-COMPOSITION-CONTROL-001 — the main sections (tabs) this link offers, named by the server. */
  report_views?: string[]
  /** REPORT-SECTION-STREAMS-001 — present only with advanced segmentation on and streams defined. */
  business_streams?: BusinessStreamRow[]
  business_streams_cover_total?: boolean
  period: {
    from: string
    to: string
    days: number
    /** REPORT-PERIOD-001 — daily | weekly | monthly | custom: the window, its comparison and its trend grain. */
    kind?: 'daily' | 'weekly' | 'monthly' | 'custom'
    grain?: 'day' | 'week' | 'month'
    partial?: boolean
    previous?: { from: string; to: string }
    comparison_ar?: string
    comparison_en?: string
  }
  /** REPORT-ARCHITECTURE-001 — the product this link is: an executive summary, a balanced standard report, or the detailed analytical one. */
  detail_level?: 'summary' | 'standard' | 'detailed'
  /** The ad-account breakdown only the detailed product carries. */
  accounts?: Array<Record<string, unknown>>
  /** REPORT-RESULT-KIND-001 — what ONE result is called when every campaign in scope agrees (messages / leads). */
  result_kind?: { kind: 'messaging' | 'leads'; result: { ar: string; en: string }; cost: { ar: string; en: string } } | null
  /** REPORT-CURRENCY-TRUTH-001 — the unit the rows are normalised to; null when the scope holds two. */
  currency: string | null
  totals: Record<string, number | null>
  deltas: Record<string, number | null>
  /** TRENDS-BOARD-001 — the previous window's totals (null wherever `deltas` has nothing to compare). */
  previous_totals?: Record<string, number | null> | null
  /**
   * REPORT-COVERAGE-001 — whether `totals` and the previous window may be compared at all. When
   * they may not, every delta above is null and this says which window stopped short, who stopped,
   * and through which date — the client is told the date, never the operator's reason.
   */
  comparison?: { comparable: boolean; window: 'current' | 'previous' | null; contributors: string[]; through: string | null }
  /** REPORT-EXECUTIVE-SUMMARY-001 — campaigns that spent, as a COUNT; `previous` null where the windows do not compare. */
  delivering_campaigns?: { current: number; previous: number | null }
  timeseries: Array<Record<string, unknown>>
  /** REPORT-WEBSITE-TAB-001 — the same days per platform, for the interactive daily chart; money keys redacted exactly as `timeseries`'s are. */
  platform_series?: Record<string, Array<Record<string, unknown>>>
  /** LIVE-LINK-DAILY-LOG-001 — one row per DAY for the ledger when `timeseries` is bucketed to weeks or months; absent when `timeseries` is already daily. */
  daily_rows?: Array<Record<string, unknown>>
  platforms: Array<Record<string, unknown> & { provider: string; spend: number | null }>
  /**
   * CLIENT-REPORT-ENTITY-BOUNDARY-001 — always empty on a client payload, and typed that way.
   *
   * The server stopped sending the campaign breakdown to a shared link, and the type follows it so a
   * future consumer cannot quietly read a campaign name back out of a key that no longer holds one.
   * The operator's own drill-down reads `EntityPayload` below, which keeps the whole hierarchy.
   */
  campaigns: []
  /**
   * NASEL-CAMPAIGN-BREAKDOWN-001 — empty unless the link switches `campaign_breakdown` on, and then only client-safe fields: no id,
   * no ad set, no audience. A null figure was not reported.
   */
  campaign_rows?: LiveCampaignRow[]
  /**
   * REPORT-DETAIL-PARITY-001 — the rung between the campaign and the ad.
   *
   * Present on every live payload and EMPTY for a provider that reports no ad-set grain, which the
   * detailed view then says rather than drawing a heading over nothing. Read through the same
   * aggregator the operator's drill-down uses, so a client's copy and the agency's screen cannot
   * disagree about one ad set.
   */
  ad_sets?: Array<Record<string, unknown> & { external_entity_id?: string; spend: number | null }>
  /**
   * FUNNEL-NULL-001 — `count` is null for a stage no platform reported, and `reported` says so
   * outright. On a client link this matters more than anywhere else: the reader has no other view of
   * their account, so «0 add to cart» beside 176 purchases is a conclusion they cannot check.
   */
  /*
   * `exceeds_previous` — FUNNEL-NOT-NESTED-001. The aggregator sends it and this type dropped it, so
   * the client's own report could not tell a conversion rate from a ratio between two stages that do
   * not nest. It is optional because an older cached payload will not carry it.
   */
  funnel: Array<{ stage: string; label: string; reported: boolean; count: number | null; from_stage: string | null; step_rate: number | null; cost_per: number | null; exceeds_previous?: boolean; drop_off?: number | null; providers?: string[]; rate_providers?: string[]; rate_partial?: boolean }>
  /**
   * RESULT-STAGE-TRUTH-001 — the stage counts, independent of the funnel SECTION.
   *
   * `funnel` is a section's payload: an executive summary empties it, and so does an operator who
   * switches the funnel off. The KPI card for «الإضافات للسلة» read it and therefore vanished from
   * every summary report, including ones whose operator had ticked that metric by name. These
   * readings belong to no section, so the chart can go without the figure going with it.
   *
   * `reported: false` is «the platform never sent this» and must render unavailable, never 0 — the
   * distinction the totals pivot cannot carry, because it coalesces every stage to zero.
   */
  result_stages?: Record<string, { count: number | null; reported: boolean }> | null
  /**
   * CREATIVE-FORMAT-INTELLIGENCE-001 — «أداء أنواع المحتوى», carried rather than fetched.
   *
   * The reader of a client link has no session and no project endpoint to call, so the answer travels
   * with the report. It is the SAME service's answer the operator reads, redacted where the link
   * redacts: no ad accounts, and no spend mix on a link that hides spend.
   *
   * Null — never `[]` — when the content section is hidden: an empty array is truthy here, and the
   * page would render the block and then read a key off it.
   */
  content_formats?: FormatIntelligencePayload | null
  /** CONTENT-FORMAT-COMPARISON-001 — «مقارنة أنواع المحتوى», cut for the link's reader on the server. */
  content_format_comparison?: FormatComparisonPayload | null
  /**
   * FUNNEL-001 — «الفانل والمتجر» for this link's project, or null when it has no store.
   *
   * Null rather than a funnel of nulls: a section of empty rows reads as one that failed to load, and
   * a client would ask about a store they never had. Every figure here obeys the share's own
   * hide-revenue and hide-spend flags, because a funnel is a second place a hidden number could reach
   * a reader.
   */
  /**
   * REPORT-AD-PREVIEW-001 — the ads, built by the same service the generated deck calls.
   *
   * `ads_absent_reason` travels WITH the empty list: «no ad-level rows in this window» and «no
   * metric this objective can be ranked on» are different facts, and a heading over an empty grid is
   * a claim about the client's advertising made by a gap in ours.
   */
  ads?: ReportAd[]
  /** REPORT-AD-PREVIEW-001 §A — one ranked list per objective, each on its own metric. */
  ads_groups?: AdGroup[]
  /** REPORT-DETAIL-PARITY-001 — the same ads on the platform axis; detailed form only. */
  ads_platform_groups?: AdPlatformGroup[]
  ads_level?: string | null
  ads_absent_reason?: string | null
  ads_reading?: AdsReading
  /**
   * REPORT-CREATIVE-TRUTH-001 §B — every creative that ran, beside the ones that worked.
   *
   * `ads` is a ranking and `ads_roster` is an inventory. The two counts beside it are what let the
   * page say «65 ran, 60 listed» instead of showing six and leaving the reader to assume that is
   * all there was.
   */
  ads_roster?: RosterRow[]
  /** The weakest content, ranked on the same objective metric as `ads`, from the same list. */
  ads_weakest?: ReportAd[]
  /** REPORT-BEST-NOT-SPEND-001 — what the headline lists are ordered on; absent from an older server. */
  ads_basis?: AdsBasis | null
  creatives_in_scope?: number | null
  creatives_withheld?: number | null
  /** REPORT-ROSTER-NO-DELIVERY-001 — of the withheld, how many had no figures in the period (did not run). */
  creatives_unmeasured?: number | null
  creatives_hidden?: number | null
  /** `executive_summary` or `detailed` — the report's own depth, decided when it was created. */
  form?: string | null
  /**
   * REPORT-OBJECTIVE-003/004 — Direct against Blended, on the surface where it matters most.
   *
   * `totals` above rolls the whole scope together, so its cost per order divides EVERY campaign's
   * spend by the orders the sales campaigns produced. The link is where the person paying asks what
   * an order costs, and that is not the same question.
   */
  objective_performance?: ObjectivePerformance
  /** The strongest and weakest campaign inside each path — never one list across paths. */
  objective_leaders?: { paths: PathLeaders[] }
  /**
   * REPORT-OBJECTIVE-ANALYTICS-001 — KPI blocks per objective family, best/weakest platform and content
   * above a minimum volume, trend and contribution. Built server-side by the same class as the
   * snapshot's; null when the section is switched off or nothing classified was reported.
   */
  objective_analytics?: ObjectiveAnalytics | null
  /**
   * ATTRIB-VIS-001 / LIVE-SECTIONS-001 — which sections this link publishes.
   *
   * `attribution` is a DISCLOSURE flag and fails closed; the rest are display toggles a sharer set,
   * and an absent key means on. The backend empties the data a switched-off section would have shown,
   * so a page that gated on «is this array empty» could not tell «switched off» from «reported
   * nothing» — and the two must read differently: one is a section that is not there, the other a
   * section that says so.
   */
  sections?: {
    attribution: boolean
    platform_comparison?: boolean
    objective_breakdown?: boolean
    creatives?: boolean
    budget?: boolean
    funnel_store?: boolean
    previous_comparison?: boolean
  }
  /**
   * REPORT-DRILLDOWN-001 — the optional breakdowns this link offers. An absent key means on (older
   * payloads); the server refuses a switched-off breakdown anyway, so this only decides whether a
   * control is drawn at all.
   */
  breakdowns?: { platform_drilldown?: boolean; content_drilldown?: boolean }
  /**
   * REPORT-TABLES-OWNER-COLUMNS-001 — the columns the Owner chose to publish, per table. A table that
   * is absent here shows every column; the server sends `[]` (not `{}`) when nothing was restricted.
   */
  columns?: Record<string, string[]> | string[]
  /**
   * REPORT-RECOMMENDATION-BLOCKS-001 — already the client cut: operator-internal items are not in it
   * unless the operator approved them. `null` when the report's `recommendations` section is off.
   */
  attention?: AttentionItem[] | null
  store_funnel: StoreFunnelPayload | null
  /** STORE-ANALYTICS-DEPTH-001 §3.1 — absent unless the operator switched the category on for this report. */
  store_analytics?: import('./StoreAnalyticsBlock').StoreAnalyticsPayload | null
  /** STORE-REPORT-SECTIONS-001 — the store's match, customers and order grades; each present only where the operator switched the part on and it has figures. */
  store_attribution?: import('@/features/analytics/storeAnalyticsApi').ThreeSourcesPayload | null
  store_customers?: import('@/features/analytics/storeAnalyticsApi').StoreCustomersPayload | null
  store_match?: import('@/features/analytics/storeAnalyticsApi').StoreMatchPayload | null
  store_trail?: import('@/features/analytics/storeAnalyticsApi').StoreTrailPayload | null
  store_journey?: import('@/features/analytics/storeAnalyticsApi').StoreJourneyPayload | null
  /** GA4-REPORT-SECTIONS-001 — each present only where the server resolved the part as shown and the property has figures. */
  ga4_overview?: import('./Ga4ReportBlocks').WithGa4Sections['ga4_overview']
  ga4_acquisition?: import('./Ga4ReportBlocks').WithGa4Sections['ga4_acquisition']
  ga4_platform_gap?: import('./Ga4ReportBlocks').WithGa4Sections['ga4_platform_gap']
  ga4_tables?: import('./Ga4ReportBlocks').WithGa4Sections['ga4_tables']
  /**
   * GA4-INTEGRATION-001 — the client's OWN SITE, measured by their own Analytics.
   *
   * Null where no property is selected for the project, or where nothing has been read in the
   * window. Two different facts, both of which mean «no section» and neither of which is a zero.
   *
   * Its revenue is measured under GA4's attribution and the platforms' under theirs, so the two are
   * never added, never divided into one another, and never shown as one figure. `absent` names the
   * metrics this property does not measure at all; `withheld` names the ones the operator hid on
   * this link. Those are different, and merging them would tell a reader the site has no ecommerce.
   */
  site_measurement?: {
    /** REPORT-WEBSITE-GAP-READING-001 — no property name or id on a report: only the calendar the days were measured on. */
    property: { timezone: string | null }
    currency: string | null
    from: string
    to: string
    days: number
    totals: Record<string, number | null>
    rates: Record<string, number | null>
    series: Array<Record<string, number | string | null>>
    absent: string[]
    withheld?: string[]
  } | null
  /**
   * CLIENT-FACING-PRESENTATION-001 — «what needs attention», which the link never carried.
   *
   * Empty when the operator hid spend from this link: a budget block with no money in it is a row of
   * dashes that still tells a reader a figure exists and is being kept from them.
   *
   * `pace` is spend against plan for the elapsed fraction of the period — above 1 is ahead of plan.
   * Null wherever the money could not be compared, which is the money contract's own refusal.
   *
   * One row per PLATFORM since CLIENT-REPORT-ENTITY-BOUNDARY-001. It was one per campaign, by
   * internal name. `pacing_basis` carries why a ratio is absent when it is — a platform whose spend
   * is not all against a stated plan refuses the ratio rather than pacing the budgeted part of it.
   */
  budget?: Array<{
    provider: string
    budget: number | null
    /** The unit the two figures are in — stated per row, never assumed from the report. */
    budget_currency: string | null
    spent: number | null
    spent_currency: string | null
    remaining: number | null
    consumed_pct: number | null
    pace: number | null
    projected_spend: number | null
    spend_withheld?: boolean
    pacing_basis?: string
    /** BUDGET-PLATFORM-LIFETIME-001 — `lifetime_cap`: the platform's own lifetime limits on the delivering campaigns. */
    basis?: string
    campaigns?: number
    /** REPORT-BUDGET-PERIOD-SPEND-001 — the platform's whole spend in the report's period, the figure the platform table prints. */
    period_spent?: number | null
    period_spent_currency?: string | null
  }>
  /**
   * CLIENT-DIAGNOSTIC-SEPARATION-001 — what a client is told about a platform, and nothing more.
   *
   * `data_as_of` and `last_checked_at` were here and are gone from the server payload: a sync clock
   * is a fact about our plumbing, and a shared link's JSON is one keystroke away in any browser, so
   * removing it from the VIEW would not have removed it from the client.
   *
   * `awaiting_credentials` survives because the fact underneath is theirs — a total that silently
   * omits a platform is worse than any diagnostic — but the page states it as «these figures do not
   * include Snapchat» rather than in our words.
   */
  freshness: Array<{
    provider: string
    name?: string | null
    state: 'synced' | 'awaiting_credentials'
    /** REPORT-FRESHNESS-STAMP-001 — completion time (UTC ISO) of the latest SUCCESSFUL sync; never a request/start time. */
    last_success_at?: string | null
    last_attempt_at?: string | null
    last_attempt_status?: 'success' | 'failed' | 'running' | 'none'
    age_minutes?: number | null
    /** null for a source that is not an ad platform. */
    data_status?: DataStatus | null
    /** SPEND-RECONCILE-RECORD-001 — when the platform's own total was last CHECKED against the stored one (UTC ISO); never a sync time. */
    last_reconciled_at?: string | null
    /** `never` where no check was ever recorded for this project's bound accounts. */
    reconcile_status?: ReconcileStatus
    /** Stored minus provider, as a share of the provider total; carried only with the status. */
    reconcile_diff_pct?: number | null
  }>
  freshness_summary?: {
    oldest_success_at: string | null
    worst_status: DataStatus
    timezone: string
    generated_at: string
  }
  available: {
    providers: string[]
    /** Empty on a client payload — the picker it filled offered «كل الحملات» over internal names. */
    campaigns: []
    earliest: string
    latest: string
  }
  /** LIVEREP-002 — the KPIs the operator chose; empty means all of them. */
  metrics: string[]
  applied: { from: string; to: string; providers: string[]; campaigns: string[] }
  is_demo: boolean
}

/**
 * Fetch live figures for a shared link.
 *
 * Arrays go over as repeated `providers[]=` params because that is what Laravel's validator reads back
 * as an array; a comma-joined string would arrive as one nonsense provider name and be intersected
 * away to nothing, which fails silently as "no filter" rather than loudly as an error.
 */
export async function fetchLiveShared(
  token: string,
  opts: { from?: string; to?: string; providers: string[]; campaigns: string[]; password?: string },
) {
  // A FIXED report sends no window: the server answers with exactly the saved dates (REPORT-PERIOD-MODE-001).
  const qs = new URLSearchParams()
  if (opts.from) qs.set('from', opts.from)
  if (opts.to) qs.set('to', opts.to)
  opts.providers.forEach((p) => qs.append('providers[]', p))
  opts.campaigns.forEach((c) => qs.append('campaigns[]', c))

  const res = await fetch(`${sharedBase(token)}/live?${qs.toString()}`, {
    headers: {
      Accept: 'application/json',
      ...(opts.password ? { 'X-Report-Password': opts.password } : {}),
    },
  })
  const body = await res.json()
  return { status: res.status, envelope: body }
}

/** One point of a content trend: a day, or a week on a long window. No figures when it did not deliver. */
export type LiveContentPoint = Record<string, unknown> & { date: string; date_to: string; reported: boolean }

export interface LiveContentPayload {
  period: { from: string; to: string; days: number }
  granularity: 'day' | 'week'
  content: RosterRow
  trend: LiveContentPoint[]
}

/** The platform → content drilldown: one creative by its share-bound key, inside the link's ceiling. */
export async function fetchLiveContent(
  token: string,
  key: string,
  opts: { from: string; to: string; password?: string },
) {
  const qs = new URLSearchParams({ from: opts.from, to: opts.to })
  const res = await fetch(`${sharedBase(token)}/live/content/${encodeURIComponent(key)}?${qs.toString()}`, {
    headers: {
      Accept: 'application/json',
      ...(opts.password ? { 'X-Report-Password': opts.password } : {}),
    },
  })
  const body = await res.json().catch(() => ({}))
  return { status: res.status, envelope: body as { data?: LiveContentPayload; message?: string } }
}

/** REPORT-DRILLDOWN-001 — one objective path a platform spent on, with that path's own headline metrics. */
export interface LiveObjectiveBlock {
  path: 'awareness' | 'traffic' | 'conversion'
  label_ar: string
  label_en: string
  metrics: Record<string, number | null>
}

/** A share of the whole link: `share` is null when the total is zero — nothing to take a share of. */
export interface LiveShare {
  value: number
  total: number
  share: number | null
}

/** REPORT-DRILLDOWN-001 — one platform of a live link, opened from its comparison. Never a campaign. */
export interface LivePlatformPayload {
  period: { from: string; to: string; days: number }
  provider: string
  objective: { key: string; ranking: string }
  objectives: LiveObjectiveBlock[]
  totals: Record<string, number | null>
  timeseries: Array<Record<string, unknown>>
  /** `spend` is null when the link hides spend: a share of hidden money discloses its distribution. */
  shares: { spend: LiveShare | null; outcome: LiveShare & { metric: string } }
  ads: ReportAd[]
  ads_weakest: ReportAd[]
  ads_basis?: AdsBasis | null
  breakdowns: { platform_drilldown: boolean; content_drilldown: boolean }
}

export async function fetchLivePlatform(
  token: string,
  provider: string,
  opts: { from: string; to: string; password?: string },
) {
  const qs = new URLSearchParams({ from: opts.from, to: opts.to })
  const res = await fetch(`${sharedBase(token)}/live/platform/${encodeURIComponent(provider)}?${qs.toString()}`, {
    headers: {
      Accept: 'application/json',
      ...(opts.password ? { 'X-Report-Password': opts.password } : {}),
    },
  })
  const body = await res.json().catch(() => ({}))
  return { status: res.status, envelope: body as { data?: LivePlatformPayload; message?: string } }
}

// ---- Recommendation approval (report annotations) ----------------------------------------------
export interface ReportAnnotation {
  id: string
  annotation_id: string
  type: 'finding' | 'recommendation'
  text_ar: string | null
  platform: string | null
  kpi: string | null
  priority: string
  status: 'draft' | 'reviewed' | 'approved' | 'hidden' | 'rejected'
  is_ai_generated: boolean
  approved_by: number | null
}
export const listAnnotations = (p: string, id: string) =>
  getData<{ annotations: ReportAnnotation[] }>(`${base(p)}/${id}/annotations`)
export const setAnnotationStatus = (p: string, id: string, annId: string, status: string) =>
  postData(`${base(p)}/${id}/annotations/${annId}/status`, { status })

/** REPORT-SCHEDULING: a saved schedule and its honest delivery ledger counts. */
export interface ReportScheduleRow {
  id: string
  name: string
  type: string
  frequency: 'daily' | 'weekly' | 'monthly' | 'custom'
  day: string | null
  time: string | null
  timezone: string | null
  audience: string | null
  language: string | null
  formats: string[]
  recipients: Array<{ email: string; name?: string }>
  cron: string | null
  report_id: string | null
  active: boolean
  /** CONS-SCHEDULE-ONE — `duplicate_schedule` on a copy switched off because another schedule builds the same report. */
  disabled_reason?: string | null
  disabled_at?: string | null
  duplicate_of?: string | null
  is_demo: boolean
  last_run_at: string | null
  next_run_at: string | null
  /** status → count, exactly as recorded. `sent` only ever appears after a provider acknowledgement. */
  deliveries: Record<string, number>
  /** Why rows were held back, by reason: `outside_recipient_off`, `schedule_mail_off` and so on. */
  delivery_reasons?: Record<string, number>
}

export type ReportScheduleInput = Partial<Omit<ReportScheduleRow, 'id' | 'deliveries' | 'is_demo' | 'last_run_at' | 'next_run_at' | 'disabled_reason' | 'disabled_at' | 'duplicate_of'>>

const schedulesBase = (projectId: string) => `/projects/${projectId}/reports/schedules`

export const listSchedules = (projectId: string) =>
  getData<ReportScheduleRow[]>(schedulesBase(projectId))

export const createSchedule = (projectId: string, input: ReportScheduleInput) =>
  postData<ReportScheduleRow>(schedulesBase(projectId), input as Record<string, unknown>)

export const toggleSchedule = (projectId: string, id: string) =>
  postData<ReportScheduleRow>(`${schedulesBase(projectId)}/${id}/toggle`)

export const runScheduleNow = (projectId: string, id: string) =>
  postData<{ schedule: ReportScheduleRow; report_id: string }>(`${schedulesBase(projectId)}/${id}/run`)

export async function deleteSchedule(projectId: string, id: string): Promise<void> {
  await api.delete(`${schedulesBase(projectId)}/${id}`)
}

// ---- §14.5: what a report covers, and a scope worth using again ---------------------------------

/**
 * The twelve axes, as the API spells them. Empty (or absent) means «no bound on this axis» — which is
 * why the picker sends omitted keys rather than empty arrays for anything it did not narrow.
 */
export interface ReportScopeShape {
  client_ids?: string[]
  project_ids?: string[]
  providers?: string[]
  account_ids?: string[]
  campaign_ids?: string[]
  ad_set_ids?: string[]
  ad_ids?: string[]
  creative_ids?: string[]
  objectives?: string[]
  /**
   * REPORT-OBJECTIVE-TEMPLATE-001 — true only when the operator chose «filter campaigns by this objective». Without it `objectives` is the
   * report's measurement template (which funnel and KPIs it presents) and every authorised platform with data is included.
   */
  objective_filter?: boolean
  /** LEAD-DESTINATION-001 — lead_form · website · whatsapp · messenger · instagram_direct · calls · mixed. */
  destinations?: string[]
  paths?: string[]
  metrics?: string[]
  from?: string
  to?: string
}

/** What a bound axis actually reaches — `figures` narrows every number, `campaign` resolves upward. */
export interface ScopeExplain {
  axis: string
  count: number
  grain: 'figures' | 'campaign' | 'creatives' | 'projects'
  note_ar: string
  note_en: string
}

export interface ScopeOptions {
  campaigns: Array<{
    id: string
    name: string
    status: string | null
    objective: string | null
    /** Where this campaign's results happen, or null when the platform did not say. */
    destination?: string | null
    /**
     * REPORT-SCOPE-SELECTION-001 — the last day this campaign ran INSIDE the period being reported on.
     *
     * Null where no period was asked about, which is «no claim» rather than «did not run»: an absence
     * of a question is not an answer. Today's `status` cannot substitute for it — a campaign that is
     * completed now may have been the account's largest spender during the month being reported.
     */
    last_active_on?: string | null
  }>
  providers: string[]
  accounts: Array<{ id: string; name: string; provider: string; state?: 'data' | 'no_data' | 'unsynced' }>
  ad_sets: Array<{ id: string; name: string; provider: string; campaign_id: string }>
  ads: Array<{ id: string; name: string; provider: string; campaign_id: string }>
  creatives: Array<{ id: string; name: string; provider: string; format: string | null; campaign_id: string }>
  objectives: Array<{ key: string; labels: { ar: string; en: string }; path: string }>
  paths: Array<{ key: string; labels: { ar: string; en: string }; headline_metrics: string[] }>
  /** The destinations present in this project, with how many campaigns each holds. */
  destinations?: Array<{ key: string; labels: { ar: string; en: string }; messaging: boolean; campaign_count: number }>
  metrics: Array<{ key: string; ar: string; en: string }>
  grain: { figures: string[]; resolved_to_campaign: string[]; creatives_only: string[] }
  /*
   * REPORT-SCOPE-SELECTION-001 — which axes did not fit.
   *
   * An operator who cannot find their ad set has two possible explanations — it was never synced, or
   * the list stopped — and they lead to opposite actions. Optional because a server that has not
   * shipped this yet reports nothing, and a client that assumed `false` would be stating something
   * it was never told.
   */
  truncated?: { campaigns: boolean; ad_sets: boolean; ads: boolean; creatives: boolean }
  limit?: number
}

export interface ScopeTemplate {
  id: string
  name: string
  description: string | null
  shared: boolean
  scope: ReportScopeShape
  bound_axes: string[]
  explain: ScopeExplain[]
  created_at: string | null
}

/**
 * REPORT-SETUP-001 — the dependent filters travel with the request, so the server narrows every list
 * below the choice: provider → accounts and campaigns, account → campaigns, objective → campaigns,
 * destination → campaigns. Nothing is offered that the choices above it exclude.
 */
export interface ScopeFilters {
  providers?: string[]
  account_ids?: string[]
  objectives?: string[]
  destinations?: string[]
}

export const scopeOptions = (p: string, period?: { from?: string; to?: string }, filters?: ScopeFilters) => {
  const q = new URLSearchParams()
  if (period?.from && period?.to) {
    q.set('from', period.from)
    q.set('to', period.to)
  }
  for (const [key, list] of Object.entries(filters ?? {})) {
    for (const v of list ?? []) q.append(`${key}[]`, v)
  }
  const qs = q.toString()

  return getData<ScopeOptions>(`${base(p)}/scope/options${qs === '' ? '' : `?${qs}`}`)
}

/**
 * One axis of the scope options, searched where the rows live — UX-MULTISELECT-SCALE-001.
 *
 * The full payload is bounded and says so, which stops a short list reading as a complete one. It
 * does not let anybody REACH past the bound: the picker's search box filters what it was sent, so on
 * a project with five hundred ad sets the five-hundred-and-first cannot be selected by any route.
 * An operator meets that as «my ad set is not in the system».
 */
export const searchScopeAxis = (p: string, axis: string, q: string) =>
  getData<{ truncated: Record<string, boolean>; limit: number } & Record<string, unknown>>(
    `${base(p)}/scope/options?axis=${encodeURIComponent(axis)}&q=${encodeURIComponent(q)}`,
  )

/**
 * What a scope being BUILT would cover — REPORT-SCOPE-SELECTION-001 §C.
 *
 * The rule about what each axis REACHES belongs to the server: an ad-set bound resolves up to the
 * campaigns behind it because no metric is stored at that grain, and a creative bound narrows the
 * creative section while campaign totals stay where they are. A second copy of that in TypeScript
 * would be a second answer to «what does this scope cover», and the two would part company the first
 * time an axis changed depth — the exact failure `explain()` was written to prevent.
 */
export const explainScope = (p: string, scope: ReportScopeShape) =>
  postData<{ scope: ReportScopeShape; bound_axes: string[]; explain: ScopeExplain[] }>(
    `${base(p)}/scope/explain`,
    { scope },
  )

export const getReportScope = (p: string, id: string) =>
  getData<{ scope: ReportScopeShape; explain: ScopeExplain[]; bound_axes: string[]; audience: string | null }>(`${base(p)}/${id}/scope`)

/** Edits the scope ON the report and regenerates it — the same id, so a link already sent keeps working. */
export const updateReportScope = (p: string, id: string, scope: ReportScopeShape) =>
  putData<{ id: string; scope: ReportScopeShape | null; explain: ScopeExplain[]; status: string }>(
    `${base(p)}/${id}/scope`,
    { scope },
  )

export const listScopeTemplates = (p: string) =>
  getData<{ templates: ScopeTemplate[] }>(`${base(p)}/scope-templates`)

export const createScopeTemplate = (p: string, body: { name: string; description?: string; shared?: boolean; scope: ReportScopeShape }) =>
  postData<ScopeTemplate>(`${base(p)}/scope-templates`, body)

export const deleteScopeTemplate = (p: string, id: string) => api.delete(`${base(p)}/scope-templates/${id}`)

/** REPORT-RECOMMENDATION-BLOCKS-001 — every attention item for a report's own window, with audience and decision. */
export const fetchAttention = (p: string, reportId: string) =>
  getData<{ items: AttentionItem[]; period: { from: string; to: string } }>(`${base(p)}/${reportId}/attention`)

/** Approve or hide one item for THIS report and period only; `null` clears the decision. */
export const decideAttention = (p: string, reportId: string, key: string, decision: 'approved' | 'hidden' | null) =>
  putData<{ item_key: string; decision: string | null }>(`${base(p)}/${reportId}/attention/${key}`, { decision })
/* ---- REPORT-SECTION-MODEL-001 — which sections a report or template shows ---------------------- */

export type SectionReason = 'disabled_by_operator' | 'unsupported_by_provider_or_objective' | 'data_unavailable'

export interface ResolvedSectionRow {
  key: string
  title_ar: string
  title_en: string
  breakdown: boolean
  /** REPORT-COMPOSITION-CONTROL-001 — the main section this component is grouped under. */
  view?: string
  /** REPORT-PART-SWITCHES-001 — the section this row is a card of. */
  parent?: string | null
  visible: boolean
  reason: SectionReason | null
  because: string | null
}

export interface ReportSectionsState {
  report_id: string
  audience: string
  chosen: Record<string, boolean>
  streams: BusinessStreamDefinition[]
  /** REPORT-COMPOSITION-CONTROL-001 — the main sections the report offers; null is every one. */
  views?: string[] | null
  /** Whether this is the multi-view detailed product (summary and standard are one composition). */
  offers_views?: boolean
  /** REPORT-GENERIC-LABELS-001 — the names this report replaces with generic labels, on every surface and link. */
  generic_names?: GenericNameKind[]
  /** GA4-VISIBILITY-001 — the store / GA4 elements this report hides; nothing by default. */
  ga4_hidden?: string[]
  effective: Record<string, boolean>
  resolved: ResolvedSectionRow[]
  visible: string[]
  availability_judged: boolean
}

export const getReportSections = (p: string, id: string) =>
  getData<ReportSectionsState>(`${base(p)}/${id}/sections`)

/** An operator-defined business stream: a neutral label mapped to platforms and/or ad accounts — never campaigns. */
export interface BusinessStreamDefinition {
  key?: string
  label: string
  providers: string[]
  account_ids: string[]
}

export const updateReportSections = (p: string, id: string, body: { generic_names?: GenericNameKind[]; ga4_hidden?: string[]; sections?: Record<string, boolean>; template_id?: string; streams?: BusinessStreamDefinition[]; views?: string[] | null }) =>
  putData<ReportSectionsState>(`${base(p)}/${id}/sections`, body)

export const updateTemplateSections = (p: string, templateId: string, sections: Record<string, boolean>) =>
  putData<{ template_id: string; chosen: Record<string, boolean> }>(`${base(p)}/scope-templates/${templateId}/sections`, { sections })

/** The same registry list as the report's, off-only for one link. */
export type LinkSectionState = 'shown' | 'hidden_by_link' | 'hidden_by_report'

export interface ShareSectionsState {
  share_id: string
  /** CLIENT-LIVE-LINK-SAFETY-001 — the link's financial switches, enforced on the payload. */
  hide_spend?: boolean
  hide_revenue?: boolean
  sections: Array<{ key: string; title_ar: string; title_en: string; breakdown: boolean; state: LinkSectionState }>
  /** REPORT-COMPOSITION-CONTROL-001 — the report's main sections, the link's own narrowing, and the result. */
  report_views?: string[] | null
  views?: string[] | null
  effective_views?: string[]
  offers_views?: boolean
  /** REPORT-GENERIC-LABELS-001 — the link's own name switches, and the ones its report already holds, which it cannot undo. */
  generic_names?: GenericNameKind[]
  generic_names_of_report?: GenericNameKind[]
  ga4_hidden?: string[]
  ga4_hidden_of_report?: string[]
  resolved: ResolvedSectionRow[]
  visible: string[]
  availability_judged: boolean
}

export interface SectionRegistryRow {
  key: string
  title_ar: string
  title_en: string
  breakdown: boolean
  default_client: boolean
  default_internal: boolean
  /** REPORT-COMPOSITION-CONTROL-001 — the main section the builder groups it under. */
  view?: string
}

export const reportSectionRegistry = (p: string) =>
  getData<{ sections: SectionRegistryRow[]; views?: Array<{ key: string; title_ar: string; title_en: string }>; reasons: string[] }>(`${base(p)}/sections`)

export const getShareSections = (p: string, reportId: string, shareId: string) =>
  getData<ShareSectionsState>(`${base(p)}/${reportId}/shares/${shareId}/sections`)

export const updateShareSections = (
  p: string,
  reportId: string,
  shareId: string,
  sections: Record<string, boolean>,
  money: { hide_spend?: boolean; hide_revenue?: boolean } = {},
  views?: string[] | null,
  genericNames?: GenericNameKind[],
  ga4Hidden?: string[],
) => putData<ShareSectionsState>(`${base(p)}/${reportId}/shares/${shareId}/sections`, { sections, ...money, ...(views === undefined ? {} : { views }), ...(genericNames === undefined ? {} : { generic_names: genericNames }), ...(ga4Hidden === undefined ? {} : { ga4_hidden: ga4Hidden }) })

/** REPORT-GENERIC-LABELS-001 — a kind of name that can be replaced by a generic label. */
export type GenericNameKind = 'campaign' | 'ad_set' | 'account' | 'content'

/** REPORT-AUTO-COMPOSE-001 — what automatic mode would do, for the report or one link. Reading it changes nothing. */
export type AutoComposeDecision = 'show' | 'hide' | 'unavailable' | 'off'

export interface AutoComposeProposal {
  level: 'report' | 'link'
  share_id: string | null
  objective: string
  objective_source: 'report' | 'scope' | 'data' | 'mixed'
  availability_judged: boolean
  sections: Array<{ key: string; title_ar: string; title_en: string; decision: AutoComposeDecision; reason: 'objective' | 'no_data' | 'unsupported' | 'turned_off' | null }>
  metrics: string[]
  metrics_left_out: Array<{ key: string; reason: 'not_reported' | 'hidden_by_link' | 'hidden_by_report' }>
  metrics_apply: boolean
  applied: boolean
  applied_at: string | null
}

const autoComposeUrl = (p: string, reportId: string, shareId?: string) =>
  `${base(p)}/${reportId}/auto-compose${shareId === undefined ? '' : `?share_id=${encodeURIComponent(shareId)}`}`

export const getAutoCompose = (p: string, reportId: string, shareId?: string) => getData<AutoComposeProposal>(autoComposeUrl(p, reportId, shareId))
export const applyAutoCompose = (p: string, reportId: string, shareId?: string) => postData<AutoComposeProposal>(autoComposeUrl(p, reportId, shareId))
export const revertAutoCompose = (p: string, reportId: string, shareId?: string) =>
  api.delete<{ data: AutoComposeProposal }>(autoComposeUrl(p, reportId, shareId)).then((r) => r.data.data)

/** RESULT-EVENTS-001 — which reported metric is a project's «Result», per platform and acquisition path. */
export type ResultEventsMap = Record<string, Record<string, string>>
export interface ResultEventsConfig {
  result_events: ResultEventsMap
  lead_events?: ResultEventsMap
  campaign_paths?: Record<string, string>
  platforms: string[]
  paths: string[]
  metrics: string[]
}
export const fetchResultEvents = (projectId: string) => getData<ResultEventsConfig>(`/projects/${projectId}/result-events`)
export const saveResultEvents = (projectId: string, resultEvents: ResultEventsMap) =>
  putData<ResultEventsConfig>(`/projects/${projectId}/result-events`, { result_events: resultEvents })
