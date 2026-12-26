import { Link } from 'react-router-dom'
import { PageAccessGuard } from '@/lib/PageAccessGuard'
import {
  Megaphone,
  BarChart3,
  FolderKanban,
  LayoutDashboard,
  Menu,
  Moon,
  PanelLeft,
  PanelRight,
  Sun,
  X,
} from 'lucide-react'
import { ProjectSwitcher } from '@/components/ProjectSwitcher'
import { AccountMenu } from '@/features/account/UserMenu'
import { UsageMeterChip } from '@/features/subscriptions/UsageMeterChip'
import { NotificationCenter } from '@/features/notifications/NotificationCenter'
import { useUi } from '@/stores/ui'
import { useAuth } from '@/stores/auth'
import { useSectionAllowed } from '@/lib/accessSections'
import { SectionTabs } from './SectionTabs'
import { SidebarNav } from './SidebarNav'
import { AgencyNavBadges } from './navBadges'
import { CommandPalette, CommandPaletteButton } from '@/features/shell/CommandPalette'
import { appAllGroups, appNavGroups, appSettingsGroup } from './appNav'
import { PortalFrame, RailSections } from './PortalFrame'
import { OpsPanel } from './OpsPanel'
import { AiConnectPromo } from '@/features/account/AiConnectPromo'
import { useSectionTitle } from './sectionTitle'
import type { MobileTab } from './MobileTabBar'
import { moreGroupsFrom } from './mobileTabs'
import { CampaignsHubMark } from '@/components/brand/CampaignsHubMark'
import { brand, productName } from '@/lib/brand'

// `ent` = the account-entitlement nav key; an item shows only when it's in the workspace's entitled nav.

/**
 * The four an advertiser opens this portal for (MOBILE-APP-001).
 *
 * «كل حملاتك الإعلانية المدفوعة في مكان واحد» is the promise, so the bar is: where things stand, the
 * campaigns themselves, the numbers behind them, and the projects they belong to. Content, reports,
 * alerts, tasks, files, integrations, subscription and settings are all one tap away in More — none
 * of them is gone, and none of them is something you reach for several times an hour on a phone.
 */
const APP_TABS: MobileTab[] = [
  { to: '/app/dashboard', ar: 'الرئيسية', en: 'Dashboard', icon: LayoutDashboard },
  { to: '/app/campaigns', ar: 'الحملات', en: 'Campaigns', icon: Megaphone },
  { to: '/app/analytics', ar: 'التحليلات', en: 'Analytics', icon: BarChart3 },
  { to: '/app/projects', ar: 'المشاريع', en: 'Projects', icon: FolderKanban },
]

/**
 * Navigation lives in `appNav.ts` — the same sixteen sections the flat rail had, grouped by the
 * question the advertiser is asking. See that file for why each group holds what it does.
 */
function NavItems({ settings, collapsed, onNavigate, categories }: { settings?: boolean; collapsed?: boolean; onNavigate?: () => void; categories?: boolean }) {
  const ar = useUi((s) => s.locale) === 'ar'
  // Filter by the workspace's entitlements (personal = full menu; company = simplified). No
  // entitlements yet (older payload) → show everything, preserving the previous behaviour.
  const nav = useAuth((s) => s.user?.account?.nav)
  // ACCESS-SECTIONS-001 — a section the member lacks is hidden, not drawn disabled.
  const sectionAllowed = useSectionAllowed()

  return (
    <SidebarNav
      groups={settings ? [appSettingsGroup] : appNavGroups}
      ar={ar}
      collapsed={collapsed}
      onNavigate={onNavigate}
      allow={(leaf) => (!nav || leaf.ent === undefined || nav.includes(leaf.ent)) && sectionAllowed(leaf.to)}
      label={settings ? (ar ? 'إعدادات مساحة العمل' : 'Workspace settings') : (ar ? 'أقسام مساحة العمل' : 'Workspace sections')}
      storageKey="nav.collapsed.app"
      categories={categories}
    />
  )
}

