import { memo, useEffect, useState } from 'react'
import { ProviderName } from '@/components/ProviderMark'
import { AdPoster } from '@/features/content/AdPoster'
import { MetricLineChart } from '@/features/analytics/charts'
import { canonicalPlatform } from '@/lib/platforms'
import { numberFormatter } from '@/lib/numerals'
import { Num } from '@/components/ui/Num'
import type { Locale } from '@/stores/ui'
import { figuresFor, type ReportAd } from '../ReportAdsSection'
import { PendingConversionChip } from '../PendingConversionChip'
import type { RosterRow } from '../ReportCreativeRoster'
import { LazyReportAdDetail as ReportAdDetail } from '../ReportAdDetailLoader'
import { fetchLiveContent, type AdsBasis, type LiveContentPayload } from '../api'

/**
 * One shape for a piece of content, whichever list it came from.
 *
 * The ranked lists carry their figures at the top level and the roster nests them under `metrics`.
 * Both are the same `CreativeMetrics` reading; flattening here means a tile, a strip and the detail
 * dialog all state a creative's figures through ONE function (`figuresFor`) rather than each
 * remembering which list it is holding.
 */
export function asContent(row: RosterRow | ReportAd): ReportAd {
  if (!('metrics' in row) || row.metrics === null || row.metrics === undefined) return row as ReportAd

  const { metrics, ...rest } = row as RosterRow

  return { ...(metrics as Record<string, unknown>), ...rest } as ReportAd
}

/**
 * PERF-RENDER-001 — a tile re-renders only when ITS content changes.
 *
 * The content grid draws up to fifty tiles at a time and sits inside a page that re-renders on every
 * filter change, refresh tick and dialog open. Each tile's props are stable by construction — the
 * row object comes from a memoised sort, the open handler is memoised in `LiveSharedReport` — so a
 * shallow comparison lets the grid skip the fifty poster + figures re-renders that changed nothing.
 */
/** Counts a card can print beside its rank. Money and ratio metrics keep their own rules in `figuresFor`. */
const RANKED_COUNTS = new Set(['impressions', 'reach', 'clicks', 'landing_page_views', 'engagements', 'video_views', 'video_completions', 'leads', 'qualified_leads', 'purchases', 'conversions', 'installs', 'registrations', 'in_app_events'])

/**
 * The figure a card is ranked by must be on the card. ChatGPT ads are ranked by clicks (fallback ladder) and printed only
 * «Spend», so the order read as arbitrary. The ranked count leads; the card keeps three figures. Latin digits, no currency mark.
 */
export function withRankedFigure(figures: { label: string; value: string; pending?: string | null }[], content: ReportAd, basis: AdsBasis | null | undefined, ar: boolean) {
  const metric = basis?.metric
  if (!metric || !RANKED_COUNTS.has(metric)) return figures
  const raw = (content as Record<string, unknown>)[metric]
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return figures
  const label = (ar ? basis?.label_ar : basis?.label_en) ?? metric
  if (figures.some((f) => f.label === label)) return figures
  const value = numberFormatter('en-US', { maximumFractionDigits: 0 }).format(raw)

  return [{ label, value }, ...figures].slice(0, 3)
}

/**
 * CONTENT-CARD-BY-OBJECTIVE-001 — Owner 2026-11-21: the card states its objective's figures (sales: spend, orders, return;
 * traffic: spend, clicks, click rate). The server names the family; a row without one reads as sales when it carries orders or a
 * return, and as traffic otherwise.
 */
export function cardFamily(content: ReportAd): string {
  if (content.card_family) return content.card_family
  const orders = (content as Record<string, unknown>).orders
  const purchases = (content as Record<string, unknown>).purchases

  return (typeof content.roas === 'number' && content.roas > 0) || (typeof orders === 'number' && orders > 0) || (typeof purchases === 'number' && purchases > 0)
    ? 'sales'
    : 'traffic'
}

