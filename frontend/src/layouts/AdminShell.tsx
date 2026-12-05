import { useLayoutEffect } from 'react'
import { Link, NavLink, Outlet } from 'react-router-dom'
import {
  Bell,
  Bot,
  ClipboardCheck,
  CreditCard,
  PackagePlus,
  ArrowRightLeft,
  Gauge,
  Receipt,
  ShieldAlert,
  Inbox,
  MessagesSquare,
  ScrollText,
  Settings,
  Building2,
  LayoutDashboard,
  LayoutGrid,
  Menu,
  Moon,
  PanelLeft,
  Plug,
  Sun,
  Mail,
  Coins,
  ToggleRight,
  X,
} from 'lucide-react'
import { AccountMenu } from '@/features/account/UserMenu'
import { useUi } from '@/stores/ui'
import { useAuth } from '@/stores/auth'
import { useRail } from './railPreference'
import { PortalFrame } from './PortalFrame'
import type { MobileMoreGroup, MobileTab } from './MobileTabBar'
import { CampaignsHubMark } from '@/components/brand/CampaignsHubMark'
import { productName } from '@/lib/brand'

/**
 * The platform owner's shell (ADR 0002, ADMIN-001).
 *
 * Visually distinct on purpose — a slate mark rather than the brand green — because the one thing
 * that must never happen here is mistaking this for a workspace. Every other portal administers its
 * own data; this one can suspend a customer.
 *
 * It is NOT a copy of a tenant's dashboard with different rows. The owner's job is tenants, access,
 * plans and the trail; campaigns, clients and reports are deliberately absent.
 */

/**
 * Four entries, not fourteen. The owner's console administers the platform; it is not a second copy
 * of a tenant's workspace, and the structure rule is a maximum of two levels — so related things are
 * grouped behind tabs on one page rather than given a rail entry each.
 */
/**
 * What the owner does most days (SIMPLIFY-004).
 *
 * The rail was eight flat entries in no particular order, and two of them do not belong beside daily
 * work: `/admin/cutover` is a ONE-TIME migration that retires the client portal's OTP engine, and
 * `/admin/settings/integrations/payments` is a page inside System settings given a second name in the
 * rail — the same destination under two headings, which is how somebody comes to believe there are
 * two of something.
 *
 * Both are still one click away, under «متقدم» at the foot of the rail. Nothing was removed; a rarely
 * used tool simply stopped competing for attention with the queue somebody opens every morning.
 */
