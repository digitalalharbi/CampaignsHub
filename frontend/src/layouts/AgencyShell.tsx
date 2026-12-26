import { useLayoutEffect, type CSSProperties } from 'react'
import { PageAccessGuard } from '@/lib/PageAccessGuard'
import { Link } from 'react-router-dom'
import { getData } from '@/lib/api/client'
import { agencyAccentFor } from '@/features/requests/portal/useClientBranding'
import { productName } from '@/lib/brand'
import { useQuery } from '@tanstack/react-query'
import {
  Building2,
  Inbox,
  LayoutDashboard,
  Megaphone,
  Menu,
  Moon,
  PanelLeft,
  Sun,
  X,
} from 'lucide-react'
import { AccountMenu } from '@/features/account/UserMenu'
import { UsageMeterChip } from '@/features/subscriptions/UsageMeterChip'
import { CampaignsHubMark } from '@/components/brand/CampaignsHubMark'
import { NotificationCenter } from '@/features/notifications/NotificationCenter'
import { fetchMemberships } from '@/features/auth/memberships'
import { useUi } from '@/stores/ui'
import { useAuth } from '@/stores/auth'
import { useRail } from './railPreference'
import { AgencyScopeSwitcher } from '@/features/agency/AgencyScopeSwitcher'
import { ClientScopeChip } from '@/features/agency/ClientScopeChip'
import { useSectionAllowed } from '@/lib/accessSections'
import { SectionTabs } from './SectionTabs'
import { SidebarNav } from './SidebarNav'
import { agencyAllGroups, agencyNavGroups, agencySettingsGroup } from './agencyNav'
import { useProjectCapabilities } from '@/features/projects/capabilities'
import { PortalFrame, RailSections } from './PortalFrame'
import { AgencyNavBadges } from './navBadges'
import { CommandPalette, CommandPaletteButton } from '@/features/shell/CommandPalette'
import { AiConnectPromo } from '@/features/account/AiConnectPromo'
import { useSectionTitle } from './sectionTitle'
import type { MobileTab } from './MobileTabBar'
import { moreGroupsFrom } from './mobileTabs'

/**
 * The four an agency operator opens this portal for (MOBILE-APP-001).
 *
 * Clients is the axis an agency's whole day hangs off — it is second only to knowing where things
 * stand — and Requests is the inbox work arrives through. Projects, content, tasks, conversations,
 * alerts, analytics, reports, files, both kinds of invoicing, connections, team and settings are all
 * in More: eighteen sections is a rail, not a tab bar, and none of them is dropped.
 */
const AGENCY_TABS: MobileTab[] = [
  { to: '/agency/dashboard', ar: 'الرئيسية', en: 'Dashboard', icon: LayoutDashboard },
  { to: '/agency/clients', ar: 'العملاء', en: 'Clients', icon: Building2 },
  { to: '/agency/campaigns', ar: 'الحملات', en: 'Campaigns', icon: Megaphone },
  { to: '/agency/requests', ar: 'الطلبات', en: 'Requests', icon: Inbox },
]

/** NAV-PALETTE-001 — the doors the palette opens first, before anything is typed. */
const PALETTE_ACTIONS = [
  { id: 'launch', ar: 'حملة جديدة', en: 'New campaign', to: '/agency/launch' },
  { id: 'portfolio', ar: 'ملخص المشاريع', en: 'Projects overview', to: '/agency/portfolio' },
  { id: 'approvals', ar: 'راجع الموافقات المعلّقة', en: 'Review pending approvals', to: '/agency/agents/approvals' },
  { id: 'budget', ar: 'أضف ميزانية', en: 'Add a budget', to: '/agency/budgets' },
  { id: 'planner', ar: 'احسب ميزانية حملة', en: 'Plan a campaign budget', to: '/agency/planner' },
  { id: 'report', ar: 'أنشئ تقريرًا', en: 'Create a report', to: '/agency/reports' },
] as const

