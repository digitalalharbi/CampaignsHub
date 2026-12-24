import type { FormatComparisonPayload } from '@/features/content/api'
import { hasFunnel } from '@/features/analytics/funnelStages'
import { tableHasFigures } from './formatStrip'
import { isClientAudience } from './reportAudience'
/**
 * REPORT-SECTION-SURFACES-001 — the page draws the sections the server resolved, and nothing else.
 *
 * Every surface's payload carries `report_sections`: the ordered keys of the sections that are
 * visible. A hidden section's data is ABSENT from the payload (not emptied), so a renderer must
 * never read a section's keys without asking this first — and a key two sections share (`timeseries`
 * feeds the KPI sparklines and the trend chart; `platforms` feeds the comparison and the tables) is
 * still present when only one of them is visible, which is why presence is not the test.
 *
 * A payload without the list comes from a server older than the section model; everything it holds
 * is drawn, as before.
 */
export type ReportSectionKey =
  | 'kpis'
  | 'trends'
  | 'platform_comparison'
  | 'budget_pacing'
  | 'funnel'
  | 'content_performance'
  | 'content_format_comparison'
  | 'content_groups'
  | 'site_measurement'
  | 'store_analytics'
  | 'store_attribution'
  | 'store_customers'
  | 'store_match'
  | 'store_trail'
  | 'store_trail_totals'
  | 'store_trail_platforms'
  | 'store_trail_versus'
  | 'store_trail_products'
  | 'ga4_overview'
  | 'ga4_acquisition'
  | 'ga4_platform_gap'
  | 'ga4_tables'
  | 'ga4_attribution'
  | 'ga4_attribution_platforms'
  | 'ga4_attribution_versus'
  | 'ga4_pulse'
  | 'ga4_classification'
  | 'ga4_products'
  | 'ga4_highlights'
  | 'ga4_gap_reasons'
  | 'recommendations'
  | 'detailed_tables'
  | 'daily_records'
  | 'objective_breakdown'
  | 'advanced_segmentation'
  | 'account_breakdown'

export interface WithReportSections {
  report_sections?: ReportSectionKey[] | string[]
}

/**
 * REPORT-PART-SWITCHES-001 — a card inside a section, with a switch of its own (`ReportParts` on the server). The server names only the
 * cards that are OFF, so a payload without the list draws every card, as before.
 */
export type ReportPartKey =
  | 'summary_platform_cards'
  | 'summary_trend'
  | 'summary_split'
  | 'summary_platform_table'
  | 'store_headline'
  | 'trends_compare'
  | 'scope_counts'
  | 'trends_chart'
  | 'spend_split'
  | 'platform_table'
  | 'ads_funnel'
  | 'platforms_market'
  | 'content_best'
  | 'content_weakest'
  | 'content_all'
  | 'store_kpis'
  | 'store_sales_trend'
  | 'store_sales_detail'
  | 'store_status'
  | 'store_payment'
  | 'store_cities'
  | 'store_products'
  | 'store_coupons'
  | 'store_when_buy'
  | 'store_trail_sources'
  | 'store_trail_why'
  | 'store_orders_funnel'
  | 'daily_chart'
  | 'daily_table'
  | 'content_table'

/** The cards a report switched off, as the server names them. */
export function partsOff(payload: object | null | undefined): string[] {
  const off = (payload as { report_parts_off?: unknown } | null | undefined)?.report_parts_off

  return Array.isArray(off) ? off as string[] : []
}

export function partShown(payload: object | null | undefined, key: ReportPartKey): boolean {
  return !partsOff(payload).includes(key)
}

export function sectionShown(payload: WithReportSections | null | undefined, key: ReportSectionKey): boolean {
  const list = payload?.report_sections

  return !Array.isArray(list) || (list as string[]).includes(key)
}

/**
 * REPORT-SECTION-STREAMS-001 — the deck's business-stream page, added where the server sent streams.
 *
 * The template engine's slide list predates the streams, so the page is appended after the report's
 * own slides (before the methodology note) rather than stored in every snapshot's config.
 */
