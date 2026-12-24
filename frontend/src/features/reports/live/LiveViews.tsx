import { ObjectivePathCards } from '@/features/analytics/ObjectivePathCards'
import { spendHiddenByLink } from './liveMetrics'
import { basisLine } from './ExecutiveSummary'
import { Suspense, useMemo, useState } from 'react'
import { lazyWithReload } from '@/lib/chunkReload'
import { ArrowLeft, ArrowRight, Check } from 'lucide-react'
import { providerLabel } from '@/features/campaigns/labels'
import { ProviderName } from '@/components/ProviderMark'
import { platformColor } from '@/features/analytics/components'
import { ChartCard, MetricLineChart, ProgressRing } from '@/features/analytics/charts'
import { liveRowMoney } from '@/features/analytics/format'
import { canonicalPlatform, sortPlatforms } from '@/lib/platforms'
import { moneyParts, type MoneyTotals } from '@/lib/money/contract'
import { PendingConversionChip } from '../PendingConversionChip'
import { Num } from '@/components/ui/Num'
import type { Locale } from '@/stores/ui'
import type { AdsBasis, LivePayload } from '../api'
import { AttentionBlocks } from '../AttentionBlocks'
import { BusinessStreamsSection } from '../BusinessStreamsSection'
import { LiveDetailTables, LivePlatformComparison } from '../LiveDetailTables'
import { ReportAdsSection, type ReportAd } from '../ReportAdsSection'
import { ObjectiveAnalyticsSection } from '../ObjectiveAnalyticsSection'
import { asContent, ContentTile } from './LiveContent'
import type { OpenGroup } from './LiveContentGroups'
import { LiveCampaignBreakdown } from './LiveCampaignBreakdown'
import { kpiKeysFor, LiveKpiBoard, LiveScopeCounts, LiveTrendsBoard } from './LiveKpis'
import { ExecutiveSummary } from './ExecutiveSummary'
import {
  FunnelSection,
  ObjectiveLeaders,
  ObjectiveSplit,
  SiteMeasurementSection,
  StoreFunnelSection,
  TrendAndDistribution,
  useSpendCharting,
} from './LiveSections'
import { StoreReportTab } from '../StoreAnalyticsDeferred'
import type { StoreHeadlineData } from '@/features/analytics/StoreHeadline'
import { Ga4ReportBlocks, ga4PartShown, storeHasContent, WEBSITE_PARTS, WebsiteStrip, websiteHasContent } from '../Ga4ReportBlocks'
import { FormatComparisonReportBlock } from '../FormatComparisonBlocks'
import type { useLiveMetricReader } from './liveMetrics'
import type { LiveLoad } from './useLivePayload'
import { hasStoreParts, partShown, sectionShown, type ReportSectionKey } from '../reportSections'
import type { AudienceParts } from '@/features/audience/types'
import { resultWords } from './leadResults'
import { sortKeysFor, useContentExplorer } from './contentExplorerLogic'

type Reader = ReturnType<typeof useLiveMetricReader>

/** CONTENT-GROUP-AGGREGATE-001 — loaded with the content tab, outside the link's arrival budget (`bundleBudget.ts`). */
// Its own chunk: the public report's route has a byte budget, and the budget cards sit below the fold.
const PerformanceMarketReport = lazyWithReload(() => import('@/features/analytics/PerformanceMarket').then((m) => ({ default: m.PerformanceMarketReport })))
const StoreHeadline = lazyWithReload(() => import('@/features/analytics/StoreHeadline').then((m) => ({ default: m.StoreHeadline })))
const ClientAttention = lazyWithReload(() => import('../ClientAttention').then((m) => ({ default: m.ClientAttention })))
const ContentExplorerToolbar = lazyWithReload(() => import('./ContentExplorer').then((m) => ({ default: m.ContentExplorerToolbar })))
const ContentGroupStrip = lazyWithReload(() => import('./LiveContentGroups').then((m) => ({ default: m.ContentGroupStrip })))

/**
 * REPORT-AUDIENCE-LAZY-001 — the audience card arrives with the view that draws it. Imported statically it put the link's
 * first load at 1,330,044 B against the 1,327,600 B ceiling (`bundleBudget.ts`), and the production build stopped.
 */
const AudienceReportBlocks = lazyWithReload(() => import('@/features/audience/AudienceBlocks').then((m) => ({ default: m.AudienceReportBlocks })))

/** A link that carries no audience part never asks for the audience card's code. */
const hasAudienceParts = (payload: object): boolean => Object.entries(payload).some(([k, v]) => k.startsWith('audience_') && v != null)

type Common = {
  payload: LivePayload
  reader: Reader
  currency: string
  locale: Locale
  onOpenContent: (content: ReportAd) => void
  /** REPORT-WEBSITE-TAB-001 — the summary's one website strip opens the «الموقع» tab where the link offers it. */
  onOpenWebsite?: () => void
  /** DESIGN-CONSTITUTION-001 — where the link offers a store tab, the summary's headline is the STORE's and opens it. */
  onOpenStore?: () => void
}

const LEGACY_FLAG: Partial<Record<ReportSectionKey, keyof NonNullable<LivePayload['sections']>>> = {
  platform_comparison: 'platform_comparison',
  objective_breakdown: 'objective_breakdown',
  advanced_segmentation: 'objective_breakdown',
  content_performance: 'creatives',
  budget_pacing: 'budget',
  funnel: 'funnel_store',
}

/* The server's resolved set decides; the link's older flag is honoured for a payload that predates it. */
const sectionOn = (payload: LivePayload, key: ReportSectionKey) => {
  const legacy = LEGACY_FLAG[key]

  return sectionShown(payload, key) && (legacy === undefined || payload.sections?.[legacy] !== false)
}

