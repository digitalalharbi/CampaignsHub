import { useState } from 'react'
import { BarChart3, GitCompareArrows, Layers, Wrench } from 'lucide-react'
import { getData } from '@/lib/api/client'
import { MetricTable, type SortValues } from '@/components/ui/MetricTable'
import { QueryFailure } from '@/components/ui/QueryFailure'
import { DataFreshness } from '@/components/ui/PageIntro'
import { Badge } from '@/components/ui/Badge'
import { RefreshNote } from '@/components/ui/RefreshNote'
import { ChartBodySkeleton, KpiRowSkeleton } from '@/components/ui/Skeletons'
import { useSwrQuery } from '@/lib/query/swr'
import { ChartCard } from './charts'
import { money, num, percent } from './format'
import { useUi } from '@/stores/ui'
import { SiteKpis, type SiteKpi } from './SiteKpis'
import { ThreeSourcesPanel } from './ThreeSourcesPanel'
import { TrafficExplorer } from './TrafficExplorer'
import { Ga4Workbench, type SiteView } from './ga4/Ga4Workbench'
import { formatPeriodRange } from '@/lib/period/formatPeriodLabel'

/**
 * GA4-ANALYTICS-PRODUCT-001 — what the SITE measured, from the project's own GA4 property.
 *
 * A layer of its own (ATTR-LAYER-GA4-001): sessions, engagement, the shopping funnel, where visits
 * came from, which campaigns and landing pages carried them, devices, countries, new versus
 * returning, events — and how much of it was paid traffic, per platform. Nothing here is added to
 * an ad platform's conversions; the Attribution panel sets GA4's view beside them instead.
 *
 * Counts add up within a breakdown; USERS do not (one person arrives twice), so the only users
 * figure is labelled as a sum of daily users.
 */
interface Row { dimension_1: string; dimension_2: string | null; sessions?: number; engaged_sessions?: number; key_events?: number; add_to_carts?: number; checkouts?: number; purchases?: number; revenue?: number; engagement_rate: number | null; conversion_rate: number | null }
interface Table { rows: Row[]; more: number }
interface SitePayload {
  state: 'not_connected' | 'not_selected' | 'empty' | 'ready'
  period: { from: string; to: string }
  property?: { id: string; name: string | null; timezone: string | null }
  last_synced_at?: string | null
  currency?: string | null
  totals?: Record<string, number | null>
  kpis?: SiteKpi[]
  previous_period?: { from: string; to: string }
  trend?: Array<{ date: string; sessions: number; engaged_sessions: number; purchases: number; revenue: number }>
  funnel?: Array<{ stage: string; count: number | null; step_rate: number | null; exceeds_previous: boolean }>
  paid?: { available: boolean; sessions?: number; purchases?: number; revenue?: number; session_share?: number | null; purchase_share?: number | null; revenue_share?: number | null; platforms?: Array<{ platform: string; sessions: number; purchases: number; revenue: number }> }
  breakdowns?: Partial<Record<'source_medium' | 'campaign' | 'landing_page' | 'campaign_landing' | 'device' | 'country' | 'user_type', Table | null>>
  events?: { rows: Array<{ event: string; event_count: number; key_events: number; is_key_event: boolean }>; more: number } | null
}

const USER_TYPE: Record<string, { ar: string; en: string }> = {
  new: { ar: 'جديد', en: 'New' },
  returning: { ar: 'عائد', en: 'Returning' },
  '(not set)': { ar: 'غير محدد', en: 'Not set' },
}

const VIEWS: readonly { id: SiteView; ar: string; en: string; icon: typeof Layers }[] = [
  { id: 'overview', ar: 'نظرة عامة', en: 'Overview', icon: BarChart3 },
  { id: 'compare', ar: 'المنصة مقابل الموقع', en: 'Platform vs website', icon: GitCompareArrows },
  { id: 'attribution', ar: 'مطابقة الإسناد', en: 'Attribution match', icon: Layers },
  { id: 'more', ar: 'تحليل إضافي', en: 'More analysis', icon: Wrench },
]