const adminNav = [
  { to: '/admin', group: 'daily', ar: 'نظرة عامة', en: 'Overview', icon: LayoutDashboard, end: true },
  // The queue in front of Tenants: applications that have not become one yet (SIGNUP-003).
  { to: '/admin/registrations', group: 'daily', ar: 'طلبات التسجيل', en: 'Registrations', icon: ClipboardCheck },
  // PLATFORM-SERVICE-INBOX-001 — services ordered from the official site, owned by the platform.
  { to: '/admin/requests', group: 'daily', ar: 'الطلبات', en: 'Requests', icon: Inbox },
  // PLATFORM-INBOX-ATTENTION-001 — contact messages, support tickets and data requests addressed to the platform.
  { to: '/admin/inbox', group: 'daily', ar: 'الوارد', en: 'Inbox', icon: MessagesSquare },
  { to: '/admin/tenants', group: 'customers', ar: 'المستأجرون', en: 'Tenants', icon: Building2 },
  { to: '/admin/billing', group: 'customers', ar: 'الخطط والاشتراكات', en: 'Plans & subscriptions', icon: CreditCard },
  // PRICING-ADDONS-001 — priced and opened for sale here; requests are approved in each tenant's drawer.
  { to: '/admin/addons', group: 'customers', ar: 'الإضافات', en: 'Add-ons', icon: PackagePlus },
  // PRICING-MIGRATION-001 — launch-plan subscribers onto the current catalogue: previewed, typed, at period end.
  { to: '/admin/plan-migration', group: 'customers', ar: 'نقل الباقات', en: 'Plan migration', icon: ArrowRightLeft },
  { to: '/admin/usage', group: 'customers', ar: 'الاستخدام والرصيد', en: 'Usage and credits', icon: Gauge },
  { to: '/admin/tax', group: 'customers', ar: 'ضريبة القيمة المضافة', en: 'VAT', icon: Receipt },
  // MAIL-014 — beside the audit trail, because both answer «what did the platform do?». Separate
  // entries because one is about people's actions and the other about the mailer's.
  { to: '/admin/email', group: 'system', ar: 'البريد والتسليم', en: 'Email & delivery', icon: Mail },
  { to: '/admin/notifications', group: 'system', ar: 'الإشعارات', en: 'Notifications', icon: Bell },
  { to: '/admin/audit', group: 'system', ar: 'السجلات والتدقيق', en: 'Logs & audit', icon: ScrollText },
  /*
   * PROVCFG-001 — a daily entry, not an advanced one.
   *
   * It sits beside the rest because it is the gate every customer integration passes through: until
   * a provider is configured HERE, nobody in any workspace can connect that platform at all. Filing
   * it under «متقدم» beside the one-time portal cutover would put the reason nothing is syncing two
   * clicks and one guess away from the person looking for it.
   */
  { to: '/admin/settings/integrations', group: 'system', ar: 'مزوّدو التكامل', en: 'Integration providers', icon: Plug },
  // AI-PLATFORM-KEY-001 — the platform's AI key and each plan's monthly allowance per person.
  { to: '/admin/settings/ai', group: 'system', ar: 'مفتاح AI', en: 'AI key', icon: Bot },
  // SUPERADMIN-FEATURES-001 — a capability on or off for every workspace.
  { to: '/admin/features', group: 'system', ar: 'الخصائص', en: 'Features', icon: ToggleRight },
  { to: '/admin/settings', group: 'system', ar: 'إعدادات النظام', en: 'System settings', icon: Settings },
  // PLATFORM-OWNER-ACCESS-001 — every workspace, entered as its owner. Appended so the indexes ADMIN_TABS reads stay where they are.
  { to: '/admin/workspaces', group: 'daily', ar: 'دخول المساحات', en: 'Enter workspaces', icon: LayoutGrid },
] as const

/**
 * ADMIN-CONSOLE-NAV-001 — three short sections instead of one long list of seventeen: the day's queue, the customers and
 * their money, and the platform itself. Collapsed, each section is a thin divider between icons.
 */
const ADMIN_GROUPS = [
  { key: 'daily', ar: 'اليوم', en: 'Today' },
  { key: 'customers', ar: 'العملاء والاشتراكات', en: 'Customers & billing' },
  { key: 'system', ar: 'النظام', en: 'System' },
] as const

/** Rare and technical. Reachable, but not competing with the daily queue. */
const adminAdvancedNav = [
  { to: '/admin/settings/integrations/payments', ar: 'وسائل الدفع', en: 'Payment methods', icon: CreditCard },
  /*
   * FX-FEED-001 — the rate supply.
   *
   * Advanced rather than daily: once a source is configured it runs on a schedule and nobody opens
   * this again. It is the page an operator needs on exactly two occasions — choosing a publisher, and
   * the day a client's report shows figures withheld for want of a rate.
   */
  { to: '/admin/settings/currency-rates', ar: 'أسعار الصرف', en: 'Exchange rates', icon: Coins },
  { to: '/admin/cutover', ar: 'انتقال بوابة العملاء', en: 'Portal cutover', icon: ShieldAlert },
] as const

/**
 * The four the platform owner opens this console for (MOBILE-APP-001).
 *
 * Registrations is the queue somebody works through every morning, Tenants is who exists, Billing is
 * whether they are paying. Email, audit, integration providers, system settings and the advanced
 * tools are in More — reached on a phone when something needs checking, not several times an hour.
 */
const ADMIN_TABS: MobileTab[] = [
  { to: '/admin', ar: 'نظرة عامة', en: 'Overview', icon: adminNav[0].icon, end: true },
  { to: '/admin/registrations', ar: 'طلبات التسجيل', en: 'Registrations', icon: adminNav[1].icon },
  { to: '/admin/tenants', ar: 'المستأجرون', en: 'Tenants', icon: adminNav[4].icon },
  { to: '/admin/billing', ar: 'الاشتراكات', en: 'Billing', icon: adminNav[5].icon },
]