function SectionTitle({ children, action }: { children: string; action?: React.ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h3 className="text-base font-bold tracking-tight text-text-primary">{children}</h3>
      {action}
    </div>
  )
}

function GoTo({ label, onClick, ar, testid }: { label: string; onClick: () => void; ar: boolean; testid: string }) {
  const Arrow = ar ? ArrowLeft : ArrowRight

  return (
    <button
      type="button"
      data-testid={testid}
      onClick={onClick}
      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-brand-600 hover:bg-surface-hover"
    >
      {label}
      <Arrow size={13} aria-hidden />
    </button>
  )
}

function ContentStrip({
  title,
  items,
  testid,
  currency,
  locale,
  onOpen,
  ranked = false,
  action,
  empty,
  columns = 4,
  note,
  basis,
}: {
  basis?: AdsBasis | null
  note?: string | null
  columns?: 3 | 4
  title: string
  items: ReportAd[]
  testid: string
  currency: string
  locale: Locale
  onOpen: (c: ReportAd) => void
  ranked?: boolean
  action?: React.ReactNode
  empty?: string
}) {
  if (items.length === 0 && !empty) return null

  return (
    <section data-testid={testid}>
      <SectionTitle action={action}>{title}</SectionTitle>
      {items.length > 0 && note && <p className="-mt-1 mb-3 text-xs text-text-muted" data-testid={`${testid}-basis`}>{note}</p>}
      {items.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border p-6 text-center text-sm text-text-secondary">{empty}</p>
      ) : (
        <div className={`grid grid-cols-2 gap-3 md:grid-cols-3 ${columns === 4 ? 'xl:grid-cols-4' : ''}`}>
          {items.map((c, i) => (
            <ContentTile key={c.content_key ?? `${c.name}-${i}`} content={c} locale={locale} currency={currency} onOpen={onOpen} rank={ranked ? i + 1 : undefined} rankedBy={ranked ? basis : undefined} />
          ))}
        </div>
      )}
    </section>
  )
}



/**
 * Direct against blended is worth a card only where the two DIFFER — where no spend sits outside the
 * sales path they are one figure, and printing it twice under two names is padding. One rule for the
 * summary and the dashboard, so the two modes cannot disagree about when it appears.
 */
function splitDiffers(payload: LivePayload): boolean {
  const split = payload.objective_performance

  return sectionOn(payload, 'advanced_segmentation') && !!split
    && (Number(split.blended?.spend ?? 0) !== Number(split.direct?.spend ?? 0) || (split.blended?.blended_cpa ?? null) !== (split.direct?.cpa ?? null))
}

/**
 * REPORT-RECOMMENDATION-BLOCKS-001 — the story's last step, the same on both views: the server's
 * client cut, drawn as blocks. The drill-down opens a piece of content this link already carries.
 */
function LiveAttention({ payload, ar, onOpenContent }: { payload: LivePayload; ar: boolean; onOpenContent: (content: ReportAd) => void }) {
  const open = (key: string) => {
    const ad = (payload.ads ?? []).find((a) => a.content_key === key)
    if (ad) onOpenContent(ad)
  }

  return <AttentionBlocks items={payload.attention} ar={ar} onOpenContent={open} />
}

/* ─────────────────────────────── A — Executive summary ─────────────────────────────── */

/**
 * DESIGN-CONSTITUTION-001 — the summary's commerce headline: the STORE's ledger when the link carries it, the website's strip only
 * when there is no store to read (Owner 2026-12-17: «اربطها بالمتجر بدل الموقع»).
 */
function SummaryHeadline({ payload, ar, onOpenWebsite, onOpenStore }: { payload: LivePayload; ar: boolean; onOpenWebsite?: () => void; onOpenStore?: () => void }) {
  const store = (payload as { store_analytics?: { store?: StoreHeadlineData | null } | null }).store_analytics?.store ?? null
  if (store !== null && sectionOn(payload, 'store_analytics') && !partShown(payload, 'store_headline')) return null
  if (store !== null && sectionOn(payload, 'store_analytics')) return <Suspense fallback={null}><StoreHeadline store={store} ar={ar} onOpen={onOpenStore} /></Suspense>

  return <WebsiteStrip payload={payload} ar={ar} onOpen={onOpenWebsite} />
}

export function SummaryView({ payload, reader, currency, locale, onOpenContent, onOpenWebsite, onOpenStore }: Common) {
  /*
   * REPORT-EXECUTIVE-SUMMARY-001 / CLIENT-REPORT-FRAMING-001 — the summary a shared link opens on is
   * the platforms summary with the results around it: platform cards → results board → results over
   * time and by platform → platforms side by side → objectives → best content and content with room
   * to improve → funnel and measurement coverage → optimisation steps. No spend, no campaign.
   */
  return (
    <div className="flex flex-col gap-6">
      {/* REPORT-WEBSITE-TAB-001 — the ONE website headline strip; everything else about the website lives in its own tab. */}
      <SummaryHeadline payload={payload} ar={locale === 'ar'} onOpenWebsite={onOpenWebsite} onOpenStore={onOpenStore} />
      <ExecutiveSummary
        payload={payload}
        reader={reader}
        currency={currency}
        locale={locale}
        onOpenContent={onOpenContent}
        sectionOn={(key) => sectionOn(payload, key)}
      />
    </div>
  )
}

/* ─────────────────────────────── A2 — Standard report ─────────────────────────────── */

/**
 * REPORT-ARCHITECTURE-001 — the STANDARD product: a balanced report a client reads top to bottom.
 *
 * It is its own composition, not the dashboard with blocks removed. The order is the story a client
 * asks for — what happened (four headline figures), what it means (the commentary, FIRST rather than
 * last), how the period moved and which platforms carried it, which objective did what, which content
 * to look at — and it stops there. No tabs, no tables to work in, no pacing, no segmentation, no
 * per-platform drill-down: that depth is the Detailed product's, and it travels only in that payload.
 */
