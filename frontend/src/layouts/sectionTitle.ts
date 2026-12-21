import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { useUi } from '@/stores/ui'
import { productName } from '@/lib/brand'
import type { NavGroup } from './SidebarNav'

/**
 * REPORT-TITLE-METADATA-001 — the authenticated app never changed its tab title.
 *
 * `index.html` sets «كل حملاتك الإعلانية المدفوعة في مكان واحد — CampaignsHub», the marketing line,
 * and nothing inside `/app` or `/agency` ever touched it again. Every screen in the product — a
 * campaign, analytics, a client, reports — carried that one sentence in its tab, its bookmark and
 * its browser-history entry. An operator with six tabs open cannot tell any of them apart, and the
 * history is six identical rows.
 *
 * The section names come from the RAIL rather than a second table: those labels are already
 * localised, already maintained, and already the words the operator just clicked. A title invented
 * here would be a fourth name for a section that already has one.
 *
 * The match is by longest path prefix, so `/app/campaigns/123/ads` still titles «الحملات» — a
 * detail page belongs to its section, and a tab reading «CampaignsHub» tells the reader nothing
 * that the window's existence did not already tell them.
 */
/**
 * The product's name in the tab, in the language the product is speaking.
 *
 * This was the constant `'CampaignsHub'`, so an Arabic operator's tabs, bookmarks and history all
 * read the Latin name while every word inside the window was Arabic. `index.html` may stay neutral —
 * it is served before any locale is known — but the moment the app knows, the title follows.
 *
 * Resolved through the one resolver, so the tab cannot disagree with the rail above it.
 */
export function baseTitle(ar: boolean): string {
  return productName(ar ? 'ar' : 'en')
}

export function sectionTitle(
  pathname: string,
  groups: readonly NavGroup[],
  ar: boolean,
): string | null {
  let best: { to: string; label: string } | null = null

  for (const group of groups) {
    for (const leaf of group.leaves) {
      // A leaf may carry a query (an analytics view is `?tab=…` of one page): the path alone decides the title, and a flyout
      // category (NAV-ANALYTICS-001) is titled by its own name, not by whichever of its views the address happens to match.
      for (const path of [leaf.to.split('?')[0], ...(leaf.paths ?? [])]) {
        if (pathname !== path && !pathname.startsWith(`${path}/`)) {
          continue
        }

        if (best === null || path.length > best.to.length) {
          best = group.flyout ? { to: path, label: ar ? group.ar : group.en } : { to: path, label: ar ? leaf.ar : leaf.en }
        }
      }
    }
  }

  return best === null ? null : `${best.label} — ${baseTitle(ar)}`
}

/**
 * Applies the section title for the current route, and restores the document's own title on the way
 * out — a portal that renamed the tab and left it renamed would follow the reader back to the
 * marketing site.
 */
export function useSectionTitle(groups: readonly NavGroup[]): void {
  const { pathname } = useLocation()
  const ar = useUi((s) => s.locale) === 'ar'

  useEffect(() => {
    const previous = document.title
    const next = sectionTitle(pathname, groups, ar)

    if (next !== null) {
      document.title = next
    }

    return () => {
      document.title = previous
    }
  }, [pathname, groups, ar])
}