export function SiteAnalyticsTab({ projectId, range }: { projectId: string | null; range: { from: string; to: string } }) {
  const ar = useUi((s) => s.locale) === 'ar'
  const locale = ar ? 'ar' : 'en'
  const [view, setView] = useState<SiteView>('overview')
  // PERF-INSTANT-DATA-001 — scope = the project; the period is the only thing an old answer may bridge.
  const q = useSwrQuery({
    name: 'site-analytics',
    scope: [projectId],
    window: [range.from, range.to],
    queryFn: () => getData<SitePayload>(`/projects/${projectId}/measurement/analytics?from=${range.from}&to=${range.to}`),
    enabled: Boolean(projectId),
  })

  if (q.isLoading) return <SiteSkeleton ar={ar} />
  if (q.isError || !q.data) {
    return <QueryFailure error={q.error} ar={ar} testId="site-failure" onRetry={() => void q.refetch()} fallbackTitle={ar ? 'تعذّرت قراءة تحليلات الموقع' : 'Site analytics could not be read'} />
  }

  const d = q.data
  const note = (
    <RefreshNote ar={ar} isRefreshing={q.isRefreshing} isShowingPrevious={q.isShowingPrevious} refreshFailed={q.refreshFailed}
      updatedAt={q.updatedAt} shownPeriod={formatPeriodRange(d.period.from, d.period.to, ar ? 'ar' : 'en')} onRetry={() => void q.refetch()} />
  )
  if (d.state !== 'ready') {
    // A short chip and one action — the Owner's rule: no paragraph where a chip says it.
    const chip = {
      not_connected: ar ? 'الموقع غير مربوط' : 'Website not connected',
      not_selected: ar ? 'لا خاصية محددة' : 'No property selected',
      empty: ar ? 'بانتظار المزامنة' : 'Awaiting sync',
    }[d.state]

    return (
      <div data-testid={`site-state-${d.state}`} className="flex flex-wrap items-center gap-3 rounded-2xl border border-dashed border-border bg-surface p-5">
        <Badge tone={d.state === 'empty' ? 'info' : 'warning'}>{chip}</Badge>
        {d.state !== 'empty' && (
          /* ANALYTICS-READ-ONLY-001 — the connection is set up from the integrations screen, not from an analysis page. */
          <span data-testid="site-connect-note" className="text-xs text-text-muted">{ar ? 'يُربط من قسم الربط والتكاملات.' : 'Connected from the integrations section.'}</span>
        )}
        {note}
      </div>
    )
  }

  const cur = d.currency ?? ''
  const label = (map: Record<string, { ar: string; en: string }>, v: string) => map[v]?.[locale] ?? v

  return (
    <div data-testid="site-analytics" aria-busy={q.isShowingPrevious} className={`space-y-4 transition-opacity duration-[var(--motion-panel)] ease-[var(--motion-ease)] ${q.isShowingPrevious ? 'opacity-60' : ''}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-secondary">
        {/* REPORT-WEBSITE-GAP-READING-001 — the source is «الموقع»: no property name, id or URL on an analytics view. */}
        <DataFreshness lastSyncAt={d.last_synced_at ?? null} ar={ar} staleAfterHours={36} testid="site-freshness" />
        <Badge tone="neutral" data-testid="site-not-summed">{ar ? 'مستقل عن المنصات' : 'Separate from platforms'}</Badge>
        {note}
      </div>

      {/* GA4-STORE-ANALYTICS-001 — the store reading: tiles, charts, GA4 vs platforms, fixed-size tables. */}
      {/* DESIGN-CONSTITUTION-001 — four views the reader can see: the page was 5,500px long with its deepest parts in two folded bars. */}
      <div role="tablist" aria-label={ar ? 'عروض الموقع' : 'Website views'} data-testid="site-views" className="flex min-w-0 items-center gap-1 overflow-x-auto rounded-2xl border border-border bg-surface-secondary/50 p-1 [-ms-overflow-style:none] [scrollbar-width:none]">
        {VIEWS.map((v) => {
          const Icon = v.icon
          const on = view === v.id

          return (
            <button key={v.id} type="button" role="tab" aria-selected={on} data-testid={`site-view-${v.id}`} onClick={() => setView(v.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-4 py-2 text-sm font-semibold transition-colors duration-[var(--motion-control)] ${on ? 'bg-surface text-brand-600 ring-1 ring-brand-600/40' : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary'}`}>
              <Icon size={15} aria-hidden />{ar ? v.ar : v.en}
            </button>
          )
        })}
      </div>

      {projectId && <Ga4Workbench projectId={projectId} range={range} ar={ar} view={view} />}

      {/*
        ANALYTICS-REPORT-PARITY-001 (Owner 2026-11-25) — the report's tiles above already carry these figures, so the older
        tile row moved here as the reference behind them. The deeper analysis below — UTM explorer, the three sources side by side,
        new versus returning, events — stays, folded under «تحليل إضافي» like the report's details, so the tab reads as the
        report does and nothing the analyst used is lost.
      */}
      {view === 'more' && (
        <div data-testid="site-more-analysis" className="space-y-4">
      {/* Each figure's definition, source and previous period — the reference behind the tiles above. */}
      {d.kpis && d.previous_period && <SiteKpis kpis={d.kpis} previous={d.previous_period} ar={ar} />}
      {projectId && <TrafficExplorer projectId={projectId} range={range} ar={ar} />}
      {projectId && <ThreeSourcesPanel projectId={projectId} range={range} ar={ar} />}

      <div className="grid grid-cols-1 gap-4">
        <BreakdownCard testId="site-user-type" title={ar ? 'جديد مقابل عائد' : 'New vs returning'} table={d.breakdowns?.user_type ?? null} ar={ar} cur={cur} name={(r) => label(USER_TYPE, r.dimension_1)} />
      </div>

      <ChartCard title={ar ? 'الأحداث' : 'Events'} subtitle={ar ? 'الأحداث الرئيسية معلَّمة.' : 'Key events are marked.'}>
        {d.events == null ? (
          <p data-testid="site-events-absent" className="text-sm text-text-muted">{ar ? 'لم تُرجع الخاصية الأحداث لهذه الفترة.' : 'The property returned no events for this period.'}</p>
        ) : (
          <div data-testid="site-events" className="min-w-0">
            {/* ANALYTICS-REPORT-LAYOUT-001 — the ten largest events as bars, key events in green; the full table folds away. */}
            <RowBars
              rows={[...d.events.rows].sort((a, b) => (b.event_count ?? 0) - (a.event_count ?? 0)).slice(0, 10).map((e) => ({
                key: e.event,
                name: e.event,
                value: e.event_count ?? 0,
                text: num(e.event_count),
                tone: e.is_key_event ? 'bg-success' : 'bg-brand-500',
                chips: e.is_key_event ? [ar ? 'رئيسي' : 'Key'] : [],
              }))}
            />
            <details className="mt-2 text-xs"><summary className="cursor-pointer select-none font-semibold text-text-muted">{ar ? 'الجدول' : 'Table'}</summary>
            <MetricTable
              head={ar ? ['الحدث', 'العدد', 'كحدث رئيسي'] : ['Event', 'Count', 'As key event']}
              rows={d.events.rows.map((e) => [
                <span key="e" className="font-mono text-xs" dir="ltr">{e.event} {e.is_key_event && <Badge tone="success">{ar ? 'رئيسي' : 'Key'}</Badge>}</span>,
                <span key="c" dir="ltr">{num(e.event_count)}</span>,
                <span key="k" dir="ltr">{e.is_key_event ? num(e.key_events) : '—'}</span>,
              ])}
              values={d.events.rows.map((e): SortValues => [e.event, e.event_count, e.key_events])}
              initialSort={{ column: 1, dir: 'desc' }}
            />
            </details>
          </div>
        )}
      </ChartCard>
        </div>
      )}
    </div>
  )
}

