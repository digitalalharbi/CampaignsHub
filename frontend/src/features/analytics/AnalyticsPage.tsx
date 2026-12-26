import { useFitCompact } from '@/components/fit/AgencyFit'
import { InfoTip } from '@/components/fit/InfoTip'
import { ConsumptionBar } from './ConsumptionBar'
import { ProviderMark } from '@/components/ProviderMark'
import { Num } from '@/components/ui/Num'
import { createContext, Fragment, type ReactNode, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Link } from 'react-router-dom'
import { CopyId } from '@/components/ui/CopyId'
import { ArrowLeftRight, Building2, Eye, Filter, Megaphone, Target, Users, Wallet, Gauge, Globe, Image as ImageIcon, Layers, LayoutDashboard, SlidersHorizontal, Sparkles, Store as StoreIcon, type LucideIcon } from 'lucide-react'
import { fmtDate, fmtDateTime } from '@/lib/datetime'
import {
  useAccountBudgets,
  useBudgetPlatforms,
  useBudget,
  useBudgetExplanation,
  useAccounts,
  useCampaigns,
  useEntities,
  useFreshness,
  useFunnel,
  useAttribution,
  useNormalization,
  useObjectiveExplanations,
  useObjectiveLeaders,
  useObjectiveTrend,
  useObjectivePaths,
  usePlatformObjectives,
  usePlatforms,
  useDrivers,
  useTimeseries,
  useSummary,
  type EntityRow,
  type MetricFilters,
} from './hooks'
import { findingsFor, windowConfidence, type QualityFinding, type WindowConfidence } from './dataQualityFindings'
import { efficiencyFor, returnFor } from './pathEfficiency'
import { attributionFindings, type AttributionFinding } from './attributionFindings'
import type { FreshnessRow, PlatformObjectives } from './api'
import { scopeNote, type FilterScope } from './filterScope'
import { CAMPAIGN_RELEVANCE_ORDER, deliveredInWindow, orderByRelevanceWith, relevanceOf, type CampaignRelevance } from '@/features/campaigns/campaignRelevance'
import { useCampaignOptionSource } from './useCampaignOptionSource'
import { MetricTable, type SortValues } from '@/components/ui/MetricTable'
import { Panel, ProvenanceBadge, SERIES, platformColor } from './components'
import { BudgetReading } from './BudgetReading'
import {
  COST_PER_DENOMINATOR,
  ENTITY_MONEY_KEYS,
  ENTITY_RATE_KEYS,
  entityColumnLabel,
  entityColumnPlan,
} from './entityObjectiveColumns'
import { PathAnalysis } from './PathAnalysis'
import { PerformanceMarket } from './PerformanceMarket'
import { TrendsPanel } from './TrendsPanel'
import { ObjectivePathCards } from './ObjectivePathCards'
import { ObjectiveCards, pathOfFamily } from './ObjectiveCards'
import { CreativePulseSection } from '@/features/content/CreativePulseSection'
import { BoardCampaignRanking, BoardContentReport, BoardPlatformRanking, BoardPlatformSummary, ReportFromViewButton } from '@/features/analyticsReport/lazyBoard'
import { ContentWhyVisual } from '@/features/analyticsShared/ContentWhyVisual'
import { listCreatives, type CreativeCard } from '@/features/content/api'
import { money, moneyExact, num, percent, ratio, rowCostPer, rowMoney, rowRoas } from './format'
import { funnelStageLabel } from './metricLabels'
import { AnalyticsHeadline, AnalyticsOverview, DashboardOverview, useOverviewData } from './OverviewCompositions'
import { DailyMeasurePanel } from './DailyMeasurePanel'
import { SmartReading } from './SmartReading'
import { useUrlList, useUrlState, useUrlWriter } from './filterUrlState'
import { usePeriod } from '@/lib/period/usePeriod'
import { DateRangePicker } from '@/components/ui/DateRangePicker'
import { familyMoney, familyTotal, type FamilyRow, familySpend } from './familyTotals'
import { moneyState, readCostPer, readMoney, readRoas, type MoneyTotals } from '@/lib/money/contract'

/** The two KPI keys that are money rather than a quantity or a rate. */
const MONEY_KPIS = new Set(['spend', 'revenue'])
import { SavedViewsBar } from '@/features/dashboard/SavedViewsBar'
import { useSavedViews, type SavedView } from '@/features/dashboard/savedViews'
import { Explainer } from '@/components/ui/Explainer'
import { ChangeDiagnosis } from './ChangeDiagnosis'
import { DistributionBars } from './DistributionBars'
import { AccountVisualDeck, BudgetVisualDeck, CampaignVisualDeck, EntityVisualDeck } from './TabVisualDecks'
import { SPECS, layoutFor, valueReading } from './metricCatalog'
import { FilterBar, FilterChips, FilterMulti, FilterSelect, type AppliedFilter } from '@/components/ui/FilterBar'
import { FilterPlatforms } from '@/components/ui/FilterPlatforms'
import { lastSuccessfulSync } from '@/features/analyticsShared/syncTruth'
import { PageIntro, DataFreshness, STALE_AFTER_HOURS } from '@/components/ui/PageIntro'
import { DashboardContextStrip } from './DashboardContextStrip'
import { AdvertiserProjectsStrip, AdvertiserSourcesStrip } from '@/features/dashboard/AdvertiserContext'
import { usePortalBase } from '@/app/portalPath'
import { listClientWorkspaces, listProjects } from '@/features/projects/api'
import { projectOptionLabels } from '@/features/projects/projectOptionLabels'
import { canonicalPlatform, PLATFORM_ORDER } from '@/lib/platforms'
import {
  CANONICAL_OBJECTIVE_KEYS,
  canonicalObjectiveLabel,
  rawObjectivesFor,
  type CanonicalObjectiveKey,
} from '@/features/campaigns/canonicalObjectives'
import { CampaignLink as CampaignDetailLink } from '@/features/campaigns/CampaignLink'

/*
 * ANALYTICS-READ-ONLY-001 — Owner 2026-11-18: «التحليلات رسوم بيانية وتقارير فقط». Project managers and clients
 * read this page, so on the analytics surface a campaign name is the name, not a door into the campaign's
 * management screen and its platform controls. The quick preview stays: it answers in place. The dashboard
 * surface keeps its links.
 */
const AnalysisOnly = createContext(false)
function CampaignLink(props: React.ComponentProps<typeof CampaignDetailLink>) {
  const readOnly = useContext(AnalysisOnly)
  if (!readOnly) return <CampaignDetailLink {...props} />
  return <span className={props.className} data-testid={props.testid ?? 'campaign-name-readonly'}>{props.name ?? '—'}</span>
}
import { CampaignQuickPreview } from './CampaignQuickPreview'
import { bestByRoas, worstByRoas } from './campaignRoasPanels'
import { providerLabel } from '@/features/campaigns/labels'
import { campaignResult, missingText, resultCostText, resultLabel, returnsRevenue } from '@/features/campaigns/campaignResult'
import { accountContribution } from './accountContribution'
import { comparableWindows, windowsUnlikeNote } from '@/lib/coverage/contract'

/** The six platforms this product unifies, in the product's own order (PLATFORM-ORDER-001). */
/**
 * The platforms the filter offers, in the shared order.
 *
 * Exported because `lib/platforms.test.ts` pins this literal against `PLATFORM_ORDER` — the list is
 * what drifted historically, and asserting it through the rendered control does not work: the
 * filter folds by default (SIMPLIFY-001), so a check that reads the page finds no platform names at
 * all and passes for the wrong reason.
 */
export const ANALYTICS_PLATFORMS: readonly string[] = PLATFORM_ORDER

/**
 * CAMPAIGN-OUTCOME-DIMENSION-001 — the actions a campaign can buy, for the filter control.
 *
 * The words are the enum's, and the server sends them on every campaign row as `outcome_label`, so
 * nothing that RENDERS a row needs this map. It exists only because a filter has to offer the
 * choices before any row has been fetched — and `unknown` is deliberately absent: «show me the
 * campaigns whose action nobody stated» is a data-quality question, not a comparison, and offering
 * it here would invite a reader to rank them against each other.
 */
const OUTCOME_LABEL: Record<string, { ar: string; en: string }> = {
  native_lead_form: { ar: 'نموذج داخل المنصة', en: 'Native lead form' },
  website_lead: { ar: 'نموذج على الموقع', en: 'Website lead' },
  link_click: { ar: 'نقرة على الرابط', en: 'Link click' },
  landing_page_visit: { ar: 'زيارة صفحة الهبوط', en: 'Landing page visit' },
  phone_call: { ar: 'مكالمة هاتفية', en: 'Phone call' },
  messaging: { ar: 'محادثة (حسب المنصة)', en: 'Messaging (as the platform counts it)' },
  purchase: { ar: 'شراء', en: 'Purchase' },
  app_install: { ar: 'تثبيت التطبيق', en: 'App install' },
  attention: { ar: 'مشاهدة أو تفاعل', en: 'Views and engagement' },
}

const OUTCOME_KEYS = Object.keys(OUTCOME_LABEL)

/** The objectives with a layout elsewhere in the product — the same six the dashboard offers. */
import { accounts as countedAccounts, campaigns as countedCampaigns, countedAr, countedEn, days as countedDays } from '@/lib/counted'
import { readMetricValue } from '@/lib/metricValue'
import { useUi } from '@/stores/ui'
import { SyncStatusPill } from '@/components/ui/SyncStatusPill'
import { useProject } from '@/stores/project'
import { useAgencyClient } from '@/stores/agencyClient'
import { useClientProjectAutoSelect } from '@/features/agency/clientProject'
import { ProjectChooser } from '@/features/projects/ProjectChooser'
import { PortfolioPage } from '@/features/projects/PortfolioPage'
import { LivePerformanceNotice } from '@/features/disclaimers/PerformanceNotice'
import { useQuery } from '@tanstack/react-query'
import { StoreFunnelTab } from './StoreFunnelTab'
import { SiteAnalyticsTab } from './SiteAnalyticsTab'
import { AudiencePanel } from '@/features/audience/AudiencePanel'
import { AttributionPanel } from './AttributionPanel'
import { WidgetSurface } from '@/features/widgets/WidgetSurface'
import { useWidgetLayout } from '@/features/widgets/api'
import { AdPoster } from '@/features/content/AdPoster'
import { ContentGallery, type GalleryItem } from './ContentGallery'
import { usePortalPath } from '@/app/portalPath'
import { AdPreviewDialog } from '@/features/content/AdPreviewDialog'
import { FormatComparisonPanel } from './FormatComparisonPanel'
import { creativeDialogFigures, type DialogFigure } from '@/features/content/creativeDialogFigures'
import { metricLabel } from '@/features/content/metrics'
import { CreativeComparison, CreativeTrend } from '@/features/content/CreativeTrend'
import { useProjectFromUrl } from '@/features/projects/useProjectFromUrl'
import { creativeScope, decodePath, drillInto, drillUpTo, encodePath, namesVersion, nextLevel, parentFor, rememberName, subscribeNames,
  stepLabel, withNames,
  type DrillLevel, type DrillStep,
} from './drilldown'
import { FinancialDisclaimer } from '@/features/funding/FinancialDisclaimer'
import { useSectionAllowed } from '@/lib/accessSections'

/*
 * UX-ANALYTICS-TABS-001 — twelve tabs on one line, and six of them began with the same word.
 *
 * «تحليل المنصات · تحليل الحسابات · تحليل الحملات · تحليل المجموعات · تحليل الإعلانات ·
 * تحليل الأهداف · تحليل المحتوى». The repeated «تحليل» is on a page already titled «التحليلات», so
 * it carried no information and cost roughly a third of the bar's width — which is why the row
 * wrapped and every label competed with every other.
 *
 * Two changes, and neither removes a tab: the noun stands alone, and the tabs are grouped by the
 * QUESTION they answer. The groups matter more than the shortening — five of these tabs are one
 * hierarchy (platform → account → campaign → ad set → ad → creative), and a flat row gave a reader
 * no way to see that the thing they wanted was one level up from where they were looking.
 */
const TAB_GROUPS = [
  {
    key: 'overview',
    ar: 'الأداء', en: 'Performance',
    tabs: [
      { id: 'performance', ar: 'نظرة عامة', en: 'Overview' },
      { id: 'objective', ar: 'الأهداف', en: 'Objectives' },
      { id: 'budget', ar: 'الميزانية', en: 'Budget' },
    ],
  },
  {
    // The drill-down, in the order the platforms themselves nest it.
    key: 'breakdown',
    ar: 'التفصيل', en: 'Breakdown',
    tabs: [
      { id: 'platforms', ar: 'المنصات', en: 'Platforms' },
      // AUDIENCE-001 — targeting, paid delivery, site visitors and unpaid, kept apart, per platform.
      { id: 'audience', ar: 'الجمهور', en: 'Audience' },
      { id: 'accounts', ar: 'الحسابات', en: 'Accounts' },
      { id: 'campaigns', ar: 'الحملات', en: 'Campaigns' },
      { id: 'ad_sets', ar: 'المجموعات', en: 'Ad groups' },
      /*
       * ADS-TERMINOLOGY-001 — the DUPLICATION was in the name, not in the surface.
       *
       * These two tabs read «الإعلانات» and «الإعلان» — «Ads» and «Ad» — a pair that differs by a
       * plural, so a reader could not tell which one answered their question. But they are not two
       * views of one thing: the first lists AD entities, and the second is the last rung of
       * campaign → ad set → ad → CONTENT, with a grain of its own.
       *
       * A content item is not an ad. One creative can be carried by several ads — that relation is
       * why `creative.ads` is a list — and its figures come from `creative_daily_metrics` rather
       * than from an ad's row. Collapsing it into the ads table would have to pick one ad per
       * creative or double-count, and both are wrong.
       *
       * So the second tab keeps its capability and loses its misleading name. `?tab=creative`
       * still opens it — the id is untouched, because links people hold point at a surface that is
       * still here.
       */
      { id: 'ads', ar: 'الإعلانات', en: 'Ads' },
      { id: 'creative', ar: 'أداء المحتويات', en: 'Content performance' },
    ],
  },
  {
    key: 'conversion',
    ar: 'التحويل', en: 'Conversion',
    tabs: [
      { id: 'funnel', ar: 'القمع', en: 'Funnel' },
      { id: 'store', ar: 'المتجر', en: 'Store' },
      // GA4-ANALYTICS-PRODUCT-001 — what the site measured, beside (never inside) the platforms.
      { id: 'site', ar: 'الموقع', en: 'Website' },
    ],
  },
  {
    key: 'trust',
    ar: 'الجودة', en: 'Quality',
    tabs: [{ id: 'quality', ar: 'جودة البيانات والإسناد', en: 'Data quality & attribution' }],
  },
  {
    // LIVE-OPERATING-VIEW-001 — one screen per source: latest success · source timestamp · next sync · state.
    key: 'live',
    ar: 'التشغيل', en: 'Operations',
    tabs: [{ id: 'live', ar: 'العرض الحي للمصادر', en: 'Live source view' }],
  },
] as const

/**
 * Flattened, so nothing that had a tab before has lost one — asserted in the test.
 *
 * Typed through a widening alias rather than inferred: `flatMap` over a `readonly` tuple of tuples
 * infers each group's own tuple type, and TypeScript will not union six of those into one element
 * type on its own.
 */
type AnalyticsTab = { readonly id: string; readonly ar: string; readonly en: string }

const TABS: readonly AnalyticsTab[] = TAB_GROUPS.flatMap((g) => g.tabs as readonly AnalyticsTab[])

/*
 * ANALYTICS-SECTIONS-001 — fifteen tabs became six sections, for a reader who wants to understand,
 * not operate. Every old tab id still opens: `?tab=budget` lands on the section that now holds it,
 * and each member keeps its own panel, stacked under a plain heading in the order a reader asks.
 */
/** DESIGN-CONSTITUTION-001 — each inner view of a section carries an icon, so the row reads as pages and not as a filter. */
const MEMBER_ICON: Record<string, LucideIcon> = {
  objective: Target, budget: Wallet, campaigns: Megaphone, ad_sets: Layers, ads: ImageIcon, funnel: Filter,
  platforms: Layers, audience: Users, accounts: Building2,
}

export const ANALYTICS_SECTIONS: readonly { id: string; ar: string; en: string; icon: LucideIcon; members: readonly string[] }[] = [
  // ANALYTICS-REPORT-PARITY-001 (Owner, 2026-11-19) — the sections are the /r/ report's own tabs, by the same names:
  // الملخص · لوحة الأداء · المنصات · المحتوى · الموقع. «الجداول» has no section: here a table is a chart (nothing tabular is drawn).
  { id: 'performance', ar: 'الملخص', en: 'Summary', icon: LayoutDashboard, members: ['performance'] },
  { id: 'board', ar: 'لوحة الأداء', en: 'Performance', icon: Gauge, members: ['objective', 'budget', 'campaigns', 'ad_sets', 'ads', 'funnel'] },
  { id: 'platforms', ar: 'المنصات', en: 'Platforms', icon: Layers, members: ['platforms', 'audience', 'accounts'] },
  { id: 'creative', ar: 'المحتوى', en: 'Content', icon: ImageIcon, members: ['creative'] },
  { id: 'site', ar: 'الموقع', en: 'Website', icon: Globe, members: ['site'] },
  // STORE-SECTION-001 (Owner 2026-12-13) — the store is its own pill beside the website, drawn whole even before data arrives.
  { id: 'store', ar: 'المتجر', en: 'Store', icon: StoreIcon, members: ['store'] },
  // ANALYTICS-FIVE-TABS-001 — Owner 2026-11-29: «الجودة والمصادر ومقارنة احذفها». Five sections, as the /r/ report; an old
  // `?tab=quality`, `?tab=live` or `?tab=compare` link finds no section and opens «الملخص» (sectionOf's fallback).
]

/** ROLE-CONTROL-FULL-001 — the `?tab=` each view's side-menu address carries (`analyticsNavGroup`), the name a role hides it by. */
const SECTION_TAB: Record<string, string> = { board: 'objective', platforms: 'platforms', creative: 'creative', site: 'site', store: 'store' }

/** A section link from before the report-parity regrouping lands on the section that holds its panels now. */
const LEGACY_SECTION: Record<string, string> = { s_campaigns: 's_board', s_funnel: 's_board' }

/** REPORT-FROM-VIEW-002 — the report view a section opens on. */
const SECTION_VIEW: Record<string, string> = { performance: 'summary', board: 'dashboard', platforms: 'platforms', creative: 'content', site: 'website', store: 'store' }

const MEMBER_TITLE: Record<string, { ar: string; en: string }> = {
  objective: { ar: 'الأداء حسب الهدف', en: 'Performance by objective' },
  budget: { ar: 'الميزانية', en: 'Budget' },
  audience: { ar: 'الجمهور', en: 'Audience' },
  accounts: { ar: 'الحسابات', en: 'Accounts' },
  ad_sets: { ar: 'المجموعات', en: 'Ad groups' },
  ads: { ar: 'الإعلانات', en: 'Ads' },
  // STORE-BOARD-001 (Owner 2026-12-15) — «المتجر» was printed three times above the board (the view pill, this heading, the
  // board's chip); the section pill above already names it. The website the same (Owner 2026-12-16: «الموقع الموقع الموقع»).
  live: { ar: 'حالة المصادر', en: 'Source status' },
}

/** The reader's language. Each tab below is its own component, so each one asks. */
const useAr = () => useUi((u) => u.locale) === 'ar'

/**
 * `/app/analytics` and `/agency/analytics` — UX-SWEEP-001.
 *
 * The page could be narrowed by ONE axis: the period. Everything else it can answer — which
 * platform, which campaign, which objective, which marketing path — was reachable only by going to
 * the dashboard, setting it there, and coming back. So the product's deepest analysis surface was
 * also its least filterable, which is the wrong way round.
 *
 * The filters live here rather than in each tab because they must narrow every tab at once: a
 * platform chosen on «Platform analysis» that reset itself on «Conversions & funnel» would be a
 * control that appears to work and does not.
 */
/**
 * ANALYTICS-AS-DASHBOARD-001 — this page is also «لوحة التحكم».
 *
 * The two surfaces had grown into the same thing said twice: a project picker, a period, platform
 * chips, a path and an objective, over a KPI strip. The dashboard's copy carried the operational
 * detail; this one carried the depth — twelve tabs down to ad level, the funnel, the store and the
 * attribution. Keeping both meant the same question could be asked on two screens and answered
 * differently, which is exactly the class of defect this codebase keeps finding.
 *
 * So the depth is the dashboard, and the operational overview moves INTO its first tab rather than
 * being deleted with it.
 *
 * `surface` exists because the filter controls are addressed by testid, and those ids are a contract
 * the suite holds against `/app/dashboard`. Mounting the same component under both routes with a
 * prefixed id keeps that contract literal instead of renaming assertions to follow an implementation
 * detail.
 */
/**
 * The two routes this page serves. `AnalyticsPage` is one shell — filters, period, project picker,
 * tab bar — and the surface decides the COMPOSITION of the overview tab beneath it, not a second
 * copy of any of that.
 */
export type Surface = 'analytics' | 'dashboard'

/** Which part of the hierarchy an incomplete sync did not deliver, in the reader's words. */
const GRAIN_MISSING: Record<'campaign' | 'ad_set' | 'ad', { ar: string; en: string }> = {
  campaign: { ar: 'صفوف حملات لم تُطابَق', en: 'campaign rows not matched' },
  ad_set: { ar: 'لم تصل بيانات المجموعات', en: 'ad-group figures missing' },
  ad: { ar: 'لم تصل بيانات الإعلانات', en: 'ad figures missing' },
}


/** OBJECTIVE-RESULT-001 — one campaign's result in its own unit, or why it has none. */
function ResultCell({ row, ar }: { row: Record<string, unknown> & { objective?: string | null }; ar: boolean }) {
  const r = campaignResult(row.objective, row, (row.reported as Record<string, boolean> | undefined) ?? null)
  if (r.value === null) return <span className="text-xs text-text-muted">{missingText(r, ar) ?? '\u2014'}</span>
  return <span><span className="tnum">{num(r.value)}</span> <span className="text-xs text-text-muted">{resultLabel(r, ar)}</span></span>
}
/** ANALYTICS-FILTERS-COMPACT-001 — one word per objective on the bar; the full name is the chip's tooltip. */
const OBJECTIVE_SHORT: Record<CanonicalObjectiveKey, { ar: string; en: string }> = {
  awareness_engagement: { ar: 'الوعي', en: 'Awareness' },
  traffic: { ar: 'الزيارات', en: 'Traffic' },
  leads: { ar: 'العملاء', en: 'Leads' },
  app_promotion: { ar: 'التطبيق', en: 'App' },
  sales: { ar: 'المبيعات', en: 'Sales' },
}

