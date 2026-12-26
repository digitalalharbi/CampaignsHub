import { Calculator, BarChart3, BellRing, Bot, Building2, ClipboardList, CreditCard, FolderOpen, Images, Inbox, Layers, LayoutDashboard, Lightbulb, Link2, ListChecks, Megaphone, MessageSquare, PiggyBank, Plug, Receipt, RectangleHorizontal, Rocket, Rows3, Send, Settings, ShieldCheck, Users, Wallet, Workflow, Sparkles, Target, CircleSlash } from 'lucide-react'
import { features } from '@/lib/features'
import { analyticsNavGroup } from './analyticsNav'
import { AD_GROUPS } from '../lib/adGroupTerms'
import type { NavGroup, NavLeaf } from './SidebarNav'

/**
 * The agency portal's navigation (`/agency`), grouped by what somebody came to DO.
 *
 * An agency's question is «how are my clients doing?», not «how is my campaign doing?». Clients is
 * therefore the axis everything else hangs off, and Team & permissions — who may see which client —
 * is a section the advertiser portal has no equivalent of.
 *
 * ## What changed, and why (SIMPLIFY-002)
 *
 * The rail was seven groups over fifteen links, and the GROUPING was the problem rather than the
 * count. Two groups carried almost all of it under names that describe nothing a person came to do:
 *
 * - **«العمل / Work»** held requests, projects, campaigns and content. Every one of those is work.
 * - **«التشغيل / Operations»** held tasks, conversations, files, reports AND alerts — five unrelated
 *   things in a bag whose label is an internal category. Reports, which is most of what an agency
 *   hands its clients, was the fourth item inside it.
 *
 * Somebody looking for last month's report had to know it lived under «Operations». That is a menu
 * organised around the system rather than around its reader.
 *
 * The groups are now named for the job: the clients and their work, the campaigns running, the queue
 * of things waiting on a person, what gets handed over, the money, and the setup. Nothing moved out
 * of reach — **all fifteen destinations are still here and every path is unchanged**, so bookmarks
 * and deep links keep working. What changed is which heading they sit under.
 *
 * Two levels, never three. A group of one renders as a plain link (see `SidebarNav`), so «الرئيسية»
 * is a single entry rather than a disclosure triangle over one item.
 *
 * ## Three leaves state a project capability — TEAM-PROJECT-RBAC-001
 *
 * Reports, platform connections and the team screen are the three whose routes refuse somebody
 * without the matching capability in the project they are looking at. A rail that offers them anyway
 * sends a media buyer to a 403, which reads as a broken product rather than as a boundary.
 *
 * The other leaves state none, and that is a decision rather than an omission: every reader who can
 * reach a project can read its dashboard, its campaigns and its content, so a capability on those
 * would be a filter that never filters. A leaf gains one when its route gains one.
 *
 * `agencyNavLeafPaths` is exported so a test can assert every destination survived the regrouping.
 */
/*
 * NAV-SECTIONS-001 (Owner, 2026-12-12) — the rail holds the MAIN categories only; the pages inside a category are tabs
 * at the top of the page (`SectionTabs`). Supersedes NAV-HOME-PLANS-001's two open levels in the rail. Every address and
 * permission gate (`cap`) is unchanged, and the 64px strip, the phone's More sheet and the palette still list every page.
 * «المؤثرون» is a category only while the service is on (INFL-ACCESS-001): a category over nothing is an empty page.
 */