function BreakdownCard({ testId, title, table, ar, cur, name, sub }: { testId: string; title: string; table: Table | null; ar: boolean; cur: string; name: (r: Row) => string; sub?: (r: Row) => string | null }) {
  return (
    <ChartCard title={title}>
      {table === null ? (
        <p data-testid={`${testId}-absent`} className="text-sm text-text-muted">{ar ? 'لم تُرجع الخاصية هذا التقسيم لهذه الفترة.' : 'The property returned no breakdown of this kind for the period.'}</p>
      ) : (
        <div data-testid={testId} className="min-w-0">
          <RowBars
            rows={table.rows.slice(0, 8).map((r, i) => ({
              key: `${name(r)}-${i}`,
              name: name(r),
              value: r.sessions ?? 0,
              text: `${num(r.sessions)} ${ar ? 'جلسة' : 'sessions'}`,
              tone: 'bg-brand-500',
              chips: [
                ...(r.purchases ? [`${num(r.purchases)} ${ar ? 'طلب' : 'orders'}`] : []),
                ...(r.conversion_rate != null ? [percent(r.conversion_rate, 2)] : []),
                ...(r.revenue != null ? [money(r.revenue, cur)] : []),
              ],
            }))}
          />
          <details className="mt-2 text-xs"><summary className="cursor-pointer select-none font-semibold text-text-muted">{ar ? 'الجدول' : 'Table'}</summary>
          <MetricTable
            head={ar ? ['', 'الجلسات', 'التفاعل', 'الطلبات', 'التحويل', 'الإيراد'] : ['', 'Sessions', 'Engagement', 'Purchases', 'Conversion', 'Revenue']}
            rows={table.rows.map((r) => [
              <span key="n" className="block max-w-[16rem] truncate font-semibold text-text-primary" dir="auto" title={name(r)}>
                {name(r)}{sub && sub(r) ? <span className="block truncate text-[11px] font-normal text-text-muted" dir="ltr">{sub(r)}</span> : null}
              </span>,
              <span key="s" dir="ltr">{num(r.sessions)}</span>,
              <span key="e" dir="ltr">{r.engagement_rate != null ? percent(r.engagement_rate, 0) : '—'}</span>,
              <span key="p" dir="ltr">{num(r.purchases)}</span>,
              <span key="c" dir="ltr">{r.conversion_rate != null ? percent(r.conversion_rate, 2) : '—'}</span>,
              <span key="r" dir="ltr">{r.revenue != null ? money(r.revenue, cur) : '—'}</span>,
            ])}
            values={table.rows.map((r): SortValues => [name(r), r.sessions ?? null, r.engagement_rate, r.purchases ?? null, r.conversion_rate, r.revenue ?? null])}
            initialSort={{ column: 1, dir: 'desc' }}
          />
          </details>
          {table.more > 0 && <p className="mt-2 text-[11px] text-text-muted">{ar ? `و${num(table.more)} صفًا آخر أقل.` : `And ${num(table.more)} smaller rows.`}</p>}
        </div>
      )}
    </ChartCard>
  )
}

