import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Search, X } from 'lucide-react'
import { ProviderMark } from '@/components/ProviderMark'
import { Num } from '@/components/ui/Num'
import { numberFormatter } from '@/lib/numerals'
import { withMark } from '@/lib/money/mark'
import { canonicalPlatform } from '@/lib/platforms'
import type { ReportAd } from '../ReportAdsSection'
import {
  firstDirection,
  presetOf,
  productOf,
  readRows,
  searchRows,
  sortRows,
  type MetricKey,
  type PresetKey,
  type SortState,
} from './contentExplorerLogic'

/**
 * CONTENT-EXPLORER-001 — «كل المحتوى» on a live link: instant search, order by a figure, filters pressed (never chosen from a
 * list), ready readings, and an analysis that follows exactly the rows on screen.
 *
 * Additive: it receives the rows the link already carries and returns the subset to draw. Nothing here fetches, converts or
 * recomputes a figure the link does not hold, so the date filter that built the rows is the one these figures obey.
 */

const int = numberFormatter('en-US', { maximumFractionDigits: 0 })
const dec = numberFormatter('en-US', { maximumFractionDigits: 2 })

const LABEL: Record<MetricKey, { ar: string; en: string }> = {
  spend: { ar: 'الإنفاق', en: 'Spend' },
  conversions: { ar: 'النتائج', en: 'Results' },
  roas: { ar: 'العائد', en: 'Return' },
  cpa: { ar: 'تكلفة النتيجة', en: 'Cost per result' },
  clicks: { ar: 'النقرات', en: 'Clicks' },
  ctr: { ar: 'معدل النقر', en: 'CTR' },
}

const PRESETS: { key: PresetKey; ar: string; en: string }[] = [
  { key: 'best_return', ar: 'الأعلى عائدًا', en: 'Best return' },
  { key: 'most_orders', ar: 'الأكثر نتائج', en: 'Most results' },
  { key: 'scale', ar: 'يستحق التوسّع', en: 'Worth scaling' },
  { key: 'waste', ar: 'إنفاق عالٍ وعائد ضعيف', en: 'High spend, weak return' },
]

export type ExplorerState = {
  query: string
  sort: SortState
  providers: string[]
  formats: string[]
  products: string[]
  preset: PresetKey | null
}

const initial = (first: MetricKey): ExplorerState => ({ query: '', sort: { key: first, dir: 'desc' }, providers: [], formats: [], products: [], preset: null })

const formatOf = (c: ReportAd): string | null => c.preview?.kind ?? null

const FORMAT_LABEL: Record<string, { ar: string; en: string }> = {
  video: { ar: 'فيديو', en: 'Video' },
  image: { ar: 'صورة', en: 'Image' },
  carousel: { ar: 'كاروسيل', en: 'Carousel' },
  collection: { ar: 'مجموعة', en: 'Collection' },
  catalog: { ar: 'كتالوج', en: 'Catalog' },
  other: { ar: 'أخرى', en: 'Other' },
}

/** Applies the state to the rows. Exported so the page and the tests read one definition of «what is on screen». */
export function applyExplorer(rows: ReportAd[], s: ExplorerState): ReportAd[] {
  let out = searchRows(rows, s.query)
  if (s.providers.length) out = out.filter((c) => c.provider !== null && c.provider !== undefined && s.providers.includes(canonicalPlatform(c.provider)))
  if (s.formats.length) out = out.filter((c) => { const f = formatOf(c); return f !== null && s.formats.includes(f) })
  if (s.products.length) out = out.filter((c) => { const p = productOf(c.name); return p !== null && s.products.includes(p) })
  if (s.preset) out = out.filter(presetOf(s.preset, rows).keep)

  return sortRows(out, s.sort)
}

const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])

const chip = (on: boolean) =>
  `inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors sm:min-h-9 ${on ? 'border-brand-600 bg-brand-600 text-white' : 'border-border bg-surface text-text-secondary hover:bg-surface-hover'}`

export function useContentExplorer(rows: ReportAd[], available: MetricKey[]) {
  const first = available[0] ?? 'spend'
  const [state, setState] = useState<ExplorerState>(() => initial(first))
  const visible = useMemo(() => applyExplorer(rows, state), [rows, state])

  return { state, setState, visible }
}

