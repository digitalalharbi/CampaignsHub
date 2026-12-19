import { ArrowUpDown, Search, X } from 'lucide-react'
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
  // CONTENT-SORT-OBJECTIVE-001 — a lead-generation report's one result: form leads plus landing-page completions.
  results: { ar: 'النتائج', en: 'Results' },
}

/**
 * CONTENT-DIRECTION-001 — highest or lowest first, as a switch of four bars (Owner 2026-12-15): the bars fall from the tallest
 * for «highest first» and rise from the shortest for «lowest first», and move between the two when pressed.
 */
const BAR = [0.35, 0.55, 0.75, 1] as const

function DirectionSwitch({ dir, ar, onToggle }: { dir: 'asc' | 'desc'; ar: boolean; onToggle: () => void }) {
  const high = dir === 'desc'
  const word = high ? (ar ? 'الأعلى' : 'Highest') : (ar ? 'الأقل' : 'Lowest')

  return (
    <button
      type="button"
      data-testid="live-content-direction"
      data-dir={dir}
      onClick={onToggle}
      aria-label={ar ? `الترتيب من ${word} أولًا، اضغط للتبديل` : `Ordered ${word.toLowerCase()} first, press to switch`}
      title={word}
      className="flex size-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-border bg-surface text-sm text-text-primary hover:bg-surface-hover sm:w-auto sm:px-3"
    >
      <span aria-hidden className="flex h-5 items-end gap-[3px]" dir="ltr">
        {(high ? [...BAR].reverse() : BAR).map((h, i) => (
          <span key={i} className="w-[4px] rounded-sm bg-brand-500 transition-[height] duration-200 ease-out motion-reduce:transition-none" style={{ height: `${Math.round(h * 100)}%` }} />
        ))}
      </span>
      {/* The word is the button's name on a phone (aria-label / title) and printed beside the bars from `sm` up. */}
      <span className="hidden min-w-10 text-start sm:inline">{word}</span>
    </button>
  )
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
    /*
     * CONTENT-TOOLBAR-MOBILE-001 (Owner 2026-12-19) — the toolbar was four stacked rows on a phone. Now it is two: the search box with the
     * direction button (the four bars alone) on the first, and the order-by chips in ONE row that scrolls inside itself, with the count at
     * its end, on the second. From `sm` up it is the single row it always was (`sm:contents` lets the second row's children join it).
     */
    <div data-testid="live-content-explorer" className="mb-4 grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 sm:flex">
      <div className="relative min-w-0 sm:order-1 sm:flex-1">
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
        <div className="sm:order-3">
          <DirectionSwitch
            dir={state.sort.dir}
            ar={ar}
            onToggle={() => setState((s) => ({ ...s, sort: { key: s.sort.key, dir: s.sort.dir === 'desc' ? 'asc' : 'desc' } }))}
          />
        </div>
      )}

      <div className="col-span-2 flex min-w-0 items-center gap-2 sm:contents">
        {options.length > 0 && (
          <div className="flex min-w-0 flex-1 items-center gap-2 sm:order-2 sm:flex-none">
            <ArrowUpDown size={15} aria-hidden className="shrink-0 text-text-muted sm:hidden" />
            <span className="hidden text-sm text-text-secondary sm:inline">{ar ? 'ترتيب حسب' : 'Order by'}</span>
            <Select
              data-testid="live-content-sort"
              aria-label={ar ? 'ترتيب حسب' : 'Order by'}
              value={state.sort.key}
              options={options}
              onChange={(e) => {
                const key = e.target.value as MetricKey
                setState((s) => ({ ...s, sort: { key, dir: s.sort.dir } }))
              }}
              // One row that scrolls inside itself on a phone; the usual wrapping pills from `sm` up.
              className="min-w-0 flex-1 flex-nowrap overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>button]:min-h-9 [&>button]:shrink-0 [&>button]:px-3 [&>button]:text-xs sm:flex-none sm:flex-wrap sm:overflow-visible sm:[&>button]:min-h-10 sm:[&>button]:px-4 sm:[&>button]:text-sm"
            />
          </div>
        )}

        <p data-testid="live-content-shown" className="tnum ms-auto shrink-0 text-xs text-text-muted sm:order-4 sm:ms-0" aria-live="polite">
          <Num>{`${int.format(shown)} / ${int.format(rows.length)}`}</Num>
        </p>
      </div>
    </div>
  )
}
