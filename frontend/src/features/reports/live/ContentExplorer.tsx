import { Search, X } from 'lucide-react'
import { Select } from '@/components/ui/Select'
import { Num } from '@/components/ui/Num'
import { numberFormatter } from '@/lib/numerals'
import type { ReportAd } from '../ReportAdsSection'
import { type ExplorerState, type MetricKey } from './contentExplorerLogic'

/**
 * CONTENT-EXPLORER-001 — «كل المحتوى» on a live link, kept simple (Owner 2026-12-15): one search box and one order list.
 * Search and order work on the rows the link already carries; the count says how many of them are shown.
 */

const int = numberFormatter('en-US', { maximumFractionDigits: 0 })

const LABEL: Record<MetricKey, { ar: string; en: string }> = {
  spend: { ar: 'الإنفاق', en: 'Spend' },
  conversions: { ar: 'الطلبات', en: 'Orders' },
  roas: { ar: 'العائد', en: 'Return' },
  cpa: { ar: 'تكلفة النتيجة', en: 'Cost per result' },
  impressions: { ar: 'الظهور', en: 'Impressions' },
  clicks: { ar: 'النقرات', en: 'Clicks' },
  ctr: { ar: 'معدل النقر', en: 'CTR' },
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
  // Always from the highest: one option for each figure the link carries.
  const options = available.map((k) => ({ value: k, label: ar ? LABEL[k].ar : LABEL[k].en }))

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
          placeholder={ar ? 'ابحث باسم المحتوى أو المنصة' : 'Search by content name or platform'}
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
        <div className="flex shrink-0 items-center gap-2">
          <span className="text-sm text-text-secondary">{ar ? 'ترتيب حسب' : 'Order by'}</span>
          <Select
            data-testid="live-content-sort"
            aria-label={ar ? 'ترتيب حسب' : 'Order by'}
            value={state.sort.key}
            options={options}
            onChange={(e) => {
              const key = e.target.value as MetricKey
              setState((s) => ({ ...s, sort: { key, dir: 'desc' } }))
            }}
            className="h-11 min-w-36"
          />
        </div>
      )}

      <p data-testid="live-content-shown" className="tnum shrink-0 text-xs text-text-muted" aria-live="polite">
        <Num>{`${int.format(shown)} / ${int.format(rows.length)}`}</Num>
      </p>
    </div>
  )
}
