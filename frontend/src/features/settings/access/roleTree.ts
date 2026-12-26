import { agencyFoldedLeaves, agencyNavGroups, agencySettingsGroup } from '@/layouts/agencyNav'
import type { NavGroup, NavLeaf } from '@/layouts/SidebarNav'
import { pageId, permissionOfPath, rolePageAllowed, sectionOfPath, type RolePages } from '@/lib/accessSections'
import type { RoleSection } from '../api'

/**
 * ROLE-CONTROL-FULL-001 (Owner 2026-12-26: «هذا غير مكتمل! يوجد تصنيفات واجزاء داخلية غير مكتملة لذلك احتاج تحكم 100% فيما
 * يظهر ولا يظهر وما يمكن تعديله او لا») — a role, page by page, as the side menu it draws.
 *
 * The «تعديل الدور» dialog set ten areas to hidden, view or manage, and named none of the pages under them: the agents, the
 * analytics views, the forms, the tracking links, the planner, the store and the website views were nowhere, and a page could
 * be closed only by the product's own page list (`ROLE_PAGES`), which nobody could change.
 *
 * Every category of the side menu is a card here and every page of it is a line, the folded pages (a new campaign, the
 * portfolio, the spend limits) under the category they belong to. A line is the pages one key opens; its level is:
 *
 * - **مخفي** — its pages are hidden for this role, its actions taken away, and its key too unless another shown line needs it;
 * - **عرض** — its pages are shown and its key held, without its actions;
 * - **إدارة** — its pages are shown, its key held, and its actions (each can still be unticked).
 *
 * Pages that share a key and sit apart (the improvement chances open with the campaigns' key) are a second line of that key:
 * shown or hidden, without a second set of actions. A page no key opens (the planner, the tracking links) is shown or hidden.
 * Each page of a line can be hidden on its own. The shown / hidden decisions are kept on the role (`roles.pages`); the
 * keys are what the server checks on every route, as before.
 */
export type LineLevel = 'none' | 'view' | 'manage'

export interface RoleAction { key: string; ar: string; en: string }

export interface RoleLine {
  /** The key the line's pages open with, or the address of a page no key opens. */
  id: string
  key: string | null
  /** The first line of its key carries its level and actions; a later one only shows or hides its own pages. */
  primary: boolean
  pages: NavLeaf[]
  actions: RoleAction[]
}

export interface RoleCard { group: NavGroup; lines: RoleLine[] }

/** Where each folded page belongs: the category a reader would look for it under. */
const FOLDED_INTO: Record<string, string> = { '/agency/launch': 'campaigns', '/agency/portfolio': 'clients', '/agency/spend-limits': 'finance' }

/** The home page every role keeps: it is where a closed page sends its reader, so it is never hidden. */
export const ALWAYS_SHOWN = new Set(['/dashboard'])

export function roleRail(): NavGroup[] {
  const groups = [...agencyNavGroups, agencySettingsGroup].map((g) => ({ ...g, leaves: [...g.leaves] }))
  for (const leaf of agencyFoldedLeaves) {
    const into = groups.find((g) => g.key === FOLDED_INTO[leaf.to])
    if (into) into.leaves.push(leaf)
  }
  return groups
}

export function roleCards(sections: readonly RoleSection[]): RoleCard[] {
  const rail = roleRail()
  const pageKeys = new Set(rail.flatMap((g) => g.leaves.map((l) => permissionOfPath(l.to)).filter((k): k is string => k !== null)))
  const actionsOf = (key: string): RoleAction[] => (sections.find((s) => s.page === key)?.actions ?? [])
    // The client scope is the «كل العملاء» switch; a key that opens a page of its own is that page's line.
    .filter((a) => a.key !== 'clients.view_all' && !pageKeys.has(a.key))
  const seen = new Set<string>()

  return rail.map((group) => {
    const lines: RoleLine[] = []
    for (const leaf of group.leaves) {
      const key = permissionOfPath(leaf.to)
      const line = key !== null ? lines.find((l) => l.key === key) : undefined
      if (line) { line.pages.push(leaf); continue }
      const primary = key !== null && !seen.has(key)
      if (key !== null) seen.add(key)
      // A later line of a key is named by its category too, so every line has its own name.
      const id = key === null ? pageId(leaf.to) : primary ? key : `${key}@${group.key}`
      lines.push({ id, key, primary, pages: [leaf], actions: primary && key !== null ? actionsOf(key) : [] })
    }
    return { group, lines }
  }).filter((c) => c.lines.length > 0)
}