export function StandardView({ payload, reader, currency, locale, onOpenContent, onOpenWebsite, onOpenStore }: Common) {
  const ar = locale === 'ar'

  return (
    <div data-testid="live-mode-standard" className="flex flex-col gap-6">
      <SummaryHeadline payload={payload} ar={ar} onOpenWebsite={onOpenWebsite} onOpenStore={onOpenStore} />
      <LiveKpiBoard payload={payload} reader={reader} ar={ar} keys={kpiKeysFor(payload, reader)} heroOnly />
      {sectionOn(payload, 'recommendations') && (
        <section data-testid="standard-commentary" className="rounded-2xl border border-border bg-surface p-4">
          <SectionTitle>{ar ? 'الخلاصة' : 'What it means'}</SectionTitle>
          <LiveAttention payload={payload} ar={ar} onOpenContent={onOpenContent} />
        </section>
      )}
      <TrendAndDistribution payload={payload} ar={ar} currency={currency} />
      {sectionOn(payload, 'platform_comparison') && partShown(payload, 'platform_table') && (
        <LivePlatformComparison payload={payload} currency={currency} locale={ar ? 'ar' : 'en'} />
      )}
      <LiveCampaignBreakdown payload={payload} currency={currency} ar={ar} />
      {sectionOn(payload, 'objective_breakdown') && (payload.objective_analytics
        ? <ObjectiveAnalyticsSection section={payload.objective_analytics} currency={currency} ar={ar} showContent={false} />
        : <ObjectiveLeaders payload={payload} ar={ar} reader={reader} />)}
      {sectionOn(payload, 'content_performance') && (
        <section className="flex flex-col gap-4">
          {partShown(payload, 'content_best') && <ContentStrip
            title={`${ar ? 'أفضل المحتوى' : 'Best content'}${basisLine(payload.ads_basis, ar) ? ` — ${basisLine(payload.ads_basis, ar)}` : ''}`}
            items={(payload.ads ?? []).slice(0, 6)}
            testid="standard-best-content"
            basis={payload.ads_basis}
            currency={currency}
            locale={locale}
            onOpen={onOpenContent}
            ranked
            columns={3}
            empty={ar ? 'لا محتوى بنتائج قابلة للترتيب في هذه الفترة' : 'No content with rankable results in this period'}
          />}
          {partShown(payload, 'content_weakest') && <ContentStrip
            title={ar ? 'محتوى بفرصة للتحسين' : 'Content with room to improve'}
            items={(payload.ads_weakest ?? []).slice(0, 3)}
            testid="standard-weakest-content"
            currency={currency}
            locale={locale}
            onOpen={onOpenContent}
            columns={3}
          />}
        </section>
      )}
      {sectionOn(payload, 'funnel') && <FunnelSection payload={payload} ar={ar} currency={currency} />}
    </div>
  )
}

/* ─────────────────────────────── B — Performance dashboard ─────────────────────────────── */

