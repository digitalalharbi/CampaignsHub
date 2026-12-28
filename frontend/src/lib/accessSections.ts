import { useQuery } from '@tanstack/react-query'
import { getData } from '@/lib/api/client'
import { useAuth } from '@/stores/auth'

/**
 * ACCESS-SECTIONS-001 — the signed-in member's effective access, from the server's one resolver
 * (`GET /api/v1/me/access`): role, the sections they may open, the clients they reach.
 *
 * The navigation HIDES a section the member lacks — it is not drawn disabled. This is presentation only: the server
 * refuses the same sections on every route (`EnforceSectionAccess` and each route's own check), so failing open
 * while the answer loads (or if it fails) shows at worst what the server will refuse anyway, and never empties the
 * rail on a slow network. Re-fetched on focus and every minute, so a change made in the access center reaches the
 * member's rail without signing in again.
 */
export interface MyAccess {
  /** ROLE-CONTROL-FULL-001 — `pages`: page → shown or hidden, the workspace's own decisions over the product's page list. */
  role: { slug: string; name_ar: string; name_en: string; pages?: RolePages | unknown[] } | null
  is_owner: boolean
  sections: string[]
  all_sections: { key: string; ar: string; en: string; allowed: boolean }[]
  /** WORKSPACE-SECTIONS-OFF-001 — sections the platform closed for the whole workspace (`invoices`, `subscription`, …). */
  workspace_off?: string[]
  clients: { all: boolean; ids: string[] }
}

