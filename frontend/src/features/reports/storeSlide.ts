import { hasStoreParts, type WithReportSections } from './reportSections'

/*
 * Apart from `reportSections.ts` on purpose: only the on-screen report (`InteractiveReport`) builds slides, and the shared report's byte
 * budget (src/build/bundleBudget.ts) counts everything that module drags into its first download.
 */

/**
 * STORE-ANALYTICS-DEPTH-001 §3.1 — the snapshot's page for «تحليلات المتجر والزيارات», only where the server named it.
 * Stricter than `sectionShown`: a snapshot resolved before the section existed never gains a page.
 */
export function withStoreAnalyticsSlide<S extends { id: string; type: string; order: number; visible: boolean }>(
  slides: S[],
  data: WithReportSections & { store_analytics?: unknown; store_attribution?: unknown; store_customers?: unknown; store_match?: unknown; store_trail?: unknown; store_journey?: unknown },
): S[] {
  const list = data.report_sections
  // STORE-REPORT-SECTIONS-001 — the same store page also carries the store's match, customers and order grades, each only where named AND sent.
  if ((Array.isArray(list) && (list as string[]).includes('store_analytics') && data.store_analytics != null) || hasStoreParts(data)) {
    slides.push({ id: '__store_analytics', type: '__store_analytics', order: 9997, visible: true } as S)
  }

  return slides
}