export function DashboardView({
  payload,
  reader,
  currency,
  locale,
  onOpenContent,
  goTo,
  canGo = () => true,
  onOpenPlatform,
}: Common & {
  goTo: (mode: 'content' | 'platforms', platform?: string) => void
  /** REPORT-COMPOSITION-CONTROL-001 — a link to a view this link does not offer is not drawn. */
  canGo?: (mode: 'content' | 'platforms') => boolean
  /** REPORT-DRILLDOWN-001 — the comparison's rows open a platform drawer where the link offers it. */
  onOpenPlatform?: (provider: string) => void
}) {
  const ar = locale === 'ar'

  return (
    <div data-testid="live-mode-dashboard" className="flex flex-col gap-5">
      <LiveKpiBoard payload={payload} reader={reader} ar={ar} keys={kpiKeysFor(payload, reader)} />
      {sectionOn(payload, 'trends') && partShown(payload, 'trends_compare') && <LiveTrendsBoard payload={payload} reader={reader} ar={ar} />}
      {sectionOn(payload, 'kpis') && partShown(payload, 'scope_counts') && <LiveScopeCounts payload={payload} ar={ar} />}
      {/* CLIENT-FACING-PRESENTATION-001 — «at what cost» before «where»; shown only where it says something. */}
      {/* OBJECTIVE-PATHS-001 — one total, its split by objective, one card per objective. */}
      {/* Shown where there is more than one objective; one objective is already the KPI board above. */}
      {sectionOn(payload, 'objective_breakdown') && payload.objective_performance?.objective_paths?.mixed && (
        <ObjectivePathCards
          block={payload.objective_performance?.objective_paths}
          locale={locale}
          currency={currency}
          showMoney={!spendHiddenByLink(payload)}
        />
      )}
      {splitDiffers(payload) && <ObjectiveSplit payload={payload} ar={ar} reader={reader} />}
      {/* The charts come before the tables: the reader sees the shape of the period first, then the rows. */}
      <TrendAndDistribution payload={payload} ar={ar} currency={currency} />
      {sectionOn(payload, 'platform_comparison') && partShown(payload, 'platform_table') && (
        <div>
          <LivePlatformComparison
            payload={payload}
            currency={currency}
            locale={ar ? 'ar' : 'en'}
            onOpenPlatform={payload.breakdowns?.platform_drilldown === false ? undefined : onOpenPlatform}
          />
          {canGo('platforms') && (
            <div className="mt-1 flex justify-end">
              <GoTo testid="live-goto-platforms" ar={ar} label={ar ? 'كل منصة على حدة' : 'Each platform on its own'} onClick={() => goTo('platforms')} />
            </div>
          )}
        </div>
      )}
      <LiveCampaignBreakdown payload={payload} currency={currency} ar={ar} />
      {/*
        REPORT-OBJECTIVE-ANALYTICS-001 — the objective section supersedes the per-path leaders: the same
        «strongest and weakest inside an objective», per family rather than per money path, above a
        minimum volume, with content and contribution beside it. A payload built before it falls back.
        Either form is drawn only when the section model says the objective breakdown is visible.
      */}
      {sectionOn(payload, 'objective_breakdown') && (payload.objective_analytics
        ? <ObjectiveAnalyticsSection section={payload.objective_analytics} currency={currency} ar={ar} showContent={sectionOn(payload, 'content_performance')} />
        : <ObjectiveLeaders payload={payload} ar={ar} reader={reader} />)}
      {sectionOn(payload, 'advanced_segmentation') && <BusinessStreamsSection streams={payload.business_streams} coverTotal={payload.business_streams_cover_total === true} currency={currency} ar={ar} />}
      {sectionOn(payload, 'content_performance') && (
        <section className="flex flex-col gap-5">
          {partShown(payload, 'content_best') && (
          <div>
            <SectionTitle action={canGo('content') ? <GoTo testid="live-goto-content" ar={ar} label={ar ? 'كل المحتوى' : 'All content'} onClick={() => goTo('content')} /> : undefined}>
              {ar ? 'أفضل المحتوى' : 'Best content'}
            </SectionTitle>
            <ReportAdsSection
              ads={payload.ads}
              groups={payload.ads_groups}
              currency={currency}
              absentReason={payload.ads_absent_reason}
              level={payload.ads_level}
              reading={payload.ads_reading}
              locale={locale}
              onOpen={onOpenContent}
              /* «Still running» is measured against the period the client is reading, never today. */
              windowEnd={payload.period?.to ?? null}
              restWhere={{ ar: '«المحتوى»', en: 'Content' }}
            />
          </div>
          )}
          {partShown(payload, 'content_weakest') && <ContentStrip
            title={ar ? 'أضعف المحتوى' : 'Weakest content'}
            items={(payload.ads_weakest ?? []).slice(0, 4)}
            testid="live-weakest-content"
            currency={currency}
            locale={locale}
            onOpen={onOpenContent}
          />}

          {/*
            REPORT-FORMAT-HEADING-REMOVED-001 — Owner 2026-12-01 on the Riwaq link: «أداء أنواع المحتوى» stood as a title over
            nothing once CONTENT-FORMAT-ROAS-REMOVED-001 took its body away. The empty heading is gone with it.
          */}
        </section>
      )}
      {sectionOn(payload, 'funnel') && <FunnelSection payload={payload} ar={ar} currency={currency} />}
      {sectionOn(payload, 'detailed_tables') && <LiveDetailTables payload={payload} currency={currency} locale={ar ? 'ar' : 'en'} />}
      {sectionOn(payload, 'budget_pacing') && <Suspense fallback={null}><ClientAttention payload={payload} currency={currency} locale={locale} /></Suspense>}
      {/* REPORT-WEBSITE-TAB-001 — the store's funnel, the site measurement, the store orders and the website reading left the dashboard: they live in the «الموقع» tab, once. */}
      {sectionOn(payload, 'recommendations') && <LiveAttention payload={payload} ar={ar} onOpenContent={onOpenContent} />}
    </div>
  )
}

/* ─────────────────────────────── W — Website ─────────────────────────────── */

/**
 * REPORT-WEBSITE-TAB-001 — «الموقع»: EVERYTHING about the website and the store, once.
 *
 * Key figures (one source per figure), the trend, channels / devices / the website funnel, the attribution match against
 * the ad platforms, why the gap, the classification, the sources / campaign / landing / product tables, then the store's
 * own orders. The website's attribution is its own: never added to a platform figure and never an order-level match.
 * Each part is its own SHOW/HIDE on the server, so a hidden part is absent from the payload and from this page.
 */
export function WebsiteView({ payload, ar }: { payload: LivePayload; ar: boolean }) {
  const ga4Shown = WEBSITE_PARTS.some((p) => ga4PartShown(payload, p))

  return (
    <div data-testid="live-mode-website" className="flex flex-col gap-6">
      <Ga4ReportBlocks payload={payload} ar={ar} />
      {/* The older site reading repeats the tiles above; it stands only where the website reading itself is not carried. */}
      {!ga4Shown && sectionOn(payload, 'site_measurement') && <SiteMeasurementSection payload={payload} ar={ar} />}
      {!websiteHasContent(payload as never) && <p data-testid="website-empty" className="rounded-2xl border border-border bg-surface px-4 py-6 text-center text-sm text-text-muted">{ar ? 'لا بيانات للموقع في هذه الفترة' : 'No website data in this period'}</p>}
    </div>
  )
}

/**
 * STORE-REPORT-TAB-001 (Owner 2026-12-14) — «المتجر»: the store's own tab, apart from the website's. Its own board (the analytics
 * page's: the four large cards, the small cards, the heat map of when people buy, the circles, the basket) and the store funnel.
 * Nothing of the website is drawn here and nothing here is added to a website figure.
 */
export function StoreView({ payload, ar }: { payload: LivePayload; ar: boolean }) {
  const store = sectionOn(payload, 'store_analytics') ? payload.store_analytics?.store ?? null : null

  return (
    <div data-testid="live-mode-store" className="flex flex-col gap-6">
      {(store || hasStoreParts(payload)) && <StoreReportTab store={store} parts={payload} label={ar ? payload.store_analytics?.store?.label_ar ?? 'المتجر' : payload.store_analytics?.store?.label_en ?? 'Store'} ar={ar} spend={typeof payload.totals?.spend === 'number' ? payload.totals.spend : null} promo={{ clicks: typeof payload.totals?.clicks === 'number' ? payload.totals.clicks : null, platforms: (payload.platforms ?? []).map((p) => ({ provider: String(p.provider), spend: typeof p.spend === 'number' ? p.spend : null, claimed: typeof p.conversions === 'number' ? p.conversions : null })) }} />}
      {sectionOn(payload, 'funnel') && <StoreFunnelSection payload={payload} ar={ar} />}
      {!storeHasContent(payload as never) && <p data-testid="store-empty" className="rounded-2xl border border-border bg-surface px-4 py-6 text-center text-sm text-text-muted">{ar ? 'لا طلبات للمتجر في هذه الفترة' : 'No store orders in this period'}</p>}
    </div>
  )
}