/**
 * The cold open — the page's own parts at their final size, no spinner and no single slab.
 * The KPI row is the real card; the chart cards keep their titles and only the body waits.
 */
function SiteSkeleton({ ar }: { ar: boolean }) {
  return (
    <div data-testid="site-skeleton" aria-busy="true" aria-label={ar ? 'جارٍ تحميل تحليلات الموقع' : 'Loading site analytics'} className="space-y-4">
      <KpiRowSkeleton idPrefix="site-kpi" columns="grid-cols-2 lg:grid-cols-4" labels={ar ? ['الجلسات', 'معدل التفاعل', 'الطلبات', 'الإيراد'] : ['Sessions', 'Engagement rate', 'Purchases', 'Revenue']} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <ChartCard className="lg:col-span-2" title={ar ? 'الجلسات والطلبات يوميًا' : 'Sessions and purchases by day'}>
          <ChartBodySkeleton height={240} testid="site-trend-skeleton" />
        </ChartCard>
        <ChartCard title={ar ? 'قمع التسوق' : 'Shopping funnel'}>
          <ChartBodySkeleton height={240} testid="site-funnel-skeleton" />
        </ChartCard>
      </div>
    </div>
  )
}

/**
 * ANALYTICS-REPORT-LAYOUT-001 — a ranked list drawn as bars: the name, a bar to the largest row, the figure, and
 * a few chips. The report's way of showing a breakdown, in place of a six-column table.
 */
function RowBars({ rows }: { rows: Array<{ key: string; name: string; value: number; text: string; tone: string; chips: string[] }> }) {
  const top = Math.max(1, ...rows.map((r) => r.value))
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.key}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate font-semibold text-text-primary" dir="auto" title={r.name}>{r.name}</span>
            <span className="tnum shrink-0 text-xs font-bold text-text-secondary" dir="ltr">{r.text}</span>
          </div>
          <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-surface-secondary">
            <div className={`h-full rounded-full ${r.tone}`} style={{ width: `${(r.value / top) * 100}%` }} />
          </div>
          {r.chips.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-1">
              {r.chips.map((c) => <span key={c} className="tnum rounded-full bg-surface-secondary px-2 py-0.5 text-xs text-text-secondary" dir="ltr">{c}</span>)}
            </div>
          )}
        </li>
      ))}
    </ul>
  )
}
