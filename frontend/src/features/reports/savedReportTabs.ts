/**
 * SAVED-REPORT-TABS-001 (Owner 2026-12-20) — the saved report reads the way the live link does: the same views, one at a time, instead of one
 * 36,000-pixel page. Each page of the deck belongs to exactly one view; a view with no page is not offered, and every page is reachable
 * (an unknown page type falls into «الملخص», so a new page can never disappear). The deck mode and the printed report are untouched.
 */
export type SavedView = 'summary' | 'dashboard' | 'platforms' | 'content' | 'website' | 'store' | 'tables'

export const SAVED_VIEW_ORDER: SavedView[] = ['summary', 'dashboard', 'platforms', 'content', 'website', 'store', 'tables']

export const SAVED_VIEW_LABEL: Record<SavedView, { ar: string; en: string }> = {
  summary: { ar: 'الملخص', en: 'Summary' },
  dashboard: { ar: 'لوحة الأداء', en: 'Dashboard' },
  platforms: { ar: 'المنصات', en: 'Platforms' },
  content: { ar: 'المحتوى', en: 'Content' },
  website: { ar: 'الموقع', en: 'Website' },
  store: { ar: 'المتجر', en: 'Store' },
  tables: { ar: 'الجداول', en: 'Tables' },
}

const OF: Record<string, SavedView> = {
  cover: 'summary', executive_summary: 'summary', recommendations: 'summary', observations: 'summary', next_steps: 'summary', __attention: 'summary',
  comparison: 'dashboard', objective_performance: 'dashboard', campaigns: 'dashboard', budget: 'dashboard', funnel: 'dashboard', __streams: 'dashboard',
  // The platforms' comparison belongs with the platforms: it is the first thing «المنصات» shows, then a platform at a time (see `platformSplit`).
  platform_comparison: 'platforms', platform_notes: 'platforms', platform_performance: 'platforms', platform_screenshot: 'platforms', accounts: 'platforms', __audience_delivery: 'platforms', __audience_targeting: 'platforms', __audience_site: 'platforms',
  top_creatives: 'content', ads: 'content', links: 'content', __formats: 'content',
  __ga4_overview: 'website', __ga4_acquisition: 'website', __ga4_gap: 'website', __ga4_attribution: 'website', __ga4_reasons: 'website', __ga4_classification: 'website', __ga4_pulse: 'website',
  __store_analytics: 'store',
  __ga4_tables: 'tables', __ga4_table: 'tables', __ga4_products: 'tables', __daily: 'tables', data_quality: 'tables', __evidence: 'tables',
}

export const savedViewOf = (type: string): SavedView => OF[type] ?? 'summary'

/** The pages of each view, in the deck's own order; only the views that have a page. */
export function groupSlides<S extends { type: string }>(slides: ReadonlyArray<S>): Array<{ view: SavedView; slides: S[] }> {
  const by = new Map<SavedView, S[]>()
  for (const s of slides) by.set(savedViewOf(s.type), [...(by.get(savedViewOf(s.type)) ?? []), s])

  return SAVED_VIEW_ORDER.filter((v) => by.has(v)).map((view) => ({ view, slides: by.get(view)! }))
}

/**
 * SAVED-REPORT-PLATFORM-001 (Owner, 2026-12-20) — a view that holds one page per platform (the platform's performance, its screenshot, its notes,
 * its top ads) no longer stacks them all: the reader chooses «المقارنة» (the pages that are not one platform's) or one platform, inside the same view.
 * Nothing is removed — every page is one press away; print and the deck keep every page.
 */
export const PLATFORM_PAGES: ReadonlySet<string> = new Set(['platform_performance', 'platform_screenshot', 'platform_notes', 'top_creatives'])

export function platformSplit<S extends { type: string; platform?: string }>(slides: ReadonlyArray<S>): { choices: string[]; base: S[] } {
  const choices: string[] = []
  for (const s of slides) if (PLATFORM_PAGES.has(s.type) && s.platform && !choices.includes(s.platform)) choices.push(s.platform)

  return { choices, base: slides.filter((s) => !(PLATFORM_PAGES.has(s.type) && s.platform)) }
}

/** What a view draws for the chosen platform: the comparison (or, when the view has none, the first platform) by default. Fewer than two platforms: everything. */
export function slidesForPlatform<S extends { type: string; platform?: string }>(slides: ReadonlyArray<S>, pick: string | null): { shown: S[]; active: string | null; choices: string[]; hasComparison: boolean } {
  const { choices, base } = platformSplit(slides)
  if (choices.length < 2) return { shown: [...slides], active: null, choices: [], hasComparison: false }
  const active = pick && choices.includes(pick) ? pick : base.length > 0 ? null : choices[0]

  return { shown: active ? slides.filter((s) => PLATFORM_PAGES.has(s.type) && s.platform === active) : base, active, choices, hasComparison: base.length > 0 }
}

/**
 * The printed report is paged (a day-by-day ledger or the audience cards are cut into fixed pages); on the screen those pages are ONE page, so its
 * title is drawn once and not once per page (Owner 2026-12-20: «الجمهور: التسليم المدفوع» and «السجل اليومي» repeated). Only the paged types are merged.
 */
const MERGE_PAGES = /^(__daily|__audience_delivery|__audience_targeting|__audience_site)(?:[-:]\d+)?$/

export function coalescePages<S extends { id: string; type: string; range?: [number, number] }>(slides: ReadonlyArray<S>): S[] {
  const seen = new Set<string>()
  const out: S[] = []
  for (const s of slides) {
    if (s.range === undefined || !MERGE_PAGES.test(s.id)) { out.push(s); continue }
    if (seen.has(s.type)) continue
    seen.add(s.type)
    out.push({ ...s, range: undefined })
  }

  return out
}
