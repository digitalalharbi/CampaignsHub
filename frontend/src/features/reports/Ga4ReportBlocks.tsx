import { ArrowUpLeft, ArrowUpRight, Globe } from 'lucide-react'
import type { DailyPoint } from '@/features/analytics/AttributionBoard'
import { lazyWithReload } from '@/lib/chunkReload'
import { Badge } from '@/components/ui/Badge'
import { FixedPageTable } from '@/components/ui/FixedPageTable'
import { Num } from '@/components/ui/Num'
import { Ga4Acquisition, Ga4Gap, Ga4Series, Ga4Tiles, KPI_LABEL, kpiText, productColumns, sessionColumns } from '@/features/analytics/ga4/Ga4StoreView'
import type { Ga4AcquisitionSection, Ga4GapSection, Ga4OverviewSection, Ga4TablesSection, StoreProductRow, StoreSessionRow, StoreTableKey } from '@/features/analytics/ga4/storeTypes'
import { AttributionMatchBlock } from '@/features/analytics/ga4/Ga4MatchBlock'
import { SiteHighlights, type SiteHighlightsData } from '@/features/analytics/ga4/SiteHighlights'
import type { ClassificationRow, GapReasonsPayload, MatchPayload } from '@/features/analytics/ga4/matchTypes'
import { ChartCard } from '@/features/analytics/charts'
import { money, num, percent } from '@/features/analytics/format'
import { Suspense, useState, type ComponentProps, type ComponentType } from 'react'
import type { FixedColumn } from '@/components/ui/FixedPageTable'
import { frozenBeforeWebsiteTab, hasStoreParts, sectionShown, type ReportSectionKey, type WithReportSections } from './reportSections'
import type * as Visuals from './WebsiteVisuals'

/*
 * The website visuals load in their own chunk, only when a website part is drawn: inside the shared
 * report's first download they put `/r/` over its bundle budget (src/build/bundleBudget.ts). The
 * print route waits for the same chunk (`loadWebsiteVisuals`) before it signals readiness.
 */
export const loadWebsiteVisuals = () => import('./WebsiteVisuals')

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function deferred<P extends Record<string, any>>(pick: (m: typeof Visuals) => ComponentType<P>, minHeight: number) {
  const Lazy = lazyWithReload(() => loadWebsiteVisuals().then((m) => ({ default: pick(m) })))
  return function Deferred(props: P) {
    return <Suspense fallback={<div aria-hidden style={{ minHeight }} />}><Lazy {...(props as ComponentProps<typeof Lazy>)} /></Suspense>
  }
}

const CompactTiles = deferred((m) => m.CompactTiles, 96)
const AttributionVisual = deferred((m) => m.AttributionVisual, 240)
const GapStory = deferred((m) => m.GapStory, 240)
const TablesVisual = deferred((m) => m.TablesVisual, 240)
const AcquisitionVisual = deferred((m) => m.AcquisitionVisual, 320)
const ClassificationVisual = deferred((m) => m.ClassificationVisual, 240)
// SITE-SOURCES-BOARD-001 — the website's order sources, the analytics tab's own board, in its own chunk like the visuals above.
const SiteSourcesBoard = lazyWithReload(() => import('@/features/analytics/ga4/SiteSourcesBoard'))
function SourcesBoard(props: ComponentProps<typeof SiteSourcesBoard>) {
  return <Suspense fallback={<div aria-hidden style={{ minHeight: 320 }} />}><SiteSourcesBoard {...props} /></Suspense>
}
/** The board needs the server's order groups; a reading saved before they existed keeps its earlier picture. */
function hasSources(a: MatchPayload | null | undefined): boolean {
  return Boolean(a?.sources && a.sources.total.purchases > 0)
}