function Brand({ collapsed }: { collapsed?: boolean }) {
  const { locale } = useUi()

  /*
   * BRAND-MARK-001 — the lockup is the way home, and on a desktop it was not a link at all.
   *
   * The phone bar has carried `<Link to="/app">` since the mark was put on it. The rail beside it
   * rendered the same identity as a plain `<div>`, so the one place a reader looks for «take me back
   * to the start» did nothing on the surface they use it on most. Nobody reported it because a dead
   * logo raises no error: it simply does not respond, and a reader concludes the product works that
   * way.
   *
   * It goes to this portal's own home and never to the marketing site — an authenticated reader sent
   * to the public homepage has been logged out as far as they can tell.
   *
   * The WHOLE lockup is the link here because the whole lockup is the product's own identity. The
   * agency and influencer rails put the tenant's name beside the same mark, and there only the mark
   * is the link: their name is theirs, and a name that navigates somewhere is a claim about what it
   * belongs to.
   */
  return (
    <Link
      to="/app"
      data-testid="shell-brand-home"
      aria-label={productName(locale)}
      className={`flex items-center gap-2.5 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-brand-600 ${collapsed ? 'justify-center' : 'px-1'}`}
    >
      {/*
        BRAND-CANONICAL-001 — the NAME comes from the identity too, not just the mark.
        
        #399 gave this shell the canonical mark and left the wordmark hand-written beside it, so an
        Arabic account — most of them — read «CampaignsHub» in Latin where the identity says
        «كامبينز هب». Half a lockup composed locally is how the two halves come to disagree, and the
        English half was the one nobody noticed because it looked right in English.
        
        The tile survives: it is this shell's own chrome, not a second logo, and the collapsed rail
        still needs a square to sit in.
      */}
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-primary-soft text-brand-mark" data-testid="shell-brand-mark">
        <CampaignsHubMark size={20} />
      </span>
      {!collapsed && (
        <span className="font-heading text-lg font-extrabold tracking-tight text-text-primary">
          {locale === 'ar' ? brand.lockup.nameAr : brand.lockup.nameEn}
        </span>
      )}
    </Link>
  )
}

