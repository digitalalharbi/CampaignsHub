import { useMemo, useState } from 'react'
import { ProviderMark, ProviderName } from '@/components/ProviderMark'
import { Delta } from '@/components/ui/Delta'
import { canonicalPlatform, isAdPlatform, sortPlatforms } from '@/lib/platforms'
import { platformColor } from './components'
import { usePlatforms, usePlatformTimeseries, useSummary, type MetricFilters, type MetricTotals, type PlatformRow } from './api'
import { SPECS } from './metricCatalog'
import { ContributionBoard } from './ContributionBoard'
import { providerLabel } from '@/features/campaigns/labels'
import { Num } from '@/components/ui/Num'

type Range = Parameters<typeof usePlatforms>[1]

/**
 * DESIGN-CONSTITUTION-001 — «الأداء حسب الهدف» as ONE interactive market board (Owner 2026-12-17, reference image 2).
 *
 * Everything on it answers the chip that is pressed. The chips carry each figure and its movement against the previous
 * period (green or red by what the metric means, never by the arrow). Beneath them: one segmented strip of each platform's
 * contribution, the platforms ranked by that metric with a star on the best (the lowest where lower is better), and one
 * chart of the metric's daily line PER PLATFORM — platforms can be switched off from their legend and the lines re-scale.
 * Counts and rates come from the same payloads the rest of the page reads; the only thing derived here is a share.
 */
const KEYS = ['spend', 'purchases', 'revenue', 'cpa', 'roas', 'conversions', 'clicks', 'ctr', 'impressions'] as const
type Key = (typeof KEYS)[number]
/** A share of a total only means something for a quantity that adds up. */
const ADDITIVE = new Set<Key>(['spend', 'purchases', 'revenue', 'conversions', 'clicks', 'impressions'])