/**
 * GA4-REPORT-SECTIONS-001 — the store reading inside a report: the live link and the saved report
 * draw the same four parts with the same components Analytics uses.
 *
 * A part is drawn only when the server resolved it as shown AND sent its data: a hidden part's data
 * is absent from the payload, and an older snapshot that never had the part gains nothing. What a
 * client may read was decided on the server (no campaigns table, no spend, money nulled where the
 * link hides revenue); nothing here adds a GA4 figure to a platform's.
 */
export interface WithGa4Sections extends WithReportSections {
  ga4_overview?: (Ga4OverviewSection & { revenue_hidden?: boolean }) | null
  ga4_acquisition?: Ga4AcquisitionSection | null
  ga4_platform_gap?: Ga4GapSection | null
  ga4_tables?: Ga4TablesSection | null
  ga4_attribution?: MatchPayload | null
  ga4_pulse?: { currency: string | null; usd: unknown; period: { from: string; to: string }; kpis: Ga4OverviewSection['kpis']; funnel: Ga4AcquisitionSection['funnel'] } | null
  ga4_classification?: { currency: string | null; groups: Record<string, { total: number; rows: ClassificationRow[] }> } | null
  ga4_products?: { currency: string | null; table: { rows: StoreProductRow[]; total: number } } | null
  ga4_gap_reasons?: GapReasonsPayload | null
  /** SITE-HIGHLIGHTS-001 — the website's days, visitors, countries and landing pages. */
  ga4_highlights?: (SiteHighlightsData & { period?: { from: string; to: string } }) | null
}

export const GA4_PARTS = ['ga4_overview', 'ga4_acquisition', 'ga4_highlights', 'ga4_attribution', 'ga4_platform_gap', 'ga4_gap_reasons', 'ga4_classification', 'ga4_tables', 'ga4_products', 'ga4_pulse'] as const
export type Ga4Part = (typeof GA4_PARTS)[number]

/** REPORT-WEBSITE-TAB-001 — the parts the «الموقع» tab draws, in its order. The pulse is the one headline strip of the summary, never here. */
export const WEBSITE_PARTS: readonly Ga4Part[] = ['ga4_overview', 'ga4_acquisition', 'ga4_highlights', 'ga4_attribution', 'ga4_platform_gap', 'ga4_gap_reasons', 'ga4_classification', 'ga4_tables', 'ga4_products']

/** Stricter than `sectionShown`: the server must have NAMED the part, and sent it. */
export function ga4PartShown(payload: WithGa4Sections | null | undefined, part: Ga4Part): boolean {
  const list = payload?.report_sections

  return Array.isArray(list) && (list as string[]).includes(part) && sectionShown(payload, part as ReportSectionKey) && payload?.[part] != null
}

/** Is there anything for the «الموقع» tab to show? Any website part the server sent, or the store orders / site measurement sections. */
export function websiteHasContent(payload: (WithGa4Sections & { site_measurement?: unknown; store_analytics?: unknown; store_funnel?: unknown }) | null | undefined): boolean {
  if (!payload) return false

  return WEBSITE_PARTS.some((p) => ga4PartShown(payload, p))
    || (sectionShown(payload, 'site_measurement') && payload.site_measurement != null)
}

/**
 * STORE-REPORT-TAB-001 — is there anything for the «المتجر» tab to show? The store's own block or its funnel. The website tab no
 * longer counts these: the store is its own tab and the two are never drawn together.
 */
export function storeHasContent(payload: (WithGa4Sections & { store_analytics?: { store?: unknown } | null; store_funnel?: unknown; store_attribution?: unknown; store_customers?: unknown; store_match?: unknown; store_trail?: unknown; store_journey?: unknown }) | null | undefined): boolean {
  if (!payload) return false

  // STORE-REPORT-SECTIONS-001 — the store's match, customers and order grades are parts of this tab too.
  return (sectionShown(payload, 'store_analytics') && payload.store_analytics?.store != null)
    || (sectionShown(payload, 'funnel') && payload.store_funnel != null)
    || hasStoreParts(payload)
}