export function AppShell() {
  const { theme, locale, toggleTheme, toggleLocale, sidebarOpen, setSidebarOpen, sidebarCollapsed, toggleSidebarCollapsed, opsPanelOpen, toggleOpsPanel } =
    useUi()
  const nav = useAuth((s) => s.user?.account?.nav)

  /* The tab says which screen it holds — it carried the marketing line on every one of them. */
  useSectionTitle(appAllGroups)

  // The same entitlement filter the rail applies, so the phone offers the same set — never more.
  const sectionAllowed = useSectionAllowed()
  const allowed = (leaf: { ent?: string; to: string }) => (!nav || leaf.ent === undefined || nav.includes(leaf.ent)) && sectionAllowed(leaf.to)
  const workspace = { group: appSettingsGroup, allow: allowed }
  const moreGroups = moreGroupsFrom([...appNavGroups, appSettingsGroup], APP_TABS, allowed)

  return (
    <AgencyNavBadges prefix="/app">
    <PortalFrame
      railWidth={sidebarCollapsed ? 'w-[76px]' : 'w-[264px]'}
      /*
        DASH-WIDTH-001 — the operational portal is not a reading measure.
        
        `PortalFrame` caps content at 1440px, which is right for a page of prose and wrong for this
        one. On a 2000px screen it left roughly 560px of empty margin beside a dashboard whose whole
        purpose is putting spend, platforms, the funnel and the campaign table in view together —
        so the panels stacked into a tall column while a third of the screen sat unused.
        
        1920 rather than `none`: the cap still exists, because a KPI row stretched across an
        ultrawide becomes four numbers separated by a hand-span, and a table row that wide costs the
        eye the trip back to the campaign name. This is the widest layout the grid was designed for,
        not the absence of one.
        
        The prop already existed for exactly this — «Portals with dense tables use the wide one».
        This portal is the dense one and had never asked.
      */
      contentWidth="max-w-[1920px]"
      tabs={APP_TABS}
      moreGroups={moreGroups}
      endPanel={opsPanelOpen ? <OpsPanel /> : null}
      /*
        * The project switcher lives HERE on a phone, not only in the drawer (MOBILE-APP-001).
        *
        * The bottom bar carries destinations; the switcher is context, and every destination is read
        * through it. Removing the hamburger below `sm` — correct for an app shell — left it with no
        * door at all on a real phone, which is a feature removed to make navigation fit. It is the
        * first thing in the sheet because choosing the project comes before choosing the section.
        */
      moreHeader={<div className="grid gap-3"><ProjectSwitcher /><AccountMenu variant="sidebar" workspace={workspace} /></div>}
      drawerOpen={sidebarOpen}
      onDrawerClose={() => setSidebarOpen(false)}
      rail={
        <>
          <div className="flex items-center justify-between">
            <Brand collapsed={sidebarCollapsed} />
            {!sidebarCollapsed && (
              <button
                onClick={toggleSidebarCollapsed}
                aria-label="Collapse sidebar"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-text-muted transition-colors hover:bg-surface-hover hover:text-text-primary"
              >
                <PanelLeft size={17} />
              </button>
            )}
          </div>
          {sidebarCollapsed ? (
            <button
              onClick={toggleSidebarCollapsed}
              aria-label="Expand sidebar"
              className="mx-auto flex h-8 w-8 items-center justify-center rounded-lg text-text-muted transition-colors hover:bg-surface-hover hover:text-text-primary"
            >
              <PanelLeft size={17} className="rotate-180" />
            </button>
          ) : (
            <ProjectSwitcher />
          )}
          <RailSections><NavItems collapsed={sidebarCollapsed} categories /></RailSections>
          {/* RAIL-SETTINGS-001 — outside the scrolling sections, so it is in view on any screen height. */}
          <NavItems settings collapsed={sidebarCollapsed} categories />
          <AccountMenu variant="sidebar" collapsed={sidebarCollapsed} workspace={workspace} />
        </>
      }
      drawer={
        <>
          <div className="flex items-center justify-between">
            <Brand />
            <button
              onClick={() => setSidebarOpen(false)}
              aria-label="Close"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-text-muted hover:bg-surface-hover"
            >
              <X size={18} />
            </button>
          </div>
          <ProjectSwitcher />
          <NavItems onNavigate={() => setSidebarOpen(false)} />
          <NavItems settings onNavigate={() => setSidebarOpen(false)} />
          <AccountMenu variant="sidebar" workspace={workspace} />
        </>
      }
      header={
        <header className="sticky top-0 z-40 flex items-center gap-3 border-b border-border bg-surface/85 px-4 py-2.5 backdrop-blur-md sm:px-6">
          {/*
            * The hamburger is a DESKTOP-tablet control now (`md:hidden` still, but `hidden` below
            * `sm`): on a phone the bottom bar is the navigation, and two ways to open the same rail
            * is the clutter this pass exists to remove. Between `sm` and `md` — a small tablet, no
            * rail and no tab bar — it is still the only way in, so it stays there.
            */}
          <button
            onClick={() => setSidebarOpen(true)}
            aria-label="Open menu"
            className="hidden h-11 w-11 items-center justify-center rounded-lg text-text-secondary hover:bg-surface-hover sm:flex sm:h-9 sm:w-9 md:hidden"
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
            to="/app"
            aria-label={productName(locale)}
            data-testid="mobile-brand-mark"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-primary-soft text-brand-mark lg:hidden"
          >
            <CampaignsHubMark size={18} />
          </Link>

          {/* NAV-PALETTE-001 — the search is a real jump-and-act box here too, not a drawing of one. */}
          <CommandPaletteButton ar={locale === 'ar'} />

          <div className="ms-auto flex min-w-0 items-center gap-1.5">
            <UsageMeterChip />
            {/* AI-CONNECT-EASY-001 — folded into the top bar beside the bell; it unfolds on a press. */}
            <AiConnectPromo />
            <NotificationCenter />
            {/* BUDGET-FIX-POPUP-001 — a budget past its tolerance while its campaigns still spend opens a fix window on any page. */}
            {/* OPS-PANEL-001 — desktop only; on a phone the panel does not exist. */}
            <button
              onClick={toggleOpsPanel}
              aria-label={locale === 'ar' ? 'لوحة التشغيل' : 'Operations panel'}
              aria-pressed={opsPanelOpen}
              data-testid="ops-panel-toggle"
              className={`hidden h-9 w-9 items-center justify-center rounded-lg hover:bg-surface-hover lg:flex ${opsPanelOpen ? 'bg-surface-hover text-text-primary' : 'text-text-secondary'}`}
            >
              <PanelRight size={18} className="rtl:-scale-x-100" />
            </button>
            <button
              onClick={toggleLocale}
              aria-label="Toggle language"
              className="flex h-11 min-w-11 items-center justify-center rounded-lg px-2 text-sm font-semibold text-text-secondary hover:bg-surface-hover sm:h-9 sm:min-w-9"
            >
              {locale === 'ar' ? 'EN' : 'ع'}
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
      <SectionTabs groups={appNavGroups} ar={locale === 'ar'} allow={allowed} />
      <PageAccessGuard portal="app" />
      <CommandPalette groups={[...appNavGroups, appSettingsGroup]} allow={allowed} withClients={false} actions={[]} />
    </PortalFrame>
    </AgencyNavBadges>
  )
}