/**
 * The agency portal's shell (ADR 0002).
 *
 * A portal, not a skin: the navigation below is the agency's own, and the sections it links to are
 * mounted under `/agency/*` so an operator never leaves their portal mid-journey. The pages behind
 * several of those links are the SAME engines the advertiser portal uses — clients, projects,
 * campaigns, reports — because the business rules must not exist twice. What differs is the boundary:
 * every row is narrowed on the server by the membership's client scope.
 *
 * The header states the agency and, when the operator's membership names specific clients, says so
 * plainly. A partial view that looks like the whole agency is the failure mode this avoids.
 */

/**
 * Navigation lives in `agencyNav.ts` — the same twelve sections, grouped around the question an
 * agency actually asks. Clients is top level rather than one item inside Work, because for an agency
 * it is the axis everything else hangs off.
 */
function NavItems({ settings, ar, collapsed, onNavigate, categories }: { settings?: boolean; ar: boolean; collapsed?: boolean; onNavigate?: () => void; categories?: boolean }) {
  /*
   * TEAM-PROJECT-RBAC-001 — the rail stops offering doors that answer 403.
   *
   * A media buyer on a client's project was shown «Team & permissions», clicked it, and was refused.
   * That reads as a broken product rather than as a boundary, and it teaches a reader to distrust the
   * whole rail — the one thing a rail cannot afford.
   *
   * This is NOT the enforcement and must never be mistaken for it: the routes state the same
   * capabilities and the server refuses without them. `can()` fails OPEN — while the answer is
   * loading, with no project chosen, or if the request fails, every link is offered — because the
   * server fails closed, so the worst case here is the 403 that happens today, while failing closed
   * would empty somebody's rail on a slow network and look like an outage.
   */
  const { can } = useProjectCapabilities()
  // ACCESS-SECTIONS-001 — a section the member lacks is hidden, not drawn disabled.
  const sectionAllowed = useSectionAllowed()

  return (
    <SidebarNav
      groups={settings ? [agencySettingsGroup] : agencyNavGroups}
      ar={ar}
      collapsed={collapsed}
      onNavigate={onNavigate}
      allow={(leaf) => can(leaf.cap) && sectionAllowed(leaf.to)}
      label={settings ? (ar ? 'إعدادات الوكالة' : 'Agency settings') : (ar ? 'أقسام الوكالة' : 'Agency sections')}
      storageKey="nav.collapsed.agency"
      categories={categories}
    />
  )
}

/** Names the agency the operator is inside, and admits when the view is a subset of it. */
function AgencyIdentity({ collapsed }: { collapsed?: boolean }) {
  const ar = useUi((s) => s.locale) === 'ar'
  const state = useQuery({ queryKey: ['memberships'], queryFn: () => fetchMemberships(), staleTime: 60_000 })
  const current = state.data?.current ?? state.data?.memberships.find((m) => m.portal === 'agency') ?? null

  return (
    <div className={`flex items-center gap-2.5 ${collapsed ? 'justify-center' : 'px-1'}`}>
      {/*
        BRAND-MARK-001 — the product's own symbol, where a generic «people» glyph used to sit.
        The NAME beside it stays the tenant's: this is the agency's portal, and replacing their name
        with «CampaignsHub» would take their identity out of their own workspace. The platform is
        the mark; the workspace is the words. That is the same hierarchy the reports follow.
      */}
      {/*
        BRAND-MARK-001 — the MARK is the way home, and the name beside it is not.
        
        The phone bar has carried this link since the mark was put on it; the rail rendered
        the same identity as a plain span, so on the surface an operator uses most, the one
        place they look for «take me back to the start» did nothing.
        
        Only the mark. The words next to it are the TENANT's name, and the note below says
        why: the platform is the mark, the workspace is the words. Making their name navigate
        would be a claim about whose it is — and it goes to this portal's own home, never to
        the marketing site.
      */}
      <Link
        to="/agency"
        data-testid="shell-brand-mark"
        aria-label={productName(ar ? 'ar' : 'en')}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-primary-soft text-brand-mark outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
        data-brand-home="portal"
      >
        <CampaignsHubMark size={20} />
      </Link>
      {!collapsed && (
        <div className="min-w-0">
          <span className="block truncate font-heading text-sm font-extrabold tracking-tight text-text-primary">
            {current?.tenant.name ?? productName(ar ? 'ar' : 'en')}
          </span>
          <span data-testid="agency-scope-note" className="block truncate text-[11px] text-text-muted">
            {ar ? 'بوابة الوكالة' : 'Agency portal'}
          </span>
        </div>
      )}
    </div>
  )
}