/* ─────────────────────────────── shared: pending / failed of a narrowed load ─────────────────────────────── */

export function LoadGate({ load, ar, children }: { load: LiveLoad; ar: boolean; children: (payload: LivePayload) => React.ReactNode }) {
  if (load.state === 'pending') {
    return <div data-testid="live-view-pending" aria-busy="true" className="h-64 animate-pulse rounded-2xl bg-surface-secondary" />
  }
  if (load.state === 'failed') {
    return (
      <p data-testid="live-view-failed" className="rounded-2xl border border-border bg-surface p-6 text-center text-sm text-text-secondary">
        {load.message || (ar ? 'تعذّر تحميل هذه البيانات.' : 'These figures could not be loaded.')}
      </p>
    )
  }

  return (
    <div className={load.refreshing ? 'pointer-events-none opacity-60 transition-opacity' : 'transition-opacity'}>
      {children(load.payload)}
    </div>
  )
}

/** The platforms a link actually carries figures for, largest spend first. */
export function platformsOf(payload: LivePayload): string[] {
  const ordered = [...(payload.platforms ?? [])]
    .sort((a, b) => Number(b.spend ?? 0) - Number(a.spend ?? 0))
    .map((p) => canonicalPlatform(p.provider))
    .filter((p, i, all) => all.indexOf(p) === i)
  // PLATFORM-ORDER-002 — Owner 2026-11-18: the product's order always (سناب · تيك توك · ميتا · جوجل · إكس · لينكدإن · ChatGPT), not by spend.
  return sortPlatforms(ordered)
}

/* ─────────────────────────────── C — Platform breakdown ─────────────────────────────── */

export function PlatformsView({
  whole,
  reader,
  currency,
  locale,
  onOpenContent,
  platform,
  onPlatform,
  narrowed,
  goToContent,
}: Omit<Common, 'payload'> & {
  whole: LivePayload
  platform: string | null
  onPlatform: (p: string) => void
  narrowed: LiveLoad
  /** Absent when the link does not offer the Content view (REPORT-COMPOSITION-CONTROL-001). */
  goToContent?: (platform: string) => void
}) {
  const ar = locale === 'ar'
  const platforms = platformsOf(whole)
  const wholeRows = whole.platforms ?? []
  /*
   * LIVE-LINK-IDLE-PLATFORM-001 — a platform the link carries but that has sent no figures yet (a freshly linked ChatGPT account)
   * is a card that says so, not an absence: the reader is told it is connected and has nothing to report, not left to wonder.
   */
  const idle = (whole.available?.providers ?? []).map((p) => canonicalPlatform(p)).filter((p, i, all) => !platforms.includes(p) && all.indexOf(p) === i)
  const totalSpend = wholeRows.reduce((a, p) => a + Number(p.spend ?? 0), 0)
  const totalResults = wholeRows.reduce((a, p) => a + Number(p.conversions ?? 0), 0)
  const words = resultWords(whole, ar)

  if (platforms.length === 0) {
    return (
      <p data-testid="live-mode-platforms" className="rounded-2xl border border-dashed border-border p-10 text-center text-sm text-text-secondary">
        {ar ? 'لا توجد أرقام لأي منصة في هذه الفترة.' : 'No platform has figures in this period.'}
      </p>
    )
  }

  return (
    <div data-testid="live-mode-platforms" className="flex flex-col gap-5">
      {/* The SAME market board the analytics Platforms tab draws (PerformanceMarketBoard): metric chips with movement, contribution strip, ranking and one line per platform. */}
      {partShown(whole, 'platforms_market') && <Suspense fallback={null}><PerformanceMarketReport ar={ar} whole={whole} rows={wholeRows} /></Suspense>}
      <div role="tablist" aria-label={ar ? 'المنصات' : 'Platforms'} className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {idle.map((p) => (
          <div key={p} data-testid={`live-platform-idle-${p}`} className="min-w-0 overflow-hidden rounded-2xl border border-dashed border-border bg-surface">
            <span className="block h-1.5" style={{ background: platformColor(p) }} aria-hidden />
            <span className="flex flex-col gap-1 p-3">
              <span className="flex min-w-0 text-sm font-bold text-text-primary"><ProviderName provider={p} locale={locale === 'ar' ? 'ar' : 'en'} size={20} /></span>
              <span className="inline-flex w-fit rounded-full bg-surface-secondary px-2 py-0.5 text-xs font-semibold text-text-secondary">{ar ? 'لا صرف بعد' : 'No spend yet'}</span>
            </span>
          </div>
        ))}
        {platforms.map((p) => {
          const row = wholeRows.find((r) => canonicalPlatform(r.provider) === p)
          const share = totalSpend > 0 && row ? Number(row.spend ?? 0) / totalSpend : null
          const selected = p === platform

          return (
            <button
              key={p}
              type="button"
              role="tab"
              aria-selected={selected}
              data-testid={`live-platform-card-${p}`}
              onClick={() => onPlatform(p)}
              className={`min-w-0 overflow-hidden rounded-2xl border bg-surface text-start transition-colors ${selected ? 'border-brand-500 ring-2 ring-brand-500/30' : 'border-border hover:border-brand-400'}`}
            >
              <span className="block h-1.5" style={{ background: platformColor(p) }} aria-hidden />
              <span className="flex flex-col gap-1 p-3">
                <span className="flex min-w-0 text-sm font-bold text-text-primary"><ProviderName provider={p} locale={locale === 'ar' ? 'ar' : 'en'} size={20} /></span>
                {/* REPORT-FILTERS-FUNCTIONAL-001 — a row that carries no spend (not chosen) prints no line of it. */}
                {!(row && !('spend' in row)) && (
                <span className="tnum break-words text-lg font-extrabold text-text-primary">
                  <Num>{row ? liveRowMoney(row as unknown as MoneyTotals, 'spend', currency) : '—'}</Num>
                </span>
                )}
                {row && moneyParts(row as unknown as MoneyTotals, 'spend') !== null && (
                  <PendingConversionChip currency={moneyParts(row as unknown as MoneyTotals, 'spend')?.originalCurrency ?? null} ar={ar} />
                )}
                <span className="tnum truncate text-xs text-text-secondary">
                  {/* RESULT-EVENTS-001 — the platform's DEFINED result under the link's own name; never its generic conversion (TikTok's 1,126 were page views). */}
                  {words.shown && (
                    <>
                      <Num>{(() => { const v = whole.results?.by_platform?.[p]?.results; return v === null || v === undefined ? (ar ? 'غير متاح' : 'Not available') : Number(v).toLocaleString('en-US') })()}</Num>
                      {' '}{words.result}
                    </>
                  )}
                </span>
                {share !== null && (
                  <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-surface-secondary" aria-label={ar ? 'حصة الإنفاق' : 'Share of spend'}>
                    <span className="block h-full rounded-full" style={{ width: `${Math.round(share * 100)}%`, background: platformColor(p) }} />
                  </span>
                )}
              </span>
            </button>
          )
        })}
      </div>

      {/* AUDIENCE-001 — the audience parts the server resolved for this link (absent = hidden or no data). */}
      {hasAudienceParts(whole) && (
        <Suspense fallback={null}>
          <AudienceReportBlocks payload={whole as unknown as AudienceParts} locale={ar ? 'ar' : 'en'} />
        </Suspense>
      )}

      {platform && (
        <LoadGate load={narrowed} ar={ar}>
          {(one) => (
            <PlatformDetail
              platform={platform}
              payload={one}
              wholeRow={wholeRows.find((r) => canonicalPlatform(r.provider) === platform)}
              totalSpend={totalSpend}
              totalResults={totalResults}
              reader={reader}
              currency={currency}
              locale={locale}
              onOpenContent={onOpenContent}
              goToContent={goToContent}
            />
          )}
        </LoadGate>
      )}
    </div>
  )
}