export function ContentExplorerToolbar({
  rows,
  available,
  state,
  setState,
  shown,
  ar,
}: {
  rows: ReportAd[]
  available: MetricKey[]
  state: ExplorerState
  setState: (fn: (s: ExplorerState) => ExplorerState) => void
  shown: number
  ar: boolean
}) {
  const providers = useMemo(() => [...new Set(rows.map((c) => (c.provider ? canonicalPlatform(c.provider) : null)).filter((p): p is string => !!p))], [rows])
  const formats = useMemo(() => [...new Set(rows.map(formatOf).filter((f): f is string => !!f))], [rows])
  const products = useMemo(() => {
    const count = new Map<string, number>()
    rows.forEach((c) => { const p = productOf(c.name); if (p) count.set(p, (count.get(p) ?? 0) + 1) })

    return [...count.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([p]) => p)
  }, [rows])

  const dirty = state.query !== '' || state.providers.length > 0 || state.formats.length > 0 || state.products.length > 0 || state.preset !== null
  const canPreset = available.includes('roas') || available.includes('conversions')

  return (
    <div data-testid="live-content-explorer" className="mb-4 flex min-w-0 flex-col gap-3">
      <div className="relative">
        <Search size={16} aria-hidden className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-text-muted" />
        <input
          type="search"
          inputMode="search"
          enterKeyHint="search"
          data-testid="live-content-search"
          dir="auto"
          value={state.query}
          onChange={(e) => { const q = e.target.value; setState((s) => ({ ...s, query: q })) }}
          placeholder={ar ? 'ابحث باسم المحتوى أو المنتج أو المنصة' : 'Search by content, product or platform'}
          aria-label={ar ? 'بحث في المحتوى' : 'Search content'}
          // 16px: a smaller field makes iOS Safari zoom the whole page when it is focused.
          className="h-11 w-full rounded-xl border border-border bg-surface ps-9 pe-10 text-base text-text-primary placeholder:text-text-muted"
        />
        {state.query !== '' && (
          <button
            type="button"
            data-testid="live-content-search-clear"
            aria-label={ar ? 'مسح البحث' : 'Clear search'}
            onClick={() => setState((s) => ({ ...s, query: '' }))}
            className="absolute end-1 top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-lg text-text-muted hover:bg-surface-hover"
          >
            <X size={16} aria-hidden />
          </button>
        )}
      </div>

      <div role="group" aria-label={ar ? 'الترتيب' : 'Order'} className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-text-muted">{ar ? 'ترتيب' : 'Order'}</span>
        {available.map((k) => {
          const on = state.sort.key === k

          return (
            <button
              key={k}
              type="button"
              data-testid={`live-content-sort-${k}`}
              aria-pressed={on}
              onClick={() => setState((s) => ({ ...s, sort: s.sort.key === k ? { key: k, dir: s.sort.dir === 'desc' ? 'asc' : 'desc' } : { key: k, dir: firstDirection(k) } }))}
              className={chip(on)}
            >
              {ar ? LABEL[k].ar : LABEL[k].en}
              {on && (state.sort.dir === 'desc' ? <ArrowDown size={13} aria-hidden /> : <ArrowUp size={13} aria-hidden />)}
            </button>
          )
        })}
      </div>

      {canPreset && (
        <div role="group" aria-label={ar ? 'قراءات جاهزة' : 'Ready readings'} className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-text-muted">{ar ? 'قراءة جاهزة' : 'Readings'}</span>
          {PRESETS.map((p) => (
            <button
              key={p.key}
              type="button"
              data-testid={`live-content-preset-${p.key}`}
              aria-pressed={state.preset === p.key}
              onClick={() => setState((s) => (s.preset === p.key ? { ...s, preset: null } : { ...s, preset: p.key, sort: presetOf(p.key, rows).sort }))}
              className={chip(state.preset === p.key)}
            >
              {ar ? p.ar : p.en}
            </button>
          ))}
        </div>
      )}

      {providers.length > 1 && (
        <div role="group" aria-label={ar ? 'المنصة' : 'Platform'} className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-text-muted">{ar ? 'المنصة' : 'Platform'}</span>
          {providers.map((p) => (
            <button key={p} type="button" data-testid={`live-content-filter-platform-${p}`} aria-pressed={state.providers.includes(p)} onClick={() => setState((s) => ({ ...s, providers: toggle(s.providers, p) }))} className={chip(state.providers.includes(p))}>
              <ProviderMark provider={p} size={16} bare />
              <span className="sr-only">{p}</span>
            </button>
          ))}
        </div>
      )}

      {formats.length > 1 && (
        <div role="group" aria-label={ar ? 'النوع' : 'Format'} className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-text-muted">{ar ? 'النوع' : 'Format'}</span>
          {formats.map((f) => (
            <button key={f} type="button" data-testid={`live-content-filter-format-${f}`} aria-pressed={state.formats.includes(f)} onClick={() => setState((s) => ({ ...s, formats: toggle(s.formats, f) }))} className={chip(state.formats.includes(f))}>
              {FORMAT_LABEL[f] ? (ar ? FORMAT_LABEL[f].ar : FORMAT_LABEL[f].en) : f}
            </button>
          ))}
        </div>
      )}

      {products.length > 1 && (
        <div role="group" aria-label={ar ? 'المنتج' : 'Product'} className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-text-muted">{ar ? 'المنتج' : 'Product'}</span>
          {products.map((p) => (
            <button key={p} type="button" data-testid="live-content-filter-product" aria-pressed={state.products.includes(p)} onClick={() => setState((s) => ({ ...s, products: toggle(s.products, p) }))} className={chip(state.products.includes(p))}>
              <span dir="auto">{p}</span>
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p data-testid="live-content-shown" className="tnum text-xs text-text-muted" aria-live="polite">
          <Num>{ar ? `يعرض ${int.format(shown)} من ${int.format(rows.length)}` : `Showing ${int.format(shown)} of ${int.format(rows.length)}`}</Num>
        </p>
        {dirty && (
          <button type="button" data-testid="live-content-clear" onClick={() => setState((s) => ({ ...initial(s.sort.key), sort: s.sort }))} className="min-h-[44px] rounded-lg px-2 text-xs font-semibold text-brand-700 hover:bg-surface-hover sm:min-h-9">
            {ar ? 'مسح الفلاتر' : 'Clear filters'}
          </button>
        )}
      </div>
    </div>
  )
}

/** The reading of the rows on screen: totals, who earns what share, the five leaders and how concentrated the spend is. */
export function ContentExplorerAnalysis({ rows, by, currency, ar }: { rows: ReportAd[]; by: MetricKey; currency: string | null; ar: boolean }) {
  const r = useMemo(() => readRows(rows, by, ar), [rows, by, ar])
  if (rows.length === 0) return null

  const money = (v: number | null) => (v === null ? '—' : withMark(int.format(v), currency))
  const tiles = [
    { label: ar ? 'الإنفاق' : 'Spend', value: money(r.spend) },
    { label: ar ? 'النتائج' : 'Results', value: r.orders === null ? '—' : int.format(r.orders) },
    { label: ar ? 'العائد' : 'Return', value: r.roas === null ? '—' : `${dec.format(r.roas)}×` },
    { label: ar ? 'تكلفة النتيجة' : 'Cost per result', value: money(r.costPerOrder === null ? null : Math.round(r.costPerOrder * 100) / 100) },
  ]
  const pct = (v: number | null) => (v === null ? '—' : `${int.format(Math.round(v * 100))}%`)
  const biggest = r.top[0]?.value ?? 0

  return (
    <section data-testid="live-content-analysis" className="mb-4 min-w-0 rounded-2xl border border-border bg-surface p-3 sm:p-4">
      <h4 className="mb-3 text-sm font-bold text-text-primary">
        <Num>{ar ? `قراءة ${int.format(r.count)} محتوى معروض` : `Reading of the ${int.format(r.count)} pieces shown`}</Num>
      </h4>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {tiles.map((t) => (
          <div key={t.label} className="min-w-0 rounded-xl bg-surface-secondary px-2 py-2 text-center">
            <dt className="truncate text-xs font-semibold text-text-muted">{t.label}</dt>
            <dd className="tnum whitespace-nowrap text-sm font-bold text-text-primary"><Num>{t.value}</Num></dd>
          </div>
        ))}
      </dl>

      {r.byPlatform.length > 1 && (
        <div data-testid="live-content-analysis-platforms" className="mt-3 flex flex-col gap-2">
          <p className="text-xs font-semibold text-text-muted">{ar ? 'حصة الإنفاق مقابل حصة النتائج' : 'Share of spend against share of results'}</p>
          {r.byPlatform.map((p) => (
            <div key={p.provider} className="grid grid-cols-[auto_1fr] items-center gap-2">
              <ProviderMark provider={p.provider} size={18} bare />
              <div className="flex min-w-0 flex-col gap-1">
                {([['spendShare', ar ? 'الإنفاق' : 'Spend', 'bg-brand-300'], ['ordersShare', ar ? 'النتائج' : 'Results', 'bg-brand-600']] as const).map(([k, label, color]) => (
                  <div key={k} className="flex items-center gap-2">
                    <div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-surface-secondary">
                      <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.round((p[k] ?? 0) * 100)}%` }} />
                    </div>
                    <span className="tnum w-20 shrink-0 text-end text-[11px] text-text-muted"><Num>{`${label} ${pct(p[k])}`}</Num></span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {r.top.length > 0 && (
        <div data-testid="live-content-analysis-top" className="mt-3 flex flex-col gap-1.5">
          <p className="text-xs font-semibold text-text-muted">{ar ? `الأعلى خمسة حسب ${LABEL[by].ar}` : `Top five by ${LABEL[by].en}`}</p>
          {r.top.map((t, i) => (
            <div key={`${t.name}-${i}`} className="flex items-center gap-2">
              <span dir="auto" className="w-2/5 min-w-0 truncate text-xs text-text-primary" title={t.name}>{t.name}</span>
              <div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-surface-secondary">
                <div className="h-full rounded-full bg-brand-600" style={{ width: `${biggest > 0 ? Math.max(4, Math.round((t.value / biggest) * 100)) : 0}%` }} />
              </div>
              <span className="tnum w-14 shrink-0 text-end text-xs font-semibold text-text-primary"><Num>{dec.format(t.value)}</Num></span>
            </div>
          ))}
        </div>
      )}

      {r.topTenShare !== null && r.count > 10 && (
        <p data-testid="live-content-analysis-concentration" className="tnum mt-3 text-xs text-text-secondary">
          <Num>{ar ? `أكبر 10 محتويات أخذت ${pct(r.topTenShare)} من الإنفاق` : `The ten biggest spenders took ${pct(r.topTenShare)} of the spend`}</Num>
        </p>
      )}
    </section>
  )
}