/** Which of the sections an address belongs to, or null for everything else (never hidden by this). */
export function sectionOfPath(to: string): string | null {
  // An address may carry a query (`/analytics?tab=site`, NAV-ANALYTICS-001): the path alone decides the section.
  const path = to.replace(/^\/(app|agency)/, '').split(/[?#]/)[0]
  if (/^\/campaigns(\/|$)/.test(path)) return 'campaigns'
  if (/^\/budgets(\/|$)/.test(path)) return 'budgets'
  if (/^\/spend-limits(\/|$)/.test(path)) return 'spend_limits'
  if (/^\/billing(\/|$)/.test(path)) return 'invoices'
  if (/^\/(reports|delivery)(\/|$)/.test(path)) return 'reports'
  if (/^\/integrations(\/|$)/.test(path)) return 'integrations'
  if (/^\/team(\/|$)/.test(path)) return 'team'
  // TOOLS-FOR-ALL-001 — the planner and the tracking links: every member has them, the owner switches them off per member.
  if (/^\/(planner|short-links)(\/|$)/.test(path)) return 'tools'
  return null
}

/**
 * NAV-PAGE-PERMISSION-001 — the permission each page needs to OPEN, as the access center states it (the «page» key of
 * `WorkspaceRolePresets`' areas, and the read each page's first request makes).
 *
 * The seven sections above are the ones an owner can switch off per member; every other page still answers 403 to a
 * member whose role lacks its read permission. The rail offered those pages anyway, so an invited member saw every
 * area and was refused inside it («ليس لديك صلاحية لتنفيذ هذا الإجراء»). A page is now offered only to whoever holds
 * the permission it needs. Presentation only, as everywhere here: the server keeps refusing on every route.
 */
const PAGE_PERMISSION: ReadonlyArray<readonly [RegExp, string]> = [
  [/^\/clients(\/|$)/, 'clients.view'],
  [/^\/requests(\/|$)/, 'requests.view'],
  [/^\/messages(\/|$)/, 'messaging.view'],
  [/^\/(campaigns|ad-groups|ads|recommendations)(\/|$)/, 'campaigns.view'],
  [/^\/content(\/|$)/, 'content.view'],
  [/^\/files(\/|$)/, 'drive.view'],
  [/^\/goals(\/|$)/, 'ai.view'],
  [/^\/failed-actions(\/|$)/, 'campaigns.view'],
  [/^\/influencers(\/|$)/, 'influencers.view'],
  // FINANCE-ONLY-NAV-001 — the analytics board reads the same analytics; a finance member (budgets and invoices only) was offered it.
  // DASHBOARD-PATH-001 — `/dashboard` is the role landing now, open to every member; only «التحليلات» needs analytics.view.
  [/^\/analytics(\/|$)/, 'analytics.view'],
  [/^\/launch(\/|$)/, 'campaigns.launch'],
  [/^\/portfolio(\/|$)/, 'clients.view'],
  [/^\/(reports|delivery)(\/|$)/, 'reports.view'],
  [/^\/forms(\/|$)/, 'leads.view'],
  [/^\/(budgets|spend-limits)(\/|$)/, 'budget.view'],
  [/^\/billing(\/|$)/, 'billing.view'],
  [/^\/tasks(\/|$)/, 'tasks.view'],
  [/^\/alerts(\/|$)/, 'alerts.view'],
  [/^\/agents(\/|$)/, 'ai.view'],
  [/^\/automation(\/|$)/, 'automations.view'],
  [/^\/integrations(\/|$)/, 'integrations.view'],
  [/^\/subscriptions(\/|$)/, 'subscriptions.view'],
  // NAV-PAGE-PERMISSION-002 — the projects list reads `projects.view`; the team page answers `settings.manage` (TeamController::index).
  [/^\/projects\/?$/, 'projects.view'],
  [/^\/team(\/|$)/, 'settings.manage'],
  [/^\/settings(\/|$)/, 'settings.manage'],
]

/**
 * PM-TWO-JOBS-001 — Owner 2026-11-29: «مدير المشروع يحتاج شيئين: متابعة المتبقي للميزانيات، متابعة الأداء للحملات فقط».
 *
 * A role named here sees ONLY these pages, whatever else its role row or a per-member grant happens to hold: the budgets,
 * the campaigns with their ad groups and ads, the content library and analytics, plus the dashboard and his own account.
 * Everything else — clients, requests, conversations, reports, delivery, forms, tracking links, alerts, tasks, automation,
 * integrations, team and workspace settings — leaves his rail, and its address sends him to the dashboard
 * (`PageAccessGuard`). The workspace owner is never narrowed by this.
 */
const OVERSIGHT_PAGES: readonly RegExp[] = [
  /^\/(planner|short-links)(\/|$)/,
  /^\/?$/,
  /^\/(dashboard|home)(\/|$)/,
  /^\/(budgets|spend-limits|billing)(\/|$)/,
  /^\/(campaigns|ad-groups|ads)(\/|$)/,
  /^\/content(\/|$)/,
  /^\/analytics(\/|$)/,
  /^\/account(\/|$)/,
  /^\/notifications(\/|$)/,
]

/*
 * ROLE-DEFAULTS-ALL-001 — Owner 2026-11-29: every ready-made role sees a stated list of pages, so an invited member never sees
 * a page the owner did not expect. The pages any member always has (dashboard, account, notifications) are on every list.
 */
// BUDGET-PLANNER-001 — the budget planner reads no workspace data, so every role has it (Owner 2026-12-03: «لإدارة المشاريع داخل كل المساحات»).
// TOOLS-FOR-ALL-001 — Owner 2026-12-03: the tracking links too, for every role; the «tools» section switch takes both away.
const PLANNER = /^\/(planner|short-links)(\/|$)/
const ALWAYS: readonly RegExp[] = [/^\/?$/, /^\/(dashboard|home)(\/|$)/, /^\/account(\/|$)/, /^\/notifications(\/|$)/, PLANNER]
const CAMPAIGN_PAGES: readonly RegExp[] = [/^\/(campaigns|ad-groups|ads)(\/|$)/]

export const ROLE_PAGES: Readonly<Record<string, readonly RegExp[]>> = {
  // Finance: the budgets and the invoices, plus the campaigns to READ (FINANCE-CAMPAIGNS-READ-001, Owner 2026-12-16): the server
  // gives it `campaigns.view` only, so every action on those pages stays refused.
  finance: [...ALWAYS, /^\/(budgets|spend-limits|billing)(\/|$)/, ...CAMPAIGN_PAGES],
  // Paid media specialist: runs the campaigns — campaigns, new campaign, content, analytics, budgets, tracking links, improvement chances, alerts and tasks.
  'media-buyer': [...ALWAYS, ...CAMPAIGN_PAGES, /^\/launch(\/|$)/, /^\/content(\/|$)/, /^\/analytics(\/|$)/, /^\/(budgets|spend-limits)(\/|$)/, /^\/(short-links|recommendations)(\/|$)/, /^\/(alerts|tasks)(\/|$)/],
  // Content specialist: the content library, and the campaigns and analytics that content runs in.
  'content-specialist': [...ALWAYS, /^\/content(\/|$)/, ...CAMPAIGN_PAGES, /^\/analytics(\/|$)/],
  // Performance analyst: analytics, campaigns, content, reports, budgets and alerts.
  analyst: [...ALWAYS, /^\/analytics(\/|$)/, ...CAMPAIGN_PAGES, /^\/content(\/|$)/, /^\/reports(\/|$)/, /^\/(budgets|spend-limits)(\/|$)/, /^\/alerts(\/|$)/],
  // Client reporting specialist: reports and their delivery, with the analytics, campaigns and content they read.
  reporter: [...ALWAYS, /^\/(reports|delivery)(\/|$)/, /^\/analytics(\/|$)/, ...CAMPAIGN_PAGES, /^\/content(\/|$)/],
  // Viewer (read only): campaigns, content and analytics.
  viewer: [...ALWAYS, ...CAMPAIGN_PAGES, /^\/content(\/|$)/, /^\/analytics(\/|$)/],
  // MARKETING-ROLES-001 — the marketing manager and the head of projects: the project manager's pages plus invoices, read only.
  'marketing-manager': OVERSIGHT_PAGES,
  'projects-head': OVERSIGHT_PAGES,
  'project-manager': [
    /^\/(planner|short-links)(\/|$)/,
    /^\/?$/,
    /^\/(dashboard|home)(\/|$)/,
    /^\/(budgets|spend-limits)(\/|$)/,
    /^\/(campaigns|ad-groups|ads)(\/|$)/,
    /^\/content(\/|$)/,
    /^\/analytics(\/|$)/,
    /^\/account(\/|$)/,
    /^\/notifications(\/|$)/,
  ],
}

/**
 * ROLE-CONTROL-FULL-001 (Owner 2026-12-26: «احتاج تحكم 100% فيما يظهر ولا يظهر») — a page as the role editor names it: the address
 * without its portal, with the one query a page may carry (`?tab=`, the analytics views). The server accepts only this shape.
 */
export type RolePages = Record<string, boolean>

export function pageId(to: string): string {
  const [path, query = ''] = to.replace(/^\/(app|agency)/, '').split('#')[0].split('?')
  const tab = new URLSearchParams(query).get('tab')
  return `${path || '/'}${tab ? `?tab=${tab}` : ''}`
}

/** A page map as the server sends it: an empty one arrives as `[]` from PHP. */
export const rolePagesOf = (v: unknown): RolePages => (v && typeof v === 'object' && !Array.isArray(v) ? v as RolePages : {})

/** Whether a role-limited member may open an address (true when the role is not limited). */
export function rolePageAllowed(roleSlug: string | null | undefined, to: string): boolean {
  const pages = roleSlug ? ROLE_PAGES[roleSlug] : undefined
  if (!pages) return true
  const path = to.replace(/^\/(app|agency)/, '').split(/[?#]/)[0]
  return pages.some((re) => re.test(path))
}

/** The permission an address needs to open, or null when any member who reaches the portal may open it. */
export function permissionOfPath(to: string): string | null {
  // The query is not part of the page: `/analytics?tab=site` needs what `/analytics` needs, so no view can slip past the gate.
  const path = to.replace(/^\/(app|agency)/, '').split(/[?#]/)[0]
  for (const [re, key] of PAGE_PERMISSION) if (re.test(path)) return key

  return null
}

export function useMyAccess() {
  return useQuery({
    queryKey: ['me', 'access'],
    queryFn: () => getData<MyAccess>('/me/access'),
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    retry: false,
  })
}

/**
 * `(to) => boolean` — false for an address in a section the server says this member lacks, or a page whose permission
 * they do not hold (NAV-PAGE-PERMISSION-001). Fails open while the session or the access answer is still loading.
 */
/**
 * TEAM-SEES-001 — whether ONE person's rail offers a page, from that person's facts alone: their role (the page list a
 * ready-made role carries), whether they own the workspace, the permission keys they hold, and their section switches.
 *
 * The rail itself asks this for the signed-in person (`useSectionAllowed`), and the permissions screen asks it for any
 * member with the keys the access center returns for them, so «ما يظهر له» there is the rail they actually get, never a
 * description of it. `permissions: null` skips the permission check (nobody signed in yet), as the rail always did.
 */
export interface AccessView {
  roleSlug: string | null | undefined
  isOwner: boolean
  permissions: readonly string[] | null
  sections: readonly string[] | undefined
  /** ROLE-CONTROL-FULL-001 — the role's own page decisions; a page named here wins over the product's page list. */
  pages?: RolePages
  /** WORKSPACE-SECTIONS-OFF-001 — closed for the whole workspace: no member opens these, the owner included. */
  workspaceOff?: readonly string[]
}

/** WORKSPACE-SECTIONS-OFF-001 — the workspace-wide section an address belongs to: the eight member sections, plus the subscription. */
export function workspaceSectionOfPath(to: string): string | null {
  const path = to.replace(/^\/(app|agency)/, '').split(/[?#]/)[0]
  if (/^\/subscriptions(\/|$)/.test(path)) return 'subscription'

  return sectionOfPath(to)
}

/** Whether a role shows a page, before keys: the workspace's decision if it made one, else the product's page list. */
export function rolePageShown(view: Pick<AccessView, 'roleSlug' | 'pages'>, to: string): boolean {
  const decided = view.pages?.[pageId(to)]
  return decided ?? rolePageAllowed(view.roleSlug, to)
}

export function pageOpenFor(view: AccessView, to: string): boolean {
  const closed = workspaceSectionOfPath(to)
  if (closed !== null && view.workspaceOff?.includes(closed)) return false
  if (!view.isOwner && !rolePageShown(view, to)) return false
  const perm = permissionOfPath(to)
  if (perm !== null && view.permissions !== null && !view.isOwner && !view.permissions.includes(perm)) return false
  if (!view.sections) return true
  const section = sectionOfPath(to)

  return section === null || view.sections.includes(section)
}

export function useSectionAllowed(): (to: string) => boolean {
  const q = useMyAccess()
  const sections = q.data?.sections
  const user = useAuth((s) => s.user)
  // NAV-OWNER-001 — the workspace owner sees every section of their own workspace, whatever their role row holds.
  // The platform operator skips the role and permission checks too (the section switches still apply).
  return (to: string) => pageOpenFor({
    roleSlug: q.data?.role?.slug,
    isOwner: Boolean(q.data?.is_owner) || Boolean(user?.is_platform_admin),
    permissions: user ? user.permissions : null,
    sections,
    pages: rolePagesOf(q.data?.role?.pages),
    workspaceOff: q.data?.workspace_off,
  }, to)
}

/** WORKSPACE-SECTIONS-OFF-001 — whether the platform closed a section for this whole workspace (false while loading). */
export function useWorkspaceSectionOff(section: string): boolean {
  return Boolean(useMyAccess().data?.workspace_off?.includes(section))
}

export function usePageClosed(to: string): boolean {
  const q = useMyAccess()
  const user = useAuth((s) => s.user)
  const allowed = useSectionAllowed()
  if (!user || !q.isSuccess) return false
  return !allowed(to)
}