/**
 * Everything else, derived from the two rails rather than restated.
 *
 * Admin's navigation is two flat arrays, not the grouped shape the other portals use, so the sheet
 * is built from those arrays directly — same principle as `moreGroupsFrom`: add an entry to
 * `adminNav` and it reaches a phone with no second edit.
 */
const ADMIN_MORE: MobileMoreGroup[] = [
  {
    key: 'console', ar: 'الإدارة', en: 'Console',
    items: adminNav.filter((i) => !ADMIN_TABS.some((t) => t.to === i.to)).map((i) => ({ ...i })),
  },
  { key: 'advanced', ar: 'متقدم', en: 'Advanced', items: adminAdvancedNav.map((i) => ({ ...i })) },
]

type NavEntry = (typeof adminNav)[number] | (typeof adminAdvancedNav)[number]

function NavItems({ ar, collapsed, onNavigate }: { ar: boolean; collapsed?: boolean; onNavigate?: () => void }) {
  const render = (list: readonly NavEntry[]) =>
    list.map(({ to, icon: Icon, ...label }) => (
      <NavLink
        key={to}
        to={to}
        end={'end' in label ? label.end : undefined}
        onClick={onNavigate}
        title={collapsed ? (ar ? label.ar : label.en) : undefined}
        className={({ isActive }) =>
          `group relative flex items-center rounded-xl text-sm font-semibold transition ${
            collapsed ? 'justify-center p-2.5' : 'gap-3 px-3 py-2.5'
          } ${
            isActive
              ? 'bg-[var(--brand-background)] text-brand-600'
              : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary'
          }`
        }
      >
        {({ isActive }) => (
          <>
            {isActive && <span className="absolute inset-y-2 start-0 w-[3px] rounded-full bg-brand-600" aria-hidden />}
            <Icon size={19} strokeWidth={isActive ? 2.4 : 2} aria-hidden />
            {/* Collapsed, the name stays for screen readers (and is what a test reads), the icon carries the tooltip. */}
            {collapsed ? <span className="sr-only">{ar ? label.ar : label.en}</span> : <span>{ar ? label.ar : label.en}</span>}
          </>
        )}
      </NavLink>
    ))

  return (
    <>
      <nav aria-label={ar ? 'أقسام إدارة المنصة' : 'Platform sections'} className="flex flex-col gap-1">
        {ADMIN_GROUPS.map((g, n) => (
          <div key={g.key} className="flex flex-col gap-1">
            {collapsed
              ? n > 0 && <span className="mx-auto my-1 h-px w-6 bg-border" aria-hidden />
              : <span className="px-3 pt-2 text-xs font-bold text-text-muted">{ar ? g.ar : g.en}</span>}
            {render(adminNav.filter((i) => i.group === g.key))}
          </div>
        ))}
      </nav>

      <div className="mt-auto" />

      {/* Separated, not hidden — see the note on `adminAdvancedNav`. */}
      <nav
        aria-label={ar ? 'أدوات متقدمة' : 'Advanced tools'}
        data-testid="admin-advanced-nav"
        className="flex flex-col gap-1 border-t border-border pt-2"
      >
        {!collapsed && (
          <span className="px-3 pb-1 text-[11px] font-bold uppercase tracking-wide text-text-muted">
            {ar ? 'متقدم' : 'Advanced'}
          </span>
        )}
        {render(adminAdvancedNav)}
      </nav>
    </>
  )
}

/**
 * Says plainly WHERE the viewer is, because this console can change every customer's access and
 * mistaking it for a workspace is the expensive error. There is no membership to read here — the
 * owner belongs to no tenant, which is the point.
 */
function PlatformIdentity({ collapsed }: { collapsed?: boolean }) {
  const ar = useUi((s) => s.locale) === 'ar'

  return (
    <div className={`flex items-center gap-2.5 ${collapsed ? 'justify-center' : 'px-1'}`}>
      {/*
        The canonical mark, in the slate container this shell chose ON PURPOSE.

        The distinction admin needs is «this is not a tenant workspace», and the file says so a few
        lines up. That distinction belongs to the CONTAINER, not to a second logo: the geometry stays
        the product's one mark and inherits white from the tile, exactly as it does in dark mode.
      */}
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-slate-700 to-slate-900 text-white shadow-[var(--shadow-small)]" data-testid="shell-brand-mark">
        <CampaignsHubMark size={20} />
      </span>
      {!collapsed && (
        <div className="min-w-0">
          <span className="block truncate font-heading text-sm font-extrabold tracking-tight text-text-primary">
            {productName(ar ? 'ar' : 'en')}
          </span>
          <span data-testid="admin-scope-note" className="block truncate text-[11px] text-text-muted">
            {ar ? 'إدارة المنصة' : 'Platform administration'}
          </span>
        </div>
      )}
    </div>
  )
}