export function withStreamsSlide<S extends { id: string; type: string; order: number; visible: boolean }>(
  slides: S[],
  data: WithReportSections & { business_streams?: unknown[] },
): S[] {
  if (sectionShown(data, 'advanced_segmentation') && (data.business_streams?.length ?? 0) > 0) {
    slides.push({ id: '__streams', type: '__streams', order: 9998, visible: true } as S)
  }

  return slides
}

/** STORE-REPORT-SECTIONS-001 — whether the server sent any of the store's match, customers or order grades (it sends a part only where its section is shown). */
export const hasStoreParts = (p: { store_attribution?: unknown; store_customers?: unknown; store_match?: unknown; store_trail?: unknown }) => Boolean(p.store_attribution || p.store_customers || p.store_match || p.store_trail)

/** GA4-REPORT-SECTIONS-001 — rows of a GA4 table on one fixed printed page, and how many of a table a file carries. */
export const GA4_ROWS_PER_PAGE = 8
export const GA4_PRINT_ROWS_MAX = 24
/** Platform rows of the attribution match on one printed page. */
export const GA4_MATCH_ROWS_PER_PAGE = 6
const GA4_TABLE_ORDER = ['sources', 'campaigns', 'landing_pages', 'products', 'countries'] as const

/**
 * GA4-REPORT-SECTIONS-001 — the saved report's pages for the store reading, only where the server named the part
 * and sent it (an older snapshot never gains a page).
 *
 * On screen the tables are ONE page with fixed-size paging inside it. On paper (`paged`) a table cannot be paged
 * by hand, so each table is split into pages of eight rows, never shrunk to fit: the slide id carries the table
 * and `range` the rows.
 */
/**
 * REPORT-WEBSITE-TAB-001 — a snapshot saved before the website tab carries no `website_layout` stamp, and renders as it was frozen:
 * its pages in their old order, the store-pulse page included («أي تغيير في Snapshot محفوظ يجب أن يحافظ على النسخة التاريخية»).
 * The stamp is written by the generator into every new snapshot; it is never added to or removed from a stored one.
 */
export function frozenBeforeWebsiteTab(data: object | null | undefined): boolean {
  return data != null && (data as { website_layout?: unknown }).website_layout == null
}