function PlatformDetail({
  platform,
  payload,
  wholeRow,
  totalSpend,
  totalResults: _totalResults,
  reader,
  currency,
  locale,
  onOpenContent,
  goToContent,
}: Common & {
  platform: string
  wholeRow: LivePayload['platforms'][number] | undefined
  totalSpend: number
  totalResults: number
  /** Absent when the link does not offer the Content view (REPORT-COMPOSITION-CONTROL-001). */
  goToContent?: (platform: string) => void
}) {
  const ar = locale === 'ar'
  const { spendChartable } = useSpendCharting(payload, currency)
  const spendShare = totalSpend > 0 && wholeRow ? Number(wholeRow.spend ?? 0) / totalSpend : null
  // NASEL 2026-10-29 — the platform's share of the resolver's result (native leads), or none; never of generic conversions.
  const words = resultWords(payload, ar)
  const nativeTotal = payload.results?.leads?.native ?? null
  const nativeHere = payload.results?.leads?.native_by_platform?.[platform] ?? null
  const resultShare = words.series?.key === 'form_leads'
    ? (nativeTotal !== null && nativeTotal > 0 && nativeHere !== null ? nativeHere / nativeTotal : null)
    : null
  const name = providerLabel(platform, locale)

  return (
    <section data-testid={`live-platform-view-${platform}`} className="flex flex-col gap-5">
      <h2 className="flex items-center gap-2 text-xl font-extrabold text-text-primary">
        <span className="inline-block h-3 w-3 rounded-full" style={{ background: platformColor(platform) }} aria-hidden />
        {name}
      </h2>

      <LiveKpiBoard payload={payload} reader={reader} ar={ar} keys={kpiKeysFor(payload, reader)} />

      <div className="grid gap-3 lg:grid-cols-3 [&>*]:min-w-0">
        {sectionOn(payload, 'trends') && (
        <ChartCard title={ar ? 'الأداء بمرور الوقت' : 'Performance over time'} className="lg:col-span-2">
          <div data-testid="live-platform-trend">
            <MetricLineChart
              data={payload.timeseries ?? []}
              currency={currency}
              height={220}
              rightAxisFor={words.series?.key ?? 'clicks'}
              series={[
                ...(spendChartable ? [{ key: 'spend', name: ar ? 'الإنفاق' : 'Spend', color: platformColor(platform), kind: 'money' as const }] : []),
                ...(spendChartable ? [] : [{ key: 'clicks', name: ar ? 'النقرات' : 'Clicks', color: 'var(--info)', kind: 'num' as const }]),
                ...(words.series ? [{ key: words.series.key, name: words.series.name, color: 'var(--purple)', kind: 'num' as const }] : []),
              ]}
            />
          </div>
        </ChartCard>
        )}
        {/* REPORT-FILTERS-FUNCTIONAL-001 — no share to state when the row carries no spend and the result has none: no card of a dash. */}
        {!(wholeRow && !('spend' in wholeRow) && resultShare === null) && (
        <ChartCard title={ar ? `حصة ${name} من الإجمالي` : `${name}’s share of the total`}>
          <div data-testid="live-platform-shares" className="flex flex-wrap items-center justify-around gap-4 py-2">
            {spendShare !== null && <ProgressRing value={spendShare} sublabel={ar ? 'من الإنفاق' : 'of spend'} size={116} />}
            {resultShare !== null && <ProgressRing value={resultShare} sublabel={ar ? `من ${words.series?.name ?? words.result}` : `of ${words.series?.name ?? words.result}`} size={116} tone="success" />}
            {spendShare === null && resultShare === null && <span className="text-sm text-text-muted">—</span>}
          </div>
          {wholeRow && words.shown && (
            <p className="tnum mt-2 text-center text-xs text-text-secondary">
              {words.cost}: <Num>{(() => { const c = payload.results?.by_platform?.[platform]?.cost; return c === null || c === undefined ? (ar ? 'غير متاح' : 'Not available') : reader.asExactMoney(c) })()}</Num>
            </p>
          )}
        </ChartCard>
        )}
      </div>

      {sectionOn(payload, 'content_performance') && (
        <>
          {partShown(payload, 'content_best') && <ContentStrip
            title={ar ? `أفضل محتوى على ${name}` : `Best content on ${name}`}
            items={(payload.ads ?? []).slice(0, 4)}
            testid="live-platform-best-content"
            currency={currency}
            locale={locale}
            onOpen={onOpenContent}
            ranked
            note={basisLine(payload.ads_basis, ar)}
            basis={payload.ads_basis}
            action={goToContent ? <GoTo testid="live-platform-goto-content" ar={ar} label={ar ? 'كل محتوى المنصة' : 'All content on this platform'} onClick={() => goToContent(platform)} /> : undefined}
            empty={ar ? 'لا يوجد محتوى بأرقام على هذه المنصة في هذه الفترة.' : 'No content with figures on this platform in this period.'}
          />}
          {partShown(payload, 'content_weakest') && <ContentStrip
            title={ar ? `أضعف محتوى على ${name}` : `Weakest content on ${name}`}
            items={(payload.ads_weakest ?? []).slice(0, 4)}
            testid="live-platform-weakest-content"
            currency={currency}
            locale={locale}
            onOpen={onOpenContent}
          />}
        </>
      )}
    </section>
  )
}

