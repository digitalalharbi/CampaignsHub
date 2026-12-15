import { Search, X } from 'lucide-react'
import { Select } from '@/components/ui/Select'
import { Num } from '@/components/ui/Num'
import { numberFormatter } from '@/lib/numerals'
import type { ReportAd } from '../ReportAdsSection'
import { firstDirection, type ExplorerState, type MetricKey } from './contentExplorerLogic'

/**
 * CONTENT-EXPLORER-001 — «كل المحتوى» on a live link, kept simple (Owner 2026-12-15): one search box and one order list.
 * Search and order work on the rows the link already carries; the count says how many of them are shown.
 */

const int = numberFormatter('en-US', { maximumFractionDigits: 0 })

const LABEL: Record<MetricKey, { ar: string; en: string }> = {
  spend: { ar: 'الإنفاق', en: 'Spend' },
  conversions: { ar: 'النتائج', en: 'Results' },
  roas: { ar: 'العائد', en: 'Return' },
  cpa: { ar: 'تكلفة النتيجة', en: 'Cost per result' },
  clicks: { ar: 'النقرات', en: 'Clicks' },
  ctr: { ar: 'معدل النقر', en: 'CTR' },
}

/** For a cost, the lower figure is the better one: its first option is the cheapest. */
function optionLabel(key: MetricKey, dir: 'asc' | 'desc', ar: boolean): string {
  const name = ar ? LABEL[key].ar : LABEL[key].en
  if (key === 'cpa') return `${name} — ${dir === 'asc' ? (ar ? 'الأقل أولًا' : 'lowest first') : (ar ? 'الأعلى أولًا' : 'highest first')}`

  return `${name} — ${dir === 'desc' ? (ar ? 'الأعلى أولًا' : 'highest first') : (ar ? 'الأقل أولًا' : 'lowest first')}`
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
  const options = available.flatMap((k) => {
    const first = firstDirection(k)
    const second = first === 'desc' ? 'asc' : 'desc'

    return [
      { value: `${k}:${first}`, label: optionLabel(k, first, ar) },
      { value: `${k}:${second}`, label: optionLabel(k, second, ar) },
    ]
  })
  const value = `${state.sort.key}:${state.sort.dir}`

  return (
    <div data-testid="live-content-explorer" className="mb-4 flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center">
      <div className="relative min-w-0 flex-1">
        <Search size={16} aria-hidden className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-text-muted" />
        <input
          type="search"
          inputMode="search"
          enterKeyHint="search"
          data-testid="live-content-search"
          dir="auto"
          value={state.query}
          onChange={(e) => { const q = e.target.value; setState((s) => ({ ...s, query: q })) }}
          placeholder={ar ? 'ابحث باسم المحتوى أو المنصة' : 'Search by content or platform'}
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

      {options.length > 0 && (
        <Select
          data-testid="live-content-sort"
          aria-label={ar ? 'ترتيب' : 'Order'}
          value={value}
          options={options}
          onChange={(e) => {
            const [key, dir] = e.target.value.split(':') as [MetricKey, 'asc' | 'desc']
            setState((s) => ({ ...s, sort: { key, dir } }))
          }}
          className="sm:w-64"
        />
      )}

      <p data-testid="live-content-shown" className="tnum shrink-0 text-xs text-text-muted" aria-live="polite">
        <Num>{ar ? `يعرض ${int.format(shown)} من ${int.format(rows.length)}` : `Showing ${int.format(shown)} of ${int.format(rows.length)}`}</Num>
      </p>
    </div>
  )
}
