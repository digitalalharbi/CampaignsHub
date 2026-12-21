import { Link, useLocation } from 'react-router-dom'
import { leafActive, type NavGroup, type NavLeaf } from './SidebarNav'
import { BadgePill, useNavBadges, sumBadges } from './navBadges'

/**
 * The analytics board keeps its own tabs and first-screen figures in the first viewport (the sweep's 1366×768 rule).
 *
 * OPS-V2-PARALLEL-001 (Owner, 2026-12-21) — the operations and agents pages lost their exemption: they drew one strip
 * (`OpsHubBar`) that put alerts and tasks («العمليات») beside automation and the agents («الوكلاء»), two categories the
 * Owner keeps apart in the rail. Each now shows its own category's pages, like every other category.
 */
const HAS_OWN_BAR = /^\/(agency|app)\/analytics(\/|$)/

/**
 * NAV-SECTIONS-001 — the pages of the current category, as tabs above the page.
 *
 * One row, one level: a category with one permitted page draws nothing, and every tab is an existing address.
 */
export function SectionTabs({ groups, ar, allow }: { groups: readonly NavGroup[]; ar: boolean; allow: (leaf: NavLeaf) => boolean }) {
  const { pathname, search } = useLocation()
  const badges = useNavBadges()
  if (HAS_OWN_BAR.test(pathname)) return null

  const visible = groups.map((g) => ({ ...g, leaves: g.leaves.filter(allow) }))
  const all = visible.flatMap((g) => g.leaves)
  const group = visible.find((g) => g.leaves.some((l) => leafActive(l, all, pathname, search)))
  if (!group) return null

  const tabs = group.leaves.filter((l) => l.tab !== false)
  if (tabs.length < 2) return null

  return (
    <nav aria-label={ar ? group.ar : group.en} data-testid="section-tabs" className="mb-3 flex flex-wrap items-center gap-1.5">
      {tabs.map((leaf) => {
        // A level the page draws itself (ad groups, ads) still belongs to the first tab.
        const active = leafActive(leaf, all, pathname, search)
          || (leaf === tabs[0] && group.leaves.some((l) => l.tab === false && leafActive(l, all, pathname, search)))
        const badge = sumBadges([leaf.to], badges)

        return (
          <Link
            key={leaf.to}
            to={leaf.to}
            aria-current={active ? 'page' : undefined}
            className={`inline-flex min-h-11 items-center gap-2 rounded-[var(--radius-pill)] border px-4 text-sm font-semibold transition-colors ${
              active ? 'border-brand-500 bg-brand-500/10 text-text-primary' : 'border-border bg-surface text-text-secondary hover:bg-surface-hover hover:text-text-primary'
            }`}
          >
            <leaf.icon size={16} aria-hidden />
            {ar ? leaf.ar : leaf.en}
            {badge && <BadgePill badge={badge} />}
          </Link>
        )
      })}
    </nav>
  )
}
