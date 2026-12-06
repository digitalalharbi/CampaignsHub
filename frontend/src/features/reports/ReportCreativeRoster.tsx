import { useMemo, useState } from 'react'
import { cutColumns } from './reportColumns'
import { AdPoster } from '@/features/content/AdPoster'
import { DataMetricTable, type Column, type Row } from '@/components/ui/MetricTable'
import { providerLabel } from '@/features/campaigns/labels'
import { creatives as countedCreatives } from '@/lib/counted'
import type { ReportAd } from './ReportAdsSection'
import type { CreativePreview } from '@/features/content/api'
import type { Locale } from '@/stores/ui'
import { rosterGap } from './rosterGap'

/**
 * REPORT-CREATIVE-TRUTH-001 §B — what we ran, beside what worked.
 *
 * ## The two questions are not the same question
 *
 * `ReportAdsSection` above answers «which of these performed», three times over: a top list, a
 * weakest list, and a ranked group per objective. None of them answers «what did you run for me»,
 * and that is the question a client asks when they are paying for sixty-five creatives and can see
 * six. A report that only ever shows its winners is not lying about any single figure and is still
 * the wrong document.
 *
 * ## Why it is a table and not more cards
 *
 * Sixty-five posters is a gallery, and a gallery is read by browsing. This list is read by looking
 * for one thing — «is the video we shot in here, and what did it do» — so it is a table, with the
 * poster kept as a thumbnail so the row is still recognisable at a glance.
 *
 * It is `DataMetricTable`, not a hand-rolled `<table>`, which is what `metricTableContract` caught
 * when this shipped as one: seventeen surfaces once each had their own answer to where a figure sits
 * in its cell and whether a column can be ordered, and the longest list in a client's report is the
 * last place to add an eighteenth. Sorting comes with the primitive — «which cost the most» and
 * «which got the most clicks» are the two questions this list exists to be asked.
 *
 * ## The count is the honest part
 *
 * A full report reaches the whole estate and says it withheld nothing. A five-page summary presents
 * fewer on purpose — and SAYS how many it left out, rather than letting six ads read as the account.
 * Neither number is derived here: both come from the generator, which counted the scope before it
 * applied any bound.
 */
export type RosterRow = {
  id?: string
  /** The share-bound handle the content drilldown opens this row by — never an internal id. */
  content_key?: string
  name?: string | null
  provider?: string | null
  preview?: CreativePreview | null
  format?: string | null
  objective?: string | null
  metrics?: {
    spend?: number | null
    impressions?: number | null
    clicks?: number | null
    conversions?: number | null
    ctr?: number | null
  } & Record<string, number | string | null | undefined> | null
}

/**
 * How many rows the roster draws before it offers more — REPORT-CREATIVE-TRUTH-001 §D.
 *
 * The payload now carries every creative that ran, because a disclosed «65 ran, 60 listed» was a
 * disclosed gap and still a gap. Four thousand table rows in one pass is its own defect, so the
 * table renders a page at a time and says how many remain. Nothing is withheld: the rest are one
 * press away, and the press is in the document rather than behind a request.
 */
const PAGE = 50