export function AnalyticsPage({ surface = 'analytics' }: { surface?: Surface } = {}) {
  const ar = useAr()
  /* EMAIL-DIGESTS-OPERATIONAL-001 — a button in an email carries `?project=`; it is chosen on arrival. */
  useProjectFromUrl()
  const { currentProjectId, setCurrentProjectId } = useProject()
  // CONS-CLIENT-PROJECT — a client chosen in the sidebar brings its project with it.
  useClientProjectAutoSelect()
  const portalBase = usePortalBase()
  /*
   * ANALYTICS-FILTER-TRUTH-001 — the filters live in the URL, so a refresh, Back and a shared link
   * all show the same page. They were `useState` only: narrowing to one platform and one objective
   * and then reloading gave the unfiltered page back, and the link a reader sent a colleague showed
   * that colleague a different answer to the question they were discussing.
   */
  // DATE-RANGE-001 — the system's one period (from/to/compare in the address); rolling presets end yesterday.
  const { days, setDays, range } = usePeriod()
  const [urlTab, setTab] = useUrlState('tab', 'performance') as [(typeof TABS)[number]['id'], (v: string) => void]

  /*
   * SURFACE-SEPARATION-001 — the dashboard is the overview, and only the overview.
   *
   * A `?tab=` on the dashboard is a link somebody already holds, from when both routes offered all
   * twelve. It is not ignored — ignoring it would answer a bookmark for «budget» with the KPI strip
   * and no explanation — it is CARRIED to the surface that has that tab.
   */
  const isAnalysis = surface === 'analytics' || surface === 'dashboard'
  /*
   * WIDGET-REGISTRY-001 — the «Insights» tab exists only for a project where at least one widget is shown (an advanced
   * module switched on, or a core widget chosen in Settings → Widgets). Everyone else keeps exactly the tabs they had.
   */
  const widgetLayout = useWidgetLayout(isAnalysis ? currentProjectId : null, 'analytics')
  const hasWidgetTab = isAnalysis && (widgetLayout.data?.widgets ?? []).some((w) => w.visible)
  const tab = isAnalysis ? urlTab : 'performance'
  /*
   * ROLE-CONTROL-FULL-001 — a role may hide one of these views (Owner 2026-12-26: «احتاج تحكم 100% فيما يظهر ولا يظهر»): the page
   * drops it from its own bar, and an address that names it opens the first view the role keeps.
   */
  const viewAllowed = useSectionAllowed()
  const keptSections = ANALYTICS_SECTIONS.filter((x) => viewAllowed(`/agency/analytics${SECTION_TAB[x.id] ? `?tab=${SECTION_TAB[x.id]}` : ''}`))
  const shownSections = keptSections.length > 0 ? keptSections : ANALYTICS_SECTIONS
  const sections = hasWidgetTab ? [...shownSections, { id: 'links', ar: 'تحليلات إضافية', en: 'Insights', icon: Sparkles, members: ['links'] }] : shownSections
  const sectionOf = (t0: string) => {
    const t = LEGACY_SECTION[t0] ?? t0

    return sections.find((x) => `s_${x.id}` === t || x.members.includes(t)) ?? sections[0]
  }
  const section = sectionOf(tab)
  // A section pill (`s_*`, and the default) stacks its members; an old single-tab link still opens only that panel.
  const stacked = isAnalysis && (LEGACY_SECTION[tab] ?? tab).startsWith('s_')
  const [providers, setProviders] = useUrlList('provider')
  const [campaignIds, setCampaignIds] = useUrlList('campaign')
  /*
   * CAMPAIGN-OUTCOME-DIMENSION-001 — the ACTION bought, as its own axis in the URL.
   *
   * A list rather than a single choice, because «forms or calls» is a real question and «leads that
   * were not conversations» is the one an operator asks most.
   */
  const [outcomes, setOutcomes] = useUrlList('outcome')
  const [objectiveRaw, setObjective] = useUrlState('objective', 'all')
  const objective = objectiveRaw as CanonicalObjectiveKey | 'all'

  /*
   * ANALYTICS-AS-DASHBOARD-001 — saved views came WITH the dashboard.
   *
   * They lived behind «مزيد من الفلاتر» on the old board and the analytics filter bar had no such
   * drawer, so mounting this page at `/app/dashboard` would have quietly removed a feature people
   * had already saved into. The default view is applied once on arrival, exactly as before.
   */
  const savedViews = useSavedViews()
  /*
   * ONE write, and `filterUrlState` documents why in its own words:
   *
   *   «Two `useUrlState` setters called in the same handler do not compose: each functional update is
   *   applied against the params of the render it was created in, so the second silently drops the
   *   first's change.»
   *
   * This called THREE. So applying a saved view landed whichever setter ran last and quietly discarded
   * the other two — a reader's default view restored one of its three filters — and the write it did
   * land was built from the params of an earlier render, so anything the reader had changed in between
   * was reverted with it.
   *
   * That is what made the ads-table gate intermittent. The saved views request resolves asynchronously;
   * when it arrived AFTER a click on a tab, this handler rewrote the query string without the tab and
   * the tab snapped back to its default — `aria-selected` stayed `false` while the click had certainly
   * landed. A reader meets the same thing as «the page keeps losing my tab», and only on a slow
   * connection, which is exactly when it is hardest to report.
   *
   * `useUrlWriter` exists for this and says so; this was the caller that needed it and did not use it.
   */
  const writeFilters = useUrlWriter()
  const applyView = (v: SavedView) => {
    const next: Record<string, { value: string; fallback: string }> = {}

    if (v.filters?.objective) next.objective = { value: String(v.filters.objective), fallback: 'all' }
    // A list is comma-joined, and empty means «every» by saying nothing — `useUrlList`'s own rule.
    if (v.filters?.provider) next.provider = { value: v.filters.provider.join(','), fallback: '' }

    if (Object.keys(next).length > 0) writeFilters(next)
    if (v.date_range?.days) setDays(v.date_range.days)
  }
  const appliedDefault = useRef(false)
  useEffect(() => {
    if (appliedDefault.current) return
    const def = savedViews.data?.find((v) => v.is_default)
    if (def) {
      appliedDefault.current = true
      applyView(def)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedViews.data])

  const projectsQuery = useQuery({ queryKey: ['projects', 'list'], queryFn: () => listProjects(false), retry: false })
  const projects = projectsQuery.data ?? []
  /*
   * ANALYTICS-PROJECT-IDENTITY-001 — the selector listed «Q3 Launch — Demo» three times for three
   * clients. Client names are asked for only in the agency portal (`/client-workspaces` answers 403
   * to an advertiser) and used only where a project name repeats.
   */
  const agencyPortal = usePortalBase() === '/agency'
  const clientsQuery = useQuery({ queryKey: ['agency-scope', 'clients'], queryFn: listClientWorkspaces, enabled: agencyPortal, retry: false })
  const setCurrentClientId = useAgencyClient((st) => st.setCurrentClientId)
  /*
   * ANALYTICS-PROJECT-FILTER-001 — picking a project of another client snapped straight back: the rail's scope reconcile
   * dropped a project outside the chosen client, and the client's own project was put back. The client follows the
   * project here (only where the reader holds that client, as `ProjectChooser` does), so the choice holds.
   */
  const chooseProject = (id: string) => {
    const owner = projects.find((pr) => pr.id === id)?.client_workspace_id ?? null
    if (agencyPortal && owner && (clientsQuery.data ?? []).some((c) => c.id === owner)) setCurrentClientId(owner)
    setCurrentProjectId(id === '' ? null : id)
  }
  const projectLabels = useMemo(() => projectOptionLabels(projects, clientsQuery.data), [projects, clientsQuery.data])

  /*
   * ANALYTICS-OBJECTIVE-SYSTEM-001 — one control, and it sends RAW objectives.
   *
   * The metrics API filters by raw `CampaignObjective` values, so a canonical choice has to expand
   * into all of them. Sending the canonical key itself would narrow the label and leave the query
   * untouched — the KPI row would move and the chart beneath it would not, which is the frontend-only
   * filtering ANALYTICS-FILTER-TRUTH-001 forbids.
   */
  const objectiveFilter = useMemo(() => rawObjectivesFor(objective), [objective])

  const filters: MetricFilters = useMemo(
    () => ({ provider: providers, objective: objectiveFilter, campaign: campaignIds, outcome: outcomes }),
    [providers, objectiveFilter, campaignIds, outcomes],
  )

  /*
   * The campaign axis reads the server's option endpoint, NOT the breakdown.
   *
   * It is unnarrowed by campaign, so choosing one does not collapse the list it was chosen from —
   * and unwindowed by the period, so a campaign that reported nothing in the range is still
   * reachable. That silence is usually why the reader came looking for it.
   */
  const campaignSource = useCampaignOptionSource(currentProjectId, campaignIds)

  /*
   * The two controls that NARROW rather than frame.
   *
   * Written once and placed by surface: in line on the analysis bar, folded behind «المزيد من
   * الفلاتر» on the dashboard. «Which campaign» and «which action» are how somebody investigates,
   * and the surface for investigating is the other one.
   */
  /*
   * ANALYTICS-FILTERS-COMPACT-001 — Owner 2026-11-19: «الإجراء غير مناسب» in the bar. The campaign stays where it was;
   * the action moves behind «المزيد من الفلاتر» on every surface — kept, not removed, and the button is marked while it narrows.
   */
  const campaignControl = (
    <FilterMulti
        label={ar ? 'الحملة' : 'Campaign'}
        ar={ar}
        values={campaignIds}
        testid={`${surface}-campaign`}
        options={campaignSource.options}
        search={campaignSource.search}
        onChange={setCampaignIds}
      />
  )

  const actionControl = (
      <FilterSelect
        label={ar ? 'الإجراء' : 'Action'}
        value={outcomes[0] ?? 'all'}
        testid={`${surface}-outcome`}
        // ANALYTICS-FILTERS-COMPACT-001 — folded into «المزيد من الفلاتر», the select fits the dialog on a phone instead of growing to its longest option.
        settledWidth="w-full max-w-full sm:w-56"
        options={[
          { value: 'all', label: ar ? 'كل الإجراءات' : 'All actions' },
          ...OUTCOME_KEYS.map((key) => ({
            value: key,
            label: ar ? OUTCOME_LABEL[key].ar : OUTCOME_LABEL[key].en,
          })),
        ]}
        onChange={(v) => setOutcomes(v === 'all' ? [] : [v])}
      />
  )

  const applied: AppliedFilter[] = useMemo(() => {
    const out: AppliedFilter[] = []
    providers.forEach((v) => out.push({
      key: `provider:${v}`,
      axis: ar ? 'المنصة' : 'Platform',
      label: providerLabel(canonicalPlatform(v), ar ? 'ar' : 'en'),
      onRemove: () => setProviders((prev) => prev.filter((x) => x !== v)),
    }))
    campaignIds.forEach((v) => out.push({
      key: `campaign:${v}`,
      axis: ar ? 'الحملة' : 'Campaign',
      label: campaignSource.labelOf(v),
      onRemove: () => setCampaignIds((prev) => prev.filter((x) => x !== v)),
    }))
    if (objective !== 'all') {
      out.push({ key: `objective:${objective}`, axis: ar ? 'الهدف' : 'Objective', label: canonicalObjectiveLabel(objective, ar ? 'ar' : 'en'), onRemove: () => setObjective('all') })
    }
    outcomes.forEach((v) => out.push({
      key: `outcome:${v}`,
      axis: ar ? 'الإجراء' : 'Action',
      label: OUTCOME_LABEL[v] ? (ar ? OUTCOME_LABEL[v].ar : OUTCOME_LABEL[v].en) : v,
      onRemove: () => setOutcomes((prev) => prev.filter((x) => x !== v)),
    }))
    return out
  }, [providers, campaignIds, campaignSource, objective, outcomes, setOutcomes, ar])

  /*
   * ANALYTICS-PROVENANCE-001 — the badge needs the summary, and the summary lives in the tab below.
   *
   * React Query dedupes on the key, so asking here costs no extra request: the Performance tab's own
   * `useSummary` with the same project, range and filters resolves to the same cached entry.
   */
  const provenanceSummary = useSummary(currentProjectId, range, filters)

  /*
   * PRODUCT-VISUAL-001 §4 §14 — WHICH project, WHAT period, HOW fresh — in the head.
   *
   * The page's whole content is figures from one project over one window, and the head named
   * neither. The project was only in the rail's switcher, the window only in the range control, and
   * freshness only inside the data-quality tab — three clicks from the figures it qualifies.
   *
   * Both reads are free: React Query dedupes on the key, so `useFreshness` here resolves to the
   * same cached entry the data-quality panel already asks for with the same project, range and
   * filters, exactly as `provenanceSummary` above does for the badge.
   */
  const projectName = projectsQuery.data?.find((p) => p.id === currentProjectId)?.name ?? null

  const headFreshness = useFreshness(currentProjectId, range, filters)
  // ANALYTICS-SYNC-TRUTH-001 — the last successful sync, not the newest stored figure (zero spend is data, not a gap).
  const freshestAt = useMemo(() => lastSuccessfulSync(headFreshness.data?.rows ?? []), [headFreshness.data])

  return (
    <AnalysisOnly.Provider value={isAnalysis}>
    <div className="space-y-4">
      {/*
        The page names the surface the reader arrived at, not the file it lives in.

        One component now answers both «لوحة التحكم» and «التحليلات». Left as it was, clicking the
        first rail item — the one most people open first — landed on a heading saying «التحليلات»,
        which reads as a mis-click. Same board, two doors, and each door says where it went.
      */}
      <PageIntro
        testid={`${surface}-intro`}
        title={ar ? 'التحليلات' : 'Analytics'}
        /*
          SURFACE-SEPARATION-001 — each surface says what it is FOR, and they are different things.

          Both purposes described the same screen, because the screen was the same. The dashboard
          promises the operational read; the analysis promises the reason behind it.
        */
        /*
          DASHBOARD-FIRST-VIEWPORT-001 — the dashboard says nothing about itself.

          Every other surface explains what it is for, because «التقارير» could be three different
          things. «لوحة التحكم» could not: it is the first item on the rail, it is where people
          land, and a reader who opened it does not need a sentence telling them the account's
          state is on it — they need the account's state.

          The sentence cost a line, and the line cost the figures their place: title, purpose,
          period, freshness and a link, each on its own band, before the first number. The owner
          read that as «the dashboard's data ended up at the bottom», which is exactly what it was.

          The analysis surface keeps its sentence. It is opened deliberately, to ask why, and what
          it offers is genuinely not obvious from its title.
        */
        /*
          ANALYTICS-VISUAL-FIRST-001 (owner: «عدم ترك مساحة فارغة بالاعلى … تظهر البيانات بمجرد الدخول كرسوم») — the
          analysis drops its sentence too: the title, the filters, then the drawings. Was: «استكشاف تفصيلي للأداء…».
        */
        purpose={undefined}
        /*
          «Open Analytics for the reason» was a band of its own under the header. It is an action
          this page offers, so it sits where this header puts actions — on the title's line.
        */
        actions={isAnalysis ? undefined : (
          <Link
            to={`/app/analytics${urlTab && urlTab !== 'performance' ? `?tab=${urlTab}` : ''}`}
            data-testid="dashboard-to-analytics"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-600 hover:text-brand-700"
          >
            {ar ? 'افتح التحليلات للسبب والتفصيل' : 'Open Analytics for the reason and the detail'}
            <ArrowLeftRight size={14} aria-hidden />
          </Link>
        )}
        badges={<ProvenanceBadge provenance={provenanceSummary.data?.provenance} />}
        eyebrow={projectName ?? ''}
        meta={
          <>
            <DataFreshness
              lastSyncAt={freshestAt}
              ar={ar}
              staleAfterHours={STALE_AFTER_HOURS}
              testid={`${surface}-freshness`}
            />
            {/* What is feeding the figures, on the line that already says how old they are. */}
            {!isAnalysis && <DashboardContextStrip />}
          </>
        }
      />
      {/* Declared once and placed by surface: in line on the analysis bar, folded on the dashboard. */}
      <FilterBar
        id={surface}
        ar={ar}
        layout={isAnalysis ? 'grid' : 'flow'}
        /*
          The dashboard is opened to READ and the analysis to SLICE, so they are allowed different
          amounts of room. Dense puts each label on its control's own line — one row instead of
          three, which is what stood between the header and the first figure.
        */
        density="dense"
        applied={applied}
        onReset={() => { setProviders([]); setCampaignIds([]); setObjective('all'); setOutcomes([]) }}
        /*
          The marker has to know about the folded controls, not only the saved views.
          A narrowing somebody cannot see is the reason to mark the button at all.
        */
        advancedActive={(savedViews.data?.some((v) => v.is_default) ?? false)
          || outcomes.length > 0 || (! isAnalysis && campaignIds.length > 0)}
        advanced={
          <div className="grid gap-3">
            <div className="grid gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-text-muted">{ar ? 'العروض المحفوظة' : 'Saved views'}</span>
              <SavedViewsBar current={{ objective, providers, days }} onApply={applyView} />
            </div>
            {/*
              DASHBOARD-FIRST-VIEWPORT-001 — the dashboard's bar keeps the daily questions and folds
              the narrowing ones.

              Six control groups wrapped onto three rows and put 195px between the header and the
              first figure. «Which campaign» and «which action» are how somebody INVESTIGATES, and
              the surface for investigating is the analysis one, which still shows all six in line.
              Period, project, platform and objective stay — they are what a reader changes while
              reading rather than while digging.
            */}
            <div className="grid gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-text-muted">{ar ? 'تضييق أدق' : 'Narrow further'}</span>
              <div className="flex min-w-0 flex-wrap items-end gap-2 [&>*]:min-w-0 [&>*]:max-w-full">{! isAnalysis && campaignControl}{actionControl}</div>
            </div>
          </div>
        }
      >
        {/*
          Present from the first paint — CLICK-STABLE-001. Gated on the query, this control landed
          late, wrapped the bar onto a second row, and took the tab strip below it down 68px with it.
          A tab that moves between a press and its release is never clicked at all, which is how the
          quality tab «did not open» on firefox while every other browser passed.
        */}
        <FilterSelect
          label={ar ? 'المشروع' : 'Project'}
          value={currentProjectId ?? ''}
          testid={`${surface}-project`}
          // CLICK-STABLE-002 — its options are the projects query; fixed so the row does not reflow when they land.
          settledWidth={isAnalysis ? 'w-48 max-w-full sm:w-56' : 'w-40'}
          options={[
            ...(currentProjectId ? [] : [{ value: '', label: ar ? 'لا مشروع' : 'No project' }]),
            ...projects.map((pr) => ({ value: pr.id, label: projectLabels.get(pr.id) ?? pr.name })),
          ]}
          onChange={chooseProject}
        />

        {/* ANALYTICS-FILTERS-ALIGN-001 — the budget sentence under the period broke the row's line; it is gone (Owner 2026-11-29). */}
        <DateRangePicker projectId={currentProjectId} testId={`${surface}-period`} />

        {/* UX-FILTERS-001 — the same visible chips the dashboard uses, and the same colours the
            charts below key off. One filter bar, one vocabulary, across both pages. */}
        <FilterPlatforms
          label={ar ? 'المنصة' : 'Platform'}
          allLabel={ar ? 'الكل' : 'All'}
          values={providers}
          /*
            Logos on the dashboard, names on the analysis surface.

            Seven names was the widest control on the dashboard's bar by a long way, and the one a
            reader identifies fastest from its logo. The analysis surface keeps the names: it is read
            slowly, often by somebody comparing platforms they do not buy on every day.
          */
          marks
          testid={`${surface}-platform`}
          /*
            ANALYTICS-FILTERS-ALIGN-001 — «اعرض المتوفر فقط»: only the platforms this project actually reads (its bound accounts),
            plus any already chosen in the address so a narrowing never disappears. A project whose list has not arrived shows all.
          */
          options={ANALYTICS_PLATFORMS.filter((key) => {
            const own = projects.find((pr) => pr.id === currentProjectId)?.summary?.providers
            if (!own || own.length === 0) return true
            const c = canonicalPlatform(key)
            return providers.includes(c) || own.some((p) => canonicalPlatform(p) === c)
          }).map((key) => ({ value: canonicalPlatform(key), label: providerLabel(canonicalPlatform(key), ar ? 'ar' : 'en') }))}
          onChange={setProviders}
        />

        {isAnalysis && campaignControl}

        {/* ANALYTICS-FILTERS-COMPACT-001 — the objective as six short choices on screen, not a list; «الكل» stays the default. */}
        <FilterChips
          label={ar ? 'الهدف' : 'Objective'}
          value={objective}
          testid={`${surface}-objective`}
          options={[
            { value: 'all', label: ar ? 'الكل' : 'All', title: ar ? 'كل الأهداف' : 'All objectives' },
            ...CANONICAL_OBJECTIVE_KEYS.map((key) => ({ value: key, label: ar ? OBJECTIVE_SHORT[key].ar : OBJECTIVE_SHORT[key].en, title: canonicalObjectiveLabel(key, ar ? 'ar' : 'en') })),
          ]}
          onChange={(v) => setObjective(v as CanonicalObjectiveKey | 'all')}
        />
      </FilterBar>

      {/*
        The groups are separated by a rule rather than by a heading — a heading over each cluster
        would add four more lines of text to a bar whose problem was too much text. The gap plus the
        divider is enough to read them as clusters, and the labels stay the only words in the row.
      */}
      {/*
        SURFACE-SEPARATION-001 — the tab bar belongs to the ANALYSIS.

        `ANALYTICS-AS-DASHBOARD-001` merged the two surfaces because they had converged: the same
        filters over the same KPI strip, twice. That fixed the duplication and produced a different
        problem — both routes rendered these same twelve tabs, so «the dashboard» and «the analysis»
        were one screen with its first panel swapped, and neither was concise nor deep.

        The depth IS the tabs, so they are the analysis. The dashboard answers what is happening,
        what changed, what needs attention and what to open next, and hands the «why» to the door it
        offers. What is NOT split is the arithmetic: both surfaces compose the same canonical
        components over the same hooks, and no second metric pipeline exists to disagree with the
        first.
      */}
      {isAnalysis && (
      <div className="flex flex-wrap items-center gap-2">
      <div
        role="tablist"
        aria-label={ar ? 'أقسام التحليلات' : 'Analytics sections'}
        /*
         * `flex-wrap` AND `overflow-x-auto` was a contradiction: a wrapping row never scrolls, so on
         * a phone eleven tabs became three stacked lines and the last one still sat under the edge.
         * One row that scrolls below `sm`, the wrap restored from `sm` up where the row fits.
         */
        data-testid="analytics-tabs"
        className="flex min-w-0 flex-1 snap-x snap-mandatory items-center gap-1 overflow-x-auto rounded-2xl border border-border bg-surface p-1 [-ms-overflow-style:none] [scrollbar-width:none] sm:flex-wrap sm:snap-none [&::-webkit-scrollbar]:hidden"
      >
        {/* ANALYTICS-REPORT-LAYOUT-001 — the same pill bar the live report uses for its views: an icon, a word, the chosen one filled. */}
        {sections.map((t) => {
          const Icon = t.icon
          const on = section.id === t.id
          return (
            <button
              key={t.id}
              type="button"
              aria-pressed={on}
              onClick={() => setTab(t.members[0])}
              className={`inline-flex shrink-0 snap-start items-center gap-1.5 whitespace-nowrap rounded-xl px-4 py-2 text-sm font-semibold transition-colors active:scale-95 ${
                on ? 'bg-brand-600 text-white' : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary'
              }`}
            >
              <Icon size={15} className="shrink-0" aria-hidden />
              {ar ? t.ar : t.en}
            </button>
          )
        })}
      </div>
      {/* REPORT-FROM-VIEW-002 (Owner 2026-12-16) — the report button sits beside the section bar, not on a row of its own. */}
      {currentProjectId !== null && (
        <span className="shrink-0" data-testid="analytics-report-from-view"><ReportFromViewButton projectId={currentProjectId} range={range} view={SECTION_VIEW[section.id] ?? 'summary'} /></span>
      )}
      </div>
      )}
      {/* STORE-BOARD-001 — the store section's lone view pill only repeated its name (Owner 2026-12-15). */}
      {isAnalysis && section.id !== 'store' && section.id !== 'site' && (
        <div role="tablist" aria-label={ar ? 'عروض القسم' : 'Section views'} data-testid="analytics-views"
          className="-mt-2 flex min-w-0 items-center gap-1 overflow-x-auto rounded-2xl border border-border bg-surface-secondary/50 p-1 [-ms-overflow-style:none] [scrollbar-width:none]">
          {section.members.length > 1 && (
            <button type="button" role="tab" aria-selected={stacked} onClick={() => setTab(`s_${section.id}`)}
              className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-4 py-2 text-sm font-semibold transition-colors duration-[var(--motion-control)] ${stacked ? 'bg-surface text-brand-600 ring-1 ring-brand-600/40' : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary'}`}>
              <LayoutDashboard size={15} aria-hidden />
              {ar ? 'الكل' : 'All'}
            </button>
          )}
          {section.members.map((id) => {
            const meta = TABS.find((x) => x.id === id)
            const on = section.members.length === 1 ? true : !stacked && tab === id
            const Icon = MEMBER_ICON[id] ?? Layers
            return meta ? (
              <button key={id} type="button" role="tab" aria-selected={on} onClick={() => setTab(id)}
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-4 py-2 text-sm font-semibold transition-colors duration-[var(--motion-control)] ${on ? 'bg-surface text-brand-600 ring-1 ring-brand-600/40' : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary'}`}>
                <Icon size={15} aria-hidden />
                {ar ? meta.ar : meta.en}
              </button>
            ) : null
          })}
        </div>
      )}

      {/*
        Say WHY it is empty, and say the true reason.

        Every metric query here is `enabled: Boolean(projectId)`, so with no project selected none
        of them ever fires. The panels then drew their own empty states — «لا توجد بيانات لهذه
        الفترة» — on a screen of a dozen blank cards, which blames the PERIOD for an absence the
        period had nothing to do with. A reader's next move is to widen the range, and widening it
        changes nothing, because the request was never made.

        `CampaignsPage` and `RecommendationsPage` already answer this the honest way. The header,
        the filter bar and the tab bar stay: this page carries its own project selector, so the
        thing the sentence asks for is on screen beside it.
      */}
      {currentProjectId === null ? (
        /* ADV-HOME-001 — the dashboard opens on every project at once; analysis still asks for one. */
        surface === 'dashboard'
          ? <PortfolioPage home onOpenProject={setCurrentProjectId} />
          : <ProjectChooser purpose="analytics" />
      ) : (
        <>
        {/* ADV-HOME-001 — the advertiser's home names their other projects and this project's data sources.
            The agency has its own home (AgencyDashboardPage); this strip is the advertiser's equivalent. */}
        {portalBase === '/app' && (
          <div className="flex flex-col gap-3" data-testid="adv-context">
            <AdvertiserProjectsStrip currentProjectId={currentProjectId} onSwitch={chooseProject} />
            <AdvertiserSourcesStrip projectId={currentProjectId} />
          </div>
        )}
        <AnalyticsSectionBody
          members={stacked || !sections.some((x) => x.members.includes(LEGACY_SECTION[tab] ?? tab)) ? section.members : [tab]}
          projectId={currentProjectId}
          range={range}
          filters={filters}
          objective={objective}
          surface={surface}
          widgets={hasWidgetTab}
        />
        </>
      )}

      {/* DISCLAIMER-ALWAYS-VISIBLE-001 (Owner 2026-12-19) — the approved notes close the page as READABLE text, never behind an icon or a tooltip. */}
      <div className="flex min-w-0 flex-col gap-2" data-testid="analytics-notes">
        <LivePerformanceNotice variant="compact" />
        <FinancialDisclaimer />
      </div>
    </div>
    </AnalysisOnly.Provider>
  )
}

type TabProps = { projectId: string | null; range: { from: string; to: string }; filters: MetricFilters }

/**
 * ANALYTICS-SHARED-001 — the panels of one section (or one old tab), by explicit props.
 *
 * The page stacks a section's members from here, and the Home popup (`AnalyticsPopup`) opens the SAME panels over the SAME
 * queries for the period it was opened on — one composition, so a figure on «الرئيسية» and the section it opens cannot be
 * read two ways. It takes no router state of its own: filters, range and objective come in as props.
 */
export function AnalyticsSectionBody({ members, projectId: currentProjectId, range, filters, objective, surface = 'analytics', widgets = false }: {
  members: readonly string[]
  projectId: string
  range: { from: string; to: string }
  filters: MetricFilters
  objective: string
  surface?: Surface
  widgets?: boolean
}) {
  const ar = useAr()
  const portalBase = usePortalBase()
  const has = (id: string) => members.includes(id)
  const sub = (id: string, children: ReactNode) => (
    <section key={id} className="flex flex-col gap-3" data-testid={`section-${id}`}>
      {MEMBER_TITLE[id] && <h2 className="text-lg font-bold text-text-primary">{ar ? MEMBER_TITLE[id].ar : MEMBER_TITLE[id].en}</h2>}
      {children}
    </section>
  )
  const hasWidgetTab = widgets

  return (
    <>
        {has('performance') && sub('performance', (
          <>
            <PerformanceTab projectId={currentProjectId} range={range} filters={filters} objective={objective} surface={surface} />
            {/* ANALYTICS-REPORT-LOGIC-001 — the report's «ملخص المنصات» and «مصادر النتائج»: cards and a donut; a click filters the page. */}
            {surface === 'analytics' && <BoardPlatformSummary projectId={currentProjectId} range={range} />}
          </>
        ))}
      {has('platforms') && sub('platforms', (
        <>
          <BoardPlatformRanking projectId={currentProjectId} range={range} />
          <PlatformsTab projectId={currentProjectId} range={range} filters={filters} />
        </>
      ))}
      {has('audience') && sub('audience', <AudiencePanel projectId={currentProjectId} range={range} />)}
      {has('accounts') && sub('accounts', <AccountsTab projectId={currentProjectId} range={range} filters={filters} />)}
      {has('campaigns') && sub('campaigns', (
        <>
          <BoardCampaignRanking projectId={currentProjectId} range={range} />
          <CampaignsTab projectId={currentProjectId} range={range} filters={filters} />
        </>
      ))}
      {has('ad_sets') && sub('ad_sets', <EntityTab projectId={currentProjectId} range={range} filters={filters} level="ad_set" />)}
      {has('ads') && sub('ads', <EntityTab projectId={currentProjectId} range={range} filters={filters} level="ad" />)}
      {has('creative') && sub('creative', (
        <>
          <BoardContentReport projectId={currentProjectId} range={range} />
          <CreativeTab projectId={currentProjectId} range={range} filters={filters} />
        </>
      ))}
      {/* The creative pulse (findings across the content) lived only on the retired agency board; it belongs with the content. */}
      {has('creative') && sub('pulse', <CreativePulseSection filters={{}} projectId={currentProjectId} libraryPath={`${portalBase}/content`} axes={['period', 'providers', 'objectives', 'kinds']} />)}
      {has('objective') && sub('objective', (
        <>
          <PerformanceMarket projectId={currentProjectId} range={range} filters={filters} ar={ar} />
          <TrendsPanel projectId={currentProjectId} range={range} filters={filters} ar={ar} />
          <ObjectiveTab projectId={currentProjectId} range={range} filters={filters} />
        </>
      ))}
      {has('funnel') && sub('funnel', <FunnelTab projectId={currentProjectId} range={range} filters={filters} />)}
      {has('store') && sub('store', <StoreFunnelTab projectId={currentProjectId} range={range} />)}
      {has('site') && sub('site', <SiteAnalyticsTab projectId={currentProjectId} range={range} />)}
      {has('budget') && sub('budget', <BudgetTab projectId={currentProjectId} range={range} filters={filters} />)}
      {has('links') && hasWidgetTab && sub('links', <WidgetSurface projectId={currentProjectId} surface="analytics" range={range} />)}
    </>
  )
}

/**
 * The overview tab also needs the objective, because its KPI row is chosen BY the objective — and
 * the SURFACE, because the Dashboard and Analytics compose the same data into different pages.
 */
type OverviewTabProps = TabProps & { objective: string; surface: Surface }

/*
 * The store tab takes no filters, and that is the same rule the dashboard's store strip follows:
 * spend narrows to a platform and an order does not — a large share of orders carry no attribution
 * at all, so «Meta's share of the shop's revenue» is not a quantity that exists.
 */

/**
 * SURFACE-COMPOSITION-001 — the overview tab is a surface router, not a page.
 *
 * `/app/dashboard` and `/app/analytics` mount this same component, so whatever order this tab was
 * given, BOTH surfaces got it — which is how #289's Dashboard hierarchy silently became the
 * Analytics hierarchy too, and why ANALYTICS-DIFFERENTIATION-001 was violated by a change that
 * satisfied the Dashboard requirement exactly.
 *
 * The engines stay shared and there is still exactly one set of queries: `useOverviewData` issues
 * them once, and both compositions read the same derivations, the same `MetricStrip`, the same
 * `ChangeDiagnosis` and the same palette. Only the information architecture forks.
 */
function PerformanceTab({ projectId, range, filters, objective, surface }: OverviewTabProps) {
  const data = useOverviewData({ projectId, range, filters, objective })
  const ar = useUi((s) => s.locale) === 'ar'
  // ANALYTICS-DAILY-MEASURE-001 — both surfaces open on the report's daily chart: one analysis, one picture.
  // ANALYTICS-SMART-READING-001 — on the analysis surface the findings lead, each opening its evidence in a popup.
  const daily = (
    <>
      {/* ANALYTICS-HEADLINE-001 — figures, then the daily drawing (first screen), then the findings that read them. */}
      <DailyMeasurePanel projectId={projectId} range={range} filters={filters} ar={ar} />
    </>
  )

  /*
   * WIDGET-REGISTRY-001 — the Dashboard's configurable widgets sit BELOW the overview it always had. A project where no
   * widget's module is on gets no widget area at all, so its Dashboard is the page it was.
   */
  return surface === 'dashboard'
    ? (
      <>
        {daily}
        <DashboardOverview {...data} />
        <WidgetSurface projectId={projectId} surface="dashboard" range={range} />
      </>
    )
    : (
      <>
        {/* ANALYTICS-HEADLINE-001 — the figures first, then the reading and the drawings. */}
        <AnalyticsHeadline {...data} />
        {daily}
        <AnalyticsOverview {...data} />
        {/* SMART-READING-PLACE-001 — Owner 2026-11-20: at the top it read as text; the drawings lead, the reading follows. */}
        <SmartReading projectId={projectId} range={range} filters={filters} ar={ar} />
      </>
    )
}


/**
 * Each platform inside each marketing path — PLATFORM-DECISION-ANALYTICS-001.
 *
 * The shape is the argument. There is no list here that contains platforms from two paths, because a
 * «best platform» card can only be written against one, and a platform buying awareness is not worse
 * than one buying sales — what differs is the work each was given.
 *
 * A path where one platform spent shows its figures and NO comparison: «Meta is the best platform
 * for awareness», said of the only platform that ran awareness, is a sentence with no evidence
 * behind it, and it is exactly what a reader writes for themselves when handed a sorted list of one.
 */
function PlatformPaths({
  data,
  freshness,
  currency,
  loading,
  error,
  ar,
}: {
  data: PlatformObjectives | undefined
  /**
   * MONEY-USD-001 — the currency these figures were measured in, passed rather than assumed.
   *
   * Every money figure in this block used `money()` with no currency, so it printed the helper's
   * default — «6.67 SAR» beside an account denominated in USD. Nothing converted it and nothing
   * claimed a rate: the unit was simply invented, on a page whose Arabic locale made that look
   * deliberate. Null where the scope has not stated one; the figure then goes out without a unit,
   * which is incomplete rather than wrong.
   */
  currency: string | null
  /**
   * PLATFORM-DECISION-ANALYTICS-001 — a comparison between a complete platform and a half-reported
   * one is not a comparison, and the reader cannot see the difference from the figures.
   *
   * The same rows the data-quality tab reads, on the surface where the comparison is actually made.
   * Stating it here is the point: sending somebody to another tab to find out whether the ranking
   * they are looking at is sound means they will read the ranking.
   */
  freshness: FreshnessRow[]
  loading: boolean
  error: boolean
  ar: boolean
}) {
  const paths = (data?.paths ?? []).filter((p) => p.platforms.length > 0)
  // The window's sync gaps travel with the panel's own freshness strip; they are not repeated per platform here.
  void freshness

  return (
    <Panel
      title={ar ? 'مساهمة المنصات حسب الهدف' : 'Platform contribution by objective'}
      loading={loading}
      error={error}
      empty={!loading && paths.length === 0}
    >
      {/*
        PLATFORM-PATH-CARDS-001 — Owner 2026-11-20: «توفر رؤية لأهداف الزيارات لكل منصة … أعرف أي منصة أفضل من مكان واحد»,
        drawn, not written. One small card per path that spent: its share bar, then each platform as a row — logo, share,
        the cost the path is judged on as a bar against the dearest (the cheapest marked green, the dearest red), spend and,
        for sales, ROAS. No sentence, no sync-gap chip; a path with no spend is not drawn.
      */}
      {/* The one rule the cards rest on, as a tag: platforms are ranked inside a path, never across paths. */}
      <p data-testid="platform-paths-cross" className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-surface-secondary px-3 py-1 text-xs font-bold text-text-secondary"
        title={ar ? 'كل منصة تُقارن داخل هدفها فقط — منصة تشتري الظهور ليست أسوأ من منصة تشتري المبيعات.' : 'Platforms are compared inside their objective only — a platform buying awareness is not worse than one buying sales.'}>
        {ar ? 'المقارنة داخل كل هدف فقط' : 'Compared within each objective only'}
        <span className="sr-only">{ar ? 'كل منصة تُقارن داخل هدفها فقط — منصة تشتري الظهور ليست أسوأ من منصة تشتري المبيعات.' : 'Platforms are compared inside their objective only — a platform buying awareness is not worse than one buying sales.'}</span>
      </p>
      <div data-testid="platform-paths" className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
        {paths.filter((path) => (path.spend ?? 0) > 0).map((path) => {
          const rows = path.platforms.map((row) => ({ row, eff: efficiencyFor(path.path, row), ret: returnFor(path.path, row) }))
          const costs = rows.map((r) => r.eff.value).filter((v): v is number => v !== null && v > 0)
          const maxCost = Math.max(...costs, 0)
          const minCost = costs.length > 1 ? Math.min(...costs) : null

          return (
            <article key={path.path} data-testid={`platform-path-${path.path}`} className="relative flex min-w-0 flex-col gap-2 overflow-hidden rounded-2xl border border-border bg-surface p-3 pt-4">
              <span aria-hidden className={`absolute inset-x-0 top-0 h-1 ${path.path === 'conversion' ? 'bg-success' : path.path === 'traffic' ? 'bg-info' : 'bg-purple'}`} />
              <header className="flex items-center justify-between gap-2">
                <span className="truncate text-sm font-bold text-text-primary">{ar ? path.label_ar : path.label_en}</span>
                <Num className="tnum text-xs font-bold text-text-primary">{money(path.spend, currency)}</Num>
              </header>
              <div data-testid={`platform-path-${path.path}-share-bar`} className="flex h-2 w-full overflow-hidden rounded-full bg-surface-secondary" aria-hidden>
                {path.platforms.filter((row) => (row.spend_share ?? 0) > 0).map((row) => (
                  <span key={row.provider} style={{ width: `${(row.spend_share ?? 0) * 100}%`, background: platformColor(canonicalPlatform(row.provider)) }} />
                ))}
              </div>
              <ul className="grid gap-1.5" data-testid={`platform-path-${path.path}-reading`}>
                {rows.map(({ row, eff, ret }) => {
                  const cheapest = minCost !== null && maxCost !== minCost && eff.value === minCost
                  const dearest = minCost !== null && eff.value === maxCost && maxCost !== minCost
                  return (
                    <li key={row.provider} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 rounded-xl bg-surface-secondary/50 px-2 py-1.5" title={`${ar ? eff.labelAr : eff.labelEn} · ${ar ? 'الإنفاق' : 'Spend'} ${money(row.spend, currency)}`}>
                      <span className="flex min-w-0 items-center gap-1.5 text-xs">
                        <PlatformCell provider={row.provider} />
                        <Num className="tnum text-text-muted">{row.spend_share === null ? '' : percent(row.spend_share, 0)}</Num>
                      </span>
                      <span className="flex items-center gap-1.5">
                        {ret.value !== null && <Num className="tnum rounded-full bg-success/10 px-1.5 py-0.5 text-xs font-semibold text-success">{ratio(ret.value)}</Num>}
                        <Num data-testid={`path-efficiency-${path.path}-${row.provider}`} className={`tnum text-sm font-extrabold ${cheapest ? 'text-success' : dearest ? 'text-danger' : 'text-text-primary'}`}>
                          {eff.value === null ? '—' : moneyExact(eff.value, currency)}
                        </Num>
                      </span>
                      {eff.value !== null && maxCost > 0 && (
                        <span className="col-span-2 block h-1.5 overflow-hidden rounded-full bg-surface" aria-hidden>
                          <span className={`block h-full rounded-full ${cheapest ? 'bg-success' : dearest ? 'bg-danger' : 'bg-brand-600/60'}`} style={{ width: `${Math.max(4, (eff.value / maxCost) * 100)}%` }} />
                        </span>
                      )}
                    </li>
                  )
                })}
              </ul>
            </article>
          )
        })}
      </div>
    </Panel>
  )
}

function PlatformsTab({ projectId, range, filters }: TabProps) {
  const ar = useAr()
  const p = usePlatforms(projectId, range, filters)
  const byPath = usePlatformObjectives(projectId, range, filters)
  const rows = p.data ?? []
  /*
   * PLATFORM-DECISION-ANALYTICS-001 — the chart above compares platforms across the whole
   * programme, which answers «how is each platform doing» and cannot answer «which platform is
   * contributing most to THIS objective». The path blocks below answer that, inside each path,
   * and say so where a path cannot support a comparison at all.
   */
  const leaders = useObjectiveLeaders(projectId, range, filters)
  const explanations = useObjectiveExplanations(projectId, range, filters)
  const summary = useSummary(projectId, range, filters)
  /*
   * ANALYTICS-DIAGNOSTIC-INTELLIGENCE-001 — «what moved between the platforms», on the platforms tab.
   *
   * Every other drill-down tab leads with its own decomposition — campaigns, ad squads, objectives,
   * accounts — and the one tab actually about platforms did not have it, while the endpoint has
   * answered `by=provider` all along. A platform total that is flat can hide one platform collapsing
   * as another rises, which is the thing this reader opened the tab to see.
   *
   * It reads the page's filters like every other panel, so setting the objective chip turns it into
   * «within this path, which platform moved» — the per-path reading, through composition rather than
   * a second endpoint that would answer the same question differently.
   */
  const platformDrivers = useDrivers(projectId, range, 'provider', 'spend', filters)
  const dailySeries1205 = useTimeseries(projectId, range, filters).data ?? []
  /* The same rows the data-quality tab reads — the comparison is made here, so the gaps are said here. */
  const freshness = useFreshness(projectId, range, filters)
  /*
   * PLATFORM-DECISION-ANALYTICS-001 — account contribution, the clause this tab never answered:
   * «Snapchat spent 18.8K» is not an answer when two accounts run on Snapchat. The same account
   * rows the Accounts tab lists, regrouped under their platform with each account's share of the
   * platform's STATED spend; a withheld account is named and given no share, never a zero.
   */
  const accounts = useAccounts(projectId, range, filters)
  const contribution = useMemo(
    () => accountContribution(accounts.data ?? [], summary.data?.currency ?? null),
    [accounts.data, summary.data?.currency],
  )

  return (
    <div className="space-y-4">
      {/*
        PLATFORM-DECISION-ANALYTICS-001 — «which platform is contributing most to THIS objective».
        Above the comparison chart, because that chart answers a different question: how each
        platform is doing over every objective at once. Read as a ranking it compares a platform
        buying awareness against one buying sales, which is a verdict about the work each was given.
      */}
      {/*
        ANALYTICS-FILTER-TRUTH-001 — this block is scoped by platform and campaign, never by
        objective, and the refusal is the point of it: «contribution by objective path» narrowed to
        one objective is a comparison of one, drawn identically to a comparison of four.

        The server has always named the dropped axis. `useMetric` returned the payload alone, so the
        statement stopped at the wire — the reader chose one objective, the chip lit, and this block
        answered for the whole account in silence.
      */}
      <ScopeNote scope={byPath.data?.scope} testid="platform-objectives-scope" />
      <ChangeDiagnosis
        series={dailySeries1205}
        data={platformDrivers.data}
        currency={summary.data?.currency ?? null}
        loading={platformDrivers.isPending}
        error={platformDrivers.isError}
        title={ar ? 'ما الذي تغيّر بين المنصات' : 'What moved between the platforms'}
        comparable={comparableWindows(summary.data)}
        subtitle={windowsUnlikeNote(summary.data, ar, (c) => providerLabel(c, ar ? 'ar' : 'en')) ?? undefined}
      />

      <PlatformPaths
        data={byPath.data?.value}
        freshness={freshness.data?.rows ?? []}
        currency={summary.data?.currency ?? null}
        loading={byPath.isLoading}
        error={byPath.isError}
        ar={ar}
      />
      <Panel
        title={ar ? 'من يحمل إنفاق كل منصة' : 'Who carries each platform’s spend'}
        description={ar ? 'حصة كل حساب إعلاني من إنفاق منصته المُثبت في الفترة' : 'Each ad account’s share of its platform’s stated spend in the period'}
        loading={accounts.isLoading}
        error={accounts.isError}
        empty={!accounts.isLoading && contribution.length === 0}
      >
        <div data-testid="platform-account-contribution" className="space-y-3">
          {contribution.map((pl) => (
            <div key={pl.provider} data-testid={`account-contribution-${pl.provider}`} className="rounded-xl border border-border bg-surface p-3">
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-sm font-semibold text-text-primary">{providerLabel(pl.provider, ar ? 'ar' : 'en')}</span>
                <span className="text-xs text-text-muted">
                  {pl.accounts.length === 1
                    ? (ar ? 'حساب واحد يحمل كل الإنفاق' : 'One account carries all the spend')
                    : countedAccounts(pl.accounts.length, ar ? 'ar' : 'en')}
                  {pl.withheld > 0 && (ar ? ` · ${pl.withheld} بلا حصة — إنفاق بلا سعر صرف` : ` · ${pl.withheld} without a share — spend with no exchange rate`)}
                </span>
              </div>
              <ul className="space-y-1.5">
                {pl.accounts.map((a, i) => (
                  <li key={a.account_id ?? `removed-${i}`} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 text-sm">
                    <div className="min-w-0">
                      {/* An id the app no longer recognises is not the same absence as no id at all; both are said as what they are, never as a name. */}
                      <div className="truncate text-text-primary">{a.account_name ?? (a.account_id === null ? (ar ? 'بلا حساب محدد' : 'No account stated') : (ar ? 'حساب غير مسجَّل في التطبيق' : 'Account not registered in the app'))}</div>
                      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-surface-secondary" aria-hidden>
                        <div className="h-full rounded-full bg-brand-500" style={{ width: `${Math.round((a.share ?? 0) * 100)}%` }} />
                      </div>
                    </div>
                    <Num className="tnum text-text-secondary">{a.spend === null ? '—' : money(a.spend, summary.data?.currency ?? undefined)}</Num>
                    <Num className="tnum w-12 text-end font-semibold text-text-primary">{a.share === null ? '—' : percent(a.share, 0)}</Num>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Panel>

      {/* DESIGN-CONSTITUTION-001 — one interactive board: metric chips, contribution strip, ranking and a line per platform. */}
      <PerformanceMarket projectId={projectId} range={range} filters={filters} ar={ar} />
      <Panel title={ar ? 'جدول المنصات' : 'Platforms table'} loading={p.isLoading} error={p.isError} empty={!p.isLoading && rows.length === 0}>
        <MetricTable
          /*
            OBJECTIVE-RESULT-001 — a platform carries campaigns of every objective, so its count is not
            «النتائج»: it is the platform's conversions, named as such, and their cost.
          */
          head={ar ? ['المنصة', 'الإنفاق', 'تحويلات المنصة', 'تكلفة التحويل', 'ROAS', 'CTR', 'CPM', 'المساهمة'] : ['Platform', 'Spend', 'Platform conversions', 'Cost per conversion', 'ROAS', 'CTR', 'CPM', 'Contribution']}
          rows={rows.map((r) => [
            <PlatformCell key="p" provider={r.provider} />,
            /*
             * MONEY-TRUTH-002 — per-row provenance, same contract as the summary cards.
             *
             * These read `money(r.spend)` on a field the aggregator coalesces to 0 when withheld, so
             * a platform that spent 4,128.93 USD ranked as having spent nothing, in a table directly
             * beneath a card showing the real figure. The rows now carry `*_withheld_rows` and
             * `*_original` (backend half of this unit), so the same reader serves both.
             */
            rowMoney(r, 'spend'),
            num(r.conversions),
            rowCostPer(r, 'cpa', 'conversions'),
            rowRoas(r),
            percent(r.ctr, 2),
            // Derived from spend, so it carried spend's withholding — missed when this row was fixed.
            rowCostPer(r, 'cpm', Number(r.impressions ?? 0) / 1000),
            percent(r.spend_share, 1),
          ])}
          /* The raw figures behind those cells, so the header can sort what the eye is comparing. */
          values={rows.map((r) => [
            providerLabel(canonicalPlatform(r.provider), ar ? 'ar' : 'en'),
            readMoney(r, 'spend', null, ar).amount,
            r.conversions ?? null,
            readCostPer(r, 'cpa', 'conversions', null, ar).amount,
            readRoas(r, ar).value,
            r.ctr ?? null,
            readCostPer(r, 'cpm', Number(r.impressions ?? 0) / 1000, null, ar).amount,
            r.spend_share ?? null,
          ])}
          initialSort={{ column: 1, dir: 'desc' }}
        />
      </Panel>

      {/*
        The contribution per path is `PlatformPaths` above; this is the half it does not answer —
        which campaign inside the path is carrying it, and what the figures say about the distance
        between the two ends.
      */}
      <ScopeNote scope={leaders.data?.scope} testid="objective-leaders-scope" />
      <PathAnalysis
        locale={ar ? 'ar' : 'en'}
        currency={summary.data?.currency ?? null}
        leaders={leaders.data?.value?.paths ?? []}
        explanations={explanations.data?.value?.paths ?? []}
        loading={leaders.isLoading}
        error={leaders.isError}
      />
    </div>
  )
}

function CampaignsTab({ projectId, range, filters }: TabProps) {
  const ar = useAr()
  /*
   * VISUAL-DECISION-001 — the preview is an EXTRA affordance, never a step.
   *
   * The campaign name goes straight to the canonical detail, because a reader who already knows
   * which campaign they want should not be made to pass through a summary of it first. The eye
   * beside it opens the shallow answer for a reader who is still deciding which one to open. One
   * row, two questions, and neither blocks the other.
   */
  const [previewing, setPreviewing] = useState<string | null>(null)
  const analysisOnlySurface = useContext(AnalysisOnly)
  const c = useCampaigns(projectId, range, filters)
  const s = useSummary(projectId, range, filters)
  /*
   * ANALYTICS-DIFFERENTIATION-001 — campaign distribution as a DIAGNOSIS.
   *
   * The table below ranks campaigns by what they did, which a reader can already see. This says which
   * of them moved the account and by how much — the distribution of the CHANGE rather than of the
   * totals, which is the difference between «Eid is the biggest» and «Eid is why the month fell».
   */
  const drivers = useDrivers(projectId, range, 'campaign', 'spend', filters)
  const dailySeries1407 = useTimeseries(projectId, range, filters).data ?? []
  /*
   * The reporting currency, for the distribution's money contract. Same query key as the overview's
   * summary, so react-query answers it from cache rather than making a second request — and a shared
   * key is also what stops this tab naming a different currency from the page around it.
   */
  const reportingCurrency = useSummary(projectId, range, filters).data?.currency ?? null
  const rows = c.data ?? []
  /*
   * MONEY-TRUTH — chosen BY ROAS, from the rows that reported one.
   *
   * `best` was `rows[0]`, and campaign rows arrive spend-ordered, so a panel headed «أفضل حملة
   * (ROAS)» named the biggest spender. `worst` sorted on `(a.roas ?? 0)`, which sinks a campaign
   * whose platform never reported a return to the bottom — «needs a look» naming a campaign nobody
   * has a figure for, over one that genuinely returned little. See `campaignRoasPanels`.
   */
  /*
   * OBJECTIVE-RESULT-001 — return on ad spend ranks SALES campaigns only. A traffic or awareness
   * campaign was never bought to return revenue, and ranking it «lowest ROAS» named it a problem for
   * money it never sought.
   */
  const salesRows = rows.filter((r) => returnsRevenue(r.objective))
  const best = bestByRoas(salesRows)
  const worst = worstByRoas(salesRows)
  return (
    <div className="space-y-4">
      {/*
        DASHBOARD-HIERARCHY — above the table, on every tab that is not «نظرة عامة».

        «هذي تكون اعلى كل تصنيف في لوحة التحكم والتحليلات باستثناء على نظرة عامة تكون بمكانها الحالي
        بالاسفل.» The decomposition leads each drill-down tab: a reader who opened it is asking which
        of these moved the account, and the table below is what they check the answer against. On
        «نظرة عامة» it keeps the position it has, at the bottom — that surface answers «ماذا يحدث»
        and the figures lead it.
      */}
      <ChangeDiagnosis
        series={dailySeries1407}
        data={drivers.data}
        currency={s.data?.currency ?? null}
        loading={drivers.isPending}
        error={drivers.isError}
        title={ar ? 'أي الحملات حرّكت الحساب' : 'Which campaigns moved the account'}
        comparable={comparableWindows(s.data)}
        subtitle={windowsUnlikeNote(s.data, ar, (c) => providerLabel(c, ar ? 'ar' : 'en')) ?? undefined}
      />

      {/* ANALYTICS-VISUAL-DECKS-001 — the shape of the period before its rows. */}
      <CampaignVisualDeck rows={rows} currency={reportingCurrency} windowEnd={range.to} ar={ar} />

      {/*
        VISUAL-FIRST-001 / clause D — «CAMPAIGN DISTRIBUTION → contribution/distribution bars».

        The block above decomposes what MOVED. This shows where the money SITS, which is a different
        question with a different answer: an account can be perfectly stable and still hold most of
        its budget behind one campaign, and a change decomposition will never surface that because
        nothing changed.
      */}
      <DistributionBars
        testid="campaign-distribution"
        title={ar ? 'أين يقع الإنفاق' : 'Where the spend sits'}
        currency={reportingCurrency}
        ar={ar}
        rows={rows.map((r) => ({
          key: r.campaign_id,
          // A campaign whose name is no longer held keeps its spend and loses its label — never a UUID.
          label: r.campaign_name ?? (ar ? 'حملة لم يعد اسمها محفوظًا' : 'A campaign whose name is no longer held'),
          totals: r,
        }))}
      />


      <div className="grid gap-3 sm:grid-cols-2">
        <Panel title={ar ? 'أفضل حملة (ROAS)' : 'Best campaign (ROAS)'} loading={c.isLoading} error={c.isError}>
          {best && (
            <div>
              <div className="text-lg font-bold"><CampaignLink projectId={projectId} campaignId={best.campaign_id} name={best.campaign_name} className="text-text-primary" testid="best-campaign-link" /></div>
              <div className="mt-1 text-sm text-text-secondary">
                ROAS <span className="tnum font-semibold text-success">{rowRoas(best)}</span> · {ar ? 'إنفاق' : 'spend'} {rowMoney(best, 'spend')}
              </div>
            </div>
          )}
        </Panel>
        <Panel title={ar ? 'تحتاج مراجعة (أدنى ROAS)' : 'Needs a look (lowest ROAS)'} loading={c.isLoading} error={c.isError}>
          {worst ? (
            <div>
              <div className="text-lg font-bold"><CampaignLink projectId={projectId} campaignId={worst.campaign_id} name={worst.campaign_name} className="text-text-primary" testid="worst-campaign-link" /></div>
              <div className="mt-1 text-sm text-text-secondary">
                ROAS <span className="tnum font-semibold text-danger">{rowRoas(worst)}</span> · {ar ? 'إنفاق' : 'spend'} {rowMoney(worst, 'spend')}
              </div>
            </div>
          ) : rows.length > 0 && salesRows.length === 0 ? (
            <p className="text-sm text-text-muted" data-testid="analytics-worst-no-sales">
              {ar ? 'لا توجد حملة مبيعات في هذه الفترة. معدل العائد (ROAS) لحملات المبيعات فقط.' : 'No sales campaign in this period. Return on ad spend (ROAS) applies to sales campaigns only.'}
            </p>
          ) : rows.length > 0 ? (
            /*
              AGGREGATION-TRUTH-001 — the panel says why it can name nobody.

              «Lowest ROAS» is chosen among campaigns that spent, and spend here is the CONVERTED
              figure. On an account whose money the sync could not convert that set is empty, so this
              panel drew its title over nothing at all — for every window, permanently, with no way
              for the reader to tell an account with no problems from one whose money never arrived
              in this currency.

              The comparison genuinely cannot be made on unconverted money: a ROAS computed from a
              withheld denominator is a fabricated ratio. So the answer is the reason, not a ranking.
            */
            <p className="text-sm text-text-muted" data-testid="analytics-worst-unavailable">
              {rows.some((r) => moneyState(r as unknown as MoneyTotals, 'spend').state === 'complete_withheld')
                ? (ar
                    ? 'لم يُحوَّل إنفاق هذه الحملات إلى عملة التقرير، فلا يمكن ترتيبها حسب ROAS.'
                    : 'Spend on these campaigns was not converted into the report’s currency, so they cannot be ranked by ROAS.')
                : (ar
                    ? 'لا توجد حملة أنفقت خلال هذه الفترة لترتيبها حسب ROAS.'
                    : 'No campaign spent in this period, so there is nothing to rank by ROAS.')}
            </p>
          ) : null}
        </Panel>
      </div>
      <Panel title={ar ? 'ترتيب الحملات' : 'Campaign ranking'} description={ar ? 'مرتّبة حسب الإنفاق' : 'Ordered by spend'} loading={c.isLoading} error={c.isError} empty={!c.isLoading && rows.length === 0}>
        <MetricTable
          head={ar ? ['الحملة', 'المنصة', 'الإنفاق', 'الإيرادات', 'النتيجة', 'تكلفة النتيجة', 'ROAS'] : ['Campaign', 'Platform', 'Spend', 'Revenue', 'Result', 'Cost per result', 'ROAS']}
          rows={rows.map((r) => [
            /*
             * CAMPAIGN-DRILL-001 — the name is the way in.
             *
             * This printed the name and the row already carried `campaign_id`, which is the
             * aggregator's `unified_campaign_id` and exactly what the detail route takes. A reader
             * ranking campaigns by spend is one click from asking «why», and the click did not exist.
             */
            <span key="n" className="flex items-center gap-1.5">
              <CampaignLink projectId={projectId} campaignId={r.campaign_id} name={r.campaign_name} className="font-semibold text-text-primary" />
              <button
                onClick={() => setPreviewing(previewing === r.campaign_id ? null : r.campaign_id)}
                data-testid={`campaign-quick-preview-open-${r.campaign_id}`}
                aria-label={ar ? 'معاينة سريعة' : 'Quick preview'}
                title={ar ? 'معاينة سريعة' : 'Quick preview'}
                className="rounded p-0.5 text-text-muted hover:bg-surface-hover hover:text-text-primary"
              >
                <Eye size={13} />
              </button>
            </span>,
            <PlatformCell key="p" provider={r.provider} />,
            /*
             * MONEY-TRUTH-002, continued — this table sits directly beneath the platform table that
             * was fixed for exactly this, and was left reading the raw fields. On an account whose
             * money is withheld every campaign ranked as having spent 0 with a 0.00× return, in a
             * ranking ordered BY spend, under a card stating the real total. Same rows, same
             * provenance fields, same readers.
             */
            rowMoney(r, 'spend'),
            /*
             * OBJECTIVE-RESULT-001 — each campaign's OWN result, named, and its cost; revenue and
             * ROAS only where the campaign sells. «النتائج» was `conversions` for every row, so a
             * traffic campaign with thousands of visits ranked as «0».
             */
            returnsRevenue(r.objective) ? rowMoney(r, 'revenue') : '\u2014',
            <ResultCell key="res" row={r as unknown as Record<string, unknown> & { objective?: string | null }} ar={ar} />,
            resultCostText(campaignResult(r.objective, r), r, null),
            <span key="ro" className="tnum font-semibold">{returnsRevenue(r.objective) ? rowRoas(r) : '\u2014'}</span>,
          ])}
          values={rows.map((r) => {
            const result = campaignResult(r.objective, r)
            return [
              r.campaign_name ?? '',
              providerLabel(canonicalPlatform(r.provider), ar ? 'ar' : 'en'),
              readMoney(r, 'spend', null, ar).amount,
              returnsRevenue(r.objective) ? readMoney(r, 'revenue', null, ar).amount : null,
              result.value,
              result.value ? readMoney(r, 'spend', null, ar).amount === null ? null : Number(readMoney(r, 'spend', null, ar).amount) / result.value * result.per : null,
              returnsRevenue(r.objective) ? readRoas(r, ar).value : null,
            ]
          })}
          initialSort={{ column: 2, dir: 'desc' }}
        />
        {/*
          * Beneath the table rather than floating over the row.
          *
          * A popover anchored to a cell in a sortable, horizontally scrollable table is a positioning
          * problem in two writing directions and three browsers, and the Owner asked for «no giant
          * modal» rather than for a popover specifically. A compact card under the table is readable
          * at every width, cannot cover the row it describes, and needs no escape handling to dismiss.
          */}
        {previewing !== null && (() => {
          const row = rows.find((r) => r.campaign_id === previewing)

          return row === undefined ? null : (
            <div className="mt-3">
              <CampaignQuickPreview row={row} projectId={projectId} range={range} filters={filters} onClose={() => setPreviewing(null)} analysisOnly={analysisOnlySurface} />
            </div>
          )
        })()}
      </Panel>

    </div>
  )
}

function FunnelTab({ projectId, range, filters }: TabProps) {
  const ar = useAr()
  const f = useFunnel(projectId, range, filters)
  const rows = f.data ?? []

  /*
   * FUNNEL-WITHHELD-001 (frontend half) — the unit the stage costs are in.
   *
   * Every `cost_per` divides the window's spend, and that spend is not always in the project's
   * currency: when no rate exists it is the platform's own. `money()` defaults to SAR, so «تكلفة
   * 22.03 SAR» appeared against dollars.
   *
   * Read from the summary rather than plumbed through the funnel's `meta`, because it is the same
   * spend over the same window and the money contract already answers «what currency is this
   * project's spend actually in» — a second path to the same answer is how two surfaces come to
   * disagree.
   */
  // Named `summary`, not `s`: the stage rows below are mapped as `s`, and the shadow compiles.
  const summary = useSummary(projectId, range, filters)
  const spendReading = readMoney(summary.data?.current as Record<string, unknown> | undefined, 'spend', summary.data?.currency ?? null, ar)
  const costCurrency = spendReading.currency ?? summary.data?.currency ?? undefined
  /*
   * FUNNEL-NULL-001 — scaled against the largest REPORTED count, not `rows[0].count`.
   *
   * A stage nobody sent has a null count, and `null / top` is 0 in JavaScript: the old line drew the
   * 8% minimum-width bar with «—» written inside it, so «this platform does not count basket adds»
   * and «almost nobody added to a basket» were the same picture. An unreported stage now gets no bar
   * and says so in words instead.
   */
  const reported = rows.map((s) => s.count).filter((c): c is number => c !== null)
  const top = reported.length > 0 ? Math.max(...reported) : 1
  const unreported = rows.filter((s) => !s.reported)
  return (
    <Panel title={ar ? 'قمع التحويل' : 'Conversion funnel'} description={ar ? 'الظهور ← النقرة ← صفحة الهبوط ← السلة ← الدفع ← الشراء' : 'Impression → Click → Landing → Add to cart → Checkout → Purchase'} loading={f.isLoading} error={f.isError} empty={!f.isLoading && rows.length === 0}>
      <div className="space-y-3">
        {rows.map((s, i) => (
          <Fragment key={s.stage}>
          {/*
            FUNNEL-ANALYTICAL-PATTERN-001 / VISUAL-FIRST-001 — «a measurable stage funnel with LOSS
            between stages».

            The bars were proportional and the drop was a caption on the right reading «step 2%». A
            funnel is opened to answer one question — where are people lost — and that question was
            answered by a number the reader had to convert into a subtraction themselves.

            The loss now sits BETWEEN the two stages it happened between, which is the only place it
            means anything, and it names the count as well as the share: «2%» is a rate, «−1,940,581»
            is what actually left. Drawn only between two stages the platform REPORTED — a gap that
            spans an unreported stage says so, because a loss attributed to the wrong step sends an
            operator to fix a page that was never the problem.

            The label column and the caption are DROPPED on a phone rather than shrunk — and this is
            a layout choice, NOT a fix for an overflow.

            It was first written as one, on the arithmetic that a 128px gutter and a 160px caption
            around a figure that cannot wrap could not fit 375px. Measured afterwards with the fixed
            widths restored, on the project whose funnel actually produces loss rows: the row came
            back 301px wide inside a 375px viewport with the document not scrolling at all. The
            overflow that prompted the change was `h-full` on `StatCard`, isolated separately, and
            this row was never part of it.

            The behaviour is kept because it is better use of a phone's width — a 288px gutter and
            caption around a 90px figure spends most of the line on furniture — but the reason is
            legibility, not a defect, and recording it as a defect would leave a false claim in the
            file for the next reader to inherit.
          */}
          {lossBefore(rows, i) && (
            <div className="flex items-center gap-2 sm:gap-3" data-testid={`ad-funnel-loss-${s.stage}`}>
              <span className="hidden shrink-0 sm:block sm:w-32" />
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <span className="h-px min-w-0 flex-1 bg-border" />
                <Num className="tnum whitespace-nowrap text-[11px] font-semibold text-warning">
                  −{countCell(lossBefore(rows, i)!.lost).text}
                  {lossBefore(rows, i)!.share !== null && ` (${percent(lossBefore(rows, i)!.share!, 0)})`}
                </Num>
                <span className="h-px min-w-0 flex-1 bg-border" />
              </div>
              <span className="shrink-0 truncate text-end text-[11px] text-text-muted sm:w-40">
                {lossBefore(rows, i)!.spans
                  ? (ar ? 'عبر مرحلة لم تُبلَّغ' : 'across an unreported stage')
                  : (ar ? 'الفاقد هنا' : 'lost here')}
              </span>
            </div>
          )}
          <div className="flex items-center gap-3" data-testid={`ad-funnel-stage-${s.stage}`}>
            <span className="w-32 shrink-0 text-sm font-medium text-text-secondary">{funnelStageLabel(s.stage, s.label, ar)}</span>
            {s.count !== null ? (
              <div className="h-10 flex-1 overflow-hidden rounded-xl bg-surface-secondary">
                <div
                  className="flex h-full items-center justify-between rounded-xl px-3 text-sm font-semibold text-white"
                  style={{ width: `${Math.max(8, (s.count / top) * 100)}%`, background: `color-mix(in oklab, ${SERIES.spend} ${100 - i * 10}%, var(--brand-700))` }}
                >
                  {/*
                    NUMBER-PRESENTATION-001 — the bar compacts, like every other count in the product.
                    *
                    * `num` is the EXACT formatter, and this bar is a strip of colour sixty pixels
                    * wide: «2,790,380» in it is unreadable and disagrees with the KPI card above,
                    * which says «2.79M» for the same figure. Found by the product sweep after the
                    * same defect was found on the client report's funnel and on the change
                    * decomposition — three surfaces, one rule, and each had chosen its own formatter.
                  */}
                  <span className="tnum" title={countCell(s.count).exact ?? undefined}>{countCell(s.count).text}</span>
                </div>
              </div>
            ) : (
              <div className="flex h-10 flex-1 items-center rounded-xl border border-dashed border-border px-3 text-xs text-text-muted" data-testid={`ad-funnel-unreported-${s.stage}`}>
                {ar ? 'لم ترسل المنصة هذه المرحلة' : 'This stage was never reported'}
              </div>
            )}
            <div className="w-40 shrink-0 text-end text-xs text-text-muted">
              {s.step_rate !== null && <span>{ar ? 'انتقال' : 'step'} {percent(s.step_rate, 0)}</span>}
              {s.cost_per !== null && <span className="ms-2">{ar ? 'تكلفة' : 'cost'} {moneyExact(s.cost_per, costCurrency ?? null)}</span>}
            </div>
          </div>
          </Fragment>
        ))}
      </div>
      {unreported.length > 0 && (
        // Named beneath the chart as well as drawn, because a reader who scans the bars needs to be
        // told once, in a sentence, that the gaps are the platform's silence and not their results.
        <p className="mt-4 text-xs text-text-muted" data-testid="ad-funnel-unreported-note">
          {ar
            ? `لم ترسل أي منصة هذه المراحل في هذه الفترة: ${unreported.map((s) => funnelStageLabel(s.stage, s.label, true)).join('، ')}. الفراغ ليس صفرًا.`
            : `No platform reported these stages in this period: ${unreported.map((s) => funnelStageLabel(s.stage, s.label, false)).join(', ')}. A gap is not a zero.`}
        </p>
      )}
    </Panel>
  )
}

/**
 * The loss between this stage and the previous REPORTED one, or null when there is none to state.
 *
 * Null in three different situations, and conflating them is how a funnel starts lying: this is the
 * first measured stage and nothing preceded it; this stage was not reported, so nothing is known
 * about what reached it; or the count went UP, which is real on a funnel whose stages come from
 * different attribution windows and is not a «negative loss».
 *
 * `spans` says the gap crossed a stage the platform never reported — the loss is then between two
 * stages that are not adjacent in the funnel, and calling it the drop-off of one step would send an
 * operator to fix a page that was never the problem.
 */
export function lossBefore(
  rows: Array<{ stage: string; count: number | null; reported?: boolean }>,
  index: number,
): { lost: number; share: number | null; spans: boolean } | null {
  const here = rows[index]
  if (!here || here.count === null) return null

  let previous: { count: number | null } | null = null
  let skipped = false

  for (let i = index - 1; i >= 0; i--) {
    if (rows[i].count !== null) { previous = rows[i]; break }
    skipped = true
  }

  if (previous?.count == null) return null

  const lost = previous.count - here.count
  if (lost <= 0) return null

  return { lost, share: previous.count > 0 ? lost / previous.count : null, spans: skipped }
}

/**
 * BUDGET-HIERARCHY-001 — one cell for the three plan figures every rung of the hierarchy shares:
 * expected to date, daily average and over / under. A null is a refusal the row already explained
 * (`note`), so it renders «—» with that reason rather than a zero; `signed` marks an overrun red.
 */
function PlanFigure({ value, unit, note, signed }: { value: number | null | undefined; unit: string | null | undefined; note?: string; signed?: boolean }) {
  if (value === null || value === undefined) return <span className="text-text-muted" title={note}>—</span>
  const over = signed && value > 0
  return (
    <Num className={`tnum ${over ? 'font-semibold text-danger' : ''}`}>
      {signed && value > 0 ? '+' : ''}{money(value, unit ?? undefined)}
    </Num>
  )
}

/**
 * BUDGET-ACCOUNTS-001 — how close each ad account is to the ceiling the platform enforces.
 *
 * The campaign table below answers «is this campaign pacing to the plan we typed». This answers the
 * question that actually interrupts delivery: an account reaching the cap its platform holds stops
 * spending, whatever the plan said. It rolls up to the account because that is where the payment
 * method and the cap live.
 *
 * An account whose campaigns state no ceiling shows «لم تُرسل» rather than a bar at 0% — no cap is
 * not an exhausted cap, and a progress bar at zero says the opposite of what is true.
 */
function AccountBudgets({ projectId, range, filters, provider, picked, onPick }: TabProps & { provider?: string | null; picked?: string | null; onPick?: (account: { id: string; name: string | null }) => void }) {
  const ar = useAr()
  const q = useAccountBudgets(projectId, range, filters)
  /* BUDGET-HIERARCHY-001 — under a picked platform, only that platform's accounts; the figures are untouched. */
  const rows = (q.data ?? []).filter((r) => !provider || canonicalPlatform(r.provider) === provider)

  /** Near the ceiling, or heading past it before the window ends — the two reasons to intervene. */
  const atRisk = rows.filter((r) => (r.consumed_pct !== null && r.consumed_pct >= 0.8) || (r.pace !== null && r.pace > 1))

  return (
    <Panel
      title={ar ? 'الحسابات الإعلانية مقابل حدّ المنصة' : 'Ad accounts against the platform ceiling'}
      description={ar
        ? 'الحدّ الذي تفرضه المنصة هو ما يوقف الصرف فعليًا — لا الخطة المكتوبة هنا.'
        : 'The ceiling the platform enforces is what actually stops delivery — not the plan typed here.'}
      loading={q.isLoading}
      error={q.isError}
      empty={!q.isLoading && rows.length === 0}
    >
      {atRisk.length > 0 && (
        <p data-testid="budget-at-risk" className="mb-3 rounded-lg border border-warning/40 bg-[var(--warning-background)] px-3 py-2 text-xs text-text-primary">
          <span className="font-semibold">{ar ? 'تنبيه: ' : 'Heads up: '}</span>
          {ar
            ? `${countedAccounts(atRisk.length, 'ar')} اقترب من حدّه أو يسير لتجاوزه قبل نهاية الفترة.`
            : `${atRisk.length} account(s) are near their ceiling or on course to pass it before the period ends.`}
        </p>
      )}

      <MetricTable
        head={ar
          ? ['الحساب', 'المنصة', 'الإنفاق', 'حدّ المنصة', 'المتبقي', 'نسبة الإنفاق', 'المتوقع حتى اليوم', 'المعدل اليومي', 'السرعة', 'المتوقع', 'فوق / تحت', 'الحملات']
          : ['Account', 'Platform', 'Spent', 'Platform cap', 'Remaining', 'Consumed', 'Expected to date', 'Daily average', 'Pace', 'Projected', 'Over / under', 'Campaigns']}
        rows={rows.map((r) => {
          const unit = r.spent_currency ?? undefined
          const noCap = ar ? 'لم تُرسل' : 'Not sent'
          const noCapNote = ar ? 'لم تُصرّح أي حملة على هذا الحساب بحدّ' : 'No campaign on this account states a ceiling'

          const accountLabel = r.account_name ?? (ar ? 'حساب لم يعد متاحًا' : 'Account no longer available')

          return [
            onPick
              ? (
                <button
                  key="a"
                  type="button"
                  data-testid={`budget-drill-account-${r.account_id}`}
                  aria-pressed={picked === r.account_id}
                  onClick={() => onPick({ id: r.account_id, name: r.account_name })}
                  className={`rounded px-1 text-start font-semibold text-text-primary hover:underline ${picked === r.account_id ? 'ring-1 ring-brand-500' : ''}`}
                  title={ar ? 'اعرض حملات هذا الحساب' : 'Show this account’s campaigns'}
                >
                  {accountLabel}
                </button>
              )
              : <span key="a" className="font-semibold text-text-primary">{accountLabel}</span>,
            providerLabel(canonicalPlatform(r.provider), ar ? 'ar' : 'en'),
            <span key="s" title={r.spend_withheld ? (ar ? 'بعملة المنصة — التحويل غير متاح' : "In the platform's own currency") : undefined}>
              {money(r.spent, unit)}
            </span>,
            r.cap === null
              ? <span key="c" className="text-text-muted" title={ar ? 'لم تُصرّح أي حملة على هذا الحساب بحدّ' : 'No campaign on this account states a ceiling'}>{noCap}</span>
              : money(r.cap, unit),
            r.remaining === null ? <span key="rm" className="text-text-muted">—</span> : money(r.remaining, unit),
            r.consumed_pct === null
              ? <span key="cp" className="text-text-muted">—</span>
              : (
                <ConsumptionBar key="cp" consumed={r.consumed_pct} expected={r.expected_to_date} total={r.cap} width="w-14" />
              ),
            <PlanFigure key="e" value={r.expected_to_date} unit={unit ?? null} note={noCapNote} />,
            <PlanFigure key="d" value={r.daily_average} unit={unit ?? null} />,
            r.pace === null
              ? <span key="p" className="text-text-muted">—</span>
              : <span key="p" className={`tnum font-semibold ${r.pace > 1 ? 'text-danger' : r.pace > 0.9 ? 'text-warning' : 'text-success'}`}>{ratio(r.pace, '×')}</span>,
            money(r.projected_spend, unit),
            <PlanFigure key="ou" value={r.over_under} unit={unit ?? null} note={noCapNote} signed />,
            <span key="n" className="tnum">
              {r.capped_campaigns < r.campaigns
                ? `${r.campaigns} (${ar ? `${r.capped_campaigns} بحدّ` : `${r.capped_campaigns} capped`})`
                : String(r.campaigns)}
            </span>,
          ]
        })}
        values={rows.map((r) => [
          r.account_name ?? '',
          providerLabel(canonicalPlatform(r.provider), ar ? 'ar' : 'en'),
          r.spent,
          r.cap,
          r.remaining,
          r.consumed_pct,
          r.expected_to_date ?? null,
          r.daily_average ?? null,
          r.pace,
          r.projected_spend,
          r.over_under ?? null,
          r.campaigns,
        ])}
        /* Most consumed first: the account about to stop delivering is why this table is open. */
        initialSort={{ column: 5, dir: 'desc' }}
      />
    </Panel>
  )
}

function BudgetTab({ projectId, range, filters }: TabProps) {
  const ar = useAr()
  const b = useBudget(projectId, range, filters)
  /* Same query key as PlatformBudgets below, so react-query answers it from cache — no second request. */
  const budgetPlatforms = useBudgetPlatforms(projectId, range, filters)
  const reading = useBudgetExplanation(projectId, range, filters)
  /*
   * BUDGET-HIERARCHY-001 — one drill from the project down to a campaign.
   *
   * The three rungs were three tables that did not know about each other: a platform overrunning
   * on the first could not be followed to the account on the second or the campaign on the third.
   * A pick on a platform row narrows the accounts to that platform; a pick on an account narrows the
   * campaigns to the ones whose linked provider campaigns live on it. Nothing is re-queried and no
   * figure changes — the rows are the same rows, fewer of them, and the crumbs say which.
   */
  const [drill, setDrill] = useState<{ provider: string | null; account: { id: string; name: string | null } | null }>({ provider: null, account: null })
  const pickPlatform = (provider: string) =>
    setDrill((d) => (d.provider === provider ? { provider: null, account: null } : { provider, account: null }))
  const pickAccount = (account: { id: string; name: string | null }) =>
    setDrill((d) => ({ ...d, account: d.account?.id === account.id ? null : account }))
  const all = b.data ?? []
  const rows = all.filter((r) => {
    if (drill.account) return (r.account_ids ?? []).includes(drill.account.id)
    if (drill.provider) return (r.providers ?? []).some((p) => canonicalPlatform(p) === drill.provider)
    return true
  })
  const hiddenUnplaced = (drill.provider || drill.account) ? all.filter((r) => (r.account_ids ?? []).length === 0).length : 0
  return (
    <div className="space-y-4">
    {(drill.provider || drill.account) && (
      <nav data-testid="budget-crumbs" aria-label={ar ? 'مسار الميزانية' : 'Budget drill path'} className="flex flex-wrap items-center gap-1 text-xs">
        <button type="button" onClick={() => setDrill({ provider: null, account: null })} className="rounded px-1 font-semibold text-brand-600 hover:underline" data-testid="budget-crumb-project">
          {ar ? 'المشروع' : 'Project'}
        </button>
        {drill.provider && (
          <>
            <span className="text-text-muted">›</span>
            <button type="button" onClick={() => setDrill({ provider: drill.provider, account: null })} className={`rounded px-1 hover:underline ${drill.account ? 'font-semibold text-brand-600' : 'text-text-primary'}`} data-testid="budget-crumb-platform">
              {providerLabel(drill.provider, ar ? 'ar' : 'en')}
            </button>
          </>
        )}
        {drill.account && (
          <>
            <span className="text-text-muted">›</span>
            <span className="text-text-primary" data-testid="budget-crumb-account">{drill.account.name ?? (ar ? 'حساب لم يعد متاحًا' : 'Account no longer available')}</span>
          </>
        )}
      </nav>
    )}
    {/*
      BUDGET-GOVERNANCE-001 — the PLATFORM rung, above the accounts and below the project.

      `budgetPacingByProvider()` has fed the daily digest, the generated report and the client's live
      link since each needed it, and the product had no route to it: «which platform is overspending»
      was a question a client could answer from their report while the operator responsible could
      not. It reads through the same table as the campaign rung because it returns the same shape.
    */}
    {/* ANALYTICS-VISUAL-DECKS-001 — rings and pace bars over the same rows the tables below read. */}
    <BudgetVisualDeck platforms={budgetPlatforms.data ?? []} campaigns={rows} ar={ar} />
    <PlatformBudgets projectId={projectId} range={range} filters={filters} picked={drill.provider} onPick={pickPlatform} />
    <AccountBudgets projectId={projectId} range={range} filters={filters} provider={drill.provider} picked={drill.account?.id ?? null} onPick={pickAccount} />
    {/*
      FUNNEL-ANALYTICAL-PATTERN-001 — the reading ABOVE the table it reads.

      A reader who meets the percentages first has already formed a view of them, and the four steps
      that follow arrive as a justification rather than as the reading they are.
    */}
    {!reading.isLoading && !reading.isError && (
      <BudgetReading reading={reading.data} locale={ar ? 'ar' : 'en'} />
    )}
    <Panel title={ar ? 'تحليل الميزانية' : 'Budget analysis'} description={ar ? 'المخطط مقابل الإنفاق وسرعة الصرف (Pacing)' : 'Planned against spent, and how fast it is going (pacing)'} loading={b.isLoading} error={b.isError} empty={!b.isLoading && rows.length === 0}>
      {hiddenUnplaced > 0 && (
        /* A campaign linked to no provider campaign has no place on any rung; it is not hidden silently. */
        <p data-testid="budget-unplaced-note" className="mb-2 text-xs text-text-muted">
          {ar
            ? `${countedCampaigns(hiddenUnplaced, 'ar')} غير مرتبطة بأي حملة على المنصات لا تظهر في هذا المسار — عُد إلى المشروع لرؤيتها.`
            : `${hiddenUnplaced} campaign(s) linked to no platform campaign are outside this path — go back to the project to see them.`}
        </p>
      )}
      {/*
        BUDGET-WITHHELD-001 — every figure here is now stated in the unit it is actually in.

        `money()` defaults to SAR, and the row carried no currency, so a campaign budgeted in USD
        read «80K SAR». Worse, `spent` was the aggregator's coalesced zero: on an account whose money
        awaits a rate — production's, every row of it — this table reported 0 spent, 0% consumed and
        pacing 0.00× against real spend. That is the one wrong number on this product somebody acts
        on, because a campaign that has spent nothing and is pacing at zero is one they top up.

        Pacing is blank rather than wrong when the plan and the spend are denominated differently,
        and the row says which case it is instead of leaving a reader to guess at an empty cell.
      */}
      <div data-testid="budget-campaign-table">
      <MetricTable
        head={ar
          ? ['الحملة', 'الميزانية', 'حدّ المنصة', 'الإنفاق', 'المتبقي', 'نسبة الإنفاق', 'المتوقع حتى اليوم', 'المعدل اليومي', 'السرعة', 'المتوقع', 'فوق / تحت']
          : ['Campaign', 'Budget', 'Platform limit', 'Spent', 'Remaining', 'Consumed', 'Expected to date', 'Daily average', 'Pace', 'Projected', 'Over / under']}
        rows={rows.map((r) => {
          const basisNote = r.pacing_basis === 'currency_mismatch'
            ? (ar
                ? `الإنفاق بعملة ${r.spent_currency ?? '—'} والميزانية بعملة ${r.budget_currency ?? '—'} — لا تُقارَنان`
                : `Spent in ${r.spent_currency ?? '—'}, budgeted in ${r.budget_currency ?? '—'} — not comparable`)
            : r.pacing_basis === 'no_budget'
              ? (ar ? 'لا توجد ميزانية محددة لهذه الحملة' : 'No budget was set for this campaign')
              : r.pacing_basis === 'partial'
                ? (ar ? 'جزء من الإنفاق محوَّل وجزء بانتظار سعر صرف — لا يوجد إجمالي واحد' : 'Part of the spend is converted and part awaits an FX rate — no single total')
                : r.pacing_basis === 'mixed_currency'
                  ? (ar ? 'الإنفاق بعملات متعددة لا يمكن جمعها' : 'Spend is in several currencies that cannot be summed')
                  : r.pacing_basis === 'nothing_measured_in_window'
                    ? (ar ? 'لا أرقام مقاسة لهذا المشروع في هذه الفترة — غياب، لا صفر' : 'Nothing was measured for this project in this period — an absence, not a zero')
                    : undefined

          return [
            /* CAMPAIGN-DRILL-001 — a budget row names a campaign, and «why is it pacing like this» is one click. */
            <CampaignLink key="n" projectId={projectId} campaignId={r.campaign_id} name={r.campaign_name} className="font-semibold text-text-primary" />,
            money(r.budget, r.budget_currency ?? undefined),
            /* BUDGET-HIERARCHY-001 — the ceiling the platform enforces, beside the plan typed here; null is «not sent», never zero. */
            r.provider_limit_basis === 'stated' && typeof r.provider_limit === 'number'
              ? <Num key="pl" data-testid={`provider-limit-${r.campaign_id}`}>{money(r.provider_limit, r.provider_limit_currency ?? undefined)}</Num>
              : (
                <span key="pl" className="text-text-muted" data-testid={`provider-limit-${r.campaign_id}`} title={r.provider_limit_basis === 'mixed_currency'
                  ? (ar ? 'حدود بعملات متعددة لا تُجمع' : 'Limits in several currencies cannot be summed')
                  : (ar ? 'لم تُرسل أي حملة مرتبطة على المنصة حدًا' : 'No linked platform campaign states a limit')}>
                  {r.provider_limit_basis === 'mixed_currency' ? (ar ? 'عملات متعددة' : 'Mixed currencies') : (ar ? 'لم تُرسل' : 'Not sent')}
                </span>
              ),
            r.spent === null
              ? <span key="s" className="text-text-muted" title={basisNote}>—</span>
              : <span key="s" title={r.spend_withheld ? (ar ? 'بعملة المنصة — التحويل غير متاح' : "In the platform's own currency — conversion unavailable") : undefined}>
                  {money(r.spent, r.spent_currency ?? undefined)}
                </span>,
            r.remaining === null
              ? <span key="rm" className="text-text-muted" title={basisNote}>—</span>
              : money(r.remaining, r.budget_currency ?? undefined),
            r.consumed_pct === null
              ? <span key="c" className="text-text-muted" title={basisNote}>—</span>
              : (
                <ConsumptionBar key="c" consumed={r.consumed_pct} expected={r.expected_to_date} total={r.budget} />
              ),
            <PlanFigure key="e" value={r.expected_to_date} unit={r.budget_currency} note={basisNote} />,
            <PlanFigure key="d" value={r.daily_average} unit={r.budget_currency} note={basisNote} />,
            r.pace === null
              ? <span key="p" className="text-text-muted" title={basisNote}>—</span>
              : (
                <span key="p" className={`tnum font-semibold ${r.pace > 1.2 ? 'text-danger' : r.pace < 0.8 ? 'text-warning' : 'text-success'}`}>
                  {ratio(r.pace, '×')}
                </span>
              ),
            r.projected_spend === null
              ? <span key="pr" className="text-text-muted" title={basisNote}>—</span>
              : (
                /* BUDGET-PACING-COVERAGE-001 — a pace measured through an earlier day says so beside the figure. */
                <Num key="pr" data-testid={r.paced_through ? `paced-through-${r.campaign_id}` : undefined}>
                  {money(r.projected_spend, r.spent_currency ?? undefined)}
                  {r.paced_through && <span className="ms-1 text-[11px] text-text-muted">{ar ? `حتى ${r.paced_through}` : `through ${r.paced_through}`}</span>}
                </Num>
              ),
            <PlanFigure key="ou" value={r.over_under} unit={r.budget_currency} note={basisNote} signed />,
          ]
        })}
        values={rows.map((r) => [
          r.campaign_name,
          r.budget ?? null,
          r.provider_limit ?? null,
          r.spent ?? null,
          r.remaining,
          r.consumed_pct,
          r.expected_to_date ?? null,
          r.daily_average ?? null,
          r.pace,
          r.projected_spend ?? null,
          r.over_under ?? null,
        ])}
        /* Fastest-burning first: a campaign about to overrun is why somebody opens this table. */
        initialSort={{ column: 8, dir: 'desc' }}
      />
      </div>
    </Panel>
    </div>
  )
}

export function QualityTab({ projectId, range, filters }: TabProps) {
  const ar = useAr()
  const f = useFreshness(projectId, range, filters)
  const rows = f.data?.rows ?? []
  /*
   * DATA-QUALITY-OPERATOR-UX-001 · CROSS-PLATFORM-ATTRIBUTION-DEPTH-001 — the OTHER half of this tab.
   *
   * Freshness answers «did the data arrive». Attribution answers «was it counted the same way», and
   * that half was a table of claims: platform, orders claimed, orders confirmed, the difference. The
   * account manager reading it has a client asking why the numbers disagree, and the table implies
   * the answer without ever stating it.
   */
  const attribution = useAttribution(projectId, range, filters)
  const attributionNotes = useMemo(() => attributionFindings(attribution.data), [attribution.data])
  /*
   * DATA-QUALITY-OPERATOR-UX-001 — the findings, above the table that implies them.
   *
   * The table below is true and administrator-shaped: platform · latest date · last sync · days with
   * data · missing days · status. The person who opens this tab is an account manager whose client
   * has just asked why last week looks thin, and they need what is wrong, what it affects, how much
   * it matters, what they can check and who can end it — derived, every time, from six columns whose
   * relationship they have to already know.
   *
   * Nothing is hidden: the table stays underneath, and the findings are read from the same rows. A
   * second source for «is this platform healthy» is how two surfaces come to disagree about one
   * account.
   */
  const findings = useMemo(() => findingsFor(rows, new Date()), [rows])

  /*
   * How much of the window is actually measured — a LEVEL, with the numbers that produced it.
   *
   * The window's length comes from the range the reader chose rather than from the rows: a source
   * that reported nothing at all still has days missing, and counting only the days somebody
   * reported would rate a half-silent window as complete.
   */
  const windowDays = useMemo(() => {
    const from = Date.parse(range.from)
    const to = Date.parse(range.to)
    return Number.isFinite(from) && Number.isFinite(to) ? Math.round((to - from) / 86_400_000) + 1 : 0
  }, [range.from, range.to])

  const confidence = useMemo(
    () => windowConfidence(rows, windowDays, findings),
    [rows, windowDays, findings],
  )

  return (
    <div>
      {!f.isLoading && rows.length > 0 && <WindowConfidenceLine c={confidence} windowDays={windowDays} ar={ar} />}
      <QualityFindings findings={findings} ar={ar} loading={f.isLoading} />
      {/*
        `examined` is read from the PAYLOAD, not from «were there findings»: an absent payload and an
        agreeing one both produce an empty list, and they are different answers.
      */}
      <AttributionFindings
        findings={attributionNotes}
        ar={ar}
        loading={attribution.isLoading}
        examined={attribution.data !== undefined && attribution.data !== null}
      />
      {/*
        ANALYTICS-FILTER-TRUTH-001 — the chips are lit and this panel ignored them, on purpose.

        Freshness answers for the whole project deliberately: a sync state narrowed to the platform
        chips would describe the FILTER rather than the source, and «no data» about a platform the
        reader filtered out reads as an outage. The endpoint has always declined that axis and always
        said so in its meta; the hook threw the meta away, so the panel could not pass it on — and a
        reader looking at one platform's chip above a table covering four had no way to know.
      */}
      <ScopeNote scope={f.data?.scope} testid="freshness-scope" />
      <Panel title={ar ? 'حداثة كل منصة' : 'Freshness by platform'} loading={f.isLoading} error={f.isError} empty={!f.isLoading && rows.length === 0}>
      <MetricTable
        head={ar ? ['المنصة', 'آخر تاريخ', 'آخر مزامنة', 'أيام ببيانات', 'أيام ناقصة', 'الحالة'] : ['Platform', 'Latest date', 'Last sync', 'Days with data', 'Missing days', 'Status']}
        rows={rows.map((r) => [
          <PlatformCell key="p" provider={r.provider} />,
          r.latest_metric_date ?? '—',
          r.last_sync_at ? fmtDateTime(r.last_sync_at) : '—',
          <CoverageBar key="d" have={r.days_with_data} missing={r.missing_days} />,
          r.missing_days === null ? '—'
            : r.missing_days > 0 ? <span key="m" className="font-semibold text-warning">{r.missing_days}</span> : '0',
          /*
           * INTEG-RUNTIME §8 — the status cell reads the shared meaning instead of its own ternary.
           *
           * The chain it replaces had a green default, so EVERY status it did not know about — and
           * after the split that includes `no_data`, `partial_mapping` and `awaiting_assignment` —
           * was painted as a success. A raw English key on a positive green pill was the whole
           * report a customer got about an account that had never been assigned to a project.
           */
          <span key="s" className="inline-flex flex-wrap items-center gap-1.5">
            <SyncStatusPill status={r.last_sync_status} ar={ar} />
            {r.last_sync_status === 'partial' && r.missing_grain && (
              <span className="text-xs text-text-secondary" data-testid={`freshness-missing-grain-${r.provider}`}>
                {GRAIN_MISSING[r.missing_grain][ar ? 'ar' : 'en']}
              </span>
            )}
          </span>,
        ])}
        values={rows.map((r) => [
          providerLabel(canonicalPlatform(r.provider), ar ? 'ar' : 'en'),
          r.latest_metric_date ?? null,
          r.last_sync_at ?? null,
          r.days_with_data ?? null,
          r.missing_days,
          r.last_sync_status ?? null,
        ])}
        /* Most missing days first: the platform with the biggest hole is the reason to open this. */
        initialSort={{ column: 4, dir: 'desc' }}
      />
      {/*
        A definition, not a finding — disclosed rather than printed under every render of this panel.
        It matters the first time a reader wonders why the platform reaches do not add up, and costs
        them a line every time after.
      */}
      <Explainer className="mt-3" testid="reach-note" label={ar ? 'كيف يُقرأ الوصول' : 'How reach is counted'}>
        {ar
          ? 'لا يتم جمع Reach عبر المنصات كوصول فريد — يُعرض لكل منصة على حدة.'
          : 'Reach is not summed across platforms as unique reach — it is shown per platform.'}
      </Explainer>
      </Panel>
      <NormalizationPanel projectId={projectId} range={range} filters={filters} />
      {/*
       * REPORT-OBJECTIVE-005 — on this tab because it is literally «جودة البيانات والإسناد», and
       * because a reader who has just been told which currency and window produced a figure is the
       * reader who needs to be told which SYSTEM produced it.
       */}
      <AttributionSection projectId={projectId} range={range} filters={filters} />
    </div>
  )
}

/**
 * What is wrong, what it affects, what you can check — and who can end it.
 *
 * The owner is the answer an operator needs first, and it is the one the old table could not give at
 * all: «the platform», «you», «somebody with the credentials», «the system, on its own». A finding
 * that does not say which of those it is sends its reader to the wrong place, and a reader sent to
 * the wrong place twice stops opening the tab.
 */
/**
 * DATA-QUALITY-OPERATOR-UX-001 — «how much of this can I trust», answered with its own arithmetic.
 *
 * A bare «84%» is a figure nobody can check and nobody can act on, and it claims a precision this
 * data does not have — a missing day is not distinguishable from a day nobody was running. So the
 * level leads, the days that produced it follow, and the source most responsible is named, because a
 * reader with a name has somewhere to go and a reader with a percentage has an argument.
 */
/** The counted forms of «source», which this line says twice. */
const SOURCE_AR = { one: 'مصدر', two: 'مصدران', few: 'مصادر', many: 'مصدرًا' }

/** QUALITY-VISUAL-001 — days with data against the window, as a bar beside the number. */
function CoverageBar({ have, missing }: { have: number | null | undefined; missing: number | null }) {
  if (have === null || have === undefined) return <>—</>
  const total = have + (missing ?? 0)
  const pct = total > 0 ? Math.round((have / total) * 100) : 0
  return (
    <span className="inline-flex min-w-[7rem] items-center gap-2">
      <span className="h-1.5 w-16 overflow-hidden rounded-full bg-surface-secondary"><span className={`block h-full rounded-full ${pct >= 80 ? 'bg-success' : pct >= 40 ? 'bg-warning' : 'bg-danger'}`} style={{ width: `${Math.max(2, pct)}%` }} /></span>
      <Num>{have}</Num>
    </span>
  )
}

function WindowConfidenceLine({ c, windowDays, ar }: { c: WindowConfidence; windowDays: number; ar: boolean }) {
  const LEVEL: Record<WindowConfidence['level'], { ar: string; en: string; tone: string; stroke: string }> = {
    high: { ar: 'عالية', en: 'High', tone: 'text-success', stroke: 'var(--success)' },
    moderate: { ar: 'متوسطة', en: 'Moderate', tone: 'text-warning', stroke: 'var(--warning)' },
    low: { ar: 'منخفضة', en: 'Low', tone: 'text-danger', stroke: 'var(--danger)' },
  }

  const level = LEVEL[c.level]
  const pct = c.coverage === null ? null : Math.round(c.coverage * 100)
  const worst = c.worst === null ? null : (c.worst.name ?? providerLabel(c.worst.provider, ar ? 'ar' : 'en'))
  // QUALITY-VISUAL-001 — the sentence travels as the card's tooltip and its screen-reader text, never as a paragraph.
  const said = [
    `${ar ? 'الثقة في أرقام هذه الفترة: ' : 'Confidence in this window: '}${ar ? level.ar : level.en}`,
    c.coverage === null
      ? (ar ? 'لا مصدر تُقاس تغطيته بالأيام في هذه الفترة.' : 'No source in this window is measured in days.')
      : (ar
          ? `${c.daysWithData} من ${countedDays(c.daysExpected, 'ar')} عبر ${countedAr(c.sourcesCounted, SOURCE_AR)} (${countedDays(windowDays, 'ar')} لكل مصدر).`
          : `${c.daysWithData} of ${countedDays(c.daysExpected, 'en')} across ${countedEn(c.sourcesCounted, 'source', 'sources')} (${countedDays(windowDays, 'en')} each).`),
    worst !== null ? (ar ? `الأثر الأكبر: ${worst}.` : `Most of the gap: ${worst}.`) : '',
    c.sourcesNotCountable > 0
      ? (ar
          ? `${countedAr(c.sourcesNotCountable, SOURCE_AR)} لا تُقاس تغطيته بالأيام (المتاجر) وخارج هذه النسبة.`
          : `${countedEn(c.sourcesNotCountable, 'source', 'sources')} are not measured in days (stores) and are outside this figure.`)
      : '',
  ].filter(Boolean).join(' ')

  return (
    <div data-testid="quality-confidence" data-level={c.level} title={said}
      className="mb-3 flex flex-wrap items-center gap-4 rounded-2xl border border-border bg-surface p-4">
      <Ring pct={pct} stroke={level.stroke} size={64} />
      <div className="min-w-0">
        <div className="text-xs font-semibold text-text-muted">{ar ? 'الثقة في الأرقام' : 'Confidence'}</div>
        <div className={`text-2xl font-extrabold ${level.tone}`}>{ar ? level.ar : level.en}</div>
      </div>
      {c.coverage !== null && (
        <div className="min-w-0">
          <div className="text-xs font-semibold text-text-muted">{ar ? 'أيام بالبيانات' : 'Days with data'}</div>
          <div className="tnum text-lg font-bold text-text-primary"><Num>{c.daysWithData}</Num><span className="text-sm text-text-muted"> / <Num>{c.daysExpected}</Num></span></div>
        </div>
      )}
      {c.worst !== null && (
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-text-muted">{ar ? 'الأثر الأكبر' : 'Biggest gap'}</span>
          <ProviderMark provider={c.worst.provider} size={22} />
          <span className="text-sm font-bold text-text-primary">{worst}</span>
        </div>
      )}
      <span className="sr-only">{said}</span>
    </div>
  )
}

/** QUALITY-VISUAL-001 — a coverage ring: drawn, never sentenced. Absent coverage draws an empty track and «—». */
function Ring({ pct, stroke, size = 44 }: { pct: number | null; stroke: string; size?: number }) {
  const r = (size - 6) / 2
  const c = 2 * Math.PI * r
  const shown = pct === null ? 0 : Math.max(0, Math.min(100, pct))

  return (
    <span className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }} aria-hidden>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--border)" strokeWidth={5} />
        {pct !== null && (
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={stroke} strokeWidth={5} strokeLinecap="round"
            strokeDasharray={`${(shown / 100) * c} ${c}`} />
        )}
      </svg>
      <span className="tnum absolute text-xs font-extrabold text-text-primary">{pct === null ? '—' : `${pct}%`}</span>
    </span>
  )
}

/**
 * The attribution half's findings, in the same shape as the freshness half's.
 *
 * Same card, same owner vocabulary, same ordering — because they are the same KIND of statement
 * about the same window, and a reader who has learnt to read one should not have to learn the other.
 * What differs is the question they answer: «did the data arrive» against «was it counted the same
 * way», and the second is the one a client asks when two platforms disagree.
 */
function AttributionFindings({
  findings, ar, loading, examined,
}: {
  findings: AttributionFinding[]
  ar: boolean
  loading: boolean
  /**
   * Whether there was anything to examine — the third state this had collapsed into silence.
   *
   * DATA-QUALITY-OPERATOR-UX-001. `QualityFindings` says «everything is current» and `DiagnosticPanel`
   * says «cannot be examined — this is not no problems found». This said neither: it was `findings` or
   * `return null`, so a clean window and a failed request drew the same picture, on the half of the tab
   * a client asks about when two platforms disagree.
   *
   * «Examined and agreed» and «we could not read how they counted» lead an operator to opposite
   * actions, so the absence of findings is not enough on its own to state either.
   */
  examined: boolean
}) {
  if (loading) return null

  if (!examined) {
    return (
      <Tag testId="attribution-findings-unavailable" tone="muted"
        label={ar ? 'الإسناد: ما انقرأ' : 'Attribution: not read'}
        said={ar
          ? 'تعذّر فحص طريقة العدّ: لم تُقرأ بيانات الإسناد لهذه الفترة. هذا ليس «لا يوجد اختلاف».'
          : 'How the platforms counted could not be examined: no attribution data was read for this period. This is not «no disagreement».'} />
    )
  }

  if (findings.length === 0) {
    return (
      <Tag testId="attribution-findings-clear" tone="good"
        label={ar ? 'الإسناد سليم' : 'Attribution consistent'}
        said={ar
          ? 'فُحصت طريقة العدّ لكل منصة أرسلت إسنادًا، ولم يظهر اختلاف يستدعي الانتباه.'
          : 'How each reporting platform counted was examined, and no disagreement needs your attention.'} />
    )
  }

  const OWNER: Record<AttributionFinding['owner'], { ar: string; en: string }> = {
    system: { ar: 'النظام — تلقائيًا', en: 'The system, on its own' },
    operator: { ar: 'أنت — خطوة واحدة', en: 'You — one step' },
    provider: { ar: 'يحتاج فحصًا على المنصة', en: 'Needs a look on the platform' },
    nobody: { ar: 'طبيعي — للمتابعة فقط', en: 'Ordinary — for watching only' },
  }

  const TONE: Record<AttributionFinding['severity'], string> = {
    critical: 'border-danger/40 bg-danger/5',
    attention: 'border-warning/40 bg-warning/5',
    watch: 'border-border bg-surface-secondary',
  }

  /*
   * ANALYTICS-REPORT-LAYOUT-001 — the same finding about four platforms is one card naming four platforms, not four
   * identical cards. Grouped by what it says and who clears it; each platform keeps its own test id inside the card.
   */
  const groups = new Map<string, AttributionFinding[]>()
  for (const f of findings) {
    const k = `${f.severity}|${f.owner}|${f.what.en}|${f.affects.en}`
    groups.set(k, [...(groups.get(k) ?? []), f])
  }

  return (
    <ul data-testid="attribution-findings" className="mb-4 flex flex-wrap gap-2">
      {[...groups.values()].map((group) => {
        const finding = group[0]
        const said = [ar ? finding.what.ar : finding.what.en, ar ? OWNER[finding.owner].ar : OWNER[finding.owner].en].join(' — ')
        return (
          <li key={finding.key} className="min-w-0">
            <details className={`group rounded-xl border px-3 py-2 ${TONE[finding.severity]}`}>
              <summary className="flex cursor-pointer list-none items-center gap-1.5" title={said}>
                <SeverityDot severity={finding.severity} />
                {group.map((g) => (
                  <span key={g.key} data-testid={`attribution-finding-${g.key}`} className="inline-flex items-center gap-1 text-xs font-bold text-text-primary">
                    {g.provider === null ? (ar ? 'عبر المنصات' : 'Across platforms') : <><ProviderMark provider={g.provider} size={18} />{providerLabel(g.provider, ar ? 'ar' : 'en')}</>}
                  </span>
                ))}
                <span className="sr-only">{said}</span>
              </summary>
              <div className="mt-2 max-w-sm space-y-1 border-t border-border pt-2 text-xs">
                <p className="font-semibold text-text-primary">{ar ? finding.what.ar : finding.what.en}</p>
                <p className="text-text-secondary">{ar ? finding.affects.ar : finding.affects.en}</p>
                <p className="text-text-muted">{ar ? finding.check.ar : finding.check.en}</p>
              </div>
            </details>
          </li>
        )
      })}
    </ul>
  )
}

/** Who can actually clear a finding — hoisted so the row component below shares one definition. */
const OWNER: Record<QualityFinding['owner'], { ar: string; en: string }> = {
  system: { ar: 'النظام — تلقائيًا', en: 'The system, on its own' },
  operator: { ar: 'أنت — خطوة واحدة', en: 'You — one step' },
  credentials: { ar: 'يحتاج بيانات اعتماد', en: 'Needs credentials' },
  provider: { ar: 'يحتاج فحصًا على المنصة', en: 'Needs a look on the platform' },
}

const TONE: Record<QualityFinding['severity'], string> = {
  critical: 'border-danger/40 bg-danger/5',
  attention: 'border-warning/40 bg-warning/5',
  watch: 'border-border bg-surface-secondary',
}

function QualityFindings({ findings, ar, loading }: { findings: QualityFinding[]; ar: boolean; loading: boolean }) {
  if (loading) {
    return null
  }

  if (findings.length === 0) {
    return (
      <p data-testid="quality-findings-clear" className="mb-4 inline-flex items-center gap-1.5 rounded-full bg-success/10 px-3 py-1 text-xs font-bold text-success">
        <span aria-hidden>✓</span>{ar ? 'كل المصادر محدّثة' : 'All sources current'}
        <span className="sr-only">
        {/*
          «لا يوجد شيء» would read as a page that failed to load. Every source being current IS the
          answer, and saying which sources were checked is what makes it believable.
        */}
        {ar
          ? 'كل مصدر في هذه الفترة محدَّث ومكتمل — ما فيه تنبيهات هنا.'
          : 'Every source in this window is current and complete — nothing here needs your attention.'}
        </span>
      </p>
    )
  }

  return (
    <ul data-testid="quality-findings" className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      {findings.map((finding) => (
        <QualityFindingRow key={finding.key} finding={finding} ar={ar} />
      ))}
    </ul>
  )
}

/**
 * VISUAL-FIRST-001 — a data-quality finding leads with COVERAGE, not with three paragraphs.
 *
 * «DATA QUALITY → compact status/coverage visual with detailed diagnostics progressively disclosed.»
 *
 * The row stacked `what`, `affects` and `check` as three sentences under a text pill reading
 * «Coverage 43%». Measured across the analytics tabs, this was the most prose-dense surface in the
 * product: six separate runs of fourteen words or more on one screen, and the number a reader
 * actually scans for — how much of the window this source covered — was a caption among them.
 *
 * Coverage is now a BAR, because coverage is a proportion and a proportion is the one thing a bar
 * says faster than a sentence: four sources at 43%, 100%, 12% and 90% are comparable at a glance and
 * are not comparable as four paragraphs. The bar carries the finding's own severity tone, so «how
 * much» and «how bad» are read together.
 *
 * `what` stays visible — one sentence, which is what the requirement allows. `affects` and `check`
 * are the deeper diagnosis and move behind a disclosure: they are what a reader opens AFTER deciding
 * this source is worth their attention, and printing them first is what made the decision slow.
 */
function QualityFindingRow({ finding, ar }: { finding: QualityFinding; ar: boolean }) {
  const [open, setOpen] = useState(false)
  const pct = finding.coverage === null ? null : Math.round(finding.coverage * 100)
  const name = finding.name ?? providerLabel(finding.provider, ar ? 'ar' : 'en')
  const said = [ar ? finding.what.ar : finding.what.en, ar ? OWNER[finding.owner].ar : OWNER[finding.owner].en].join(' — ')

  // QUALITY-VISUAL-001 — a tile: the platform, its coverage ring and a severity dot. The sentence is the tooltip; the details open on tap.
  return (
    <li data-testid={`quality-finding-${finding.provider}`} className={`rounded-2xl border p-3 ${TONE[finding.severity]}`} title={said}>
      <button type="button" onClick={() => setOpen((v) => !v)} data-testid={`quality-finding-toggle-${finding.provider}`}
        aria-expanded={open} className="flex w-full items-center gap-3 text-start">
        {pct !== null
          ? <span data-testid={`quality-coverage-${finding.provider}`} className="contents"><Ring pct={pct} stroke={RING_STROKE[finding.severity]} /><span className="sr-only">{ar ? `التغطية ${pct}%` : `${pct}% covered`}</span></span>
          : <SeverityDot severity={finding.severity} />}
        <span className="flex min-w-0 flex-1 items-center gap-1.5">
          <ProviderMark provider={finding.provider} size={20} />
          <span className="truncate text-sm font-bold text-text-primary">{name}</span>
        </span>
        <span className="sr-only">{said}</span>
      </button>

      {open && (
        <div className="mt-2 space-y-1 border-t border-border pt-2 text-xs">
          <p className="font-semibold text-text-primary">{ar ? finding.what.ar : finding.what.en}</p>
          <p className="text-text-secondary">{ar ? finding.affects.ar : finding.affects.en}</p>
          <p className="text-text-muted">{ar ? finding.check.ar : finding.check.en}</p>
        </div>
      )}
    </li>
  )
}

const RING_STROKE: Record<QualityFinding['severity'], string> = {
  critical: 'var(--danger)',
  attention: 'var(--warning)',
  watch: 'var(--brand-500)',
}

function SeverityDot({ severity }: { severity: 'critical' | 'attention' | 'watch' }) {
  const cls = severity === 'critical' ? 'bg-danger' : severity === 'attention' ? 'bg-warning' : 'bg-text-muted'
  return <span aria-hidden className={`h-2.5 w-2.5 shrink-0 rounded-full ${cls}`} />
}

/** QUALITY-VISUAL-001 — a status as a tag; what it means rides in the tooltip and for screen readers. */
function Tag({ label, said, tone, testId }: { label: string; said: string; tone: 'good' | 'muted'; testId: string }) {
  return (
    <p data-testid={testId} title={said}
      className={`mb-4 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${tone === 'good' ? 'bg-success/10 text-success' : 'bg-surface-secondary text-text-muted'}`}>
      <span aria-hidden>{tone === 'good' ? '✓' : '?'}</span>{label}
      <span className="sr-only">{said}</span>
    </p>
  )
}


function AttributionSection({ projectId, range, filters }: TabProps) {
  const locale = useUi((u) => u.locale)
  const a = useAttribution(projectId, range, filters)

  return (
    <>
      <AttributionPanel
        projectId={projectId}
        data={a.data}
        loading={a.isLoading}
        error={a.isError}
        locale={locale}
        className="mt-4"
      />
      <ScopeNote scope={a.data?.filter_scope} testid="attribution-scope" />
    </>
  )
}

/**
 * NORM-001 — the basis of every figure on this page.
 *
 * The normalisation layer has always existed: each `daily_metrics` row records the currency it arrived
 * in, the one it was converted to and the rate used, the platform's timezone and the project's, the
 * attribution window that counted its conversions, and whether it came from an API or from demo data.
 * None of it was ever shown. Spend appeared converted with nothing saying a conversion had happened,
 * and the API announced «SAR» as a constant.
 *
 * The point of this panel is the difference between a figure and a figure's basis. Two campaigns whose
 * conversions were counted under different attribution windows are not comparable, and a dashboard
 * that puts them side by side without saying so is not wrong in its arithmetic — it is wrong in what
 * the reader will conclude. So each row states what is ACTUALLY in the range, and the awkward cases
 * (a second currency, a second attribution window, demo rows among real ones) are called out rather
 * than resolved quietly.
 */
/**
 * What a panel says when it could not honour one of the filters it was sent.
 *
 * Silence was the defect: three panels read only the provider off a request carrying an objective
 * and a campaign too, so they sat under chips naming one campaign and answered for the whole
 * project. Declining an axis can be right — see `filterScope` for the two cases where narrowing
 * would invent a figure rather than reveal one — but declining without saying so is not.
 */
function ScopeNote({ scope, testid }: { scope?: FilterScope; testid: string }) {
  const ar = useAr()
  const note = scopeNote(scope, ar)
  if (note === null) return null

  return (
    <p data-testid={testid} className="text-xs font-semibold text-text-muted">
      {note}
    </p>
  )
}

function NormalizationPanel({ projectId, range, filters }: TabProps) {
  const ar = useAr()
  const n = useNormalization(projectId, range, filters)
  const d = n.data

  const converted = (d?.currencies ?? []).filter((c) => c.converted)
  /*
   * FX-001 — figures LEFT OUT of every money total here, because no rate for their date could be
   * vouched for. This is the one number on the panel whose absence would itself be a false claim: a
   * total missing them looks identical to a complete one, so silence would read as «nothing to say».
   */
  const withheld = (d?.currencies ?? []).reduce((sum, c) => sum + (c.withheld ?? 0), 0)
  const withheldFrom = (d?.currencies ?? []).filter((c) => (c.withheld ?? 0) > 0).map((c) => c.from)
  const shifted = (d?.timezones ?? []).filter((t) => t.shifted)
  const windows = d?.attribution_windows ?? []
  const demoRows = (d?.sources ?? []).filter((s) => s.is_demo).reduce((sum, s) => sum + s.rows, 0)
  const objectives = d?.objectives

  return (
    <Panel
      title={ar ? 'أساس الأرقام' : 'How these numbers were produced'}
      loading={n.isLoading}
      error={n.isError}
      className="mt-4"
    >
      <div data-testid="normalization" className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
        <div className="sm:col-span-2 lg:col-span-3"><ScopeNote scope={d?.filter_scope} testid="normalization-scope" /></div>
        {/* Currency. Silence here is a claim: a converted figure that says nothing reads as native. */}
        <Basis label={ar ? 'العملة' : 'Currency'} glance={converted.length > 0 ? converted.map((c) => `${c.from}→${c.to}`).join(' · ') : (d?.project_currency ?? '—')} warn={withheld > 0 || (d?.project_currencies?.length ?? 0) > 1}>
          {converted.length > 0
            ? converted.map((c) => (
                <span key={`${c.from}-${c.to}`} className="block">
                  {ar
                    ? `حُوّل ${num(c.rows)} صفًا من ${c.from} إلى ${c.to}${c.rate_min !== null ? ` بسعر ${c.rate_min === c.rate_max ? c.rate_min : `${c.rate_min}–${c.rate_max}`}` : ''}`
                    : `${num(c.rows)} rows converted from ${c.from} to ${c.to}${c.rate_min !== null ? ` at ${c.rate_min === c.rate_max ? c.rate_min : `${c.rate_min}–${c.rate_max}`}` : ''}`}
                </span>
              ))
            : d?.project_currency
              ? (ar ? `كل المبالغ بعملة ${d.project_currency} أصلًا — لم يُجرَ أي تحويل.` : `Every amount was already in ${d.project_currency}. Nothing was converted.`)
              : (ar ? 'لا توجد مبالغ مالية في هذه الفترة.' : 'There are no money figures in this period.')}
          {withheld > 0 && (
            <span data-testid="normalization-withheld" className="mt-1 block font-semibold text-warning">
              {ar
                ? `${num(withheld)} صفًا (${withheldFrom.join(' · ')}) لا يوجد له سعر صرف موثّق لتاريخه، ولم يُدرج في أي مبلغ أعلاه. المبالغ المعروضة ناقصة بهذا القدر.`
                : `${num(withheld)} rows (${withheldFrom.join(' · ')}) have no trustworthy rate for their date and are in none of the amounts above. The figures shown are short by that much.`}
            </span>
          )}
          {/*
            `d?.project_currencies?.length`, not `d?.project_currencies.length`.
            The optional chain stopped at `d`, so a payload that HAS data and lacks this one array
            threw `Cannot read properties of undefined` from inside the render — and took the whole
            Data quality tab down with it, findings, table and all. The `?? 0` beside it reads as a
            guard and guards nothing: it only ever catches `d` being absent.
          */}
          {(d?.project_currencies?.length ?? 0) > 1 && (
            <span className="mt-1 block font-semibold text-warning">
              {ar
                ? `هذه الفترة تحتوي أكثر من عملة عرض (${d?.project_currencies?.join(' · ')}) — لا تُجمع المبالغ كرقم واحد.`
                : `This period holds more than one display currency (${d?.project_currencies?.join(' · ')}) — the amounts are not one total.`}
            </span>
          )}
        </Basis>

        {/* Timezone — what "a day" means. A row dated by the platform's midnight is not the project's. */}
        <Basis label={ar ? 'حدود اليوم' : 'Where a day starts'} glance={shifted.length > 0 ? shifted.map((t) => `${t.from}→${t.to}`).join(' · ') : (ar ? 'توقيت واحد' : 'One clock')} warn={false} good={shifted.length === 0}>
          {shifted.length > 0
            ? shifted.map((t) => (
                <span key={`${t.from}-${t.to}`} className="block">
                  {ar
                    ? `تُجمع الأيام بتوقيت ${t.to}، والمنصة تُبلّغ بتوقيت ${t.from}.`
                    : `Days are counted in ${t.to}; the platform reports in ${t.from}.`}
                </span>
              ))
            : (ar ? 'المنصة والمشروع على التوقيت نفسه.' : 'The platform and the project keep the same clock.')}
        </Basis>

        {/* Attribution — more than one window in a range is a comparability defect, not a detail. */}
        <Basis label={ar ? 'نافذة الإسناد' : 'Attribution window'} glance={windows.length === 0 ? '—' : windows.length === 1 ? windows[0].window : `${num(windows.length)} ${ar ? 'نوافذ' : 'windows'}`} warn={windows.length > 1} good={windows.length === 1}>
          {windows.length === 0
            ? (ar ? 'لا توجد بيانات في هذه الفترة.' : 'There is no data in this period.')
            : windows.map((w) => (
                <span key={w.window} className="block">
                  <code className="rounded bg-surface-secondary px-1.5 py-0.5 text-xs">{w.window}</code>
                  <span className="ms-2 text-text-muted">{ar ? `${num(w.rows)} صف` : `${num(w.rows)} rows`}</span>
                </span>
              ))}
          {windows.length > 1 && (
            <span className="mt-1 block font-semibold text-warning">
              {ar
                ? 'أكثر من نافذة إسناد في الفترة نفسها — التحويلات هنا لا تُقارن مباشرة.'
                : 'More than one attribution window in the same period — these conversions are not directly comparable.'}
            </span>
          )}
        </Basis>

        {/* Objective comparability: name the metrics that survive, rather than allow or refuse silently. */}
        {objectives && objectives.present.length > 0 && (
          <Basis label={ar ? 'المقارنة بين الأهداف' : 'Comparing across objectives'} glance={`${num(objectives.present.length)} ${ar ? (objectives.present.length === 1 ? 'هدف' : 'أهداف') : (objectives.present.length === 1 ? 'objective' : 'objectives')}`} warn={objectives.mixed} good={!objectives.mixed}>
            {objectives.mixed ? (
              <>
                <span className="block">
                  {ar
                    ? `الفترة تضم ${num(objectives.present.length)} أهداف مختلفة. ما يقارن بينها: ${objectives.comparable_metrics.join('، ')}.`
                    : `This period spans ${num(objectives.present.length)} different objectives. Comparable across all of them: ${objectives.comparable_metrics.join(', ')}.`}
                </span>
                <span className="mt-1 block text-text-muted">
                  {ar
                    ? 'أما التحويلات وتكلفتها فتعني حدثًا مختلفًا في كل هدف، فلا تُجمع ولا تُقارن.'
                    : 'Conversions and their costs count a different event under each objective, so they are neither summed nor compared.'}
                </span>
              </>
            ) : (
              <span>
                {ar
                  ? `كل الحملات في هذه الفترة لهدف واحد (${objectives.present[0]?.objective}) — كل المؤشرات قابلة للمقارنة.`
                  : `Every campaign in this period shares one objective (${objectives.present[0]?.objective}), so every metric compares.`}
              </span>
            )}
          </Basis>
        )}

        {/* Demo rows are labelled here too, not only by a badge in the corner of the page. */}
        <Basis label={ar ? 'المصدر' : 'Source'} glance={demoRows > 0 ? (ar ? 'بيانات تجريبية' : 'demo data') : (d?.sources ?? []).length === 0 ? (ar ? 'لا توجد بيانات' : 'no data in this period') : sourceLabel([...(d?.sources ?? [])].sort((x, y) => y.rows - x.rows)[0].source_type, ar)} warn={demoRows > 0} good={demoRows === 0 && (d?.sources ?? []).length > 0}>
          {(d?.sources ?? []).length === 0
            ? (ar ? 'لا توجد بيانات في هذه الفترة.' : 'There is no data in this period.')
            : (d?.sources ?? []).map((s) => (
                <span key={`${s.source_type}-${String(s.is_demo)}`} className="block">
                  {ar
                    ? `${num(s.rows)} صف — ${s.is_demo ? 'بيانات تجريبية' : sourceLabel(s.source_type, true)}`
                    : `${num(s.rows)} rows — ${s.is_demo ? 'demo data' : sourceLabel(s.source_type, false)}`}
                </span>
              ))}
          {demoRows > 0 && (
            <span className="mt-1 block font-semibold text-warning">
              {ar
                ? `${num(demoRows)} صفًا من هذه الأرقام بيانات تجريبية، لا نتائج حقيقية.`
                : `${num(demoRows)} of these rows are demo data, not real results.`}
            </span>
          )}
        </Basis>

        {/* Stored but read by nothing. An empty answer is stated, never left as an empty space. */}
        <Basis label={ar ? 'مقاييس غير محسوبة' : 'Metrics nothing reads'} glance={num(d?.unread_metric_keys?.length ?? 0)} warn={(d?.unread_metric_keys?.length ?? 0) > 0} good={(d?.unread_metric_keys?.length ?? 0) === 0}>
          {(d?.unread_metric_keys?.length ?? 0) === 0
            ? (ar ? 'كل مقياس في بياناتك يدخل في مؤشر واحد على الأقل.' : 'Every metric key in your data feeds at least one KPI.')
            : (ar
                ? `مخزّنة ولا يقرؤها أي مؤشر: ${d?.unread_metric_keys?.join('، ')}.`
                : `Stored but read by no KPI: ${d?.unread_metric_keys?.join(', ')}.`)}
        </Basis>

        {/* The catalogue: what a metric means and whether it may be summed at all. */}
        {d?.catalogue?.available && (
          <details className="rounded-xl border border-border bg-surface-secondary px-4 py-3 sm:col-span-2 lg:col-span-3">
            <summary className="cursor-pointer text-sm font-semibold text-text-primary">
              {ar ? `تعريفات المقاييس (${num(d.catalogue.metrics.length)})` : `Metric definitions (${num(d.catalogue.metrics.length)})`}
            </summary>
            <p className="mt-2 text-xs text-text-muted">
              {ar
                ? 'المقاييس القابلة للجمع تُجمع عبر الأيام والحملات؛ أما النسب فتُحسب من مجاميعها في كل مرة ولا تُجمع أبدًا — مجموع تكلفة النقرة عبر ثلاثين يومًا ليس تكلفة النقرة للشهر.'
                : 'Additive metrics are summed across days and campaigns; ratios are recomputed from their base sums every time and never summed — adding up thirty daily CPCs does not give you the month’s CPC.'}
            </p>
            <div className="mt-3 grid gap-1.5 sm:grid-cols-2">
              {d.catalogue.metrics.map((m) => (
                <div key={m.key} className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="font-semibold text-text-primary">{m.name}</span>
                  <span className={m.is_additive ? 'text-text-muted' : 'font-semibold text-brand-600'}>
                    {m.is_additive ? (ar ? 'قابل للجمع' : 'additive') : (ar ? 'يُعاد حسابه' : 'recomputed')}
                  </span>
                </div>
              ))}
            </div>
          </details>
        )}
      </div>
    </Panel>
  )
}

/** `api | manual | estimated | modeled` — column values, given words. */
function sourceLabel(source: string, ar: boolean): string {
  const table: Record<string, { ar: string; en: string }> = {
    api: { ar: 'مسحوبة من المنصة', en: 'pulled from the platform' },
    manual: { ar: 'مُدخلة يدويًا', en: 'entered by hand' },
    estimated: { ar: 'مقدَّرة', en: 'estimated' },
    modeled: { ar: 'محسوبة بنموذج', en: 'modelled' },
  }

  return table[source] ? (ar ? table[source].ar : table[source].en) : source
}

/**
 * QUALITY-VISUAL-001 — one tile per basis: its name, the answer at a glance, a status dot. The sentences behind it open
 * on tap (and stay in the page for search and screen readers) instead of filling the panel.
 */
function Basis({ label, glance, warn, good, children }: { label: string; glance: string; warn: boolean; good?: boolean; children: React.ReactNode }) {
  return (
    <details className={`group rounded-xl border p-3 ${warn ? 'border-warning/40 bg-warning/5' : 'border-border bg-surface'}`}>
      <summary className="flex cursor-pointer list-none items-start justify-between gap-2">
        <span className="min-w-0">
          <span className="block text-xs font-bold text-text-muted">{label}</span>
          <span className="tnum mt-0.5 block truncate text-lg font-extrabold text-text-primary" dir="auto">{glance}</span>
        </span>
        <span aria-hidden className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${warn ? 'bg-warning' : good ? 'bg-success' : 'bg-text-muted/40'}`} />
      </summary>
      <div className="mt-2 border-t border-border pt-2 text-xs text-text-secondary">{children}</div>
    </details>
  )
}

function PlatformCell({ provider }: { provider: string }) {
  const ar = useAr()

  return (
    <span className="inline-flex items-center gap-1.5 font-semibold text-text-primary">
      <ProviderMark provider={provider} size={18} />
      {providerLabel(canonicalPlatform(provider), ar ? 'ar' : 'en')}
    </span>
  )
}


/**
 * ANALYTICS-DRILLDOWN-001 — the ad-squad and ad rungs, on screen.
 *
 * These two tabs did not exist, and could not have: `daily_metrics` is campaign-grain and
 * `creative_daily_metrics` is creative-grain, so the 187 ad squads and 5,706 ads on the live account
 * had no table to read from. `entity_daily_metrics` and its aggregator now answer for them.
 *
 * Money goes through the canonical reader, so a withheld ad-squad spend prints «412.50 USD» with the
 * conversion note rather than «0 SAR» — the same sentence a dashboard KPI would give for the same
 * money. Every ratio renders through `metricOrDash`, which prints «—» for a null rather than a zero,
 * because a CPM that could not be computed is not a CPM of nothing.
 */
/**
 * A count, or «—». Never 0 for a figure nobody reported — that is a measurement nobody made.
 *
 * These live at module scope now. They were declared inside `EntityTab`, so `AccountsTab` reached
 * them only by hoisting across a sibling's body — which held until the sibling was rewritten and
 * took them with it. Two tabs sharing a formatter should not depend on which one happens to declare
 * it.
 *
 * NUMERAL-PREFERENCE-002 note: these still format through `toLocaleString('en-US')` rather than the
 * canonical numeral layer, and are in scope for that sweep.
 */
function metricOrDash(value: number | null | undefined, digits = 0): string {
  return typeof value === 'number'
    ? value.toLocaleString('en-US', { maximumFractionDigits: digits })
    : '—'
}

/**
 * NUMBER-PRESENTATION-001 — a count in a table is abbreviated, and its exact value is reachable.
 *
 * «لم يتم تقريب الارقام 1k, 3M, 54.5K وهكذا في الجداول في المجموعات الاعلانية والاعلانات.»
 *
 * These columns printed `toLocaleString` straight — «1,284,663» in a cell sized for four glyphs, on
 * the two widest tables in the product, while every other analytical surface abbreviated the same
 * metric. Nobody chose that: the entity tables build their own cells and so never passed through the
 * value law the rest of the product reads counts by.
 *
 * They pass through it now. `readMetricValue('number', …)` is the SAME function `DataMetricTable`
 * calls, so «1.28M» here and «1.28M» on a KPI card agree by construction rather than by both
 * happening to call `compact`. The exact figure travels with the cell as its `title`, which is the
 * contract that lets a table abbreviate at all — an abbreviated number with no way back to the
 * original is a number the reader cannot audit.
 *
 * `digits` is still honoured for frequency, which is «2.4 times», not a count to abbreviate: the law
 * abbreviates only when there is a magnitude worth abbreviating, and 2.4 is not one.
 */
/**
 * One metric cell of an entity table, by key — OBJECTIVE-ANALYTICS-DEPTH-001.
 *
 * The cells were written out one per column, which is why they could not follow the objective: the code
 * knew «the fourth cell is CPM», not «this cell is whatever the fourth column asked for». Each kind
 * keeps exactly the reading it had before:
 *
 *   money      through `rowMoney`, the money contract — a withheld figure states its own currency and
 *              an unreported one is never a zero;
 *   cost-per   through `rowCostPer` WITH its denominator, so a cost per order on an ad set with no
 *              orders reads «—» rather than a number divided by nothing;
 *   rate       a percentage, or «—» for a null;
 *   frequency  read exactly to two places, because «2.4 times» is not a magnitude to abbreviate;
 *   count      abbreviated, with the exact value reachable — NUMBER-PRESENTATION-001.
 */
function entityMetricCell(row: EntityRow, key: string, currency: string | null): string {
  if (ENTITY_MONEY_KEYS.includes(key)) {
    return rowMoney(row as never, key as 'spend' | 'revenue', currency)
  }

  const per = COST_PER_DENOMINATOR[key]
  if (per) {
    const raw = Number(row[per.field] ?? 0)

    return rowCostPer(row as never, key, per.per ? raw / per.per : raw, currency)
  }

  if (ENTITY_RATE_KEYS.includes(key)) {
    return rateOrDash(row[key] as number | null | undefined)
  }

  if (key === 'frequency') {
    return metricOrDash(row[key] as number | null | undefined, 2)
  }

  return countCell(row[key] as number | null | undefined).text
}

/** The exact figure behind an abbreviated cell, or null where the cell was never abbreviated. */
function entityMetricExact(row: EntityRow, key: string): string | null {
  if (ENTITY_MONEY_KEYS.includes(key) || COST_PER_DENOMINATOR[key] || ENTITY_RATE_KEYS.includes(key) || key === 'frequency') {
    return null
  }

  return countCell(row[key] as number | null | undefined).exact
}

/**
 * The value a metric column SORTS by — derived from the same key the column renders.
 *
 * ADV-CAMPAIGN-TABLES-001: the sort values were a fixed eleven-figure list (spend, impressions, reach,
 * frequency, clicks, CTR, CPC, CPM, results, CPA) while the columns come from `plan.keys`, which follow
 * the rows' objective. On any family whose plan differed — a sales list adds return and drops reach — a
 * click on «ROAS» re-ordered by a figure that was not on screen. Money and derived costs sort by their
 * raw number; a withheld or undividable figure is null, so it stays last in both directions.
 */
function entityMetricSortValue(row: EntityRow, key: string): number | null {
  const read = (k: string): number | null => {
    const v = row[k as keyof EntityRow]
    return typeof v === 'number' && Number.isFinite(v) ? v : null
  }
  const per = COST_PER_DENOMINATOR[key]
  if (per) {
    const spend = read('spend')
    const denom = (read(per.field) ?? 0) / (per.per ?? 1)
    return spend !== null && denom > 0 ? spend / denom : null
  }

  return read(key)
}

export type EntityWorkspaceControls = {
  /** Matched against the name and the provider id, case-insensitively. */
  search: string
  status: 'all' | CampaignRelevance
  /** Metric keys the reader switched off in the column chooser. */
  hidden: readonly string[]
  /** Opens the provider controls for a row; offered only on rows linked to a unified campaign. */
  onManage?: (row: EntityRow) => void
}

function countCell(value: number | null | undefined): { text: string; exact: string | null } {
  const read = readMetricValue('number', value ?? null)

  return { text: read.text, exact: read.exact }
}

/**
 * A count for a table cell — compacted, with its exact figure one hover away.
 *
 * NUMBER-PRESENTATION-001. `metricOrDash` formats through `toLocaleString`, and its own note has
 * said for a while that it «still formats through the exact layer rather than the canonical one, and
 * is in scope for that sweep». This is that sweep: the accounts table printed «1,257,827» in a
 * column three glyphs wide while the KPI card above it read «1.26M» for the same figure.
 *
 * It stays a NODE rather than a string because the exact value has to travel with the cell, and a
 * string has nowhere to carry it. `metricOrDash` keeps its callers for figures that are not counts —
 * a frequency of 2.4 is not a magnitude worth abbreviating.
 */
function countNode(value: number | null | undefined): React.ReactNode {
  const read = countCell(value)

  return typeof value === 'number'
    ? <span title={read.exact ?? undefined}>{read.text}</span>
    : '—'
}

/** A rate, or «—». Same rule: an unavailable ratio is not a ratio of zero. */
function rateOrDash(value: number | null | undefined): string {
  return typeof value === 'number' ? `${(value * 100).toFixed(2)}%` : '—'
}


/** Rung order, for deciding which crumbs sit above the list on screen. */
const ORDER_INDEX: Record<DrillLevel, number> = { campaign: 0, ad_set: 1, ad: 2, creative: 3 }

/** Which tab shows each rung. The drill path and the tab are one statement about where the reader is. */
const TAB_FOR: Record<DrillLevel, string> = {
  campaign: 'campaigns',
  ad_set: 'ad_sets',
  ad: 'ads',
  /* The last rung: an ad drills into the CONTENT that ran under it, on the content surface. */
  creative: 'creative',
}

/**
 * Where the reader is, and the way back out.
 *
 * Rendered only when a path exists — an always-present «All» crumb over an unnarrowed list would
 * imply a filter nobody applied. Each crumb steps OUT to that level, keeping everything above it, so
 * leaving an ad returns to its ad set rather than to the top.
 */
function DrillCrumbs({ path, level, ar, onUpTo }: { path: DrillStep[]; level: DrillLevel; ar: boolean; onUpTo: (level: DrillLevel) => void }) {
  /*
   * Only the steps ABOVE the list being shown.
   *
   * A reader who drills into ads and then clicks the «Ad sets» tab directly has a path still holding
   * an ad set, while the ad-set list is unnarrowed. Rendering that crumb would caption a
   * project-wide list with one ad set's name — the lie this whole module exists to prevent. The path
   * is kept so stepping back down restores it; it is simply not claimed here.
   */
  const shown = path.filter((s) => ORDER_INDEX[s.level] < ORDER_INDEX[level])

  if (shown.length === 0) return null

  const LEVEL_LABEL: Record<DrillLevel, { ar: string; en: string }> = {
    campaign: { ar: 'حملة', en: 'Campaign' },
    ad_set: { ar: 'مجموعة', en: 'Ad group' },
    ad: { ar: 'إعلان', en: 'Ad' },
    creative: { ar: 'إعلان', en: 'Ad' },
  }

  return (
    <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="drill-crumbs">
      <button
        type="button"
        className="text-text-muted hover:underline"
        data-testid="drill-clear"
        onClick={() => onUpTo('campaign')}
      >
        {ar ? 'كل المشروع' : 'Whole project'}
      </button>
      {shown.map((step) => (
        <span key={`${step.level}:${step.id}`} className="flex items-center gap-2">
          <span className="text-text-muted">/</span>
          <button
            type="button"
            className="rounded-full border border-border px-2 py-0.5 text-text-primary hover:underline"
            data-testid={`drill-crumb-${step.level}`}
            onClick={() => onUpTo(step.level)}
          >
            <span className="text-text-muted">{(ar ? LEVEL_LABEL[step.level].ar : LEVEL_LABEL[step.level].en) + ': '}</span>
            {/* An entity with no name shows its id — a dash would read as «nothing here». */}
            {stepLabel(step)}
          </button>
        </span>
      ))}
    </div>
  )
}

/**
 * ANALYTICS-CREATIVE-VISIBLE-001 — the creative rung, inside Analytics.
 *
 * The last level of the drill-down: platform → campaign → ad set → ad → CREATIVE. It reads the same
 * `CreativeAnalysisController` the Content library reads, deliberately — §15.17 calls an independent
 * source an architectural defect rather than a discrepancy, and a second query here would let
 * Analytics and Content disagree about the same creative.
 *
 * Figures come from `creative_daily_metrics` only. Nothing is projected down from the campaign or
 * the ad: a creative that the platform does not break out shows «—», because inventing its share of
 * a campaign total would be a number nobody measured.
 */
function CreativeTab({ projectId, range, filters }: TabProps) {
  /* AD-PREVIEW-DEFAULT-001 — the popup's link resolves in the portal the reader is standing in. */
  const portalTo = usePortalPath()
  const ar = useAr()
  /*
   * HIERARCHY-ENTITY-ANALYTICS-DRILLDOWN — the last rung of campaign → ad set → ad → creative.
   *
   * The library speaks `ad_ids` / `ad_set_ids` rather than the metrics API's single `parent`, so the
   * path is translated rather than passed through, and it takes the DEEPEST pinned rung. It is part
   * of the query key for the same reason `parent` is elsewhere: it changes the request, so a cached
   * unnarrowed response must never answer a drilled-down question.
   */
  const [rawPath] = useUrlState('drill', '')
  const seenNames = useSyncExternalStore(subscribeNames, namesVersion, namesVersion)
  const path = useMemo(() => withNames(decodePath(rawPath)), [rawPath, seenNames])
  const scope = creativeScope(path)
  const write = useUrlWriter()
  const narrowed = scope.ad_ids !== undefined || scope.ad_set_ids !== undefined

  /*
   * ANALYTICS-CREATIVE-SCOPE-001 — this tab ignored the filter bar entirely.
   *
   * It took only `projectId` and `range`, so selecting TikTok left it listing Meta creatives with
   * Meta's figures under a bar that said TikTok. The filter was not weak here, it was decorative —
   * and a table that contradicts the control above it is worse than an empty one, because the
   * reader has no way to know which of the two is lying.
   *
   * The library speaks a different dialect for the same axes — `providers` and `campaign_ids`
   * against the metrics API's `provider` and `campaign` — so they are translated here rather than
   * passed through. `objective` is deliberately not forwarded: the library filters objectives by
   * the CAMPAIGN's objective through its own axis, and mapping the metric filter onto it would
   * narrow twice for one choice.
   */
  /* The content item whose preview is open — one at a time, closed by the dialog itself. */
  const [openCreative, setOpenCreative] = useState<CreativeCard | null>(null)
  const [contentView, setContentView] = useState<'gallery' | 'table'>('gallery')

  const q = useQuery({
    queryKey: [
      'analytics', 'creatives', projectId, range.from, range.to, filters.provider, filters.campaign,
      scope.ad_ids?.join(',') ?? '', scope.ad_set_ids?.join(',') ?? '',
    ],
    queryFn: () => listCreatives(
      {
        from: range.from,
        to: range.to,
        per_page: 24,
        providers: filters.provider?.length ? filters.provider : undefined,
        campaign_ids: filters.campaign?.length ? filters.campaign : undefined,
        // The drill path, in the library's own dialect — the deepest pinned rung only.
        ...scope,
      },
      projectId,
    ),
    enabled: Boolean(projectId),
  })

  const rows = q.data?.creatives ?? []
  const currency = q.data?.currency ?? null

  /*
    CONTENT-FORMAT-ROAS-REMOVED-001 — the content-intelligence query went with the reading it fed.

    Its only consumer was the format verdict. Leaving the fetch in place would keep paying for a
    request whose answer nothing is allowed to publish.
  */

  return (
    <div className="space-y-4">
      <DrillCrumbs path={path} level="creative" ar={ar} onUpTo={(lvl) => write({
        drill: { value: encodePath(drillUpTo(path, lvl)), fallback: '' },
        tab: { value: TAB_FOR[lvl], fallback: 'performance' },
      })} />
      {/*
        ADS-TERMINOLOGY-001 / CONTENT-TERMINOLOGY-001 — this surface is CONTENT, and said «ad».
        *
        * The tab was renamed to «أداء المحتويات» / «Content performance» when the ad/content
        * duplication was corrected, and everything INSIDE it kept the old vocabulary: the panel was
        * titled «أداء الإعلانات», the first column «الإعلان», the description said «from ad-level
        * data», and the narrowed empty state said no AD was reported.
        *
        * A tab named for one entity whose contents are named for another is the same defect the
        * rename was for, one level down — and here it is worse, because these figures come from
        * `creative_daily_metrics` at the CONTENT grain. One creative can be carried by several ads,
        * so calling its row «الإعلان» tells the reader they are looking at one ad's numbers when
        * they are looking at a content item's.
        *
        * Only the words that name the CONTENT entity change. The drill crumbs above still say «ad
        * set» and «ad» because those rungs really are ads.
      */}
      <Panel
        title={ar ? 'أداء المحتويات' : 'Content performance'}
        description={ar
          ? 'من بيانات المحتوى نفسه — لا تُنسب أرقام الحملة أو الإعلان إلى محتوى'
          : 'From content-level data — campaign and ad figures are never attributed to a content item'}
        loading={q.isLoading}
        error={q.isError}
        /* Narrowed and empty is «no content under this ad», never «no content at all». */
        empty={!q.isLoading && rows.length === 0 && !narrowed}
      >
        {!q.isLoading && !q.isError && rows.length === 0 && narrowed && (
          <p className="rounded-xl border border-border p-3 text-sm text-text-muted" data-testid="creative-empty-under-parent">
            {ar
              ? 'لا يوجد محتوى مسجَّل تحت الإعلان أو المجموعة المختارة في هذه الفترة. هذا ليس «لا يوجد محتوى» للمشروع.'
              : 'No content was reported under the selected ad or ad set in this period. That is not «no content» for the project.'}
          </p>
        )}
        {!q.isLoading && !q.isError && <ContentWhyVisual rows={rows} ar={ar} onOpen={setOpenCreative} />}
        {/*
          ANALYTICS-TABLES-001 — the canonical table, last of the four hand-rolled ones.
          Numeric columns were `text-start`, so under RTL the figures and their headings sat against
          opposite edges; and the list could not be re-ordered, on the tab where «which creative did
          best» is the entire question being asked.
        */}
        {!q.isLoading && !q.isError && rows.length > 0 && (
          <ContentGallery
            ar={ar}
            view={contentView}
            onView={setContentView}
            onOpen={setOpenCreative}
            items={rows.map((cr): GalleryItem => ({
              card: cr,
              spend: { value: typeof cr.metrics?.spend === 'number' ? cr.metrics.spend : null, text: rowMoney(cr.metrics ?? undefined, 'spend', currency) },
              impressions: { value: cr.metrics?.impressions ?? null, text: countCell(cr.metrics?.impressions ?? null).text },
              clicks: { value: cr.metrics?.clicks ?? null, text: countCell(cr.metrics?.clicks ?? null).text },
              ctr: { value: cr.metrics?.ctr ?? null, text: rateOrDash(cr.metrics?.ctr ?? null) },
            }))}
          />
        )}
        <div data-testid="creative-analysis-table" hidden={contentView !== 'table'}>
          <MetricTable
            head={[
              /* The row IS a content item — one creative, which several ads may carry. */
              ar ? 'المحتوى' : 'Content',
              ar ? 'الحملة' : 'Campaign',
              ar ? 'الهدف' : 'Objective',
              ar ? 'الإنفاق' : 'Spend',
              ar ? 'الظهور' : 'Impressions',
              ar ? 'النقرات' : 'Clicks',
              'CTR',
              ar ? 'آخر نشاط' : 'Last active',
            ]}
            rows={rows.map((cr) => [
              /*
                ANALYTICS-CONTENT-PREVIEW-001 — the content item, SHOWN.
                *
                * The column printed a name. On the one tab whose entire question is «which creative
                * did best», a reader could not see the creative — and this row already arrives from
                * the LIBRARY's own payload (`listCreatives`), so the poster was in hand and simply
                * never drawn.
                *
                * `AdPoster` reads the row's OWN `preview` — the envelope the server already computed
                * through `CreativePresenter` — and the dialog below is the one the Content library
                * opens. A second preview reader here would be a second answer to «what does this ad
                * look like», which is the defect AD-PREVIEW-001 spent three units removing.
              */
              <button
                key={cr.id}
                type="button"
                data-testid={`analytics-creative-${cr.id}`}
                onClick={() => setOpenCreative(cr)}
                className="flex items-center gap-2 text-start hover:text-brand-600"
              >
                {/* CONTENT-THUMB-FILL-001 — 36 pixels is a thumbnail, and a thumbnail fills. */}
                <AdPoster
                  preview={cr.preview}
                  name={cr.name ?? ''}
                  className="h-9 w-9 shrink-0 rounded-md"
                  fit="cover"
                  testid={`analytics-creative-poster-${cr.id}`}
                />
                <span className="block max-w-44 truncate font-medium text-text-primary">{cr.name}</span>
              </button>,
              <span key={`${cr.id}-c`} className="block max-w-40 truncate text-text-secondary">{cr.campaign_name ?? '—'}</span>,
              cr.objective ?? '—',
              rowMoney(cr.metrics ?? undefined, 'spend', currency),
              countCell(cr.metrics?.impressions ?? null).text,
              countCell(cr.metrics?.clicks ?? null).text,
              rateOrDash(cr.metrics?.ctr ?? null),
              cr.freshness?.last_active_at ? fmtDate(cr.freshness.last_active_at) : '—',
            ])}
            values={rows.map((cr) => [
              cr.name ?? '',
              cr.campaign_name ?? '',
              cr.objective ?? '',
              typeof cr.metrics?.spend === 'number' ? cr.metrics.spend : null,
              cr.metrics?.impressions ?? null,
              cr.metrics?.clicks ?? null,
              cr.metrics?.ctr ?? null,
              // A date sorts as a date, not as the string it is printed as.
              cr.freshness?.last_active_at ? Date.parse(cr.freshness.last_active_at) : null,
            ])}
            initialSort={{ column: 3, dir: 'desc' }}
          />
        </div>

        {/*
          The canonical dialog, with THIS table's own figures.

          `figures` is the row as the surface already formatted it, so the modal cannot disagree with
          the line the reader clicked — the dialog does not re-derive a single number.
        */}
        {openCreative !== null && (
          <AdPreviewDialog
            creative={openCreative}
            locale={ar ? 'ar' : 'en'}
            period={{ from: range.from, to: range.to }}
            /*
              AD-PREVIEW-FIGURES-001 — read by the SAME readers the row above is read by.

              This list was inline here and had drifted: CPC and CPM went through `rateOrDash`,
              which multiplies by a hundred and appends a percent sign, so production printed «CPC
              125.38%» over a row that said «1.25 USD» about the same click. ROAS printed «420.00%».
              The dialog's own docblock promises it «cannot disagree with the line the reader
              clicked», and this was the one place it did.
            */
            figures={creativeDialogFigures(openCreative.metrics ?? undefined, currency, ar, openCreative.headline_metrics ?? [], openCreative.results_not_attributable === true)}
            trend={projectId
              ? (
                <>
                  <CreativeComparison
                    projectId={projectId}
                    creativeId={openCreative.id}
                    window={{ from: range.from, to: range.to }}
                    locale={ar ? 'ar' : 'en'}
                  />
                  <CreativeTrend
                    projectId={projectId}
                    creativeId={openCreative.id}
                    window={{ from: range.from, to: range.to }}
                    locale={ar ? 'ar' : 'en'}
                    currency={currency ?? ''}
                    height={180}
                  />
                </>
              )
              : undefined}
            /*
              AD-PREVIEW-DEFAULT-001 — the ad's own page, in the portal the reader is standing in.
              This was hardcoded `/app/content/…`, so every operator working in `/agency` — which is
              where this table is most used — was sent across portals by the one link the popup has.
            */
            detailsTo={portalTo(`/content/${openCreative.id}`)}
            onClose={() => setOpenCreative(null)}
          />
        )}
      </Panel>

      {/*
        CONTENT-FORMAT-COMPARISON-001 — «مقارنة أنواع المحتوى», the Owner's request of 2026-11-07.

        Not the removed verdict below: no format is declared better in general. The comparison is per objective, the
        format is the platform's token, the verdict is the lowest cost per result in this window (never ROAS) and a
        small sample cannot win — all decided by the server, which this panel only draws. Its drill opens the same
        preview dialog as the table above.
      */}
      <FormatComparisonPanel
        projectId={projectId}
        range={range}
        providers={filters.provider?.length ? filters.provider : undefined}
        campaigns={filters.campaign?.length ? filters.campaign : undefined}
        onOpen={(card) => setOpenCreative(card)}
      />

      {/*
        CONTENT-FORMAT-ROAS-REMOVED-001 — the format READING is gone too, not just the comparison.

        It was a second component making the same forbidden claim in different words: «الصور يحقق
        معدل العائد أفضل من الفيديو في هذه الفترة». The first pass of this removal searched
        for `CreativeFormatComparison` and `formatVerdict` and missed it entirely, which is why the
        owner saw the verdict still standing after the removal shipped.

        Same defect underneath: the ratio it ranked on divides creative-grain revenue by
        creative-grain spend, and only the spend half is attributed in full.
      */}

      {/*
        CONTENT-FORMAT-ROAS-REMOVED-001 — «أداء أنواع المحتوى» is gone, panel and all.

        It divided creative-grain revenue by creative-grain spend. Spend is attributed to every
        creative in full; revenue at that grain is reported only sometimes — so the ratio was a
        fraction of the truth over all of it, and it read «0.02» beside a campaign reading 5x with
        nothing on the page reconciling them. The verdict on top of it («الكولكشن أفضل») then asked
        an operator to move budget on that number.

        The panel went with it rather than being left empty: a titled box explaining that it has
        nothing to say is still a box, and the owner's objection included the space this took.
      */}
    </div>
  )
}

/**
 * What an ad set or ad is doing right now, in one word.
 *
 * The same three states the campaigns workspace uses, from the same rule — a stopped ad that
 * outspent everything running is still stopped, and an operator scanning this table needs to see
 * that without inferring it from row order.
 */
function EntityState({ row, windowEnd, ar }: { row: EntityRow; windowEnd: string; ar: boolean }) {
  const state = relevanceOf(row, windowEnd)

  if (state === 'serving') return <span className="text-text-muted">—</span>

  return (
    <span
      data-testid={`entity-state-${row.entity_id}`}
      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
        state === 'stopped' ? 'bg-surface-secondary text-text-secondary' : 'bg-warning/10 text-warning'
      }`}
    >
      {state === 'stopped' ? (ar ? 'متوقف' : 'Stopped') : (ar ? 'خامل' : 'Idle')}
    </span>
  )
}

export function EntityTab({ projectId, range, filters, level, workspace, part = 'all' }: TabProps & { level: 'ad_set' | 'ad'; workspace?: EntityWorkspaceControls; /** AF2 — a fitted page draws the table and the diagnosis on separate tabs. */ part?: 'all' | 'table' | 'diagnosis' }) {
  const fitCompact = useFitCompact()
  /* AD-PREVIEW-DEFAULT-001 — the popup's link resolves in the portal the reader is standing in. */
  const portalTo = usePortalPath()
  const ar = useAr()
  /*
   * HIERARCHY-ENTITY-ANALYTICS-DRILLDOWN — the parent comes from the URL, and it changes the QUERY.
   *
   * `parent` was hardcoded `undefined` here since the endpoint shipped, so four levels the backend
   * could already narrow were served as four flat lists. It is part of the query key as well as the
   * request, so a cached unfiltered response is never handed back for a drilled-down question.
   */
  const [rawPath] = useUrlState('drill', '')
  const seenNames = useSyncExternalStore(subscribeNames, namesVersion, namesVersion)
  const path = useMemo(() => withNames(decodePath(rawPath)), [rawPath, seenNames])
  const parent = parentFor(level, path)
  const q = useEntities(projectId, range, level, parent, filters)

  /*
   * The parents the SERVER named, handed to the same registry a clicked row fills.
   *
   * This is what survives a reload. `NAMES` is a session map and a refresh empties it, so a reader
   * who bookmarked a drilled-in address — or simply pressed reload — met «مجموعة: 70589c4f-…» where
   * the ad set's name had been. The id stays the linkable truth and the name stays out of the URL;
   * only its SOURCE changes, from a row that may no longer be on screen to the response that was
   * narrowed by it.
   */
  const parentNames = q.data?.parent_names
  useEffect(() => {
    if (!parentNames) return
    Object.entries(parentNames).forEach(([id, name]) => rememberName(id, name))
  }, [parentNames])
  /*
   * ENTITY-RELEVANCE-ORDERING-001 — «currently-serving ads must not be mixed with stopped historical
   * ads without clear grouping».
   *
   * This table rendered the rows exactly as the aggregator returned them: spend-first, which is
   * right for a report and wrong for an operator. An ad that stopped three weeks ago and outspent
   * everything still running led the list, so the first row somebody saw was one they could do
   * nothing about — and nothing on it said so.
   *
   * The rule is `campaignRelevance`, unchanged and not re-implemented: it reads `status` and
   * `last_active_on`, which every rung carries, and the campaigns workspace already orders by it.
   * Two surfaces disagreeing about which things are live is worse than either order alone.
   */
  /*
   * Judged against the window the RESPONSE describes, not the one the picker currently shows.
   *
   * They are the same in the ordinary case and diverge exactly when it matters: while a new range is
   * in flight the rows on screen are still the previous window's, and reading «is this still
   * serving» against a window those figures do not cover would relabel every row for as long as the
   * request takes. The response is the authority on what its own numbers are about.
   */
  const windowEnd = q.data?.period?.to ?? range.to
  const allRows = useMemo(
    () => orderByRelevanceWith(q.data?.entities ?? [], windowEnd, (row) => row.entity_id),
    [q.data?.entities, windowEnd],
  )
  /*
   * ADV-CAMPAIGN-TABLES-001 — the dedicated Ad groups / Ads pages narrow the SAME rows, never a second list.
   * Search and status are read here, after the server's own narrowing (platform, objective, campaign), so a
   * row hidden by the search is still counted by everything above the table that reads the response.
   */
  const needle = workspace?.search.trim().toLowerCase() ?? ''
  const rows = useMemo(
    () => allRows.filter((row) => {
      if (workspace && workspace.status !== 'all' && relevanceOf(row, windowEnd) !== workspace.status) return false
      // DASH-PERIOD-STRICT-001 — the table follows the chosen period: a campaign, ad set or ad with no day of delivery in
      // the window is not listed (the server keeps a row of zeros for each day it was dark). A draft or pending one has not
      // started yet — it is the operator's own work in hand — so it stays.
      if (!deliveredInWindow(row)) return false
      if (needle && !`${row.name ?? ''} ${row.external_id}`.toLowerCase().includes(needle)) return false
      return true
    }),
    [allRows, workspace, windowEnd, needle],
  )
  const currency = q.data?.currency ?? null
  const child = nextLevel(level)

  /*
   * AD-PREVIEW-001 — the ads table had no media at all.
   *
   * It is the one surface in the product that lists ads by name and number and shows nothing of what
   * ran: a reader deciding which of eleven ads to stop was choosing between eleven strings. The
   * pictures come from the same library endpoint every other surface reads — filtered by the ads ON
   * SCREEN, so the request scales with the page rather than with the estate — and open in place,
   * because this is a comparison table and a navigation costs the reader the comparison.
   *
   * Ad sets have no media of their own, so the query is asked for ads only.
   */
  const adIds = useMemo(
    () => (level === 'ad' ? rows.map((row) => row.external_id).filter((id): id is string => Boolean(id)) : []),
    [level, rows],
  )
  const previews = useQuery({
    queryKey: ['analytics', 'ad-previews', projectId, range.from, range.to, adIds.join(',')],
    queryFn: () => listCreatives(
      { from: range.from, to: range.to, per_page: Math.max(adIds.length, 1), ad_ids: adIds },
      projectId ?? undefined,
    ),
    enabled: level === 'ad' && adIds.length > 0 && Boolean(projectId),
  })

  /*
   * An ad's creative, by the ad's own provider id.
   *
   * One creative can be carried by several ads — that relation is why `creative.ads` is a list — so
   * the map is built from the relation rather than from a column naming one ad.
   */
  const creativeByAd = useMemo(() => {
    const map = new Map<string, CreativeCard>()
    for (const creative of previews.data?.creatives ?? []) {
      for (const ad of creative.ads ?? []) {
        if (ad.external_id) map.set(ad.external_id, creative)
      }
    }
    return map
  }, [previews.data])

  const [openAd, setOpenAd] = useState<{ creative: CreativeCard; figures: DialogFigure[] } | null>(null)
  /*
   * Drilling moves the TAB as well as the path.
   *
   * Setting only the path would narrow a list the reader is no longer looking at: they clicked an ad
   * set and would still be on the ad-set tab, now showing one row. The tab is URL state too, so both
   * halves of «where am I» stay in the link.
   */
  const write = useUrlWriter()
  const go = (next: DrillStep[], to: DrillLevel) => write({
    drill: { value: encodePath(next), fallback: '' },
    tab: { value: TAB_FOR[to], fallback: 'performance' },
  })

  const heading = level === 'ad_set'
    ? (ar ? 'المجموعات' : 'Ad groups')
    : (ar ? 'الإعلانات' : 'Ads')

  /*
   * Same window, same filters as the table below — the diagnosis and its evidence must not be able
   * to disagree about the account they are both describing. Requested only at the ad-set level:
   * `enabled` rather than a conditional hook, because a hook cannot be called conditionally.
   */
  const adSetDrivers = useDrivers(level === 'ad_set' ? projectId : null, range, 'ad_set', 'spend', filters)
  const dailySeries3495 = useTimeseries(projectId, range, filters).data ?? []

  /*
   * ANALYTICS-TABLES-001 — the canonical table, for the same reasons as the Accounts tab.
   *
   * Hand-rolled, numeric columns `text-start` (so the figures and their headings sit against
   * opposite edges under RTL), and unsortable — on the two levels where an operator most wants to
   * re-order, because an ad set list is long and the interesting row is rarely the first one.
   *
   * Sorting reads the values array, so a withheld spend stays last in both directions instead of
   * being read as zero, and a derived cost is sortable only where both its parts are real.
   */
  /*
   * ADS-TERMINOLOGY-001 — the three columns the retired «الإعلان» tab had and this one did not.
   *
   * Campaign and objective are the context that made that tab worth opening: an ad's name rarely
   * says which campaign bought it or what it was bought FOR, and a reader scanning forty rows is
   * asking both. «Last active» is the freshness that separates an ad that stopped from an ad that
   * never ran.
   *
   * On the AD level only. An ad set already sits under a campaign the reader drilled through, so the
   * column would repeat the crumb above it, and the library has no creative for an ad set to read an
   * objective from.
   *
   * They cost no extra request: `creativeByAd` is already fetched for the previews.
   */
  const adContext = level === 'ad'

  /*
   * OBJECTIVE-ANALYTICS-DEPTH-001 — the metric columns follow what these rows were bought for.
   *
   * This table rendered a FIXED set — spend, impressions, reach, frequency, clicks, CTR, CPC, CPM,
   * results, CPA — for every row whatever its campaign's objective was. A sales ad set was shown
   * frequency and CPM and denied its return; an awareness ad set was priced on orders it was never
   * bought to produce. `entityColumnPlan` asks `layoutFor` — the SAME chooser the headline row uses —
   * so one family gets its own figures and several fall to the mixed set, which withholds cost-per and
   * return for the reason stated there.
   *
   * Head, cells and exact values are generated from `plan.keys` in one pass. They used to be three
   * hand-aligned positional arrays, and making the columns dynamic without joining them would have put
   * a figure under the wrong heading the first time a family changed the count — a worse defect than
   * the generic column set this replaces.
   */
  // OBJECTIVE-FILTERS-INCLUSIVE-001 — one objective chosen picks the columns; the rows stay every campaign's.
  // The control sends the canonical bucket as its raw objectives; read the bucket back to choose its layout.
  const chosenObjective = (() => {
    const raw = [...(filters?.objective ?? [])].sort().join(',')
    if (raw === '') return 'all'
    return CANONICAL_OBJECTIVE_KEYS.find((key) => [...rawObjectivesFor(key)].sort().join(',') === raw) ?? 'all'
  })()
  const fullPlan = entityColumnPlan(allRows, chosenObjective)
  const plan = { ...fullPlan, keys: fullPlan.keys.filter((key) => !(workspace?.hidden ?? []).includes(key)) }
  const manage = workspace?.onManage

  const head = [
    ar ? 'الاسم' : 'Name',
    ...(adContext ? [ar ? 'الحملة' : 'Campaign', ar ? 'الهدف' : 'Objective'] : []),
    ar ? 'الحالة' : 'State',
    ...plan.keys.map((key) => entityColumnLabel(key, ar)),
    ...(adContext ? [ar ? 'آخر نشاط' : 'Last active'] : []),
    ...(manage ? [ar ? 'إدارة' : 'Manage'] : []),
  ]

  const cells = rows.map((row) => [
    <div key={row.entity_id} className="flex items-center gap-2">
      {/*
        The still, where there is one. A row whose ad the library has no creative for renders no
        thumbnail at all rather than a grey placeholder — an empty frame beside eleven real ones
        reads as «this ad has no media», which is a claim about the ad and not about our sync.
      */}
      {level === 'ad' && creativeByAd.has(row.external_id ?? '') && (
        <button
          type="button"
          data-testid={`ad-preview-open-${row.entity_id}`}
          title={ar ? 'معاينة الإعلان' : 'Preview this ad'}
          onClick={() => {
            const creative = creativeByAd.get(row.external_id ?? '')
            if (!creative) return
            setOpenAd({
              creative,
              // The row's own figures — the numbers the reader is looking at, not a second query.
              figures: [
                { key: 'spend', label: metricLabel('spend', ar ? 'ar' : 'en'), value: rowMoney(row, 'spend', currency) },
                { key: 'impressions', label: metricLabel('impressions', ar ? 'ar' : 'en'), value: countCell(row.impressions).text },
                { key: 'ctr', label: metricLabel('ctr', ar ? 'ar' : 'en'), value: rateOrDash(row.ctr) },
              ],
            })
          }}
          className="shrink-0 overflow-hidden rounded-lg border border-border transition-colors hover:border-brand-500"
        >
          {/* CONTENT-THUMB-FILL-001 — the same 36-pixel rule as the creative row above. */}
          <AdPoster
            preview={creativeByAd.get(row.external_id ?? '')?.preview}
            name={row.name ?? row.external_id ?? ''}
            className="h-9 w-9"
            fit="cover"
            testid={`ad-thumb-${row.entity_id}`}
          />
        </button>
      )}
      {workspace && row.provider && <ProviderMark provider={row.provider} size={18} className="shrink-0" />}
      <div className="min-w-0">
      {/*
        Only a row with a level BENEATH it is a button. An ad is the last rung this table serves, and
        a control that looks clickable and does nothing is worse than plain text.
      */}
      {child !== null ? (
        <button
          type="button"
          className="text-start font-medium text-brand-600 hover:underline"
          data-testid={`drill-into-${row.entity_id}`}
          onClick={() => {
            rememberName(row.entity_id, row.name)
            go(drillInto(path, { level, id: row.entity_id, name: row.name }), child)
          }}
        >
          {row.name ?? row.external_id}
        </button>
      ) : (
        <div className="font-medium text-text-primary">
          {/* An entity the sweep has removed keeps its provider id rather than being called
              «Unknown», which would hide that it is gone. */}
          {row.name ?? row.external_id}
        </div>
      )}
      {workspace ? (row.external_id ? <CopyId value={row.external_id} className="text-text-muted" /> : null) : <div className="text-xs text-text-secondary">{row.external_id}</div>}
      </div>
    </div>,
    /*
     * ADS-TERMINOLOGY-001 — the context the retired «الإعلان» tab carried.
     *
     * Read from the creative the previews query already fetched, so this costs nothing. An ad whose
     * creative the library does not hold shows «—», which is the truth: the campaign is knowable
     * from the ad, but the objective is a property of the campaign the CREATIVE names, and inventing
     * either from the ad's own row would be a guess wearing a column heading.
     */
    ...(adContext
      ? [
          <span key={`camp-${row.entity_id}`} className="block max-w-40 truncate text-text-secondary">
            {creativeByAd.get(row.external_id ?? '')?.campaign_name ?? '—'}
          </span>,
          <span key={`obj-${row.entity_id}`} className="text-text-secondary">
            {/*
              OBJECTIVE-ANALYTICS-DEPTH-001 — the ROW's objective, with the creative as the fallback.
              *
              * This read the creative only, and the column PLAN above reads `row.objective` — two
              * sources for one question, which is how a table can withhold a blended verdict because
              * its rows span objectives while printing a single objective down its own column. The row
              * is the better source: it comes from `unified_campaigns` through the aggregator, so it
              * survives an ad whose creative the library does not hold, and it honours an operator's
              * correction of a misclassification. The creative stays as the fallback for a row the
              * aggregator could not link.
            */}
            {row.objective ?? creativeByAd.get(row.external_id ?? '')?.objective ?? '—'}
          </span>,
        ]
      : []),
    /*
     * The state, beside the row rather than only in its position.
     *
     * Ordering alone is not «clear grouping»: a reader who sorts by spend, or lands mid-table, loses
     * it entirely. `—` for serving, because the ordinary case does not need a badge and a table where
     * every row is decorated says nothing.
     */
    <EntityState key={`state-${row.entity_id}`} row={row} windowEnd={windowEnd} ar={ar} />,
    ...plan.keys.map((key) => entityMetricCell(row, key, currency)),
    ...(adContext
      ? [row.last_active_on ? fmtDate(row.last_active_on) : '—']
      : []),
    ...(manage
      ? [row.unified_campaign_id
          ? (
            <button
              key={`manage-${row.entity_id}`}
              type="button"
              onClick={() => manage(row)}
              data-testid={`entity-manage-${row.entity_id}`}
              className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-2.5 py-1 text-xs font-bold text-white shadow-sm hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-brand-500"
            >
              <SlidersHorizontal size={12} aria-hidden />{ar ? 'إدارة' : 'Manage'}
            </button>
          )
          /* Not linked to a campaign in this product: there is nothing here to authorise a change against. */
          : <span key={`manage-${row.entity_id}`} className="text-xs text-text-muted" title={ar ? 'غير مرتبط بحملة في المنصة الموحدة' : 'Not linked to a unified campaign'}>—</span>]
      : []),
  ])

  /*
   * NUMBER-PRESENTATION-001 — the exact figure behind each abbreviated one, per cell.
   *
   * An abbreviation with no way back to the original is a number the reader cannot audit, and that
   * is the whole reason the table is allowed to abbreviate. Positions match `cells` above; a column
   * that was never abbreviated carries `null` and gets no tooltip.
   */
  const exact: (string | null)[][] = rows.map((row) => [
    null,                                   // name
    ...(adContext ? [null, null] : []),     // campaign, objective
    null,                                   // state
    ...plan.keys.map((key) => entityMetricExact(row, key)),
    ...(adContext ? [null] : []),           // last active
    ...(manage ? [null] : []),              // manage
  ])

  const values: SortValues[] = rows.map((row) => [
    row.name ?? row.external_id ?? '',
    ...(adContext
      ? [
          creativeByAd.get(row.external_id ?? '')?.campaign_name ?? '',
          creativeByAd.get(row.external_id ?? '')?.objective ?? '',
        ]
      : []),
    /*
     * The state sorts by how much attention it deserves — serving, idle, stopped — not
     * alphabetically. A reader sorting this column is asking «what is running», and «Idle» before
     * «Stopped» before nothing is the alphabet answering a different question.
     */
    CAMPAIGN_RELEVANCE_ORDER.indexOf(relevanceOf(row, windowEnd)),
    ...plan.keys.map((key) => entityMetricSortValue(row, key)),
    ...(adContext ? [row.last_active_on ?? null] : []),
    ...(manage ? [null] : []),
  ])

  return (
    <div className="space-y-4">
      {/*
        DASHBOARD-HIERARCHY — above the table, on every tab that is not «نظرة عامة».

        «هذي تكون اعلى كل تصنيف في لوحة التحكم والتحليلات باستثناء على نظرة عامة تكون بمكانها الحالي
        بالاسفل.» The decomposition leads each drill-down tab: a reader who opened «المجموعات» is
        asking which of them moved the account, and the table is what they check the answer against.
        On the overview it keeps the position it has, at the bottom — that surface answers «ماذا
        يحدث» and the figures lead it.

        Only on the ad-set tab: there is no decomposition of an AD by ad.
      */}
      {/* CAMPAIGNSHUB-FEATURE-FIRST — on the operational Ad groups page the table leads and the diagnosis follows it. */}
      {level === 'ad_set' && !workspace && (
        <ChangeDiagnosis
          series={dailySeries3495}
          data={adSetDrivers.data}
          currency={currency}
          loading={adSetDrivers.isPending}
          error={adSetDrivers.isError}
        />
      )}

      {/* ANALYTICS-VISUAL-DECKS-001 — on the analytics tab only; the operational Ad groups / Ads pages stay table-first. */}
      {!workspace && <EntityVisualDeck rows={rows} currency={currency} level={level} ar={ar} />}

      {part !== 'diagnosis' && <DrillCrumbs path={path} level={level} ar={ar} onUpTo={(lvl) => go(drillUpTo(path, lvl), lvl)} />}
      {part !== 'diagnosis' && <Panel
        title={heading}
        description={ar ? 'الأعلى إنفاقًا أولًا — ويمكن الترتيب بأي عمود' : 'Highest spend first — sortable by any column'}
        action={fitCompact && plan.mixed ? <InfoTip text={ar ? 'تضم هذه القائمة أهدافًا مختلفة، فتُعرض الأرقام المشتركة فقط. ضيّق فلتر الهدف لترى أرقام هدف واحد.' : 'These rows span different objectives, so only the figures they share are shown. Narrow the objective filter to see one objective’s own figures.'} /> : undefined}
        loading={q.isLoading}
        error={q.isError}
        /*
          A narrowed list with no rows is NOT «no data».
          The unnarrowed empty state says the project reported nothing; drilled, it must say this
          parent reported nothing — otherwise a reader concludes the account is dead when what they
          are looking at is one quiet ad set.
        */
        empty={!q.isLoading && allRows.length === 0 && parent === null}
      >
        {!q.isLoading && !q.isError && allRows.length > 0 && rows.length === 0 ? (
          <p className="rounded-xl border border-border p-3 text-sm text-text-muted" data-testid={`entity-no-match-${level}`}>
            {ar ? 'لا صفوف تطابق البحث أو الحالة المختارة.' : 'No rows match the search or the chosen state.'}
          </p>
        ) : !q.isLoading && !q.isError && rows.length === 0 && parent !== null ? (
          <p className="rounded-xl border border-border p-3 text-sm text-text-muted" data-testid={`entity-empty-under-parent-${level}`}>
            {ar
              ? 'لم تُسجَّل أي بيانات تحت هذا المستوى في هذه الفترة. هذا ليس «لا توجد بيانات» للمشروع.'
              : 'Nothing was reported under this parent in this period. That is not «no data» for the project.'}
          </p>
        ) : (
          <div data-testid={`entity-table-${level}`}>
            {/*
              OBJECTIVE-ANALYTICS-DEPTH-001 — when the rows span objectives, say so.

              The columns fall back to the operational set here, and an operator who does not know WHY
              is left thinking the product cannot compute a return. It can; it refuses to, because a
              return over a scope half of which was never bought to earn is not a return, and a cost per
              result spanning a brand budget and a sales budget divides one objective's money by another
              objective's events.

              Only when the rows really hold several. One family — even beside rows with no campaign link
              at all — gets its own figures and needs no explanation.
            */}
            {plan.mixed && !fitCompact && (
              <p data-testid={`entity-mixed-objectives-${level}`} className="mb-2 rounded-xl border border-border bg-surface-secondary p-3 text-xs text-text-secondary">
                {ar
                  ? 'تضم هذه القائمة أهدافًا مختلفة، فتُعرض الأرقام المشتركة فقط: العائد وتكلفة النتيجة لا يصحّان عبر أهداف اشترت أشياء مختلفة. ضيِّق الهدف من الفلتر لترى أرقام هدف واحد.'
                  : 'These rows span different objectives, so only the figures they share are shown: a return or a cost per result across objectives that bought different things is not one number. Narrow the objective filter to see one objective’s own figures.'}
              </p>
            )}
            {/*
              No initial sort. The rows arrive in the operational order — serving first, then by
              spend — and re-sorting them by spend here would discard it, which is what happened when
              the state column was added and the table went on sorting by «column 1». Every column is
              still sortable; the reader chooses, and the default is the answer to the question they
              opened the tab with.
            */}
            <MetricTable head={head} rows={cells} values={values} exact={exact} nameMinWidth={workspace ? 240 : undefined} stickyEnd={Boolean(manage)} />

            {openAd && (
              <AdPreviewDialog
                creative={openAd.creative}
                locale={ar ? 'ar' : 'en'}
                period={{ from: range.from, to: range.to }}
                figures={openAd.figures}
                /*
                  AD-PREVIEW-DEFAULT-001 — and this one had no way out at all.

                  The popup is deliberately shallow: «which ad is this, and did it work». Without a
                  route to the creative's own page a reader who wants the rest has to leave, find the
                  Content library, and search for it by name — so they do not, and decide from three
                  figures.
                */
                detailsTo={portalTo(`/content/${openAd.creative.id}`)}
                onClose={() => setOpenAd(null)}
              />
            )}
          </div>
        )}
      </Panel>}

      {level === 'ad_set' && workspace && part !== 'table' && (
        <ChangeDiagnosis
          series={dailySeries3495}
          data={adSetDrivers.data}
          currency={currency}
          loading={adSetDrivers.isPending}
          error={adSetDrivers.isError}
        />
      )}
    </div>
  )
}

function ObjectiveTab({ projectId, range, filters }: TabProps) {
  /*
   * OBJECTIVE-ANALYTICS-DEPTH-001 — the family tables were a dead end.
   *
   * They answer «which of these sales campaigns is worth more money next week». The reader's next
   * question is always «which ad set, which ad», and reaching it meant leaving this tab, switching
   * to Ad sets, and finding the campaign again by eye in a list that is not grouped by family.
   *
   * The rung tables already exist and are tested; only the way in was missing. This is the SAME
   * drill vocabulary the entity tables use — `drillInto` then `encodePath`, with `TAB_FOR` deciding
   * where a level is read — rather than a second way of saying where the reader is.
   */

  const drillWrite = useUrlWriter()
  const drillToAdSets = (campaignId: string, name: string | null) => {
    rememberName(campaignId, name)
    drillWrite({
      drill: { value: encodePath(drillInto([], { level: 'campaign', id: campaignId, name })), fallback: '' },
      tab: { value: TAB_FOR.ad_set, fallback: 'performance' },
    })
  }

  /* The same decomposition the overview uses, on the axis this tab is about. */
  const drivers = useDrivers(projectId, range, 'objective', 'spend', filters)
  const dailySeries3855 = useTimeseries(projectId, range, filters).data ?? []

  const ar = useAr()
  const c = useCampaigns(projectId, range, filters)
  const s = useSummary(projectId, range, filters)
  const currency = s.data?.currency ?? null
  const rows = c.data ?? []
  /*
   * OBJECTIVE-ANALYTICS-DEPTH-001 · FUNNEL-ANALYTICAL-PATTERN-001 — the family cards below say what
   * each objective spent and produced. They do not say which campaign inside a family is carrying it,
   * which is the question an operator opens this tab with, and they do not read the figures back.
   */
  const leaders = useObjectiveLeaders(projectId, range, filters)
  const trend = useObjectiveTrend(projectId, range, filters)
  // OBJECTIVE-PATHS-001 — one total, the split by objective, one card per objective (ad-set paths).
  const objectivePaths = useObjectivePaths(projectId, range, filters)

  /*
   * READY-3 — the catalogue owns which KPIs an objective is judged by, and this kept its own copy.
   *
   * The private list named a narrower set than `metricCatalog`'s layouts: no `cpl` for leads, no
   * `cpa`/`aov` for sales, no `cpe`, no `cpi`, no `landing_page_views`, no `registrations`. Two maps
   * of the same thing drift, and the weaker one was the one on screen — a leads family judged
   * without its cost per lead, on the single screen whose whole purpose is to judge each family by
   * what it was bought for.
   *
   * `layoutFor` is what the rest of the product reads, so a metric added to an objective now appears
   * here without anybody remembering this file exists.
   *
   * Ordered so the funnel reads top to bottom; a family with no campaigns is not shown at all.
   */
  const FAMILY_LABELS: Record<string, { ar: string; en: string }> = {
    awareness: { ar: 'الوعي', en: 'Awareness' },
    traffic: { ar: 'الزيارات', en: 'Traffic' },
    engagement: { ar: 'التفاعل', en: 'Engagement' },
    video: { ar: 'المشاهدات', en: 'Video' },
    leads: { ar: 'العملاء المحتملون', en: 'Leads' },
    sales: { ar: 'المبيعات', en: 'Sales' },
    app: { ar: 'التطبيق', en: 'App' },
    unknown: { ar: 'غير مصنَّف', en: 'Unclassified' },
  }

  const FAMILIES = Object.keys(FAMILY_LABELS).map((key) => ({
    key,
    ar: FAMILY_LABELS[key]!.ar,
    en: FAMILY_LABELS[key]!.en,
    kpis: layoutFor(key).primary,
  }))

  const grouped = FAMILIES.map((f) => ({
    ...f,
    campaigns: rows.filter((r) => (r.objective_family ?? 'unknown') === f.key),
  })).filter((f) => f.campaigns.length > 0)

  return (
    <div className="space-y-4">
      {/* OBJECTIVE-PATHS-001 — feature first: the one total and what each objective did with its share. */}
      <ObjectivePathCards block={objectivePaths.data?.value} locale={ar ? 'ar' : 'en'} currency={currency} />
      {/*
        ANALYTICS-DIFFERENTIATION-001 — the objective decomposition, ABOVE the per-family breakdown.

        The panel below answers «how did each objective do», which is a report. This answers «what
        moved between them», which is a diagnosis — and it is the one axis a platform split cannot
        show: an account can spend exactly the same on exactly the same platforms and return less
        because the money moved from sales to awareness. Every platform looks unchanged; the whole
        answer is in what the money was BOUGHT for.
      */}
      {/*
        OBJECTIVE-CARDS-001 — Owner 2026-11-20: «لا أريد جداول … بطاقات صغيرة على حسب كل هدف + رسم بياني … حجمها صغير».
        One small card per objective (its figures, its path's days as a small area chart, its strongest and weakest
        campaign). The per-family tables, the long path charts and the written path readings are gone from this tab.
      */}
      {/* PRIMARY-KPI-HIERARCHY — the change decomposition leads every drill-down tab. */}
      <ChangeDiagnosis
        series={dailySeries3855}
        data={drivers.data}
        currency={currency}
        loading={drivers.isPending}
        error={drivers.isError}
        title={ar ? 'ما الذي تغيّر بين الأهداف' : 'What moved between the objectives'}
        comparable={comparableWindows(s.data)}
        subtitle={windowsUnlikeNote(s.data, ar, (c) => providerLabel(c, ar ? 'ar' : 'en')) ?? undefined}
      />
      {/* A filter the trend or the leaders could not honour is still said — it changes what the cards mean. */}
      <ScopeNote scope={trend.data?.scope} testid="objective-trend-scope" />
      <ScopeNote scope={leaders.data?.scope} testid="objective-leaders-scope" />
      <ObjectiveCards
        cards={grouped.map((f) => {
          const famRows = f.campaigns as unknown as FamilyRow[]
          return {
            key: f.key,
            name: ar ? f.ar : f.en,
            campaigns: f.campaigns.length,
            spend: rowMoney(familySpend(famRows), 'spend', currency),
            path: pathOfFamily(f.key),
            kpis: f.kpis.filter((k: string) => k !== 'spend').map((k: string) => {
              const spec = SPECS[k]
              const isMoney = MONEY_KPIS.has(k)
              const total = isMoney ? readMoney(familyMoney(famRows), k as 'spend' | 'revenue', currency, ar).amount : familyTotal(famRows, k)
              const unit = isMoney ? (readMoney(familyMoney(famRows), k as 'spend' | 'revenue', currency, ar).currency ?? currency ?? '') : ''
              if (total === null) return { label: spec ? (ar ? spec.label.ar : spec.label.en) : k, text: '—' }
              const read = spec ? valueReading(spec, total, unit || currency || null) : readMetricValue(isMoney ? 'money' : 'number', total, { currency: unit || currency || null })
              const exact = 'exact' in read ? read.exact : (read.exact ?? undefined)
              return { label: spec ? (ar ? spec.label.ar : spec.label.en) : k, text: read.text, exact: exact ?? undefined }
            }),
          }
        })}
        trends={trend.data?.value?.paths ?? []}
        leaders={leaders.data?.value?.paths ?? []}
        format={(metric, value) => {
          if (value === null) return '—'
          const spec = SPECS[metric]
          return spec ? valueReading(spec, value, currency || null).text : readMetricValue('number', value, { currency: currency || null }).text
        }}
        ar={ar}
        onDrill={drillToAdSets}
      />
    </div>
  )
}



/**
 * ANALYTICS-DRILLDOWN-001 — the ad accounts beneath a platform.
 *
 * The chain read Platform → Campaign, skipping the level an operator manages. A customer can hold
 * several ad accounts on one platform, and «Snapchat spent X» is not an answer when two accounts run
 * different markets from different budgets.
 *
 * Grouped on the account each row was INGESTED for, so the attribution is real rather than inferred
 * from a campaign name. An account removed since ingestion keeps its spend and shows no name, rather
 * than being called «Unknown» — which would hide that it is gone.
 */
function AccountsTab({ projectId, range, filters }: TabProps) {
  const ar = useAr()
  const a = useAccounts(projectId, range, filters)
  /*
   * PLATFORM-DECISION-ANALYTICS-001 — account contribution, the level the platform total hides.
   *
   * An agency running two Meta accounts for one client can have a collapse in one exactly offset by a
   * rise in the other: the platform reports no change, and the thing worth acting on is invisible
   * until the split goes one level down. This is that level.
   */
  const drivers = useDrivers(projectId, range, 'account', 'spend', filters)
  const dailySeries3998 = useTimeseries(projectId, range, filters).data ?? []
  const s = useSummary(projectId, range, filters)
  const currency = s.data?.currency ?? null
  const rows = a.data ?? []

  /*
   * ANALYTICS-TABLES-001 — the canonical table, not a hand-rolled one.
   *
   * This built its own `<table>` and so missed everything `MetricTable` had learned. Its numeric
   * columns were `text-start`: under RTL the figures sat against one edge while their headings sat
   * against the other, which is the alignment defect #109 fixed everywhere it was already used. And
   * the rows could not be sorted at all.
   *
   * It also said «مرتّبة حسب الإنفاق» — ordered by spend — while sorting by impressions. A caption
   * that had drifted from its own list, with nothing in place to catch it.
   *
   * Sorting reads the values array; the rendered cells stay formatted strings, so money keeps its
   * provenance and an absent figure stays «—» instead of sorting as a zero.
   */
  const head = [
    ar ? 'الحساب' : 'Account',
    ar ? 'المنصة' : 'Platform',
    ar ? 'الإنفاق' : 'Spend',
    ar ? 'الظهور' : 'Impressions',
    ar ? 'النقرات' : 'Clicks',
    'CTR',
    'CPM',
  ]

  const cells = rows.map((r) => [
    r.account_name ?? (ar ? 'حساب لم يعد متاحًا' : 'Account no longer available'),
    providerLabel(r.provider, ar ? 'ar' : 'en'),
    rowMoney(r, 'spend', currency),
    countNode(r.impressions),
    countNode(r.clicks),
    rateOrDash(r.ctr),
    rowCostPer(r, 'cpm', (r.impressions ?? 0) / 1000, currency),
  ])

  const values: SortValues[] = rows.map((r) => [
    r.account_name ?? '',
    providerLabel(r.provider, ar ? 'ar' : 'en'),
    typeof r.spend === 'number' ? r.spend : null,
    r.impressions ?? null,
    r.clicks ?? null,
    r.ctr ?? null,
    // CPM is derived, so it is only sortable where both parts are real — never from a coalesced zero.
    (r.impressions ?? 0) > 0 && typeof r.spend === 'number' ? r.spend / ((r.impressions ?? 0) / 1000) : null,
  ])

  return (
    <>
      {/*
        DASHBOARD-HIERARCHY — above the table, on every tab that is not «نظرة عامة».

        «هذي تكون اعلى كل تصنيف في لوحة التحكم والتحليلات باستثناء على نظرة عامة تكون بمكانها الحالي
        بالاسفل.» The decomposition leads each drill-down tab: a reader who opened it is asking which
        of these moved the account, and the table below is what they check the answer against. On
        «نظرة عامة» it keeps the position it has, at the bottom — that surface answers «ماذا يحدث»
        and the figures lead it.
      */}
      <ChangeDiagnosis
        series={dailySeries3998}
        data={drivers.data}
        currency={currency}
        loading={drivers.isPending}
        error={drivers.isError}
        title={ar ? 'ما الذي تغيّر بين الحسابات' : 'What moved between the accounts'}
        comparable={comparableWindows(s.data)}
        subtitle={windowsUnlikeNote(s.data, ar, (c) => providerLabel(c, ar ? 'ar' : 'en')) ?? undefined}
      />

      {/* ANALYTICS-VISUAL-DECKS-001 */}
      <div className="my-4"><AccountVisualDeck rows={rows} currency={currency} ar={ar} /></div>

      <Panel
      title={ar ? 'الحسابات الإعلانية' : 'Ad accounts'}
      description={ar ? 'الأعلى إنفاقًا أولًا — ويمكن الترتيب بأي عمود' : 'Highest spend first — sortable by any column'}
      loading={a.isLoading}
      error={a.isError}
      empty={!a.isLoading && rows.length === 0}
    >
      <div data-testid="account-table">
        <MetricTable head={head} rows={cells} values={values} initialSort={{ column: 2, dir: 'desc' }} />
      </div>
    </Panel>

    </>
  )
}

/**
 * The platform rung of the budget hierarchy.
 *
 * Deliberately the same columns as the campaign table below it, in the same order: a reader moving
 * down the hierarchy should be reading the same figures at a coarser grain, not learning a second
 * layout. The refusals travel too — a platform whose spend cannot be compared with its budget shows
 * «—» and the reason rather than a ratio built out of two currencies.
 */
function PlatformBudgets({ projectId, range, filters, picked, onPick }: TabProps & { picked?: string | null; onPick?: (provider: string) => void }) {
  const ar = useAr()
  const q = useBudgetPlatforms(projectId, range, filters)
  const rows = q.data ?? []

  return (
    <Panel
      title={ar ? 'الميزانية حسب المنصة' : 'Budget by platform'}
      description={ar ? 'المخطط مقابل الإنفاق لكل منصة' : 'Planned against spent, per platform'}
      loading={q.isLoading}
      error={q.isError}
      empty={!q.isLoading && rows.length === 0}
    >
      <MetricTable
        /*
          BUDGET-GOVERNANCE-001 — three columns the owner's spreadsheet has.

          «المتوقع حتى اليوم» is the figure `pace` already divides BY: the product knew it and never
          showed it, so a reader told «1.3×» could not check it or see which of the two had moved.
          «المعدل اليومي» is what an operator multiplies by the days left. «فوق / تحت» is the overrun
          in money — «projected 46,000» against a 40,000 plan makes the reader subtract, and that
          difference is the decision.
        */
        head={ar
          ? ['المنصة', 'الميزانية', 'الإنفاق', 'المتبقي', 'نسبة الإنفاق', 'المتوقع حتى اليوم', 'المعدل اليومي', 'السرعة', 'المتوقع', 'فوق / تحت']
          : ['Platform', 'Budget', 'Spent', 'Remaining', 'Consumed', 'Expected to date', 'Daily average', 'Pace', 'Projected', 'Over / under']}
        rows={rows.map((r) => [
          /* BUDGET-HIERARCHY-001 — a platform row is the first rung of the drill: one click narrows the accounts and campaigns below to it. */
          onPick
            ? (
              <button
                key="p"
                type="button"
                data-testid={`budget-drill-platform-${canonicalPlatform(r.provider ?? '')}`}
                aria-pressed={picked === canonicalPlatform(r.provider ?? '')}
                onClick={() => onPick(canonicalPlatform(r.provider ?? ''))}
                className={`rounded px-1 text-start hover:underline ${picked === canonicalPlatform(r.provider ?? '') ? 'ring-1 ring-brand-500' : ''}`}
                title={ar ? 'اعرض حسابات هذه المنصة وحملاتها' : 'Show this platform’s accounts and campaigns'}
              >
                <PlatformCell provider={r.provider ?? ''} />
              </button>
            )
            : <PlatformCell key="p" provider={r.provider ?? ''} />,
          <Num key="b">{money(r.budget, r.budget_currency ?? undefined)}</Num>,
          <Num key="s">{r.spent === null ? '—' : money(r.spent, r.spent_currency ?? undefined)}</Num>,
          <Num key="r">{r.remaining === null ? '—' : money(r.remaining, r.budget_currency ?? undefined)}</Num>,
          r.consumed_pct === null ? <Num key="c">—</Num> : <ConsumptionBar key="c" consumed={r.consumed_pct} expected={r.expected_to_date} total={r.budget} />,
          <Num key="e">{r.expected_to_date === null || r.expected_to_date === undefined ? '—' : money(r.expected_to_date, r.budget_currency ?? undefined)}</Num>,
          <Num key="d">{r.daily_average === null || r.daily_average === undefined ? '—' : money(r.daily_average, r.budget_currency ?? undefined)}</Num>,
          /* A pace is a multiple of the budget: 1.0 lands on it, above overruns. */
          <Num key="pa" className={r.pace !== null && r.pace > 1 ? 'font-semibold text-danger' : undefined}>
            {r.pace === null ? '—' : `${ratio(r.pace)}`}
          </Num>,
          <Num key="pr">
            {r.projected_spend === null ? '—' : money(r.projected_spend, r.budget_currency ?? undefined)}
            {r.paced_through && <span className="ms-1 text-[11px] text-text-muted">{ar ? `حتى ${r.paced_through}` : `through ${r.paced_through}`}</span>}
          </Num>,
          /* Signed, so one column carries both directions and an overrun reads as one. */
          <Num key="ou" className={typeof r.over_under === 'number' && r.over_under > 0 ? 'font-semibold text-danger' : undefined}>
            {r.over_under === null || r.over_under === undefined
              ? '—'
              : `${r.over_under > 0 ? '+' : ''}${money(r.over_under, r.budget_currency ?? undefined)}`}
          </Num>,
        ])}
        values={rows.map((r): SortValues => [
          r.provider ?? '',
          r.budget,
          r.spent,
          r.remaining,
          r.consumed_pct,
          r.expected_to_date ?? null,
          r.daily_average ?? null,
          r.pace,
          r.projected_spend,
          r.over_under ?? null,
        ])}
        initialSort={{ column: 1, dir: 'desc' }}
      />
    </Panel>
  )
}
