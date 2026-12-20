import { Gauge, Globe, Images, Layers, LayoutDashboard, Store, TrendingUp } from 'lucide-react'
import type { NavGroup } from './SidebarNav'

/**
 * NAV-ANALYTICS-001 (Owner, 2026-12-20) — «التحليلات» is a main category of its own, directly above «الحملات», in every portal.
 *
 * Its six views are the analytics page's OWN sections (`?tab=`, see `ANALYTICS_SECTIONS`) — the same pages and addresses, no copy. They are
 * hidden by default and open as a flyout beside the rail on hover (a tap on a touch screen); pressing «التحليلات» itself opens the summary.
 * The period, the project and the analytics filters travel with the reader from one view to the next (`carry`).
 *
 * `also` lists every `?tab=` value that belongs to a view, so the rail keeps showing the right one when the reader drills into a member
 * of that section (a budget, a campaign table, an ad group…). `analyticsNav.test.ts` holds this list to the page's own sections.
 */
export const ANALYTICS_CARRY = ['from', 'to', 'compare', 'cfrom', 'cto', 'provider', 'campaign', 'outcome', 'objective'] as const

export function analyticsNavGroup(base: '/agency' | '/app', ent?: string): NavGroup {
  const to = (tab?: string) => `${base}/analytics${tab ? `?tab=${tab}` : ''}`
  const leaf = (tab: string | undefined, ar: string, en: string, icon: NavGroup['icon'], also: readonly string[]) => ({ to: to(tab), ar, en, icon, also, ...(ent ? { ent } : {}) })

  return {
    key: 'analytics',
    ar: 'التحليلات', en: 'Analytics', icon: TrendingUp,
    flyout: true,
    carry: ANALYTICS_CARRY,
    leaves: [
      leaf(undefined, 'الملخص', 'Summary', LayoutDashboard, ['performance', 's_performance']),
      leaf('objective', 'لوحة الأداء', 'Performance', Gauge, ['objective', 'budget', 'campaigns', 'ad_sets', 'ads', 'funnel', 's_board', 's_campaigns', 's_funnel']),
      leaf('platforms', 'المنصات', 'Platforms', Layers, ['platforms', 'audience', 'accounts', 's_platforms']),
      leaf('creative', 'المحتوى', 'Content', Images, ['creative', 's_creative']),
      leaf('site', 'الموقع', 'Website', Globe, ['site', 's_site']),
      leaf('store', 'المتجر', 'Store', Store, ['store', 's_store']),
    ],
  }
}
