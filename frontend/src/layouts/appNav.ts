import { Users, Calculator, BarChart3, BellRing, Bot, ClipboardList, CreditCard, FolderKanban, FolderOpen, Images, Layers, LayoutDashboard, Lightbulb, Link2, ListChecks, Megaphone, PiggyBank, Plug, RectangleHorizontal, Rocket, Rows3, Settings, ShieldCheck, Wallet, Workflow, Target, CircleSlash } from 'lucide-react'
import { AD_GROUPS } from '../lib/adGroupTerms'
import { analyticsNavGroup } from './analyticsNav'
import type { NavGroup, NavLeaf } from './SidebarNav'

/**
 * The advertiser portal's navigation (`/app`), grouped around its own purpose:
 * «كل حملاتك الإعلانية المدفوعة في مكان واحد» — every paid campaign of YOUR OWN, in one place.
 *
 *   Work        — the things being run: projects, campaigns, creative.
 *   Performance — how they are doing: analytics, reports, and the alerts that interrupt you.
 *   Operations  — what keeps them running: tasks, files, data sources.
 *   Finance     — this workspace's own subscription.
 *
 * What is ABSENT is the point of REG-001. Requests, Clients, agency Billing and Conversations were
 * listed here, and they are the agency's: each of them presumes you run campaigns for other people.
 * With them in place an advertiser signing in met a multi-client agency console, which is what made
 * every portal feel like the same product. They moved to `/agency`, where that is the purpose —
 * moved, not deleted, and not duplicated. Old `/app` paths redirect there.
 *
 * `appNavLeafPaths` is exported so a test can assert what this rail offers, and
 * `frontend/src/layouts/portalNav.test.ts` asserts it is not the agency's.
 */
/*
 * NAV-FIVE-AREAS-001 — the same five areas as the agency rail, holding only the advertiser's own
 * destinations (REG-001: no clients, requests, conversations or client invoicing here). Regrouped,
 * not redesigned: every address, entitlement (`ent`) and page is unchanged.
 */
/*
 * NAV-TAXONOMY-001 — four areas, short familiar words, campaign work first in the order the Owner approved:
 * نظرة عامة · المشاريع · حملة جديدة · الحملات · المجموعات · الإعلانات.
 *
 * Regrouped and renamed, never removed: every address this rail offered before is still here (navGrouping.test.ts
 * proves it). «حملة جديدة» opened the internal campaign draft form until LAUNCH-001 gave it a page of its own
 * (/launch) that publishes on the platforms' APIs; «المجموعات» / «الإعلانات» opened the Analytics ad-group and ad tabs until
 * ADV-CAMPAIGN-TABLES-001 gave each rung an operational table of its own (/ad-groups, /ads). Approvals, which had a
 * page and no entry, now has one.
 */
/*
 * NAV-HOME-PLANS-001 — the advertiser's share of the approved structure: الرئيسية · الحملات · النتائج · المالية ·
 * العمليات, with «الإعدادات» in the account menu. No clients, requests or conversations here (REG-001). Every
 * address and entitlement (`ent`) is unchanged; `/app/launch` and `/app/portfolio` are opened from «حملة جديدة» and
 * the home page and are named in `appFoldedPaths`.
 */
