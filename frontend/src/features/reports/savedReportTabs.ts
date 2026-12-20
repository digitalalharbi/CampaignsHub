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
  cover: 'summary', executive_summary: 'summary', recommendations: 'summary', observations: 'summary', next_steps: 'summary', platform_notes: 'summary', __attention: 'summary',
  comparison: 'dashboard', platform_comparison: 'dashboard', objective_performance: 'dashboard', campaigns: 'dashboard', budget: 'dashboard', funnel: 'dashboard', __streams: 'dashboard',
  platform_performance: 'platforms', platform_screenshot: 'platforms', accounts: 'platforms', __audience_delivery: 'platforms', __audience_targeting: 'platforms', __audience_site: 'platforms',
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