export const agencyNavGroups: readonly NavGroup[] = [
  {
    key: 'home',
    ar: 'الرئيسية', en: 'Home', icon: LayoutDashboard,
    leaves: [
      // A group of one draws its page's own name, so the rail reads «الرئيسية» (the Owner's order) and not «الملخص».
      { to: '/agency/dashboard', ar: 'الرئيسية', en: 'Home', icon: LayoutDashboard },
    ],
  },
  {
    key: 'agents',
    ar: 'الوكلاء', en: 'Agents', icon: Workflow,
    leaves: [
      // OPS-V2-AGENTS-001 (Owner, 2026-12-20) — «الوكلاء» is the team of named agents; the rules take back «الأتمتة».
      { to: '/agency/agents/team', ar: 'الوكلاء', en: 'Agents', icon: Users, paths: ['/agency/agents/performance'] },
      { to: '/agency/automation', ar: 'الأتمتة', en: 'Automation', icon: Workflow },
      { to: '/agency/agents', ar: 'المساعد', en: 'Assistant', icon: Bot, end: true },
      { to: '/agency/agents/approvals', ar: 'الموافقات', en: 'Approvals', icon: ShieldCheck },
      { to: '/agency/goals', ar: 'الأهداف', en: 'Goals', icon: Target, cap: 'campaigns.view' },
    ],
  },
  {
    key: 'clients',
    ar: 'العملاء', en: 'Clients', icon: Building2,
    leaves: [
      { to: '/agency/clients', ar: 'العملاء', en: 'Clients', icon: Building2 },
      { to: '/agency/requests', ar: 'الطلبات', en: 'Requests', icon: Inbox },
      { to: '/agency/messages', ar: 'المحادثات', en: 'Conversations', icon: MessageSquare },
    ],
  },
  // NAV-ANALYTICS-001 (Owner 2026-12-20) — a category of its own, directly above «الحملات»; its views are the analytics page's own sections.
  analyticsNavGroup('/agency'),
  {
    key: 'campaigns',
    ar: 'الحملات', en: 'Campaigns', icon: Megaphone,
    leaves: [
      { to: '/agency/campaigns', ar: 'الحملات', en: 'Campaigns', icon: Megaphone },
      // The campaigns page draws these two levels as its own tabs, so the section bar does not repeat them.
      { to: '/agency/ad-groups', ...AD_GROUPS, icon: Rows3, tab: false },
      { to: '/agency/ads', ar: 'الإعلانات', en: 'Ads', icon: RectangleHorizontal, tab: false },
      { to: '/agency/forms', ar: 'النماذج', en: 'Forms', icon: ClipboardList },
      { to: '/agency/short-links', ar: 'روابط التتبع', en: 'Tracking links', icon: Link2 },
    ],
  },
  {
    key: 'content',
    ar: 'المحتويات', en: 'Content', icon: Images,
    leaves: [
      { to: '/agency/content', ar: 'المحتويات', en: 'Content', icon: Images },
      { to: '/agency/files', ar: 'الملفات', en: 'Files', icon: FolderOpen },
    ],
  },
  ...(features.influencersUgc
    ? [{
        key: 'influencers',
        ar: 'المؤثرون', en: 'Influencers', icon: Sparkles,
        leaves: [{ to: '/agency/influencers', ar: 'المؤثرون', en: 'Influencers', icon: Sparkles }],
      }]
    : []),
  {
    key: 'reports',
    ar: 'التقارير', en: 'Reports', icon: BarChart3,
    leaves: [
      { to: '/agency/reports', ar: 'التقارير', en: 'Reports', icon: BarChart3, cap: 'reports.view' },
      { to: '/agency/delivery', ar: 'الجدولة', en: 'Delivery', icon: Send, cap: 'reports.view' },
    ],
  },
  {
    key: 'finance',
    ar: 'المالية', en: 'Finance', icon: Wallet,
    leaves: [
      // FIN-LOOP-001 / ONE-BUDGET-UI-001 — the approved budget IS the project's spend limit: its alert steps and finer limits
      // live in the budget's panel, so «حدود الإنفاق» is no second entry (it still answers, see agencyFoldedLeaves).
      { to: '/agency/budgets', ar: 'الميزانيات', en: 'Budgets', icon: PiggyBank },
      { to: '/agency/billing', ar: 'الفواتير', en: 'Invoices', icon: Receipt },
      { to: '/agency/planner', ar: 'حاسبة الميزانية', en: 'Budget planner', icon: Calculator },
    ],
  },
  {
    key: 'operations',
    ar: 'العمليات', en: 'Operations', icon: ListChecks,
    leaves: [
      { to: '/agency/alerts', ar: 'التنبيهات', en: 'Alerts', icon: BellRing },
      { to: '/agency/tasks', ar: 'المهام', en: 'Tasks', icon: ListChecks },
      { to: '/agency/failed-actions', ar: 'ما تنفّذ', en: 'Not done', icon: CircleSlash, cap: 'campaigns.view' },
      { to: '/agency/recommendations', ar: 'فرص التحسين', en: 'Recommendations', icon: Lightbulb },
    ],
  },
  {
    key: 'integrations',
    ar: 'التكاملات', en: 'Integrations', icon: Plug,
    leaves: [{ to: '/agency/integrations', ar: 'التكاملات', en: 'Integrations', icon: Plug, cap: 'integrations.manage' }],
  },
]

/**
 * «الإعدادات» — the last entry of the rail, pinned above the account (RAIL-SETTINGS-001, Owner 2026-12-26: «اختفى زر الاعدادات»;
 * it replaces NAV-HOME-PLANS-001's account-menu-only door). The account menu and the phone's More sheet still list it.
 */
export const agencySettingsGroup: NavGroup = {
  key: 'settings',
  ar: 'الإعدادات', en: 'Settings', icon: Settings,
  flyout: true,
  leaves: [
    { to: '/agency/settings', ar: 'الإعدادات', en: 'Settings', icon: Settings },
    { to: '/agency/team', ar: 'الفريق', en: 'Team', icon: Users, cap: 'team.manage' },
    { to: '/agency/subscriptions', ar: 'الاشتراك', en: 'Subscription', icon: CreditCard },
  ],
}

/** Addresses that left the rail on purpose and are opened from a page instead. Each one still answers. */
export const agencyFoldedLeaves: readonly NavLeaf[] = [
  { to: '/agency/launch', ar: 'حملة جديدة', en: 'Launch', icon: Rocket },
  { to: '/agency/portfolio', ar: 'ملخص المشاريع', en: 'Portfolio', icon: Layers },
  // ONE-BUDGET-UI-001 — opened from a budget's panel («حدود أدق»).
  { to: '/agency/spend-limits', ar: 'حدود الإنفاق', en: 'Spend limits', icon: Wallet },
]
export const agencyFoldedPaths: readonly string[] = agencyFoldedLeaves.map((l) => l.to)

/** Everything the rail and the account menu can reach, for the phone's More sheet and the tab title. */
export const agencyAllGroups: readonly NavGroup[] = [
  ...agencyNavGroups,
  agencySettingsGroup,
  { key: 'folded', ar: 'أخرى', en: 'Other', icon: Layers, leaves: [...agencyFoldedLeaves] },
]

export const agencyNavLeafPaths: readonly string[] = [...agencyNavGroups, agencySettingsGroup].flatMap((g) => g.leaves.map((l) => l.to))