/** Static class names, so Tailwind sees every one. */
const FIGURE_COLS: Record<number, string> = { 1: 'sm:grid-cols-1', 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-3', 4: 'sm:grid-cols-4' }

/** CONTENT-GROUPS-COVER-001 — one content card: the frame, the cover's size and the figures, shared by a single ad and by a content across platforms. */
export const CONTENT_CARD_SHELL = 'flex min-w-0 flex-col gap-2 overflow-hidden rounded-2xl border border-border bg-surface p-3 text-start'
export const CONTENT_CARD_OPENS = 'transition-colors hover:border-brand-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500'
export const CONTENT_CARD_COVER = 'h-28 w-full sm:h-36'

/**
 * Rows on a phone, columns above it. Three columns in a two-up phone grid left each cell about fifty pixels: a label cut to
 * «نسبة ا…» and «3.11%» broken across two lines. A figure is never truncated — «…05 SAR» hides the one part of it that matters.
 *
 * CONTENT-CARDS-PARALLEL-001 (Owner 2026-12-01) — the figures fill the card's width whatever their count (one figure in a
 * three-column grid left two thirds of the row empty), and sit at the card's foot (`mt-auto`), so cards side by side keep their
 * figures on one line even when a name or a missing cover changes the height above.
 */
export function ContentCardFigures({ figures, ar }: { figures: { label: string; value: string; pending?: string | null }[]; ar: boolean }) {
  if (figures.length === 0) return null

  return (
    <dl className={`mt-auto grid grid-cols-1 gap-1 sm:gap-1.5 sm:text-center ${FIGURE_COLS[Math.min(figures.length, 4)] ?? 'sm:grid-cols-3'}`}>
      {figures.map((f) => (
        <div key={f.label} className="flex min-w-0 items-baseline justify-between gap-2 rounded-lg bg-surface-secondary px-2 py-1 sm:block sm:px-1 sm:py-1.5">
          <dt className="truncate text-[10px] font-semibold text-text-muted">{f.label}</dt>
          <dd className="tnum whitespace-nowrap text-[11px] font-bold leading-tight text-text-primary"><Num>{f.value}</Num></dd>
          {f.pending !== undefined && f.pending !== null && <PendingConversionChip currency={f.pending || null} ar={ar} />}
        </div>
      ))}
    </dl>
  )
}

export const ContentTile = memo(function ContentTile({
  content,
  locale,
  currency,
  onOpen,
  rank,
  resultsOnly = false,
  rankedBy,
}: {
  content: ReportAd
  locale: Locale
  currency: string | null
  onOpen?: (content: ReportAd) => void
  rank?: number
  /** CLIENT-REPORT-FRAMING-001 — the summary's tiles state results, never spend or cost. */
  resultsOnly?: boolean
  /** The ranking basis of the list this tile sits in: the figure the card is ranked by is shown on it (counts only, never a money mark). */
  rankedBy?: AdsBasis | null
}) {
  const ar = locale === 'ar'
  const provider = content.provider ? canonicalPlatform(content.provider) : null
  const figures = withRankedFigure(figuresFor(content, ar, currency, { resultsOnly, family: cardFamily(content) }), content, rankedBy, ar)
  const openable = onOpen !== undefined && !!content.content_key

  const body = (
    <>
      <div className="relative">
      {/*
          CONTENT-THUMB-FILL-001 — a report's content card is a COVER, so it fills.

          The owner accepted the library's covers («الغلاف للمحتويات رائع») and reported this
          surface in the same message: «في التقارير لم يتم تحديث الغلاف … أبعاد الغلاف غير ملائمة».
          The library card was fixed through `mediaFit`'s `cover` surface; this one draws through
          `AdPoster`, whose default derives the fit from the asset's shape and therefore letterboxed
          every creative whose shape was not the tile's — which is most of them, and all of the ones
          whose shape the platform never sent.

          `fit="cover"` and not a new surface prop: the explicit override already exists on this
          component and means exactly «this surface fills». The asset is one click away in the
          viewer, which still contains — §12's line, and the one this change would be wrong to cross.
      */}
        <AdPoster preview={content.preview ?? null} name={content.name ?? ''} className={CONTENT_CARD_COVER} testid="live-content-poster" fit="cover" forClient provider={content.provider ?? null} />
        {rank !== undefined && (
          <span className="tnum absolute start-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-bold text-white">
            <Num>{`#${rank}`}</Num>
          </span>
        )}
      </div>
      <div className="min-w-0">
        {/* REPORT-COMPACT-001 — `dir="auto"`: a Latin ad name in an Arabic page was cut from the wrong end. */}
        {/* REPORT-PHONE-FIT-001 — a phone has no hover to read a cut name: there it takes up to two lines, only when it needs them; the figures sit at the foot (`mt-auto`), so a row stays even. */}
        <div dir="auto" className="truncate text-start text-sm font-bold text-text-primary max-sm:line-clamp-2 max-sm:whitespace-normal max-sm:break-words" title={content.name ?? undefined}>{content.name ?? '—'}</div>
        {provider && (
          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-text-muted">
            <ProviderName provider={provider} locale={locale === 'ar' ? 'ar' : 'en'} size={16} />
          </div>
        )}
      </div>
      <ContentCardFigures figures={figures} ar={ar} />
    </>
  )

  return openable ? (
    <button
      type="button"
      data-testid="live-content-tile"
      data-content-key={content.content_key}
      onClick={() => onOpen?.(content)}
      aria-label={ar ? `تفاصيل ${content.name ?? ''}` : `Details for ${content.name ?? ''}`}
      className={`${CONTENT_CARD_SHELL} ${CONTENT_CARD_OPENS}`}
    >
      {body}
    </button>
  ) : (
    <article data-testid="live-content-tile" className={CONTENT_CARD_SHELL}>{body}</article>
  )
})

/**
 * The content drilldown's dialog — the card's figures, the media, and the content's own trend.
 *
 * The figures shown first are the ones the reader clicked, from the list they clicked them in, so the
 * dialog opens instantly; the trend arrives after. Its three states stay three: a skeleton while it is
 * asked for, a sentence when it could not be read, and the chart — or «no delivery in this period» when
 * every point came back unreported, which is a fact about the content rather than a failure.
 */
export function LiveContentDetail({
  token,
  secret,
  content,
  from,
  to,
  currency,
  locale,
  onClose,
}: {
  token: string
  secret?: string
  content: ReportAd
  from: string
  to: string
  currency: string
  locale: Locale
  onClose: () => void
}) {
  const ar = locale === 'ar'
  const [state, setState] = useState<{ kind: 'pending' } | { kind: 'failed' } | { kind: 'ready'; data: LiveContentPayload }>({ kind: 'pending' })
  const key = content.content_key ?? ''

  useEffect(() => {
    let live = true
    setState({ kind: 'pending' })
    fetchLiveContent(token, key, { from, to, password: secret })
      .then(({ status, envelope }) => {
        if (!live) return
        setState(status === 200 && envelope.data ? { kind: 'ready', data: envelope.data } : { kind: 'failed' })
      })
      .catch(() => live && setState({ kind: 'failed' }))

    return () => { live = false }
  }, [token, key, from, to, secret])

  const shown = state.kind === 'ready' ? asContent(state.data.content) : content
  const reported = state.kind === 'ready' ? state.data.trend.filter((p) => p.reported) : []
  const spendDrawable = reported.length > 0 && reported.every((p) => typeof p.spend === 'number')
  // RESULT-EVENTS-001 — a content's daily line is never the platform's generic conversion under «Results».
  const genericResults = false

  return (
    <ReportAdDetail ad={shown} currency={currency} locale={locale} onClose={onClose}>
      <section data-testid="live-content-trend" data-state={state.kind} className="rounded-xl border border-border p-3">
        <h4 className="mb-2 text-sm font-bold text-text-primary">
          {state.kind === 'ready' && state.data.granularity === 'week'
            ? (ar ? 'الأداء أسبوعيًا' : 'Weekly performance')
            : (ar ? 'الأداء يوميًا' : 'Daily performance')}
        </h4>
        {state.kind === 'pending' && <div className="h-44 animate-pulse rounded-lg bg-surface-secondary" aria-busy="true" />}
        {state.kind === 'failed' && (
          <p className="py-8 text-center text-sm text-text-secondary">{ar ? 'تعذّر تحميل اتجاه هذا المحتوى.' : 'This content’s trend could not be loaded.'}</p>
        )}
        {state.kind === 'ready' && reported.length === 0 && (
          <p data-testid="live-content-trend-silent" className="py-8 text-center text-sm text-text-secondary">
            {ar ? 'لم يُعرض هذا المحتوى في هذه الفترة.' : 'This content did not run in this period.'}
          </p>
        )}
        {state.kind === 'ready' && reported.length > 0 && (
          <MetricLineChart
            data={state.data.trend}
            currency={currency}
            height={200}
            rightAxisFor={genericResults ? 'conversions' : 'clicks'}
            series={[
              ...(spendDrawable ? [{ key: 'spend', name: ar ? 'الإنفاق' : 'Spend', color: 'var(--brand-600)', kind: 'money' as const }] : []),
              ...(spendDrawable && genericResults ? [] : [{ key: 'clicks', name: ar ? 'النقرات' : 'Clicks', color: 'var(--info)', kind: 'num' as const }]),
              // NASEL 2026-10-29 — a content whose link defines verified Results, or none, has no generic «Results» line.
              ...(genericResults ? [{ key: 'conversions', name: ar ? 'النتائج' : 'Results', color: 'var(--purple)', kind: 'num' as const }] : []),
            ]}
          />
        )}
      </section>
    </ReportAdDetail>
  )
}