export function Ga4ReportBlocks({ payload, ar, parts = WEBSITE_PARTS, pageSize = 8, bare = false }: { payload: WithGa4Sections; ar: boolean; parts?: readonly Ga4Part[]; pageSize?: number; bare?: boolean }) {
  const shown = parts.filter((p) => ga4PartShown(payload, p))
  if (shown.length === 0) return null
  const overview = shown.includes('ga4_overview') ? payload.ga4_overview : null
  const acquisition = shown.includes('ga4_acquisition') ? payload.ga4_acquisition : null
  const attribution = shown.includes('ga4_attribution') ? payload.ga4_attribution : null
  /*
   * One comparison and one product table, never two. The attribution match IS the website set beside each ad platform (claimed,
   * measured, the gap, the indirect-path chips), so the older website-vs-platforms card stands only where the match is not
   * drawn; the products have their own part, so the sources table drops its products tab when that part is drawn.
   */
  const gap = shown.includes('ga4_platform_gap') && !attribution ? payload.ga4_platform_gap : null
  const productsDrawn = shown.includes('ga4_products')
  const tables = shown.includes('ga4_tables') ? withoutProducts(payload.ga4_tables, productsDrawn) : null
  const classification = shown.includes('ga4_classification') ? payload.ga4_classification : null
  const products = shown.includes('ga4_products') ? payload.ga4_products : null
  const reasons = shown.includes('ga4_gap_reasons') ? payload.ga4_gap_reasons : null
  const highlights = shown.includes('ga4_highlights') ? payload.ga4_highlights : null

  return (
    <section data-testid="report-ga4" className="flex min-w-0 flex-col gap-4">
      {!bare && (
        <header className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-extrabold tracking-tight text-text-primary">{ar ? 'الموقع' : 'Website'}</h2>
          <Badge tone="info" data-testid="website-not-summed">{ar ? 'القياس الرقمي · لا يُجمع مع المنصات' : 'Digital measurement · never added to platforms'}</Badge>
        </header>
      )}
      {overview && (
        <div data-testid="report-ga4-overview" className="flex min-w-0 flex-col gap-4">
          {/* WEBSITE-VISUAL-001 (Owner 2026-11-22) — small tiles, visits then sales, six to a row; then the chart. */}
          <CompactTiles kpis={overview.kpis} ar={ar} />
          <Ga4Series series={overview.series} currency={overview.currency} ar={ar} />
        </div>
      )}
      {acquisition && <div data-testid="report-ga4-acquisition" className="min-w-0"><AcquisitionVisual channels={acquisition.channels} devices={acquisition.devices} channelsMeta={acquisition.channels_meta} devicesMeta={acquisition.devices_meta} funnel={acquisition.funnel} ar={ar} /></div>}
      {highlights && <div data-testid="report-ga4-highlights" className="min-w-0"><SiteHighlights data={highlights} ar={ar} /></div>}
      {/*
        SITE-SOURCES-BOARD-001 (Owner 2026-12-22 23:49–23:53) — the website tab reads like the store tab: where the website's orders came
        from and each platform against the website, in the analytics tab's own board. Its parts that name platforms are their own
        switches («طلبات الموقع حسب المنصة», «المنصات مقابل الموقع»), cut on the server. One comparison: where the board is drawn, the
        older «why the gap» picture is not drawn beside it.
      */}
      {attribution && <div data-testid="report-ga4-attribution" className="min-w-0">{hasSources(attribution) ? <SourcesBoard data={attribution} ar={ar} /> : <AttributionVisual data={attribution} ar={ar} pageSize={pageSize} basis={basisOf(payload)} daily={dailyOf(payload)} />}</div>}
      {gap && <div data-testid="report-ga4-gap" className="min-w-0"><Ga4Gap gap={gap} ar={ar} /></div>}
      {reasons && !hasSources(attribution) && <div data-testid="report-ga4-reasons" className="min-w-0"><GapStory data={reasons} ar={ar} platforms={platformsOf(payload)} /></div>}
      {classification && <div data-testid="report-ga4-classification" className="min-w-0"><ClassificationVisual groups={classification.groups} ar={ar} table={(g) => <ClassificationTable data={classification} group={g} ar={ar} pageSize={pageSize} />} /></div>}
      {tables && <div data-testid="report-ga4-tables" className="min-w-0"><TablesVisual tables={tables.tables} currency={tables.currency} ar={ar} pageSize={pageSize} /></div>}
      {products && <div data-testid="report-ga4-products" className="min-w-0"><TablesVisual testId="ga4-products-visual" title={ar ? 'المنتجات' : 'Products'} tables={{ products: products.table }} currency={products.currency} ar={ar} pageSize={pageSize} /></div>}
    </section>
  )
}