const valueOf = (o: object | null | undefined, key: string): number | null => {
  const v = (o as Record<string, unknown> | null | undefined)?.[key]

  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

const W = 520
const H = 150

/** What the board draws: plain figures, so the analytics page (fetched through hooks) and a live or saved report (one payload) draw THE SAME board. */
export interface MarketData {
  current: Record<string, unknown>
  /** Change against the previous period per metric (a fraction), absent when there is no comparison. */
  delta?: Record<string, number | null>
  platforms: Array<Record<string, unknown> & { provider: string }>
  /** Daily points per platform, each with a `date`. */
  series: Record<string, Array<Record<string, unknown>>>
  currency: string | null
}

/** Analytics: reads the project's own hooks and hands the figures to the shared board. */
export function PerformanceMarket({ projectId, range, filters, ar }: { projectId: string | null; range: Range; filters?: MetricFilters; ar: boolean }) {
  const summary = useSummary(projectId, range, filters)
  const platforms = usePlatforms(projectId, range, filters)
  const providers = useMemo(() => sortPlatforms([...new Set(((platforms.data ?? []) as PlatformRow[]).map((p) => p.provider).filter(isAdPlatform))]), [platforms.data])
  const series = usePlatformTimeseries(projectId, range, providers, filters)
  const current = summary.data?.current as MetricTotals | undefined
  if (summary.isLoading || current === undefined) return null

  return (
    <PerformanceMarketBoard
      ar={ar}
      data={{
        current: current as unknown as Record<string, unknown>,
        delta: summary.data?.delta as Record<string, number | null> | undefined,
        platforms: (platforms.data ?? []) as unknown as MarketData['platforms'],
        series: Object.fromEntries(providers.map((prov, i) => [prov, (series[i]?.data ?? []) as unknown as Array<Record<string, unknown>>])),
        currency: summary.data?.currency ?? null,
      }}
    />
  )
}

/** The board itself — shared by the analytics page, the live link and the saved report. */
export function PerformanceMarketBoard({ data, ar }: { data: MarketData; ar: boolean }) {
  const [picked, setPicked] = useState<Key | null>(null)
  const [off, setOff] = useState<string[]>([])

  const current = data.current
  const currency = data.currency
  const offered = KEYS.filter((k) => (valueOf(current, k) ?? 0) > 0)
  const key = (offered.find((k) => k === picked) ?? offered[0]) as Key | undefined

  const providers = useMemo(() => sortPlatforms([...new Set(data.platforms.map((p) => p.provider).filter(isAdPlatform))]), [data.platforms])


  if (key === undefined) return null

  const fmt = (k: string, n: number | null) => (SPECS[k] ? SPECS[k].format(n as number, currency) : n === null ? '—' : String(n))
  const label = (k: string) => (ar ? SPECS[k]?.label.ar : SPECS[k]?.label.en) ?? k

  const lines = providers
    .map((prov) => ({ provider: prov, pts: (data.series[prov] ?? []).map((p) => ({ d: String(p.date), v: valueOf(p, key) })) }))
    .filter((l) => l.pts.some((p) => p.v !== null && p.v > 0))
  const shown = lines.filter((l) => !off.includes(l.provider))
  const dates = [...new Set(shown.flatMap((l) => l.pts.map((p) => p.d)))].sort()
  const top = Math.max(...shown.flatMap((l) => l.pts.map((p) => p.v ?? 0)), 1)
  const x = (d: string) => (dates.length < 2 ? 0 : (dates.indexOf(d) / (dates.length - 1)) * W)
  const y = (v: number) => H - 8 - (v / top) * (H - 16)

  return (
    <section data-testid="performance-market" className="rounded-2xl border border-border bg-surface p-4">
      <div role="group" aria-label={ar ? 'المؤشر' : 'Metric'} className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-9">
        {offered.map((k) => (
          <button key={k} type="button" aria-pressed={k === key} data-testid={`market-chip-${k}`} onClick={() => setPicked(k)}
            className={`flex min-w-0 flex-col items-start gap-1 rounded-xl border px-3 py-2 text-start transition-colors duration-[var(--motion-control)] ${k === key ? 'border-brand-500 bg-brand-500/10' : 'border-border hover:bg-surface-hover'}`}>
            <span className="truncate text-xs text-text-muted">{label(k)}</span>
            <span className="flex flex-wrap items-center gap-1.5">
              <Num className="tnum text-sm font-bold text-text">{fmt(k, valueOf(current, k))}</Num>
              <Delta metric={k} change={data.delta?.[k] ?? null} ar={ar} testid={`market-delta-${k}`} />
            </span>
          </button>
        ))}
      </div>

      <div className="mt-4 grid min-w-0 gap-5">
        <ContributionBoard
          testId="market"
          ar={ar}
          nameLabel={ar ? 'المنصة' : 'Platform'}
          ringTitle={ar ? 'مساهمة المنصات' : 'Platform contribution'}
          title={ar ? 'ترتيب المنصات' : 'Platform ranking'}
          sort={key}
          onSort={(k) => setPicked(k as Key)}
          metrics={offered.map((k) => ({ key: k, label: label(k), format: (v: number) => fmt(k, v), additive: ADDITIVE.has(k), lowerIsBetter: SPECS[k]?.invertGood === true && SPECS[k]?.neutral !== true }))}
          rows={providers.map((prov) => {
            const p = canonicalPlatform(prov)
            const found = data.platforms.find((r) => r.provider === prov)

            return { key: prov, label: providerLabel(p, ar ? 'ar' : 'en'), color: platformColor(p), mark: <ProviderMark provider={p} size={18} />, values: Object.fromEntries(offered.map((k) => [k, valueOf(found, k)])) }
          })}
        />

        <div className="min-w-0">
          <div role="group" aria-label={ar ? 'المنصات في الرسم' : 'Platforms in the chart'} className="mb-2 flex flex-wrap gap-1.5">
            {lines.map((l) => {
              const p = canonicalPlatform(l.provider)
              const on = !off.includes(l.provider)

              return (
                <button key={l.provider} type="button" aria-pressed={on} data-testid={`market-toggle-${l.provider}`}
                  onClick={() => setOff((cur) => (on ? [...cur, l.provider] : cur.filter((x2) => x2 !== l.provider)))}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition-opacity ${on ? 'border-border text-text' : 'border-border/60 text-text-muted opacity-50'}`}>
                  <ProviderMark provider={p} size={14} bare /><ProviderName provider={p} locale={ar ? 'ar' : 'en'} />
                </button>
              )
            })}
          </div>
          {shown.length > 0 && dates.length > 2 ? (
            <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label(key)} className="h-40 w-full min-w-0" data-testid="market-line" preserveAspectRatio="none">
              {[0.25, 0.5, 0.75].map((f) => <line key={f} x1="0" x2={W} y1={H - 8 - f * (H - 16)} y2={H - 8 - f * (H - 16)} stroke="currentColor" strokeOpacity="0.12" className="text-text-muted" />)}
              {shown.map((l) => {
                const pts = l.pts.filter((p) => p.v !== null).map((p) => `${x(p.d).toFixed(1)},${y(p.v as number).toFixed(1)}`).join(' ')

                return <polyline key={l.provider} points={pts} fill="none" stroke={platformColor(canonicalPlatform(l.provider))} strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" data-testid={`market-line-${l.provider}`} />
              })}
            </svg>
          ) : (
            <p className="py-8 text-center text-xs text-text-muted">{ar ? 'لا يوجد خط يومي لهذا المؤشر' : 'No daily line for this metric'}</p>
          )}
        </div>
      </div>
    </section>
  )
}

/** The live / saved report feeds the same board from its payload; the mapping lives here so the report's first load stays small. */
export function PerformanceMarketReport({ ar, whole, rows }: { ar: boolean; whole: { totals?: unknown; deltas?: unknown; platform_series?: unknown; currency?: unknown }; rows: unknown }) {
  return (
    <PerformanceMarketBoard
      ar={ar}
      data={{
        current: (whole.totals ?? {}) as Record<string, unknown>,
        delta: whole.deltas as Record<string, number | null> | undefined,
        platforms: rows as Array<Record<string, unknown> & { provider: string }>,
        series: (whole.platform_series ?? {}) as Record<string, Array<Record<string, unknown>>>,
        currency: typeof whole.currency === 'string' ? whole.currency : null,
      }}
    />
  )
}