export function ReportCreativeRoster({
  roster,
  inScope,
  withheld,
  unmeasured,
  hidden,
  currency,
  locale,
  form,
  countOnly = false,
  onOpen,
  chosen,
}: {
  roster: RosterRow[] | undefined
  /** REPORT-TABLES-OWNER-COLUMNS-001 — the Owner's content-table choice; absent means every column. */
  chosen?: string[]
  /** How many creatives ran in this report's scope — counted before any bound was applied. */
  inScope?: number | null
  /** And how many of those this document does not list. */
  withheld?: number | null
  /**
   * REPORT-ROSTER-NO-DELIVERY-001 — how many of the withheld ones had no figures at all in the period (they did not run). They are
   * said as such, so «غير معروضة هنا» is left for what a summary really cut.
   */
  unmeasured?: number | null
  /**
   * REPORT-OWNER-CONTROLS-ALL-001 — creatives the report's owner took off THIS link. They are in every total
   * on the page and in none of its lists, and the page says so rather than leave content that adds up to less.
   */
  hidden?: number | null
  /** MONEY-USD-001 — the currency these figures were measured in. Null prints no currency. */
  currency?: string | null
  locale: Locale
  /** `executive_summary` states the count and withholds the list; anything else prints it. */
  form?: string | null
  /**
   * A PAGINATED surface — a deck slide — which cannot hold the list whatever the form says.
   *
   * The printed deck renders this on one landscape A4 slide through the same `SlideBody` the
   * on-screen report uses, and the slide auto-fits to whatever it is given. With sixty roster rows
   * on it the fit came out at 16.6% with 406 elements clipped, which fails the renderer's own
   * readable-limit gate and BLOCKS the PDF export entirely — measured on a four-platform report.
   *
   * The list is not lost: it stays on the interactive report, in the document form, and in the
   * spreadsheet exports, all of which can scroll or paginate. What a slide gets is the count, which
   * is the part that must never go missing — REPORT-CREATIVE-TRUTH-001, «a report showed a curated
   * handful and said nothing about the rest».
   */
  countOnly?: boolean
  /** Opens one creative's own detail, where the surface can open one. */
  onOpen?: (ad: ReportAd) => void
}) {
  const ar = locale === 'ar'
  const rows = roster ?? []
  const scope = inScope ?? 0
  /*
   * Declared before the early return below, because hooks are ordered and an early return would
   * make this one conditional — the lint rule that caught it is right, and the bug it prevents is a
   * component that keeps a DIFFERENT reader's paging state after a re-render.
   */
  const [shown, setShown] = useState(PAGE)

  /* Every hook is declared above the early return below: the rules of hooks, and a roster that goes empty then full again. */
  const visible = useMemo(() => rows.slice(0, shown), [rows, shown])
  /*
   * PERF-RENDER-001 — the table's inputs keep their identity between renders.
   *
   * `DataMetricTable` memoises its cells on `[columns, rows]`; built inline, both were new arrays on
   * every render of this section, so every parent re-render formatted every figure of every visible
   * row again. Memoised on what actually changes — the rows shown, the language, the currency and
   * the owner's column choice — a re-render that changed none of them draws the same cells.
   */
  const tableColumns = useMemo(
    () => cutColumns(chosen, columns(ar, currency ?? null), { provider: 'platform', spend: 'spend', impressions: 'impressions', clicks: 'clicks', conversions: 'results' }),
    [chosen, ar, currency],
  )
  const tableRows = useMemo(() => visible.map((row, i) => line(row, i, locale, onOpen)), [visible, locale, onOpen])


  /*
   * Nothing ran, so there is nothing to say here.
   *
   * The ads section above already prints WHY the window is empty, in its own words, and a second
   * heading over a second empty state would tell the reader the same absence twice.
   */
  const hiddenCount = Math.max(0, hidden ?? 0)
  const hiddenNote = hiddenCount > 0 && (
    <p data-testid="report-roster-hidden" className="text-xs text-text-secondary">
      {ar
        ? `${countedCreatives(hiddenCount, locale)} أخفاها صاحب التقرير عن هذا الرابط — الإجماليات في هذه الصفحة تشملها.`
        : `${countedCreatives(hiddenCount, locale)} hidden by the report owner on this link — the totals on this page include them.`}
    </p>
  )

  if (scope === 0 || rows.length === 0) {
    return hiddenNote || null
  }

  const summary = form === 'executive_summary' || countOnly
  const left = Math.max(0, withheld ?? 0)
  const remaining = rows.length - visible.length
  return (
    <section data-testid="report-roster" data-state={summary ? 'counted' : 'listed'} className="mt-6 flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-bold text-text-primary">
          {ar ? 'كل ما نُشر خلال الفترة' : 'Everything that ran'}
        </h3>
        <p data-testid="report-roster-scope" className="text-xs text-text-secondary">
          {countedCreatives(scope, locale)}
          {left > 0 && (
            <span data-testid="report-roster-withheld">
              {rosterGap(rows.length, left, unmeasured ?? 0, ar)}
            </span>
          )}
        </p>
      </div>
      {hiddenNote}

      {/*
        A summary states the count and withholds the list.

        «Reduce prose drastically» applies to a five-page deck most of all, and sixty-five rows in
        it would be the opposite. What it must not do is stay SILENT about the sixty-five, which is
        the defect this whole unit is about — so the sentence stays and only the table goes.
      */}
      {summary
        ? (
          <p data-testid="report-roster-summary-note" className="text-sm text-text-secondary">
            {countOnly && form !== 'executive_summary'
              ? (ar
                  ? 'القائمة الكاملة في التقرير التفاعلي وفي ملفات التصدير.'
                  : 'The full list is in the interactive report and in the exported files.')
              : (ar
                  ? 'هذا ملخّص تنفيذي — يعرض الأعلى أداءً فقط. القائمة الكاملة في التقرير التفصيلي.'
                  : 'This is an executive summary — it shows the top performers only. The full list is in the detailed report.')}
          </p>
        )
        : (
          <DataMetricTable
            /* REPORT-TABLES-OWNER-COLUMNS-001 — the Owner's content-table choice, on the saved page as on the print. */
            columns={tableColumns}
            rows={tableRows}
            /* Spend descending: the money is what a reader scans this list for first. */
            initialSort={{ column: 2, dir: 'desc' }}
          />
        )}

      {/*
        The rest, one press away — never a silent truncation.
        
        This is the difference between a bound and a page: the rows are all here, and the button
        says exactly how many are still to draw. A reader who wants the whole list gets it without
        leaving the document, and a reader who wanted the top twenty never pays for four thousand.
      */}
      {!summary && remaining > 0 && (
        <button
          type="button"
          data-testid="report-roster-more"
          onClick={() => setShown((n) => n + PAGE)}
          className="self-start rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-text-secondary transition-colors hover:border-brand-400 hover:text-text-primary"
        >
          {ar
            ? `عرض ${Math.min(PAGE, remaining)} إضافية — بقي ${remaining}`
            : `Show ${Math.min(PAGE, remaining)} more — ${remaining} remaining`}
        </button>
      )}
    </section>
  )
}