/* NAV-SECTIONS-001 — the same main categories as the agency rail (without «العملاء»); a category's pages are tabs in the page. */
export const appNavGroups: readonly NavGroup[] = [
  {
    key: 'home',
    ar: 'الرئيسية', en: 'Home', icon: LayoutDashboard,
    leaves: [
      { to: '/app/dashboard', ar: 'الرئيسية', en: 'Home', icon: LayoutDashboard },
    ],
  },
  {
    key: 'agents',
    ar: 'الوكلاء', en: 'Agents', icon: Workflow,
    leaves: [
      { to: '/app/agents/team', ar: 'الوكلاء', en: 'Agents', icon: Users, ent: 'analytics', paths: ['/app/agents/performance'] },
      { to: '/app/automation', ar: 'الأتمتة', en: 'Automation', icon: Workflow, ent: 'analytics' },
      { to: '/app/agents', ar: 'المساعد', en: 'Assistant', icon: Bot, ent: 'analytics', end: true },
      { to: '/app/agents/approvals', ar: 'الموافقات', en: 'Approvals', icon: ShieldCheck, ent: 'analytics' },
      { to: '/app/goals', ar: 'الأهداف', en: 'Goals', icon: Target, ent: 'analytics', cap: 'campaigns.view' },
    ],
  },
  // NAV-ANALYTICS-001 — the same category as the agency rail, gated by the same entitlement the analytics leaf carried.
  analyticsNavGroup('/app', 'analytics'),
  {
    key: 'campaigns',
    ar: 'الحملات', en: 'Campaigns', icon: Megaphone,
    leaves: [
      { to: '/app/campaigns', ar: 'الحملات', en: 'Campaigns', icon: Megaphone, ent: 'campaigns' },
      { to: '/app/projects', ar: 'المشاريع', en: 'Projects', icon: FolderKanban, ent: 'projects' },
      { to: '/app/ad-groups', ...AD_GROUPS, icon: Rows3, ent: 'analytics', tab: false },
      { to: '/app/ads', ar: 'الإعلانات', en: 'Ads', icon: RectangleHorizontal, ent: 'analytics', tab: false },
      { to: '/app/forms', ar: 'النماذج', en: 'Forms', icon: ClipboardList, ent: 'campaigns' },
      { to: '/app/short-links', ar: 'روابط التتبع', en: 'Tracking links', icon: Link2, ent: 'campaigns' },
    ],
  },
  {
    key: 'content',
    ar: 'المحتويات', en: 'Content', icon: Images,
    leaves: [
      { to: '/app/content', ar: 'المحتويات', en: 'Content', icon: Images, ent: 'content' },
      { to: '/app/files', ar: 'الملفات', en: 'Files', icon: FolderOpen, ent: 'files' },
    ],
  },
  {
    key: 'reports',
    ar: 'التقارير', en: 'Reports', icon: BarChart3,
    leaves: [{ to: '/app/reports', ar: 'التقارير', en: 'Reports', icon: BarChart3, ent: 'reports' }],
  },
  {
    key: 'finance',
    ar: 'المالية', en: 'Finance', icon: Wallet,
    leaves: [
      // FIN-LOOP-001 — the approved budgets (money the client put in); the monitoring lines are «حدود الإنفاق» (style guide).
      { to: '/app/budgets', ar: 'الميزانيات', en: 'Budgets', icon: PiggyBank, ent: 'analytics' },
      { to: '/app/spend-limits', ar: 'حدود الإنفاق', en: 'Spend limits', icon: Wallet, ent: 'analytics' },
      { to: '/app/planner', ar: 'حاسبة الميزانية', en: 'Budget planner', icon: Calculator },
    ],
  },
  {
    key: 'operations',
    ar: 'العمليات', en: 'Operations', icon: ListChecks,
    leaves: [
      { to: '/app/tasks', ar: 'المهام', en: 'Tasks', icon: ListChecks, ent: 'tasks' },
      { to: '/app/failed-actions', ar: 'ما تنفّذ', en: 'Not done', icon: CircleSlash, ent: 'tasks', cap: 'campaigns.view' },
      { to: '/app/alerts', ar: 'التنبيهات', en: 'Alerts', icon: BellRing, ent: 'alerts' },
      { to: '/app/recommendations', ar: 'فرص التحسين', en: 'Recommendations', icon: Lightbulb, ent: 'analytics' },
    ],
  },
  {
    key: 'integrations',
    ar: 'التكاملات', en: 'Integrations', icon: Plug,
    leaves: [{ to: '/app/integrations', ar: 'التكاملات', en: 'Integrations', icon: Plug, ent: 'connections' }],
  },
]

/** «الإعدادات» — the rail's last entry, pinned above the account (RAIL-SETTINGS-001); also in the account menu and the phone's More sheet. */
export const appSettingsGroup: NavGroup = {
  key: 'settings',
  ar: 'الإعدادات', en: 'Settings', icon: Settings,
  flyout: true,
  leaves: [
    { to: '/app/settings', ar: 'الإعدادات', en: 'Settings', icon: Settings, ent: 'settings' },
    { to: '/app/subscriptions', ar: 'الاشتراك', en: 'Subscription', icon: CreditCard, ent: 'subscriptions' },
  ],
}

export const appFoldedLeaves: readonly NavLeaf[] = [
  { to: '/app/launch', ar: 'حملة جديدة', en: 'Launch', icon: Rocket, ent: 'campaigns' },
  { to: '/app/portfolio', ar: 'ملخص المشاريع', en: 'Portfolio', icon: Layers, ent: 'projects' },
]
export const appFoldedPaths: readonly string[] = appFoldedLeaves.map((l) => l.to)

export const appAllGroups: readonly NavGroup[] = [
  ...appNavGroups,
  appSettingsGroup,
  { key: 'folded', ar: 'أخرى', en: 'Other', icon: Layers, leaves: [...appFoldedLeaves] },
]

export const appNavLeafPaths: readonly string[] = [...appNavGroups, appSettingsGroup].flatMap((g) => g.leaves.map((l) => l.to))