export function AdminShell() {
  const { theme, locale, toggleTheme, toggleLocale, sidebarOpen, setSidebarOpen } = useUi()
  /*
   * ADMIN-CONSOLE-NAV-001 — the same rail as every other portal: the icon strip until this person opens it, and every new
   * visit starts collapsed (RAIL-DEFAULT-COLLAPSED-001).
   */
  const userId = useAuth((s) => s.user?.id)
  const sidebarCollapsed = useRail((s) => s.collapsed)
  const toggleSidebarCollapsed = useRail((s) => s.toggle)
  const hydrateRail = useRail((s) => s.hydrate)
  useLayoutEffect(() => hydrateRail(userId), [userId, hydrateRail])
  const ar = locale === 'ar'

  return (
    <PortalFrame
      testId="admin-shell"
      railWidth={sidebarCollapsed ? 'w-[76px]' : 'w-[264px]'}
      tabs={ADMIN_TABS}
      moreGroups={ADMIN_MORE}
      moreHeader={<AccountMenu variant="sidebar" />}
      drawerOpen={sidebarOpen}
      onDrawerClose={() => setSidebarOpen(false)}
      rail={
        <>
          <div className="flex items-center justify-between gap-2">
            <PlatformIdentity collapsed={sidebarCollapsed} />
            {!sidebarCollapsed && (
              <button
                onClick={toggleSidebarCollapsed}
                aria-label={ar ? 'طي القائمة' : 'Collapse sidebar'}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-text-muted transition-colors hover:bg-surface-hover hover:text-text-primary"
              >
                <PanelLeft size={17} />
              </button>
            )}
          </div>
          {sidebarCollapsed && (
            <button
              onClick={toggleSidebarCollapsed}
              aria-label={ar ? 'توسيع القائمة' : 'Expand sidebar'}
              className="mx-auto flex h-8 w-8 items-center justify-center rounded-lg text-text-muted transition-colors hover:bg-surface-hover hover:text-text-primary"
            >
              <PanelLeft size={17} className="rotate-180" />
            </button>
          )}
          <NavItems ar={ar} collapsed={sidebarCollapsed} />
          <AccountMenu variant="sidebar" collapsed={sidebarCollapsed} />
        </>
      }
      drawer={
        <>
          <div className="flex items-center justify-between gap-2">
            <PlatformIdentity />
            <button
              onClick={() => setSidebarOpen(false)}
              aria-label={ar ? 'إغلاق' : 'Close'}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-text-muted hover:bg-surface-hover"
            >
              <X size={18} />
            </button>
          </div>
          <NavItems ar={ar} onNavigate={() => setSidebarOpen(false)} />
          <AccountMenu variant="sidebar" />
        </>
      }
      header={
        <header className="sticky top-0 z-40 flex items-center gap-3 border-b border-border bg-surface/85 px-4 py-2.5 backdrop-blur-md sm:px-6">
          <button
            onClick={() => setSidebarOpen(true)}
            aria-label={ar ? 'فتح القائمة' : 'Open menu'}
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
            to="/admin"
            aria-label={productName(locale)}
            data-testid="mobile-brand-mark"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-primary-soft text-brand-mark lg:hidden"
          >
            <CampaignsHubMark size={18} />
          </Link>

          <div className="ms-auto flex items-center gap-1.5">
            {/*
              No workspace bell here: the platform console has no workspace, and every bell call (`/notifications`,
              `/notifications/summary`) is a membership-portal route that answers the admin portal 403 — a request
              that failed on every page load and every 30 s. The platform's own notices live in «الوارد» (/admin/inbox).
            */}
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
            <div className="ms-1"><AccountMenu variant="topbar" /></div>
          </div>
        </header>
      }
    >
      <Outlet />
    </PortalFrame>
  )
}