/**
 * WEBSITE-VISUAL-004 — what the attribution reading judges against: the store's orders when the store is connected, else the website's;
 * the report's spend when the report is in dollars (the website's revenue arrives in dollars); the website's revenue in dollars.
 */
/**
 * ATTRIBUTION-BOARD-001 — the daily orders of the two sources a report carries: what the platforms reported (`timeseries`
 * conversions) and what the website measured (`ga4_overview.series` purchases). A day a source did not state stays null, never zero.
 */
export function dailyOf(payload: WithGa4Sections): DailyPoint[] {
  const p = payload as WithGa4Sections & { timeseries?: Array<{ date: string; conversions?: number | null }> | null }
  const by = new Map<string, DailyPoint>()
  const at = (date: string) => { let d = by.get(date); if (!d) { d = { date, platform: null, site: null, store: null }; by.set(date, d) } return d }
  for (const r of Array.isArray(p.timeseries) ? p.timeseries : []) at(r.date).platform = typeof r.conversions === 'number' ? r.conversions : null
  for (const r of Array.isArray(p.ga4_overview?.series) ? p.ga4_overview!.series : []) at(r.date).site = typeof r.purchases === 'number' ? r.purchases : null

  return [...by.values()].sort((a, b) => a.date.localeCompare(b.date))
}

export function basisOf(payload: WithGa4Sections): Visuals.AttributionBasis {
  const p = payload as WithGa4Sections & { store_analytics?: { store?: { orders?: { live?: number } } | null } | null; totals?: { spend?: number | null } | null; currency?: string | null }
  const kpi = (k: string) => payload.ga4_overview?.kpis?.find((x) => x.key === k)
  const store = p.store_analytics?.store?.orders?.live
  const site = kpi('transactions')?.current

  return {
    orders: store != null ? store : site ?? null,
    ordersSource: store != null ? 'store' : 'site',
    spendUsd: p.currency === 'USD' && p.totals?.spend != null ? p.totals.spend : null,
    revenueUsd: kpi('revenue')?.current_usd ?? null,
  }
}

/** The ad platforms this report's website reading compares against, for the «one order, several platforms» picture. */
function platformsOf(payload: WithGa4Sections): string[] {
  return (payload.ga4_attribution?.platforms ?? []).map((p) => p.platform)
}

/** The tables part without its products table where the products part is drawn too. */
export function withoutProducts(part: WithGa4Sections['ga4_tables'], drop: boolean): WithGa4Sections['ga4_tables'] {
  if (!part || !drop || !part.tables?.products) return part
  const { products: _products, ...rest } = part.tables

  return { ...part, tables: rest }
}

/**
 * REPORT-WEBSITE-TAB-001 — the ONE headline strip the summary carries about the website: visits, orders, sales, conversion.
 * Four figures from the server's pulse part and a way into the «الموقع» tab; nothing else of the website appears outside it.
 */
const STRIP_KEYS = ['sessions', 'transactions', 'revenue', 'conversion_rate'] as const