/**
 * The columns, in the order the question is asked: what is it, where did it run, what did it cost.
 *
 * Money carries the scope's own currency or none at all — `currency: null` prints the figure bare,
 * which is the money contract's rule rather than this table's opinion.
 */
function columns(ar: boolean, currency: string | null): Column[] {
  return [
    { key: 'creative', label: ar ? 'المادة' : 'Creative', kind: 'text' },
    { key: 'provider', label: ar ? 'المنصة' : 'Platform', kind: 'text' },
    { key: 'spend', label: ar ? 'الإنفاق' : 'Spend', kind: 'money', currency },
    { key: 'impressions', label: ar ? 'الظهور' : 'Impressions', kind: 'number' },
    { key: 'clicks', label: ar ? 'النقرات' : 'Clicks', kind: 'number' },
    { key: 'conversions', label: ar ? 'النتائج' : 'Results', kind: 'number' },
    { key: 'ctr', label: ar ? 'معدل النقر' : 'CTR', kind: 'percent', digits: 2 },
  ]
}

/**
 * One creative's row.
 *
 * The figures are handed over RAW — the primitive formats them, and an unreported one stays `null`
 * rather than becoming a zero. «0 نقرة» on a creative nobody measured is a claim that it was seen
 * and ignored, in the one table a client scans for the thing they paid for.
 */
function line(row: RosterRow, index: number, locale: Locale, onOpen?: (ad: ReportAd) => void): Row {
  const ar = locale === 'ar'
  const m = row.metrics ?? null

  const name = (
    <div className="flex min-w-0 items-center gap-2">
      <AdPoster
        preview={row.preview ?? null}
        name={row.name ?? ''}
        className="h-9 w-12 shrink-0"
        testid={`report-roster-poster-${index}`}
        /*
          CONTENT-THUMB-FILL-001 — 36×48 pixels is a thumbnail, and a thumbnail fills.

          The rule it used to follow, «a story is contained, never covered», is about a surface
          somebody READS. At this size nobody reads a call to action; this is what you recognise a
          row by, and a horizontal still sitting in it with grey bands down two sides is just a
          smaller picture of nothing.
        */
        fit="cover"
        forClient
      />
      <span className="truncate font-medium text-text-primary" title={row.name ?? undefined}>
        {row.name ?? '—'}
      </span>
    </div>
  )

  return {
    /*
      Openable only where the surface can open one — the printed page cannot, and a control that
      invites a press it can never answer is the defect the ad cards shipped with.
    */
    creative: onOpen === undefined
      ? <div data-testid="report-roster-row">{name}</div>
      : (
        <button
          type="button"
          data-testid="report-roster-open"
          onClick={() => onOpen(asReportAd(row))}
          aria-label={ar ? `تفاصيل ${row.name ?? ''}` : `Details for ${row.name ?? ''}`}
          className="w-full rounded-lg text-start transition-colors hover:text-brand-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500"
        >
          <span data-testid="report-roster-row">{name}</span>
        </button>
      ),
    provider: row.provider ? providerLabel(row.provider, locale) : null,
    spend: m?.spend ?? null,
    impressions: m?.impressions ?? null,
    clicks: m?.clicks ?? null,
    conversions: m?.conversions ?? null,
    ctr: m?.ctr ?? null,
  }
}

/**
 * A presented row, in the shape the ad detail already reads.
 *
 * `CreativeRows::present()` nests the figures under `metrics`; `ReportAdDetail` reads them flat,
 * because the ranker hands it flattened rows. Flattening here is what lets ONE detail component
 * serve both lists — the alternative was a second detail that reads the other shape, which is how
 * «best ad» came to mean two things in one document.
 */
function asReportAd(row: RosterRow): ReportAd {
  const m = row.metrics ?? null

  return {
    id: row.id,
    name: row.name,
    provider: row.provider,
    objective: row.objective,
    preview: row.preview,
    spend: m?.spend ?? null,
    impressions: m?.impressions ?? null,
    clicks: m?.clicks ?? null,
    conversions: m?.conversions ?? null,
    ctr: m?.ctr ?? null,
  }
}