/** The pages exactly as a pre-website-tab snapshot laid them out (GA4-REPORT-SECTIONS-001 / GA4-ATTRIBUTION-MATCH-001). */
function legacyGa4Slides<S extends { id: string; type: string; order: number; visible: boolean; range?: [number, number] }>(
  slides: S[],
  data: Parameters<typeof withGa4Slides>[1],
  paged: boolean,
): S[] {
  const list = data.report_sections
  const named = (key: string, value: unknown) => Array.isArray(list) && (list as string[]).includes(key) && value != null
  if (named('ga4_overview', data.ga4_overview)) slides.push({ id: '__ga4_overview', type: '__ga4_overview', order: 9990, visible: true } as S)
  if (named('ga4_acquisition', data.ga4_acquisition)) slides.push({ id: '__ga4_acquisition', type: '__ga4_acquisition', order: 9991, visible: true } as S)
  if (named('ga4_platform_gap', data.ga4_platform_gap)) slides.push({ id: '__ga4_gap', type: '__ga4_gap', order: 9992, visible: true } as S)
  if (named('ga4_pulse', data.ga4_pulse)) slides.push({ id: '__ga4_pulse', type: '__ga4_pulse', order: 9994, visible: true } as S)
  if (named('ga4_attribution', data.ga4_attribution)) {
    const n = ((data.ga4_attribution as { platforms?: unknown[] }).platforms ?? []).length
    if (!paged || n <= GA4_MATCH_ROWS_PER_PAGE) slides.push({ id: '__ga4_attribution', type: '__ga4_attribution', order: 9995, visible: true } as S)
    else for (let i = 0; i < n; i += GA4_MATCH_ROWS_PER_PAGE) slides.push({ id: `__ga4_attribution:${i}`, type: '__ga4_attribution', order: 9995, visible: true, range: [i, Math.min(i + GA4_MATCH_ROWS_PER_PAGE, n)] } as S)
  }
  if (named('ga4_gap_reasons', data.ga4_gap_reasons)) slides.push({ id: '__ga4_reasons', type: '__ga4_reasons', order: 9996, visible: true } as S)
  if (named('ga4_classification', data.ga4_classification)) {
    const groups = (data.ga4_classification as { groups?: Record<string, { rows?: unknown[] }> }).groups ?? {}
    if (!paged) slides.push({ id: '__ga4_classification', type: '__ga4_classification', order: 9996, visible: true } as S)
    else {
      for (const [group, block] of Object.entries(groups)) {
        const n = block.rows?.length ?? 0
        for (let i = 0; i < Math.max(n, 1); i += GA4_ROWS_PER_PAGE) slides.push({ id: `__ga4_classification:${group}:${i}`, type: '__ga4_classification', order: 9996, visible: true, range: [i, Math.min(i + GA4_ROWS_PER_PAGE, n)] } as S)
      }
    }
  }
  if (named('ga4_products', data.ga4_products)) {
    const rows = Math.min(data.ga4_products?.table?.rows?.length ?? 0, GA4_PRINT_ROWS_MAX)
    if (!paged || rows <= GA4_ROWS_PER_PAGE) slides.push({ id: '__ga4_products:0', type: '__ga4_products', order: 9996, visible: true, range: [0, Math.min(rows, GA4_ROWS_PER_PAGE)] } as S)
    else for (let i = 0; i < rows; i += GA4_ROWS_PER_PAGE) slides.push({ id: `__ga4_products:${i}`, type: '__ga4_products', order: 9996, visible: true, range: [i, Math.min(i + GA4_ROWS_PER_PAGE, rows)] } as S)
  }
  if (named('ga4_tables', data.ga4_tables)) {
    if (!paged) slides.push({ id: '__ga4_tables', type: '__ga4_tables', order: 9993, visible: true } as S)
    else {
      for (const table of GA4_TABLE_ORDER) {
        const rows = Math.min(data.ga4_tables?.tables?.[table]?.rows?.length ?? 0, GA4_PRINT_ROWS_MAX)
        for (let i = 0; i < rows; i += GA4_ROWS_PER_PAGE) slides.push({ id: `__ga4_table:${table}:${i}`, type: '__ga4_table', order: 9993, visible: true, range: [i, Math.min(i + GA4_ROWS_PER_PAGE, rows)] } as S)
      }
    }
  }

  return slides
}