export function WebsiteStrip({ payload, ar, onOpen }: { payload: WithGa4Sections; ar: boolean; onOpen?: () => void }) {
  if (!ga4PartShown(payload, 'ga4_pulse')) return null
  const pulse = payload.ga4_pulse!
  const kpis = STRIP_KEYS.map((k) => pulse.kpis.find((x) => x.key === k)).filter((k): k is NonNullable<typeof k> => k !== undefined && k.current !== null && k.current !== undefined)
  if (kpis.length === 0) return null

  return (
    /* REPORT-WEBSITE-CARDS-001 — Owner 2026-11-17: the website's four figures are cards, not a line of text. */
    <section data-testid="website-strip" aria-label={ar ? 'الموقع' : 'Website'} className="min-w-0 rounded-2xl border border-border bg-surface p-3 sm:p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-sm font-extrabold text-text-primary"><Globe size={15} aria-hidden />{ar ? 'الموقع' : 'Website'}</span>
        {onOpen && (
          <button type="button" data-testid="website-strip-open" onClick={onOpen} className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-xs font-semibold text-text-secondary hover:bg-surface-hover">
            {ar ? 'التفاصيل' : 'Details'}<ArrowUpLeft size={13} className="rtl:hidden" aria-hidden /><ArrowUpRight size={13} className="hidden rtl:block" aria-hidden />
          </button>
        )}
      </div>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {kpis.map((k) => (
          <div key={k.key} data-testid={`website-strip-${k.key}`} className="min-w-0 rounded-xl bg-surface-secondary px-3 py-2.5">
            <dt className="truncate text-[11px] font-semibold text-text-muted">{ar ? KPI_LABEL[k.key]?.ar : KPI_LABEL[k.key]?.en}</dt>
            <dd className="tnum mt-0.5 text-lg font-extrabold leading-tight text-text-primary sm:text-xl"><Num>{kpiText(k, k.current, k.kind === 'money' ? k.current_usd : undefined)}</Num></dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

const GROUP_TITLE: Record<string, { ar: string; en: string }> = { channel: { ar: 'القنوات', en: 'Channels' }, platform: { ar: 'المنصات', en: 'Platforms' }, landing_page: { ar: 'الصفحات', en: 'Pages' } }

function classificationColumns(ar: boolean, first: string): FixedColumn<ClassificationRow>[] {
  const c = (v: number | null | undefined, f: (x: number) => string = num) => (v === null || v === undefined ? '—' : f(v))

  return [
    { key: 'label', header: first, width: '38%', value: (r) => r.label, title: (r) => r.label, render: (r) => <span dir="auto" className="font-semibold">{r.label}</span> },
    { key: 'sessions', header: ar ? 'الزيارات' : 'Sessions', width: '16%', align: 'end', value: (r) => r.sessions ?? null, render: (r) => <Num>{c(r.sessions)}</Num> },
    { key: 'purchases', header: ar ? 'الشراء' : 'Orders', width: '14%', align: 'end', value: (r) => r.purchases ?? null, render: (r) => <Num>{c(r.purchases)}</Num> },
    { key: 'conversion_rate', header: ar ? 'التحويل' : 'CVR', width: '14%', align: 'end', value: (r) => r.conversion_rate ?? null, render: (r) => <Num>{c(r.conversion_rate, (x) => percent(x, 2))}</Num> },
    { key: 'revenue', header: ar ? 'المبيعات' : 'Sales', width: '18%', align: 'end', value: (r) => r.revenue_usd ?? null, render: (r) => <Num>{c(r.revenue_usd, (x) => money(x, 'USD'))}</Num> },
  ]
}

/** One grouping's full table: what «عرض الجدول التفصيلي» opens under the classification bars. */
function ClassificationTable({ data, group, ar, pageSize }: { data: NonNullable<WithGa4Sections['ga4_classification']>; group: string; ar: boolean; pageSize: number }) {
  return <FixedPageTable key={group} testId="ga4-classification-table" ar={ar} pageSize={pageSize} rows={data.groups[group]?.rows ?? []} rowKey={(r) => r.label} columns={classificationColumns(ar, ar ? GROUP_TITLE[group]?.ar ?? group : GROUP_TITLE[group]?.en ?? group)} initialSort={{ key: 'sessions', dir: 'desc' }} />
}

/** The grouping the saved report froze: a short tab per grouping, one fixed-size table under it. */
export function ClassificationBlock({ data, ar, pageSize = 8, paged = false, group, range }: { data: NonNullable<WithGa4Sections['ga4_classification']>; ar: boolean; pageSize?: number; paged?: boolean; group?: string; range?: [number, number] }) {
  const keys = group && data.groups[group] ? [group] : Object.keys(data.groups)
  const [chosen, setChosen] = useState<string | null>(null)
  const active = chosen !== null && keys.includes(chosen) ? chosen : keys[0]
  if (active === undefined) return null

  return (
    <ChartCard title={ar ? 'تصنيف' : 'Classify'} action={paged ? <Badge tone="neutral">{ar ? GROUP_TITLE[active]?.ar ?? active : GROUP_TITLE[active]?.en ?? active}</Badge> : <div role="tablist" className="flex gap-1">{keys.map((k) => (
      <button key={k} type="button" role="tab" aria-selected={k === active} data-testid={`ga4-classification-tab-${k}`} onClick={() => setChosen(k)} className={`rounded-full px-3 py-1 text-xs font-bold ${k === active ? 'bg-brand-600 text-white' : 'bg-surface-secondary text-text-secondary'}`}>{ar ? GROUP_TITLE[k]?.ar ?? k : GROUP_TITLE[k]?.en ?? k}</button>
    ))}</div>}>
      <FixedPageTable key={active} testId="ga4-classification-table" ar={ar} pageSize={pageSize} pager={!paged} rows={range ? data.groups[active].rows.slice(range[0], range[1]) : data.groups[active].rows} rowKey={(r) => r.label} columns={classificationColumns(ar, ar ? GROUP_TITLE[active]?.ar ?? active : GROUP_TITLE[active]?.en ?? active)} initialSort={{ key: 'sessions', dir: 'desc' }} />
    </ChartCard>
  )
}

const SLIDE_TITLE: Record<string, { ar: string; en: string }> = {
  __ga4_pulse: { ar: 'ملخص الموقع', en: 'Website summary' },
  __ga4_attribution: { ar: 'مطابقة الإسناد', en: 'Attribution match' },
  __ga4_reasons: { ar: 'قراءة الفرق', en: 'Reading the gap' },
  __ga4_classification: { ar: 'تصنيف', en: 'Classify' },
  __ga4_products: { ar: 'المنتجات', en: 'Products' },
  __ga4_highlights: { ar: 'أبرز إحصائيات الموقع', en: 'Website highlights' },
  __ga4_overview: { ar: 'الموقع: الأرقام', en: 'Website: key figures' },
  __ga4_acquisition: { ar: 'القنوات والأجهزة والقمع', en: 'Channels, devices and funnel' },
  '__ga4_acquisition:parts': { ar: 'القنوات والأجهزة', en: 'Channels and devices' },
  '__ga4_acquisition:funnel': { ar: 'قمع الموقع', en: 'Website funnel' },
  __ga4_gap: { ar: 'الموقع والمنصات', en: 'Website vs platforms' },
  __ga4_tables: { ar: 'الجداول', en: 'Tables' },
  sources: { ar: 'المصادر', en: 'Sources' },
  campaigns: { ar: 'الحملات', en: 'Campaigns' },
  landing_pages: { ar: 'الصفحات', en: 'Pages' },
  products: { ar: 'المنتجات', en: 'Products' },
  countries: { ar: 'الدول', en: 'Countries' },
}
const FIRST: Record<string, { ar: string; en: string }> = {
  sources: { ar: 'المصدر', en: 'Source' }, campaigns: { ar: 'الحملة', en: 'Campaign' }, landing_pages: { ar: 'الصفحة', en: 'Page' }, countries: { ar: 'الدولة', en: 'Country' },
}

/**
 * One page of the saved report's deck. `paged` is the printed page: charts are a little shorter so a
 * page holds its tiles and its chart at full size, and a table page is exactly its rows.
 */
export function Ga4Slide({ slide, data, ar = true, paged = false }: { slide: { id: string; type: string; range?: [number, number] }; data: WithGa4Sections; ar?: boolean; paged?: boolean }) {
  const head = (key: string, chip?: string) => (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <h2 className="text-2xl font-extrabold tracking-tight text-text-primary">{ar ? SLIDE_TITLE[key]?.ar : SLIDE_TITLE[key]?.en}</h2>
      {chip && <Badge tone="neutral"><Num>{chip}</Num></Badge>}
    </div>
  )

  switch (slide.type) {
    case '__ga4_overview':
      return data.ga4_overview ? (
        <div data-testid="slide-ga4-overview">{head('__ga4_overview')}
          <div className="flex flex-col gap-3"><CompactTiles kpis={data.ga4_overview.kpis} ar={ar} /><Ga4Series series={data.ga4_overview.series} currency={data.ga4_overview.currency} ar={ar} height={paged ? 190 : 260} /></div>
        </div>
      ) : null
    case '__ga4_acquisition':
      if (data.ga4_acquisition && !frozenBeforeWebsiteTab(data)) {
        // On paper the funnel may have its own page (PDF-WEBSITE-FUNNEL-PAGE-001): the slide's id says which part this page draws.
        const part = slide.id.split(':')[1] as 'parts' | 'funnel' | undefined
        return <div data-testid={part ? `slide-ga4-acquisition-${part}` : 'slide-ga4-acquisition'}>{head(part ? `__ga4_acquisition:${part}` : '__ga4_acquisition')}<AcquisitionVisual channels={data.ga4_acquisition.channels} devices={data.ga4_acquisition.devices} funnel={data.ga4_acquisition.funnel} channelsMeta={data.ga4_acquisition.channels_meta} devicesMeta={data.ga4_acquisition.devices_meta} part={part} slide ar={ar} /></div>
      }
      return data.ga4_acquisition ? <div data-testid="slide-ga4-acquisition">{head('__ga4_acquisition')}<Ga4Acquisition channels={data.ga4_acquisition.channels} devices={data.ga4_acquisition.devices} funnel={data.ga4_acquisition.funnel} channelsMeta={data.ga4_acquisition.channels_meta} devicesMeta={data.ga4_acquisition.devices_meta} frozen={frozenBeforeWebsiteTab(data)} ar={ar} /></div> : null
    case '__ga4_highlights':
      return data.ga4_highlights ? <div data-testid="slide-ga4-highlights">{head('__ga4_highlights')}<SiteHighlights data={data.ga4_highlights} ar={ar} /></div> : null
    case '__ga4_gap':
      return data.ga4_platform_gap ? <div data-testid="slide-ga4-gap">{head('__ga4_gap')}<Ga4Gap gap={data.ga4_platform_gap} ar={ar} /></div> : null
    case '__ga4_tables':
      return data.ga4_tables ? <div data-testid="slide-ga4-tables">{head('__ga4_tables')}<TablesVisual untitled tables={withoutProducts(data.ga4_tables, !frozenBeforeWebsiteTab(data as { website_layout?: unknown }) && (data.report_sections as string[] | undefined)?.includes('ga4_products') === true && data.ga4_products != null)!.tables} currency={data.ga4_tables.currency} ar={ar} /></div> : null
    case '__ga4_pulse':
      // Only a snapshot frozen before the website tab has this page: it renders as it was frozen, its tiles and funnel included.
      return data.ga4_pulse ? <div data-testid="slide-ga4-pulse">{head('__ga4_pulse')}<div className="flex flex-col gap-3"><Ga4Tiles kpis={data.ga4_pulse.kpis} ar={ar} />{data.ga4_pulse.funnel.length > 0 && <Ga4Acquisition frozen channels={null} devices={null} funnel={data.ga4_pulse.funnel} ar={ar} />}</div></div> : null
    case '__ga4_attribution':
      // SITE-SOURCES-BOARD-001 — on screen the saved report draws the same board as the live link; paper keeps its paged match.
      if (data.ga4_attribution && !paged && hasSources(data.ga4_attribution)) return <div data-testid="slide-ga4-attribution"><SourcesBoard data={data.ga4_attribution} ar={ar} /></div>
      return data.ga4_attribution ? <div data-testid="slide-ga4-attribution">{head('__ga4_attribution')}{paged ? <AttributionMatchBlock data={data.ga4_attribution} ar={ar} pageSize={6} paged range={slide.range} /> : <AttributionVisual data={data.ga4_attribution} ar={ar} pageSize={8} basis={basisOf(data)} daily={dailyOf(data)} />}</div> : null
    case '__ga4_reasons':
      return data.ga4_gap_reasons ? <div data-testid="slide-ga4-reasons">{head('__ga4_reasons')}<GapStory data={data.ga4_gap_reasons} ar={ar} platforms={platformsOf(data)} /></div> : null
    case '__ga4_classification':
      if (data.ga4_classification && !paged) return <div data-testid="slide-ga4-classification"><ClassificationVisual groups={data.ga4_classification.groups} ar={ar} table={(g) => <ClassificationTable data={data.ga4_classification!} group={g} ar={ar} pageSize={8} />} /></div>
      return data.ga4_classification ? <div data-testid="slide-ga4-classification">{head('__ga4_classification')}<ClassificationBlock data={data.ga4_classification} ar={ar} pageSize={8} paged={paged} group={slide.id.split(':')[1]} range={slide.range} /></div> : null
    case '__ga4_products': {
      const rows = data.ga4_products?.table.rows ?? []
      const [from, to] = slide.range ?? [0, 8]

      if (data.ga4_products && !paged) return <div data-testid="slide-ga4-products"><TablesVisual testId="ga4-products-visual" title={ar ? 'المنتجات' : 'Products'} tables={{ products: data.ga4_products.table }} currency={data.ga4_products.currency} ar={ar} /></div>
      return data.ga4_products ? <div data-testid="slide-ga4-products">{head('__ga4_products')}<FixedPageTable testId="ga4-print-table" ar={ar} pager={false} pageSize={8} rows={rows.slice(from, to)} rowKey={(r) => r.name} columns={productColumns(ar, data.ga4_products.currency)} /></div> : null
    }
    case '__ga4_table': {
      const [, table, start] = slide.id.split(':') as [string, StoreTableKey, string]
      const all = data.ga4_tables?.tables?.[table]
      if (!all) return null
      const [from, to] = slide.range ?? [Number(start) || 0, (Number(start) || 0) + 8]
      const chip = `${from + 1}–${Math.min(to, all.rows.length)} / ${all.total}`

      return (
        <div data-testid={`slide-ga4-table-${table}`} data-range={`${from}-${to}`}>{head(table, chip)}
          {table === 'products'
            ? <FixedPageTable testId="ga4-print-table" ar={ar} pager={false} pageSize={8} rows={(all.rows as StoreProductRow[]).slice(from, to)} rowKey={(r) => r.name} columns={productColumns(ar, data.ga4_tables?.currency)} />
            : <FixedPageTable testId="ga4-print-table" ar={ar} pager={false} pageSize={8} rows={(all.rows as StoreSessionRow[]).slice(from, to)} rowKey={(r) => `${r.name}\u001f${r.sub ?? ''}`} columns={sessionColumns(ar, data.ga4_tables?.currency, (ar ? FIRST[table]?.ar : FIRST[table]?.en) ?? '')} />}
        </div>
      )
    }
    default:
      return null
  }
}