/** What the editor holds: the role's keys and its page decisions. */
export interface RoleState { keys: Set<string>; pages: RolePages }

/** Whether the role shows a page, before keys: its own decision, else the product's page list for it. */
export const shownFor = (slug: string, st: RoleState, leaf: NavLeaf): boolean =>
  ALWAYS_SHOWN.has(pageId(leaf.to)) || (st.pages[pageId(leaf.to)] ?? rolePageAllowed(slug, leaf.to))

export function levelOf(slug: string, line: RoleLine, st: RoleState): LineLevel {
  const shown = line.pages.some((p) => shownFor(slug, st, p))
  if (line.key === null) return shown ? 'view' : 'none'
  if (!st.keys.has(line.key) || !shown) return 'none'
  return line.actions.some((a) => st.keys.has(a.key)) ? 'manage' : 'view'
}

/** A page no key opens, or one each member carries as a switch («tools»): shown or hidden, nothing to grant. */
export const isFreeLine = (line: RoleLine) => line.key === null
export const isMemberLine = (line: RoleLine) => line.key === null && line.pages.some((p) => sectionOfPath(p.to) === 'tools')

/**
 * The state after one line is set to a level. `cards` is every line of the role, so a key another shown line needs is kept.
 * `can` says which keys the editor may switch on; one it may not is left as it was.
 */
export function setLevel(slug: string, cards: readonly RoleCard[], st: RoleState, line: RoleLine, level: LineLevel, can: (key: string) => boolean): RoleState {
  const keys = new Set(st.keys)
  const pages: RolePages = { ...st.pages }
  for (const p of line.pages) if (!ALWAYS_SHOWN.has(pageId(p.to))) pages[pageId(p.to)] = level !== 'none'

  if (line.key !== null) {
    if (level === 'none') {
      for (const a of line.actions) keys.delete(a.key)
      const next: RoleState = { keys, pages }
      const needed = cards.some((c) => c.lines.some((l) => l !== line && l.key === line.key && l.pages.some((p) => shownFor(slug, next, p))))
      if (!needed) keys.delete(line.key)
    } else {
      if (can(line.key)) keys.add(line.key)
      for (const a of line.actions) {
        if (level === 'view') keys.delete(a.key)
        else if (can(a.key)) keys.add(a.key)
      }
    }
  }
  return { keys, pages }
}

/** One page of a line shown or hidden on its own; hiding its last shown page hides the line. */
export function setPage(slug: string, cards: readonly RoleCard[], st: RoleState, line: RoleLine, leaf: NavLeaf, shown: boolean, can: (key: string) => boolean): RoleState {
  const pages: RolePages = { ...st.pages, [pageId(leaf.to)]: shown }
  const next: RoleState = { keys: new Set(st.keys), pages }
  if (!shown && !line.pages.some((p) => shownFor(slug, next, p))) return setLevel(slug, cards, next, line, 'none', can)
  if (shown && line.key !== null && !next.keys.has(line.key) && can(line.key)) next.keys.add(line.key)
  return next
}

/** The page decisions worth keeping: the ones that differ from the product's own page list for this role. */
export function pagesToSave(slug: string, pages: RolePages): Record<string, boolean> {
  return Object.fromEntries(Object.entries(pages).filter(([id, shown]) => !ALWAYS_SHOWN.has(id) && shown !== rolePageAllowed(slug, `/agency${id}`)))
}