export function withGa4Slides<S extends { id: string; type: string; order: number; visible: boolean; range?: [number, number] }>(
  slides: S[],
  data: WithReportSections & { website_layout?: unknown; ga4_overview?: unknown; ga4_acquisition?: unknown; ga4_platform_gap?: unknown; ga4_attribution?: unknown; ga4_pulse?: unknown; ga4_classification?: unknown; ga4_products?: { table?: { rows?: unknown[] } } | null; ga4_gap_reasons?: unknown; ga4_highlights?: unknown; ga4_tables?: { tables?: Partial<Record<(typeof GA4_TABLE_ORDER)[number], { rows?: unknown[] } | null>> } | null },
  paged = false,
): S[] {
  if (frozenBeforeWebsiteTab(data)) return legacyGa4Slides(slides, data, paged)
  const list = data.report_sections
  const named = (key: string, value: unknown) => Array.isArray(list) && (list as string[]).includes(key) && value != null
  /*
   * REPORT-WEBSITE-TAB-001 — the website pages follow the live link's «الموقع» tab, in its order: key figures and trend,
   * channels / devices / website funnel, the attribution match, the website against the platforms, why the gap, the
   * classification, the tables, the products. The one headline strip of the summary lives on the live link only.
   */
  // The headline strip (`ga4_pulse`) is a live-link element: a page of four figures on paper measured empty (util 0.01) and failed the layout gate, and the same figures are the first tiles of the overview page.
  if (named('ga4_overview', data.ga4_overview)) slides.push({ id: '__ga4_overview', type: '__ga4_overview', order: 9990, visible: true } as S)
  if (named('ga4_acquisition', data.ga4_acquisition)) {
    /*
     * PDF-WEBSITE-FUNNEL-PAGE-001 — on paper the website funnel has its own page. Channels, devices and the funnel together are
     * taller than a sheet on a site with several channels; the layout gate refused the page below the readable scale and the whole
     * export failed with it. The channels and devices page stands only when it has something to draw.
     */
    const acq = data.ga4_acquisition as { channels?: Array<{ sessions?: number | null }> | null; devices?: Array<{ sessions?: number | null }> | null; funnel?: Array<{ count: number | null | undefined }> | null }
    const funnel = hasFunnel(acq.funnel ?? [])
    const parts = [acq.channels, acq.devices].some((list) => (list ?? []).some((s) => (s.sessions ?? 0) > 0))
    if (!paged || !funnel) slides.push({ id: '__ga4_acquisition', type: '__ga4_acquisition', order: 9991, visible: true } as S)
    else {
      if (parts) slides.push({ id: '__ga4_acquisition:parts', type: '__ga4_acquisition', order: 9991, visible: true } as S)
      slides.push({ id: '__ga4_acquisition:funnel', type: '__ga4_acquisition', order: 9991, visible: true } as S)
    }
  }
  // SITE-HIGHLIGHTS-001 — on screen only: the printed statement keeps the pages it had.
  if (!paged && named('ga4_highlights', data.ga4_highlights)) slides.push({ id: '__ga4_highlights', type: '__ga4_highlights', order: 9991.5, visible: true } as S)
  if (named('ga4_attribution', data.ga4_attribution)) {
    // On paper the platform rows are split across pages of six, never shrunk onto one.
    const n = ((data.ga4_attribution as { platforms?: unknown[] }).platforms ?? []).length
    if (!paged || n <= GA4_MATCH_ROWS_PER_PAGE) slides.push({ id: '__ga4_attribution', type: '__ga4_attribution', order: 9992, visible: true } as S)
    else for (let i = 0; i < n; i += GA4_MATCH_ROWS_PER_PAGE) slides.push({ id: `__ga4_attribution:${i}`, type: '__ga4_attribution', order: 9992, visible: true, range: [i, Math.min(i + GA4_MATCH_ROWS_PER_PAGE, n)] } as S)
  }
  // The attribution match already sets the website beside each platform: the older comparison page stands only without it.
  if (named('ga4_platform_gap', data.ga4_platform_gap) && !named('ga4_attribution', data.ga4_attribution)) slides.push({ id: '__ga4_gap', type: '__ga4_gap', order: 9993, visible: true } as S)
  if (named('ga4_gap_reasons', data.ga4_gap_reasons)) slides.push({ id: '__ga4_reasons', type: '__ga4_reasons', order: 9994, visible: true } as S)
  if (named('ga4_classification', data.ga4_classification)) {
    const groups = (data.ga4_classification as { groups?: Record<string, { rows?: unknown[] }> }).groups ?? {}
    if (!paged) slides.push({ id: '__ga4_classification', type: '__ga4_classification', order: 9995, visible: true } as S)
    else {
      // One page per grouping and per eight rows: a long grouping splits, so no row is cut and no page is shrunk.
      for (const [group, block] of Object.entries(groups)) {
        const n = block.rows?.length ?? 0
        for (let i = 0; i < Math.max(n, 1); i += GA4_ROWS_PER_PAGE) slides.push({ id: `__ga4_classification:${group}:${i}`, type: '__ga4_classification', order: 9995, visible: true, range: [i, Math.min(i + GA4_ROWS_PER_PAGE, n)] } as S)
      }
    }
  }
  if (named('ga4_tables', data.ga4_tables)) {
    if (!paged) {
      slides.push({ id: '__ga4_tables', type: '__ga4_tables', order: 9996, visible: true } as S)
    } else {
      // The products have their own pages when that part is named: one product table, never two.
      for (const table of GA4_TABLE_ORDER.filter((t) => t !== 'products' || !named('ga4_products', data.ga4_products))) {
        const rows = Math.min(data.ga4_tables?.tables?.[table]?.rows?.length ?? 0, GA4_PRINT_ROWS_MAX)
        for (let i = 0; i < rows; i += GA4_ROWS_PER_PAGE) {
          slides.push({ id: `__ga4_table:${table}:${i}`, type: '__ga4_table', order: 9996, visible: true, range: [i, Math.min(i + GA4_ROWS_PER_PAGE, rows)] } as S)
        }
      }
    }
  }
  if (named('ga4_products', data.ga4_products)) {
    const rows = Math.min(data.ga4_products?.table?.rows?.length ?? 0, GA4_PRINT_ROWS_MAX)
    if (!paged || rows <= GA4_ROWS_PER_PAGE) slides.push({ id: '__ga4_products:0', type: '__ga4_products', order: 9997, visible: true, range: [0, Math.min(rows, GA4_ROWS_PER_PAGE)] } as S)
    else for (let i = 0; i < rows; i += GA4_ROWS_PER_PAGE) slides.push({ id: `__ga4_products:${i}`, type: '__ga4_products', order: 9997, visible: true, range: [i, Math.min(i + GA4_ROWS_PER_PAGE, rows)] } as S)
  }

  return slides
}