/* ─────────────────────────────── D — Content drilldown ─────────────────────────────── */

const PAGE = 24

export function ContentView({
  whole,
  currency,
  locale,
  onOpenContent,
  onOpenGroup,
  platform,
  onPlatform,
  narrowed,
}: Omit<Common, 'payload' | 'reader'> & {
  whole: LivePayload
  platform: string | null
  onPlatform: (p: string | null) => void
  narrowed: LiveLoad
  /** CONTENT-GROUP-AGGREGATE-001 — several ads read as one content (by name, or picked by hand). */
  onOpenGroup?: OpenGroup
}) {
  const ar = locale === 'ar'
  // Without the comparison rows, the platforms the link covers still name the tabs.
  const fromRows = platformsOf(whole)
  const platforms = fromRows.length > 0 ? fromRows : (whole.available?.providers ?? []).map(canonicalPlatform).filter((p, i, all) => all.indexOf(p) === i)

  return (
    <div data-testid="live-mode-content" className="flex flex-col gap-5">
      <div role="tablist" aria-label={ar ? 'المنصة' : 'Platform'} className="flex flex-wrap gap-1.5">
        {[null, ...platforms].map((p) => {
          const selected = p === platform

          return (
            <button
              key={p ?? 'all'}
              type="button"
              role="tab"
              aria-selected={selected}
              data-testid={`live-content-platform-${p ?? 'all'}`}
              onClick={() => onPlatform(p)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-sm font-semibold transition-colors ${selected ? 'border-transparent bg-brand-600 text-white' : 'border-border text-text-secondary hover:bg-surface-hover'}`}
            >
              {p ? <ProviderName provider={p} locale={locale === 'ar' ? 'ar' : 'en'} size={16} /> : (ar ? 'كل المنصات' : 'All platforms')}
            </button>
          )
        })}
      </div>

      {platform === null
        ? <ContentBody payload={whole} currency={currency} locale={locale} onOpenContent={onOpenContent} onOpenGroup={onOpenGroup} />
        : (
          <LoadGate load={narrowed} ar={ar}>
            {(one) => <ContentBody payload={one} currency={currency} locale={locale} onOpenContent={onOpenContent} onOpenGroup={onOpenGroup} />}
          </LoadGate>
        )}
    </div>
  )
}

function ContentBody({ payload, currency, locale, onOpenContent, onOpenGroup }: Omit<Common, 'reader'> & { onOpenGroup?: OpenGroup }) {
  const ar = locale === 'ar'
  // CONTENT-GROUP-AGGREGATE-001 — a pick mode on «كل المحتوى»: tiles toggle instead of opening, and the picked ads open as one.
  const [picking, setPicking] = useState(false)
  const [picked, setPicked] = useState<ReportAd[]>([])
  const isPicked = (c: ReportAd) => picked.some((p) => (p.content_key ?? p.name) === (c.content_key ?? c.name))
  const togglePick = (c: ReportAd) => setPicked((list) => (isPicked(c) ? list.filter((p) => (p.content_key ?? p.name) !== (c.content_key ?? c.name)) : [...list, c]))
  const [shown, setShown] = useState(PAGE)

  // CONTENT-EXPLORER-001 — search, order, filters and the reading all work on the rows the link already carries (and so obey its date window).
  const rows = useMemo(() => (payload.ads_roster ?? []).map(asContent), [payload])
  // REPORT-FILTERS-FUNCTIONAL-001 — an order by a figure the link does not carry (or no row carries) is not offered.
  // CONTENT-SORT-OBJECTIVE-001 — and by the report's objective: a lead-generation report orders by its «النتائج», with no orders or return.
  const available = useMemo(() => sortKeysFor(payload, rows), [payload, rows])
  const explorer = useContentExplorer(rows, available)
  const all = explorer.visible

  if (!sectionOn(payload, 'content_performance')) {
    return <p className="rounded-2xl border border-dashed border-border p-10 text-center text-sm text-text-secondary">{ar ? 'هذا الرابط لا يعرض المحتوى.' : 'This link does not show content.'}</p>
  }

  const inScope = payload.creatives_in_scope ?? rows.length

  return (
    <div className="flex flex-col gap-5">
      {/* CONTENT-FORMAT-COMPARISON-001 — «مقارنة أنواع المحتوى» lives in the «المحتوى» tab only; drawn where the server named it. */}
      <FormatComparisonReportBlock payload={payload} ar={ar} />
      {partShown(payload, 'content_best') && <ContentStrip
        title={ar ? 'الأفضل أداءً' : 'Best performing'}
        items={(payload.ads ?? []).slice(0, 4)}
        testid="live-content-best"
        currency={currency}
        locale={locale}
        onOpen={onOpenContent}
        ranked
      />}
      {partShown(payload, 'content_weakest') && <ContentStrip
        title={ar ? 'الأضعف أداءً' : 'Weakest performing'}
        items={(payload.ads_weakest ?? []).slice(0, 4)}
        testid="live-content-weakest"
        currency={currency}
        locale={locale}
        onOpen={onOpenContent}
      />}

      {/* CONTENT-GROUPS-SETTING-001 — «المحتوى في كل المنصات» is its own switch in the report settings, under «المحتوى». */}
      {onOpenGroup && sectionOn(payload, 'content_groups') && <Suspense fallback={null}><ContentGroupStrip rows={rows} currency={currency} ar={ar} onOpen={onOpenGroup} /></Suspense>}

      {partShown(payload, 'content_all') && (
      <section data-testid="live-content-all">
        <SectionTitle
          action={(
            <div className="flex items-center gap-2">
            {onOpenGroup && (
              <button
                type="button"
                data-testid="live-content-pick"
                aria-pressed={picking}
                onClick={() => { setPicking((v) => !v); setPicked([]) }}
                className={`rounded-lg border px-2 py-1 text-xs font-semibold ${picking ? 'border-brand-600 bg-brand-600 text-white' : 'border-border text-text-secondary hover:bg-surface-hover'}`}
              >
                {picking ? (ar ? 'إلغاء التحديد' : 'Cancel') : (ar ? 'تحديد للإجمالي' : 'Pick for a total')}
              </button>
            )}
            </div>
          )}
        >
          {ar ? 'كل المحتوى' : 'All content'}
        </SectionTitle>
        <p data-testid="live-content-count" className="tnum -mt-2 mb-3 text-xs text-text-muted">
          <Num>{ar ? `${inScope} محتوى في هذه الفترة` : `${inScope} pieces of content in this period`}</Num>
        </p>
        <Suspense fallback={null}>
        <ContentExplorerToolbar rows={rows} available={available} state={explorer.state} setState={(fn) => { explorer.setState(fn); setShown(PAGE) }} shown={all.length} ar={ar} />
        </Suspense>
        {all.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border p-10 text-center text-sm text-text-secondary">
            {ar ? 'لم يُعرض أي محتوى في هذه الفترة.' : 'No content ran in this period.'}
          </p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
              {all.slice(0, shown).map((c, i) => (
                picking
                  ? (
                    /*
                      CONTENT-PICK-LAYOUT-001 — the wrapper is the grid cell: `grid min-w-0` lets the tile fill it and shrink with
                      it. A plain block wrapper sized itself to the tile's untruncated name, so pick mode pushed every tile past
                      the screen (page 1,259px wide on a 444px window) and cut its figures.
                    */
                    <div key={c.content_key ?? `${c.name}-${i}`} data-testid="live-content-pickable" data-picked={isPicked(c)} className={`relative grid min-w-0 rounded-2xl ${isPicked(c) ? 'ring-2 ring-brand-600' : ''}`}>
                      <ContentTile content={c} locale={locale} currency={currency} onOpen={togglePick} />
                      {c.content_key && (
                        <span aria-hidden className={`pointer-events-none absolute end-2 top-2 flex size-6 items-center justify-center rounded-full border-2 ${isPicked(c) ? 'border-brand-600 bg-brand-600 text-white' : 'border-white bg-black/40 text-transparent'}`}>
                          <Check size={14} strokeWidth={3} />
                        </span>
                      )}
                    </div>
                  )
                  : <ContentTile key={c.content_key ?? `${c.name}-${i}`} content={c} locale={locale} currency={currency} onOpen={onOpenContent} />
              ))}
            </div>
            {picking && (
              <div data-testid="live-content-pick-bar" className="sticky bottom-3 z-10 mt-3 flex items-center justify-between gap-3 rounded-2xl border border-border bg-surface px-4 py-2">
                <span className="tnum text-sm font-semibold text-text-primary"><Num>{ar ? `${picked.length} محدد` : `${picked.length} picked`}</Num></span>
                <button
                  type="button"
                  data-testid="live-content-pick-total"
                  disabled={picked.length < 2}
                  onClick={() => onOpenGroup?.(picked, ar ? 'الإجمالي المحدد' : 'Picked total')}
                  className="rounded-xl bg-brand-600 px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-40"
                >
                  {ar ? 'الإجمالي' : 'Total'}
                </button>
              </div>
            )}
            {shown < all.length && (
              <div className="mt-3 flex justify-center">
                <button
                  type="button"
                  data-testid="live-content-more"
                  onClick={() => setShown((n) => n + PAGE)}
                  className="rounded-xl border border-border px-4 py-2 text-sm font-semibold text-text-secondary hover:bg-surface-hover"
                >
                  <Num>{ar ? `عرض المزيد (${all.length - shown})` : `Show more (${all.length - shown})`}</Num>
                </button>
              </div>
            )}
          </>
        )}
      </section>
      )}
    </div>
  )
}
