import { useMemo, useState } from 'react'
import { Star } from 'lucide-react'
import { ProviderMark, ProviderName } from '@/components/ProviderMark'
import { Delta } from '@/components/ui/Delta'
import { canonicalPlatform, isAdPlatform, sortPlatforms } from '@/lib/platforms'
import { platformColor } from './components'
import { usePlatforms, useSummary, useTimeseries, type MetricFilters, type MetricTotals, type PlatformRow, type TimePoint } from './api'
import { SPECS } from './metricCatalog'

type Range = Parameters<typeof usePlatforms>[1]

/**
 * DESIGN-CONSTITUTION-001 — «الأداء حسب الهدف» as a market board (Owner 2026-12-17, reference image 2).
 *
 * Metric chips along the top, each with its figure and its movement against the previous period (green or red by what the
 * metric means, never by the arrow). Pressing a chip re-draws everything beneath it for that metric: the platforms ranked by
 * their share with a star on the best (the lowest where lower is better), and the daily line of the project's total.
 * Counts and rates only come from the same payloads the rest of the page reads — nothing is derived here beyond a share.
 */
const KEYS = ['spend', 'purchases', 'revenue', 'cpa', 'roas', 'clicks', 'impressions'] as const
type Key = (typeof KEYS)[number]

const valueOf = (o: object | null | undefined, key: string): number | null => {
  const v = (o as Record<string, unknown> | null | undefined)?.[key]

  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

export function PerformanceMarket({ projectId, range, filters, ar }: { projectId: string | null; range: Range; filters?: MetricFilters; ar: boolean }) {
  const summary = useSummary(projectId, range, filters)
  const platforms = usePlatforms(projectId, range, filters)
  const daily = useTimeseries(projectId, range, filters)
  const [picked, setPicked] = useState<Key | null>(null)

  const current = summary.data?.current as MetricTotals | undefined
  const currency = summary.data?.currency ?? null
  const offered = KEYS.filter((k) => (valueOf(current, k) ?? 0) > 0)
  const key = (offered.find((k) => k === picked) ?? offered[0]) as Key | undefined

  const rows = useMemo(() => {
    if (key === undefined) return []
    const list = ((platforms.data ?? []) as PlatformRow[]).filter((p) => isAdPlatform(p.provider) && (valueOf(p, key) ?? 0) > 0)
    const sorted = sortPlatforms(list.map((p) => p.provider)).map((prov) => list.find((p) => p.provider === prov) as PlatformRow)

    return sorted.map((p) => ({ provider: p.provider, v: valueOf(p, key) as number }))
  }, [platforms.data, key])

  if (summary.isLoading || key === undefined || current === undefined) return null

  const spec = SPECS[key]
  const lowerIsBetter = spec?.invertGood === true && spec?.neutral !== true
  const additive = key === 'spend' || key === 'purchases' || key === 'revenue' || key === 'clicks' || key === 'impressions'
  const total = rows.reduce((s, r) => s + r.v, 0)
  const max = Math.max(...rows.map((r) => r.v), 1)
  const best = rows.length > 1 ? rows.reduce((a, b) => ((lowerIsBetter ? b.v < a.v : b.v > a.v) ? b : a)) : null
  const fmt = (k: string, n: number | null) => (SPECS[k] ? SPECS[k].format(n as number, currency) : n === null ? '—' : String(n))
  const label = (k: string) => (ar ? SPECS[k]?.label.ar : SPECS[k]?.label.en) ?? k

  const line = ((daily.data ?? []) as TimePoint[]).map((p) => valueOf(p, key)).filter((v): v is number => v !== null)
  const W = 320
  const H = 72
  const lo = Math.min(...line, 0)
  const hi = Math.max(...line, 1)
  const pts = line.map((v, i) => `${(i / Math.max(line.length - 1, 1)) * W},${H - 6 - ((v - lo) / (hi - lo || 1)) * (H - 12)}`)

  return (
    <section data-testid="performance-market" className="rounded-2xl border border-border bg-surface p-4">
      <h3 className="text-sm font-semibold text-text">{ar ? 'الأداء حسب المؤشر' : 'Performance by metric'}</h3>
      <div role="group" aria-label={ar ? 'المؤشر' : 'Metric'} className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7">
        {offered.map((k) => (
          <button key={k} type="button" aria-pressed={k === key} data-testid={`market-chip-${k}`} onClick={() => setPicked(k)}
            className={`flex min-w-0 flex-col items-start gap-1 rounded-xl border px-3 py-2 text-start transition-colors duration-[var(--motion-control)] ${k === key ? 'border-brand-500 bg-brand-500/10' : 'border-border hover:bg-surface-hover'}`}>
            <span className="truncate text-xs text-text-muted">{label(k)}</span>
            <span className="flex items-center gap-1.5">
              <span dir="ltr" className="tnum text-sm font-bold text-text">{fmt(k, valueOf(current, k))}</span>
              <Delta metric={k} change={summary.data?.delta?.[k] ?? null} ar={ar} testid={`market-delta-${k}`} />
            </span>
          </button>
        ))}
      </div>

      <div className="mt-4 grid min-w-0 items-center gap-4 lg:grid-cols-[1fr_1fr]">
        <ul data-testid="market-ranking" className="min-w-0 space-y-2">
          {rows.map((r) => {
            const p = canonicalPlatform(r.provider)
            const isBest = best !== null && best.provider === r.provider

            return (
              <li key={r.provider} data-testid={`market-row-${r.provider}`} className="flex min-w-0 items-center gap-2 text-xs">
                <span className="flex w-24 shrink-0 items-center gap-1.5"><ProviderMark provider={p} size={20} /><ProviderName provider={p} locale={ar ? 'ar' : 'en'} /></span>
                <span className="h-2 min-w-0 flex-1 rounded-full bg-surface-secondary">
                  <span className="block h-2 rounded-full" style={{ width: `${Math.max((r.v / max) * 100, 3)}%`, background: platformColor(p) }} />
                </span>
                <span dir="ltr" className="tnum w-28 shrink-0 text-end font-semibold text-text">
                  {additive && total > 0 ? `${Math.round((r.v / total) * 100)}% ` : ''}{fmt(key, r.v)}
                </span>
                {isBest ? <Star size={13} className="shrink-0 fill-warning text-warning" aria-label={ar ? 'الأفضل' : 'Best'} /> : <span className="w-[13px] shrink-0" />}
              </li>
            )
          })}
        </ul>
        {pts.length > 2 && (
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label(key)} className="h-20 w-full min-w-0" data-testid="market-line" preserveAspectRatio="none">
            <polyline points={`0,${H} ${pts.join(' ')} ${W},${H}`} fill="var(--color-brand-500, #16a37a)" fillOpacity="0.15" stroke="none" />
            <polyline points={pts.join(' ')} fill="none" stroke="var(--color-brand-500, #16a37a)" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          </svg>
        )}
      </div>
    </section>
  )
}