/**
 * REPORT-COMPOSITION-CONTROL-001 — the daily ledger is printed only where the server NAMED it.
 *
 * Stricter than `sectionShown`, which reads an absent list as «everything»: a document resolved before
 * the component existed never gains a page it did not have.
 */
export function dailyRecordsChosen(data: WithReportSections | null | undefined): boolean {
  const list = data?.report_sections

  return Array.isArray(list) && (list as string[]).includes('daily_records') && partShown(data, 'daily_table')
}

/**
 * Days per deck page — a fixed page must never be cut by its edge, and the print layout gate refuses a
 * page it would have to shrink below 0.85. Fourteen days measured 0.839 on the CI Chromium (the PDF
 * export failed); ten measured 0.91 locally, so eight leave a margin for the CI fonts.
 */
export const DAILY_ROWS_PER_PAGE = 8

/** The deck's daily-records pages, appended like the stream page, one per eight days. */
export function withDailyRecordsSlides<S extends { id: string; type: string; order: number; visible: boolean; range?: [number, number] }>(
  slides: S[],
  data: WithReportSections & { timeseries?: unknown[] },
): S[] {
  if (!dailyRecordsChosen(data)) return slides
  const days = data.timeseries?.length ?? 0
  for (let i = 0; i < days; i += DAILY_ROWS_PER_PAGE) {
    slides.push({ id: `__daily-${i}`, type: '__daily', order: 9997, visible: true, range: [i, i + DAILY_ROWS_PER_PAGE] } as S)
  }

  return slides
}

/** WD-EVIDENCE-001 — one appendix screenshot as the print payload names it. */
export interface PrintEvidence {
  id: string
  provider: string
  period_start: string | null
  period_end: string | null
  captured_at: string | null
  note: string | null
  name: string | null
  image: boolean
  url: string | null
}

/**
 * WD-EVIDENCE-001 — the PDF's appendix of platform screenshots: one fixed page each, after the report
 * proper, present only when the server attached screenshots the Owner chose to include.
 */