/**
 * BRANDING-HIERARCHY-001 — the agency's accent in its own portal, once it has chosen one and white text can be read on it.
 * A workspace on the default changes nothing, and a branding request that fails leaves the product's accent in place.
 */
function useAgencyAccent(): CSSProperties | undefined {
  const branding = useQuery({
    queryKey: ['settings', 'branding'],
    queryFn: () => getData<{ branding: { primary_color?: string } }>('/settings/branding'),
    retry: false,
    staleTime: 300_000,
  })

  return agencyAccentFor(branding.data?.branding?.primary_color) as CSSProperties | undefined
}

export function AgencyShell() {
  const agencyAccent = useAgencyAccent()
  const { can } = useProjectCapabilities()
  const sectionAllowed = useSectionAllowed()
  const workspace = { group: agencySettingsGroup, allow: (leaf: { cap?: string; to: string }) => can(leaf.cap) && sectionAllowed(leaf.to) }
  const { theme, locale, toggleTheme, toggleLocale, sidebarOpen, setSidebarOpen } = useUi()
  const ar = locale === 'ar'
  /*
   * NOV-SIDEBAR-001 — the rail is the 64px strip until THIS person opens it, and that choice is kept per user.
   * Adopted before paint, so a person who left it open does not see it collapse and reopen.
   */
  const userId = useAuth((s) => s.user?.id)
  const sidebarCollapsed = useRail((s) => s.collapsed)
  const toggleSidebarCollapsed = useRail((s) => s.toggle)
  const hydrateRail = useRail((s) => s.hydrate)
  useLayoutEffect(() => hydrateRail(userId), [userId, hydrateRail])

  /* The tab says which screen it holds — it carried the marketing line on every one of them. */
  useSectionTitle(agencyAllGroups)

  return (
    <AgencyNavBadges>
    <PortalFrame
      style={agencyAccent}
      testId="agency-shell"
      railWidth={sidebarCollapsed ? 'w-16' : 'w-[264px]'}
      railCompact={sidebarCollapsed}
      drawerLabel={ar ? 'القائمة' : 'Menu'}
      tabs={AGENCY_TABS.filter((tab) => sectionAllowed(tab.to))}
      moreGroups={moreGroupsFrom([...agencyNavGroups, agencySettingsGroup], AGENCY_TABS, (leaf) => can(leaf.cap) && sectionAllowed(leaf.to))}
      // The agency's client → project scope, for the same reason (MOBILE-APP-001): every section
      // below it is read through that choice, and the drawer is no longer the phone's way in.
      moreHeader={<div className="grid gap-3"><AgencyScopeSwitcher /><AccountMenu variant="sidebar" workspace={workspace} /></div>}
      drawerOpen={sidebarOpen}
      onDrawerClose={() => setSidebarOpen(false)}
      rail={
        <>
          <div className={`flex items-center justify-between gap-2 ${sidebarCollapsed ? 'flex-col' : ''}`}>
            <AgencyIdentity collapsed={sidebarCollapsed} />
            {/* One button, both ways — the same control opens and closes the rail (NOV-SIDEBAR-001). */}
            <button
              onClick={toggleSidebarCollapsed}
              data-testid="rail-toggle"
              aria-expanded={!sidebarCollapsed}
              aria-label={sidebarCollapsed ? (ar ? 'فتح القائمة الجانبية' : 'Open sidebar') : (ar ? 'طي القائمة' : 'Collapse sidebar')}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-text-muted transition-colors hover:bg-surface-hover hover:text-text-primary"
            >
              <PanelLeft size={18} style={sidebarCollapsed !== ar ? { transform: 'scaleX(-1)' } : undefined} aria-hidden />
            </button>
          </div>
          {/* Client → project, the agency's own scope control (AGENCY-006). Above the rail because
              every section below it is read through that choice. */}
          <AgencyScopeSwitcher collapsed={sidebarCollapsed} />
          <RailSections><NavItems ar={ar} collapsed={sidebarCollapsed} categories /></RailSections>
          {/* RAIL-SETTINGS-001 — outside the scrolling sections, so it is in view on any screen height. */}
          <NavItems ar={ar} settings collapsed={sidebarCollapsed} categories />
          <AccountMenu variant="sidebar" collapsed={sidebarCollapsed} workspace={workspace} />
        </>
      }
      drawer={
        <>
          <div className="flex items-center justify-between gap-2">
            <AgencyIdentity />
            <button
              onClick={() => setSidebarOpen(false)}
              aria-label={ar ? 'إغلاق' : 'Close'}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-text-muted hover:bg-surface-hover"
            >
              <X size={18} />
            </button>
          </div>
          <AgencyScopeSwitcher />
          <NavItems ar={ar} onNavigate={() => setSidebarOpen(false)} />
          <NavItems ar={ar} settings onNavigate={() => setSidebarOpen(false)} />
          <AccountMenu variant="sidebar" workspace={workspace} />
        </>
      }
      header={
        <header className="sticky top-0 z-40 flex items-center gap-3 border-b border-border bg-surface/85 px-4 pb-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] backdrop-blur-md sm:px-6">
          <button
            onClick={() => setSidebarOpen(true)}
            aria-label={ar ? 'فتح القائمة' : 'Open menu'}
            aria-expanded={sidebarOpen}
            data-testid="drawer-open"
            className="flex h-11 w-11 items-center justify-center rounded-lg text-text-secondary hover:bg-surface-hover md:hidden"
          >
            <Menu size={19} />
          </button>

          {/*
            BRAND-MARK-001 — the identity on a PHONE.

            The rail carries it on a desktop, and a phone hides the rail: this bar had a hamburger,
            a language toggle and an avatar, and nothing at all saying what the product is. The mark
            alone, because a wordmark beside four controls on a 390px bar is what pushes them off it.
          */}
          <Link
            to="/agency"
            aria-label={productName(locale)}
            data-testid="mobile-brand-mark"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-primary-soft text-brand-mark lg:hidden"
          >
            <CampaignsHubMark size={18} />
          </Link>

          {/* CLIENT-SCOPE-TOP-001 — «كل العملاء» or one client's space; every section below reads the same choice. */}
          <ClientScopeChip />

          <div className="ms-auto flex min-w-0 items-center gap-1.5">
            <UsageMeterChip />
            {/* AI-CONNECT-EASY-001 — folded into the top bar beside the bell; it unfolds on a press. */}
            <AiConnectPromo />
            <CommandPaletteButton ar={ar} />
            <NotificationCenter />
            {/* BUDGET-FIX-POPUP-001 — a budget past its tolerance while its campaigns still spend opens a fix window on any page. */}
            <button
              onClick={toggleLocale}
              aria-label="Toggle language"
              className="flex h-11 min-w-11 items-center justify-center rounded-lg px-2 text-sm font-semibold text-text-secondary hover:bg-surface-hover sm:h-9 sm:min-w-9"
            >
              {ar ? 'EN' : 'ع'}
            </button>
            <button
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="flex h-11 w-11 items-center justify-center rounded-lg text-text-secondary hover:bg-surface-hover sm:h-9 sm:w-9"
            >
              {theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}
            </button>
            <div className="ms-1"><AccountMenu variant="topbar" workspace={workspace} /></div>
          </div>
        </header>
      }
    >
      {/* NAV-SECTIONS-001 — the current category's pages, as tabs above the page. */}
      <SectionTabs groups={agencyNavGroups} ar={ar} allow={(leaf) => can(leaf.cap) && sectionAllowed(leaf.to)} />
      <PageAccessGuard portal="agency" />
      <CommandPalette
        groups={[...agencyNavGroups, agencySettingsGroup]}
        allow={(leaf) => can(leaf.cap) && sectionAllowed(leaf.to)}
        actions={PALETTE_ACTIONS.filter((a) => sectionAllowed(a.to))}
      />
    </PortalFrame>
    </AgencyNavBadges>
  )
}
