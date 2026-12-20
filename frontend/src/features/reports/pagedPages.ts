/**
 * SAVED-REPORT-DECK-001 — pages cut for paper, read as one block on the scrolling page.
 *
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