export function withEvidenceSlides<S extends { id: string; type: string; order: number; visible: boolean; range?: [number, number] }>(
  slides: S[],
  data: { platform_evidence?: PrintEvidence[] },
): S[] {
  ;(data.platform_evidence ?? []).forEach((_, i) => {
    slides.push({ id: `__evidence-${i}`, type: '__evidence', order: 9999, visible: true, range: [i, i + 1] } as S)
  })

  return slides
}


/**
 * CONTENT-FORMAT-COMPARISON-001 / REPORT-FORMAT-COMPARE-COMPACT-001 — the deck's «مقارنة أنواع المحتوى»: ONE page per report, on
 * screen and on paper, only where the server named the part and sent it (a snapshot from before the part existed gains nothing).
 * It was a page per objective and, on paper, a charts page plus table pages per objective — the Owner's «كبيرة جدًا ومكررة».
 */
export function withFormatComparisonSlides<S extends { id: string; type: string; order: number; visible: boolean; range?: [number, number] }>(
  slides: S[],
  data: WithReportSections & { audience?: string | null; content_format_comparison?: { objectives?: Array<{ family: string; formats?: unknown[] }>; spend_hidden?: boolean } | null },
  // Kept for the callers' signature; paper and screen draw the same single page now.
  _paged = false,
): S[] {
  const list = data.report_sections
  const block = data.content_format_comparison
  if (!Array.isArray(list) || !(list as string[]).includes('content_format_comparison') || block == null) return slides
  // A page only when the strip would draw a figure for THIS reader (a client's copy has no cost to show) — never a title alone.
  const hidesMoney = isClientAudience(data.audience ?? undefined) || block.spend_hidden === true
  if (tableHasFigures(block as FormatComparisonPayload, hidesMoney)) {
    slides.push({ id: '__formats', type: '__formats', order: 9989, visible: true } as S)
  }

  return slides
}

/** AUDIENCE-001 — delivery cards per printed page (one row of three), targeting entries per page. */
export const AUDIENCE_GROUPS_PER_PAGE = 3
export const AUDIENCE_TARGETING_PER_PAGE = 4
const AUDIENCE_DELIVERY_KEYS = ['audience_regions', 'audience_cities', 'audience_gender', 'audience_age', 'audience_devices', 'audience_placements', 'audience_interests', 'audience_professional'] as const

/**
 * AUDIENCE-001 — the audience pages of the deck and the PDF: only the parts the server resolved (a hidden part is absent
 * from the payload and is not named in `report_sections`), delivery cards three to a page, targeting four to a page, the
 * site's visitors on a page of their own. A part is SPLIT across pages, never shrunk.
 */
export function withAudienceSlides<S extends { id: string; type: string; order: number; visible: boolean; range?: [number, number] }>(
  slides: S[],
  data: WithReportSections & Record<string, unknown>,
): S[] {
  const list = data.report_sections
  if (!Array.isArray(list)) return slides
  const named = (key: string) => (list as string[]).includes(key) && data[key] != null
  const groups = AUDIENCE_DELIVERY_KEYS.filter(named).reduce((n, k) => n + (((data[k] as { groups?: unknown[] }).groups ?? []).length), 0)
  for (let i = 0; i < groups; i += AUDIENCE_GROUPS_PER_PAGE) {
    slides.push({ id: `__audience_delivery:${i}`, type: '__audience_delivery', order: 9988, visible: true, range: [i, Math.min(i + AUDIENCE_GROUPS_PER_PAGE, groups)] } as S)
  }
  if (named('audience_targeting')) {
    const n = ((data.audience_targeting as { items?: unknown[] }).items ?? []).length
    for (let i = 0; i < n; i += AUDIENCE_TARGETING_PER_PAGE) {
      slides.push({ id: `__audience_targeting:${i}`, type: '__audience_targeting', order: 9988, visible: true, range: [i, Math.min(i + AUDIENCE_TARGETING_PER_PAGE, n)] } as S)
    }
  }
  if (named('audience_site')) slides.push({ id: '__audience_site', type: '__audience_site', order: 9988, visible: true } as S)

  return slides
}
