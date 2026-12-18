import { creativeKindLabel } from './creativeKind'
import { canonicalObjectiveLabel, type CanonicalObjectiveKey } from '@/features/campaigns/canonicalObjectives'
import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ArrowDownRight, ArrowUpRight, ChevronLeft, ChevronRight, Clock, EyeOff, Gauge, ImageIcon, Layers, PlayCircle } from 'lucide-react'
import { absenceLabel, absenceShort, assetAspect, mediaFitClass, posterSource, readPreview } from './adPreview'
import { getCreativePulse, type CreativePulse, type CreativeMove, type PathComparison } from './pulse'
import { formatMetric, metricLabel, metricState } from './metrics'
import { imageLoading } from './format'
import { VideoPoster } from './VideoPoster'
import {
  libraryQueryString,
  type CreativeCard,
  type LibraryFilterOptions,
  type LibraryQuery,
} from './api'
import { ErrorState, Skeleton } from '@/components/ui/States'
import { useUi } from '@/stores/ui'
import { days as countedDays } from '@/lib/counted'
import { marketingPathLabel, objectiveLabel, providerLabel } from '@/features/campaigns/labels'
import { ChoiceSelect } from '@/components/ui/Select'

/**
 * §15.11 — creative analysis inside the dashboard, in `/app` and `/agency`.
 *
 * ## It is the same query as the library
 *
 * The section is handed the dashboard's own filters and window and sends them to `/creatives/pulse`,
 * which runs the library's query and aggregates it. So changing the platform filter above changes
 * these cards, and every card links into the library carrying the filters it was computed under —
 * the figure the reader clicked and the page they land on are the same selection.
 *
 * ## Nothing here is «the best creative»
 *
 * Every ranking names the metric it used and the marketing path it was computed inside, because
 * those are the two things that make it checkable. An account running awareness and sales together
 * has two best videos and they are best at different things; collapsing them into one card would be
 * the blended-CPA defect §14 exists to prevent, wearing a thumbnail.
 *
 * ## No video element renders here
 *
 * A dashboard is the worst place to mount players: it is the page most often left open. Posters
 * only, and a creative opens in the library's viewer where a player is mounted on demand.
 */

const COPY = {
  ar: {
    title: 'تحليل المحتوى',
    subtitle: 'من الأرقام نفسها التي تقرأها المكتبة والتقارير — لا مصدر ثانٍ.',
    openLibrary: 'فتح المكتبة',
    empty: 'لا توجد إعلانات ضمن هذا التحديد.',
    error: 'تعذّر تحميل تحليل الإعلان.',
    bestByObjective: 'الأفضل حسب هدف الحملة',
    bestImage: 'أفضل صورة',
    bestVideo: 'أفضل فيديو',
    growing: 'الأسرع نموًا',
    declining: 'الإعلانات المتراجعة',
    fatigue: 'حالة إجهاد الإعلان',
    alerts: 'تنبيهات الإجهاد',
    spendAtRisk: 'إنفاق مستمر على إعلان مُجهَد',
    spendByKind: 'توزيع الإنفاق حسب نوع الإعلان',
    imageVsVideo: 'الصور مقابل الفيديو',
    bestPlatform: 'أفضل منصة لكل إعلان',
    lastSync: 'آخر مزامنة',
    never: 'لم تتم بعد',
    creatives: 'إعلان',
    of: 'من',
    showing: 'المعروض',
    noWinner: 'لا توجد بيانات كافية لترشيح إعلان.',
    lowEvidence: 'ترشيح مبدئي — لم يبلغ أي إعلان الحد الأدنى من الظهور.',
    evidenceNote: (n: string) => `مرشَّح من ${n} إعلان`,
    minImpressions: (n: string) => `الحد الأدنى للترشيح: ${n} ظهور`,
    path: 'المسار',
    metric: 'المؤشر',
    improved: 'تحسّن',
    worsened: 'تراجع',
    image: 'صورة',
    video: 'فيديو',
    carousel: 'دائري',
    other: 'أخرى',
    withoutMetrics: 'بلا أرقام في هذه الفترة',
    withheld: 'روابط محجوبة لحماية بيانات الاعتماد',
    drill: 'التفصيل',
    platform: 'المنصة',
    campaign: 'الحملة',
    adSet: 'المجموعة',
    ad: 'الإعلان',
    /*
     * ADS-TERMINOLOGY-001 draws a line here.
     *
     * The user-facing name for an advertising entity is «الإعلان», and that is what the level ABOVE
     * is called. The rung below it is a different object — one creative can be carried by several
     * ads — and naming both «الإعلان» produced a breadcrumb reading «… › الإعلان › الإعلان», where
     * two adjacent links go to different places under one word. «المادة الإعلانية» keeps the rung in
     * the same vocabulary without competing with it.
     */
    creative: 'المادة الإعلانية',
    all: 'الكل',
    period: 'الفترة',
    client: 'العميل',
    project: 'المشروع',
    objective: 'الهدف',
    kind: 'نوع المحتوى',
    lastDays: (n: string) => `آخر ${countedDays(Number(n), 'ar')}`,
    provisional: 'مبدئي',
    applied: 'مطبَّق',
    noPreview: 'لا تتوفر معاينة',
    tie: 'لا فارق',
    states: {
      improving: 'يتحسّن',
      stable: 'مستقر',
      watch: 'يحتاج مراقبة',
      fatigued: 'مُجهَد',
      insufficient_data: 'بيانات غير كافية',
    } as Record<string, string>,
  },
  en: {
    title: 'Content analysis',
    subtitle: 'From the same figures the library and the reports read — never a second source.',
    openLibrary: 'Open the library',
    empty: 'No ads match this selection.',
    error: 'The ad analysis could not be loaded.',
    bestByObjective: 'Best by campaign objective',
    bestImage: 'Best image',
    bestVideo: 'Best video',
    growing: 'Fastest growing',
    declining: 'Declining',
    fatigue: 'Ad fatigue',
    alerts: 'Fatigue alerts',
    spendAtRisk: 'Still spending on fatigued ads',
    spendByKind: 'Spend by ad type',
    imageVsVideo: 'Images vs videos',
    bestPlatform: 'Best platform per ad',
    lastSync: 'Last sync',
    never: 'Not yet',
    creatives: 'creatives',
    of: 'of',
    showing: 'Showing',
    noWinner: 'Not enough data to name an ad.',
    lowEvidence: 'Provisional — no ad reached the minimum impressions.',
    evidenceNote: (n: string) => `Chosen from ${n} ads`,
    minImpressions: (n: string) => `Minimum to qualify: ${n} impressions`,
    path: 'Path',
    metric: 'Metric',
    improved: 'improved',
    worsened: 'declined',
    image: 'Image',
    video: 'Video',
    carousel: 'Carousel',
    other: 'Other',
    withoutMetrics: 'No figures in this period',
    withheld: 'Links withheld to protect credentials',
    drill: 'Drill down',
    platform: 'Platform',
    campaign: 'Campaign',
    adSet: 'Ad set',
    ad: 'Ad',
    creative: 'Ad asset',
    all: 'All',
    period: 'Period',
    client: 'Client',
    project: 'Project',
    objective: 'Objective',
    kind: 'Content type',
    lastDays: (n: string) => `Last ${countedDays(Number(n), 'en')}`,
    provisional: 'provisional',
    applied: 'Filtered by',
    noPreview: 'No preview available',
    tie: 'No difference',
    states: {
      improving: 'Improving',
      stable: 'Stable',
      watch: 'Watch',
      fatigued: 'Fatigued',
      insufficient_data: 'Insufficient data',
    } as Record<string, string>,
  },
}

/*
 * CONTENT-SCOPE-TRUTH-001 — one label module for a creative's kind, not a fourth copy of three words.
 *
 * This mapped image, video and carousel and called everything else «أخرى», so the agency dashboard's
 * spend split listed «أخرى 17,792 SAR» and «أخرى 12,856 SAR» as two rows with one name — a
 * collection and a catalog, which `creativeKind.ts` has had words for all along.
 */
const KIND_LABEL = (kind: string, ar: boolean) => creativeKindLabel(kind, ar)

/** Latin digits in both languages, per the product's standing rule. */
const num = (n: number | null | undefined) =>
  typeof n === 'number' ? n.toLocaleString('en-US', { maximumFractionDigits: 0 }) : '—'

/**
 * CREATIVE-MONEY-TRUTH-001 — money is read through the one contract, never formatted here.
 *
 * This file used to hold its own formatter that appended a hard-coded «SAR» / «ر.س» to whatever
 * number it was given. `creative_daily_metrics` had no currency column, so on production it was
 * appending a Saudi label to USD figures: 4,128.93 USD rendered as «4,129 SAR», understating spend
 * by roughly 3.75× and reading as measured fact. A wrong number is worse than a withheld one,
 * because nothing about it looks wrong.
 *
 * `readMoney` decides what can honestly be said — converted, withheld in its own currency, a
 * measured zero, never reported, or unstatable — and `formatMoneyReading` renders that decision.
 */
const percent = (n: number) => `${(n * 100).toFixed(0)}%`

/**
 * CREATIVE-MONEY-TRUTH-001 — `currency` is threaded, never defaulted.
 *
 * `formatMetric` used to fall back to «SAR» when the argument was omitted, which is how a section
 * reading a USD account came to print Saudi riyals. Every caller here states what it actually holds.
 */
const CHIP = 'inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-secondary px-2.5 py-1 text-xs font-semibold text-text-secondary'

/** The axes this section may render controls for. The host owns the rest. */
export type PulseAxis = 'period' | 'clients' | 'projects' | 'providers' | 'objectives' | 'paths' | 'kinds'

export interface CreativePulseSectionProps {
  /** The host dashboard's own filters and window — sent verbatim, so both surfaces agree. */
  filters: LibraryQuery
  projectId?: string | null
  /** `/app/content` or `/agency/content` — resolved by the caller's portal, never hard-coded here. */
  libraryPath: string
  /**
   * Which filters the SECTION renders for itself.
   *
   * `/app`'s dashboard already has a period, a platform filter and an objective above it, so it
   * hands those down and asks only for the axes it does not own. `/agency`'s dashboard has none at
   * all, so the section carries them — otherwise «changing a filter changes the results» would be
   * true on one portal and not the other.
   */
  axes?: PulseAxis[]
}

const PERIODS = [7, 30, 90] as const

function isoDaysAgo(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() - days)
  return d.toISOString().slice(0, 10)
}

const EMPTY_FILTERS = { clients: [], projects: [], providers: [], objectives: [], kinds: [] }

export function CreativePulseSection({ filters, projectId, libraryPath, axes = [] }: CreativePulseSectionProps) {
  const { locale } = useUi()
  const ar = locale === 'ar'
  const t = COPY[ar ? 'ar' : 'en']

  /*
   * The section's OWN narrowing, applied over the host's.
   *
   * Kept separate rather than merged into one state so the two cannot fight: the host's filters are
   * the ceiling of what this section shows, and a control here can only narrow inside it. An axis
   * with no selection is deleted rather than sent empty — `providers[]=` is a bound of «nothing» to
   * a fail-closed server, while an absent axis is «unbounded», and they are not the same request.
   */
  const [own, setOwn] = useState<LibraryQuery>({})
  const [days, setDays] = useState(30)

  const query = useMemo<LibraryQuery>(
    () => ({
      ...filters,
      ...own,
      ...(axes.includes('period') ? { from: isoDaysAgo(days - 1), to: isoDaysAgo(0) } : {}),
    }),
    [filters, own, axes, days],
  )

  const narrow = (key: keyof LibraryQuery, value: string) =>
    setOwn((prev) => {
      const next = { ...prev }
      if (value === '') delete next[key]
      else (next as Record<string, string[]>)[key] = [value]
      return next
    })

  const pulse = useQuery({
    queryKey: ['creative-pulse', projectId ?? null, query],
    queryFn: () => getCreativePulse(query, projectId),
    placeholderData: keepPreviousData,
  })

  /**
   * A link into the library that carries THIS section's filters plus one more narrowing.
   *
   * Built from `filters` rather than from scratch: a drill-down that dropped the dashboard's period
   * would land on a different set of creatives than the card the reader clicked, which is the exact
   * way a drill-down stops being trusted.
   */
  const drill = useMemo(
    () => (extra: LibraryQuery & { creative?: string }) => {
      const { creative, ...rest } = extra
      const qs = libraryQueryString({ ...query, ...rest })

      /*
       * §15.6 — a card naming ONE creative opens that creative's page, not a filtered library.
       *
       * It used to land on the library with `?creative=<id>`, which opened the quick viewer: the
       * reader asked «why is my best video my best video» and got a picture. The page answers that
       * question. The filters still travel, because the page's Back link rebuilds the shelf the
       * reader took it off.
       */
      return creative ? `${libraryPath}/${creative}${qs}` : `${libraryPath}${qs}`
    },
    [query, libraryPath],
  )

  if (pulse.isPending) {
    return (
      <section className="flex flex-col gap-4 rounded-2xl border border-border bg-surface p-5">
        <Skeleton className="h-6 w-56" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Skeleton className="h-40" />
          <Skeleton className="h-40" />
          <Skeleton className="h-40" />
        </div>
      </section>
    )
  }

  if (pulse.isError || !pulse.data) {
    return (
      <section className="rounded-2xl border border-border bg-surface p-5">
        <ErrorState title={t.error} error={pulse.error} onRetry={() => void pulse.refetch()} />
      </section>
    )
  }

  const data = pulse.data
  // A response without its filter options (an older server, a stub) offers none: every list below tolerates that.
  const choices = { ...EMPTY_FILTERS, ...(data.filters ?? {}) } as LibraryFilterOptions

  return (
    <section className="flex flex-col gap-5" data-testid="creative-pulse">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-text">{t.title}</h2>
        </div>
        <Link
          to={drill({})}
          className="inline-flex items-center gap-1 rounded-xl border border-border px-3 py-2 text-sm font-medium text-brand-700 transition-colors hover:border-brand-400"
        >
          {t.openLibrary}
          {ar ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        </Link>
      </header>

      {axes.length > 0 && (
        <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-border bg-surface p-4">
          {axes.includes('period') && (
            <Field label={t.period}>
              <ChoiceSelect
                aria-label={t.period}
                value={days}
                onChange={(e) => setDays(Number(e.target.value))}
                className="rounded-xl border border-border bg-surface px-3 py-2 text-sm text-text"
              >
                {PERIODS.map((p) => (
                  <option key={p} value={p}>
                    {t.lastDays(String(p))}
                  </option>
                ))}
              </ChoiceSelect>
            </Field>
          )}

          {axes.includes('clients') && (
            <Select
              label={t.client}
              all={t.all}
              value={own.client_ids?.[0] ?? ''}
              onChange={(v) => narrow('client_ids', v)}
              options={(choices.clients ?? []).map((c) => ({ value: c.id, label: c.name }))}
            />
          )}

          {axes.includes('projects') && (
            <Select
              label={t.project}
              all={t.all}
              value={own.project_ids?.[0] ?? ''}
              onChange={(v) => narrow('project_ids', v)}
              options={(choices.projects ?? []).map((p) => ({ value: p.id, label: p.name }))}
            />
          )}

          {axes.includes('providers') && (
            <Select
              label={t.platform}
              all={t.all}
              value={own.providers?.[0] ?? ''}
              onChange={(v) => narrow('providers', v)}
              options={(choices.providers ?? []).map((p) => ({ value: p, label: providerLabel(p, locale) }))}
            />
          )}

          {/*
            CONTENT-FILTER-TRUTH-001 — the same correction as the library, on the same options.

            This section reads the library's own filter payload, so it inherited both the raw
            objective list and the «المسار التسويقي» control beside it. The path axis is gone; the
            objectives are the canonical five. A sibling surface left on the old taxonomy would be the
            duplication re-entering through a different door.
          */}
          {axes.includes('objectives') && (
            <Select
              label={t.objective}
              all={t.all}
              value={own.objectives?.[0] ?? ''}
              onChange={(v) => narrow('objectives', v)}
              options={(choices.objectives ?? []).map((o) => ({
                value: o.key,
                label: canonicalObjectiveLabel(o.key as CanonicalObjectiveKey, ar ? 'ar' : 'en'),
              }))}
            />
          )}

          {axes.includes('kinds') && (
            <Select
              label={t.kind}
              all={t.all}
              value={own.kinds?.[0] ?? ''}
              onChange={(v) => narrow('kinds', v)}
              options={(choices.kinds ?? []).map((k) => ({ value: k.key, label: KIND_LABEL(k.key, ar) }))}
            />
          )}
        </div>
      )}

      {/*
        What is narrowing this section, in words.

        Found on `/app`, where the dashboard's filters live behind a «customise» dialog: the section
        read «no creatives match this selection» on a workspace with four creatives, because the page
        defaults to the awareness objective and that workspace runs only sales. Both statements were
        true and the reader could see neither the cause nor the cure. The same rule the folded filter
        bars already follow (SIMPLIFY-001) — a filter you cannot see must be stated beside its result.
      */}
      <AppliedLine query={query} options={choices} t={t} locale={ar ? 'ar' : 'en'} />

      <CreativePulseBoard data={data} drill={drill} />
    </section>
  )
}


/** What a reader of the board may see. The operator's surfaces see everything; a shared link states what its owner allows. */
export interface PulseBoardPermissions {
  spend: boolean
  insights: boolean
}

/**
 * ONE board for the creative pulse — rendered by the dashboards, the analytics page AND the live/saved report.
 *
 * The data fetching stays with the host (a signed-in query or a share token); what the reader SEES is this component and
 * nothing else, so a change here reaches every surface at once. A host differs only in where a click goes (`drill`), whether
 * the library path and the sync clock are offered (`showPath`, `showDiagnostics`), and what the link allows (`permissions`).
 */
export function CreativePulseBoard({
  data,
  drill,
  showDiagnostics = true,
}: {
  data: CreativePulse
  drill: Drill
  permissions?: PulseBoardPermissions
  showPath?: boolean
  showDiagnostics?: boolean
}) {
  const { locale } = useUi()
  const ar = locale === 'ar'
  const t = COPY[ar ? 'ar' : 'en']

  return (
    <>
      {(data.totals?.creatives ?? 0) === 0 ? (
        <p className="rounded-2xl border border-border bg-surface p-6 text-center text-sm text-text-muted">{t.empty}</p>
      ) : (
        <>
          {showDiagnostics && <FreshnessLine data={data} t={t} ar={ar} />}

          <div className="flex flex-col gap-4" data-testid="content-view-moves">
          <div className="grid gap-4 lg:grid-cols-2">
            <MoveList
              title={t.growing}
              tone="success"
              list={data.fastest_growing}
              t={t}
              locale={ar ? 'ar' : 'en'}
              currency={data.currency}
              drill={drill}
            />
            <MoveList title={t.declining} tone="danger" list={data.declining} t={t} locale={ar ? 'ar' : 'en'} currency={data.currency} drill={drill} />
          </div>

            </div>

          <div className="flex flex-col gap-4" data-testid="content-view-compare">
          {data.image_vs_video.length > 0 && (
            <div className="rounded-2xl border border-border bg-surface p-5">
              <h3 className="text-sm font-semibold text-text">{t.imageVsVideo}</h3>
              <div className="mt-3 flex flex-col gap-5">
                {data.image_vs_video.map((row) => (
                  <PathTable key={row.path} row={row} t={t} locale={ar ? 'ar' : 'en'} currency={data.currency} />
                ))}
              </div>
            </div>
          )}

            </div>
        </>
      )}
    </>
  )
}

// ---- pieces ---------------------------------------------------------------------------------

type Copy = (typeof COPY)['ar']
type Drill = (extra: LibraryQuery & { creative?: string }) => string

/** The poster — never a `<video>`, and never a fabricated image when the platform withheld one. */
function Poster({ creative, label }: { creative: CreativeCard; label: string }) {
  /*
   * AD-PREVIEW-001 — through the canonical reader, which this used to reimplement.
   *
   * The two rules here were `thumbnail ?? image` and «state must be available», which agreed with
   * the shared reader by coincidence rather than by construction: they had no opinion about a video
   * whose poster is the only thing that arrived, and none about a creative the presenter calls
   * available while every URL on it is null.
   */
  const ar = useUi((s) => s.locale) === 'ar'
  const reading = readPreview(creative.preview, ar)
  const src = posterSource(reading)
  const [filmFailed, setFilmFailed] = useState(false)

  /*
   * CREATIVE-VIEWER-FORMATS-001 — a film with no still is the commonest Snapchat shape, and its own
   * first frame (metadata only, never a player) is its cover here as on every other surface.
   */
  if (!src && reading.kind === 'video' && !filmFailed) {
    return (
      <VideoPoster
        src={reading.src}
        testid="pulse-poster-first-frame"
        cover="video-first-frame"
        label={creative.name}
        onUnavailable={() => setFilmFailed(true)}
        className={`h-16 w-16 shrink-0 rounded-xl bg-surface-secondary ${mediaFitClass(creative.preview?.aspect ?? assetAspect(creative.width, creative.height, creative.aspect_ratio), 'square', 'thumb')}`}
      />
    )
  }

  if (!src) {
    /*
     * CONTENT-ABSENCE-NOT-A-FAULT-001 §13 — each shape in its OWN words, not one generic sentence.
     *
     * The ranking cards showed «لا تتوفر معاينة» for everything, which is the owner's «reads like a
     * broken product»: a catalog ad is missing nothing, a collection is composed per product, and a
     * film with no still is the one case where the media is completely intact. `absenceShort` has
     * had a sentence for each of them all along and this card was not asking.
     *
     * `label` survives as the last resort for a shape `absenceShort` has no word for, so the box is
     * never empty — the one outcome none of this is allowed to produce.
     */
    const playable = reading.kind === 'video'

    return (
      <span
        data-testid="pulse-poster-absent"
        data-absence={reading.kind === 'none' ? reading.reason : reading.kind}
        className="flex h-16 w-16 shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl bg-surface-secondary px-1 text-center text-[10px] leading-tight text-text-muted"
        title={absenceLabel(reading, ar) || label}
      >
        {playable && <PlayCircle size={12} aria-hidden />}
        {absenceShort(reading, ar) || label}
      </span>
    )
  }

  return (
    <img
      src={src}
      alt={creative.name}
      // `data:` URIs must load eagerly — a lazy one never enters the viewport observer and never
      // decodes, which is ten cards and ten blank frames with no error anywhere.
      loading={imageLoading(src)}
      /*
       * CONTENT-PREVIEW-FIT-001 — a 64px tile is square, so only a square asset may fill it.
       * A story covered into this box was being judged on its middle sixth.
       */
      className={`h-16 w-16 shrink-0 rounded-xl ${mediaFitClass(creative.preview?.aspect ?? assetAspect(creative.width, creative.height, creative.aspect_ratio), 'square', 'thumb')}`}
    />
  )
}

function MoveList({
  title,
  tone,
  list,
  t,
  locale,
  currency,
  drill,
}: {
  title: string
  tone: 'success' | 'danger'
  list: { items: CreativeMove[]; total: number; shown: number }
  t: Copy
  locale: 'ar' | 'en'
  /** CREATIVE-MONEY-TRUTH-001 — stated by the payload; this component never assumes one. */
  currency: string | null
  drill: Drill
}) {
  const Icon = tone === 'success' ? ArrowUpRight : ArrowDownRight

  return (
    <div className="rounded-2xl border border-border bg-surface p-5">
      <h3 className="text-sm font-semibold text-text">{title}</h3>

      {list.items.length === 0 ? (
        <p className="mt-3 text-sm text-text-muted">{t.noWinner}</p>
      ) : (
        <ul className="mt-3 flex flex-col gap-2">
          {list.items.map((move) => (
            <li key={move.creative.id}>
              <Link
                to={drill({ creative: move.creative.id })}
                className="flex items-center gap-3 rounded-xl border border-border p-3 text-sm transition-colors hover:border-brand-400"
              >
                <Poster creative={move.creative} label={t.noPreview} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-text">{move.creative.name}</span>
                  <span className="mt-1 flex items-center gap-2 text-xs text-text-muted">
                    <span dir="ltr" className="tnum">{formatMetric({ kind: 'value', value: move.previous }, move.metric, locale, currency)}</span>
                    <span aria-hidden className="flex h-1.5 min-w-0 flex-1 flex-col justify-between">
                      <span className="block h-0.5 rounded-full bg-text-muted/50" style={{ width: `${Math.max(((move.previous ?? 0) / Math.max(move.previous ?? 0, move.current ?? 0, 0.0001)) * 100, 3)}%` }} />
                      <span className={`block h-0.5 rounded-full ${tone === 'success' ? 'bg-success' : 'bg-danger'}`} style={{ width: `${Math.max(((move.current ?? 0) / Math.max(move.previous ?? 0, move.current ?? 0, 0.0001)) * 100, 3)}%` }} />
                    </span>
                    <span dir="ltr" className="tnum">{formatMetric({ kind: 'value', value: move.current }, move.metric, locale, currency)}</span>
                    <span title={metricLabel(move.metric, locale)} className="sr-only">{metricLabel(move.metric, locale)}</span>
                  </span>
                </span>
                <span className={`flex shrink-0 items-center gap-1 font-semibold ${tone === 'success' ? 'text-success' : 'text-danger'}`}>
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  {percent(Math.abs(move.improvement))}
                  <span className="sr-only">{tone === 'success' ? t.improved : t.worsened}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <Counted list={list} t={t} />
    </div>
  )
}

/**
 * Images against videos on ONE path, metric by metric.
 *
 * The winner is marked per metric and never overall — the same rule the two-creative comparison
 * follows, for the same reason: «videos are better» is not a sentence the data supports, while
 * «videos cost less per thousand impressions here» is.
 */
function PathTable({ row, t, locale, currency }: { row: PathComparison; t: Copy; locale: 'ar' | 'en'; currency: string | null }) {
  const lowerWins = new Set(['cpm', 'cpc', 'cpa', 'cost_per_view', 'cost_per_lpv'])

  return (
    <div data-testid="image-video-duel">
      <h4 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
        {marketingPathLabel(row.path, locale)}
      </h4>
      <div className="mt-2 flex items-center justify-between gap-2 text-xs font-semibold text-text-secondary">
        <span className="inline-flex items-center gap-1.5"><ImageIcon size={14} aria-hidden />{t.image}</span>
        <span className="inline-flex items-center gap-1.5">{t.video}<PlayCircle size={14} aria-hidden /></span>
      </div>
      <ul className="mt-2 flex flex-col gap-2">
        {row.headline_metrics.map((metric) => {
          const image = metricState(row.image, metric)
          const video = metricState(row.video, metric)
          const both = image.kind === 'value' && video.kind === 'value'
          const iv = image.kind === 'value' ? image.value : null
          const vv = video.kind === 'value' ? video.value : null
          const total = (iv ?? 0) + (vv ?? 0)
          const imageShare = both && total > 0 ? ((iv ?? 0) / total) * 100 : null
          const imageWins = both && iv !== null && vv !== null && (lowerWins.has(metric) ? iv < vv : iv > vv)
          const videoWins = both && iv !== null && vv !== null && (lowerWins.has(metric) ? vv < iv : vv > iv)
          const cell = (state: typeof image) => (state.kind === 'value' ? formatMetric(state, metric, locale, currency) : <span className="text-text-muted">{formatMetric(state, metric, locale, currency)}</span>)

          return (
            <li key={metric} className="rounded-xl border border-border px-3 py-2">
              <div className="text-center text-xs font-semibold text-text-secondary">{metricLabel(metric, locale)}</div>
              <div className="mt-1 flex items-center justify-between gap-2 text-sm font-semibold">
                <span dir="ltr" className={`tnum ${imageWins ? 'text-success' : 'text-text'}`}>{cell(image)}</span>
                <span dir="ltr" className={`tnum ${videoWins ? 'text-success' : 'text-text'}`}>{cell(video)}</span>
              </div>
              {imageShare !== null && (
                <div aria-hidden className="mt-1 flex h-1.5 overflow-hidden rounded-full bg-surface-secondary">
                  <span className={`h-full ${imageWins ? 'bg-success' : 'bg-text-muted/50'}`} style={{ width: `${imageShare}%` }} />
                  <span className={`h-full ${videoWins ? 'bg-success' : 'bg-text-muted/50'}`} style={{ width: `${100 - imageShare}%` }} />
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function FreshnessLine({ data, t, ar }: { data: { freshness: { last_synced_at: string | null; quality: Record<string, number> }; totals: { creatives: number; with_metrics: number }; evidence: { min_impressions: number } }; t: Copy; ar: boolean }) {
  const q = data.freshness.quality

  const chip = CHIP
  const synced = data.freshness.last_synced_at ? new Date(data.freshness.last_synced_at).toLocaleString(ar ? 'ar-SA-u-nu-latn' : 'en-GB') : t.never

  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="creative-freshness">
      <span title={`${t.lastSync}: ${synced}`} className={chip}><Clock size={12} aria-hidden /><span className="sr-only">{t.lastSync}: {synced}</span></span>
      <span title={`${num(data.totals.with_metrics)} ${t.of} ${num(data.totals.creatives)} ${t.creatives}`} className={chip}>
        <Layers size={12} aria-hidden /><span dir="ltr" className="tnum">{num(data.totals.with_metrics)} / {num(data.totals.creatives)}</span>
      </span>
      {q.without_metrics > 0 && (
        <span title={`${num(q.without_metrics)} ${t.withoutMetrics}`} className={chip}><EyeOff size={12} aria-hidden /><span dir="ltr" className="tnum">{num(q.without_metrics)}</span><span className="sr-only">{t.withoutMetrics}</span></span>
      )}
      {q.previews_withheld > 0 && (
        <span title={`${num(q.previews_withheld)} ${t.withheld}`} className={chip}><ImageIcon size={12} aria-hidden /><span dir="ltr" className="tnum">{num(q.previews_withheld)}</span><span className="sr-only">{t.withheld}</span></span>
      )}
      <span title={t.minImpressions(num(data.evidence.min_impressions))} className={chip}><Gauge size={12} aria-hidden /><span dir="ltr" className="tnum">{num(data.evidence.min_impressions)}</span><span className="sr-only">{t.minImpressions(num(data.evidence.min_impressions))}</span></span>
    </div>
  )
}

/** «Six of nineteen» — a section that shows part of a list and does not say so reads as the whole. */
function Counted({ list, t }: { list: { total: number; shown: number }; t: Copy }) {
  if (list.total <= list.shown) return null

  return (
    <span title={`${t.showing} ${num(list.shown)} ${t.of} ${num(list.total)}`} className={`mt-3 w-fit ${CHIP}`}>
      <span dir="ltr" className="tnum" aria-hidden>{num(list.shown)} / {num(list.total)}</span>
      <span className="sr-only">{t.showing} {num(list.shown)} {t.of} {num(list.total)}</span>
    </span>
  )
}

/** A labelled control. The label is a real `<label>`, so the select is reachable by name. */
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-xs text-text-muted">
      <span>{label}</span>
      {children}
    </label>
  )
}

/**
 * One axis of the section's own filter bar.
 *
 * Options come from the response, which is derived from the rows in reach — never from an enum. A
 * control listing platforms this account has never run is a control that returns nothing, and an
 * empty result reads as «no data» rather than as «nothing was ever going to match».
 */
function Select({
  label,
  all,
  value,
  onChange,
  options,
}: {
  label: string
  all: string
  value: string
  onChange: (value: string) => void
  options: Array<{ value: string; label: string }>
}) {
  if (options.length === 0) return null

  return (
    <Field label={label}>
      <ChoiceSelect
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="rounded-xl border border-border bg-surface px-3 py-2 text-sm text-text"
      >
        <option value="">{all}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </ChoiceSelect>
    </Field>
  )
}

/**
 * The narrowing behind this section, written out.
 *
 * Only the axes that are actually set, and named the way the reader named them — a client's own
 * name rather than its id. Renders nothing when nothing is applied, so an unfiltered dashboard does
 * not carry a line saying so.
 */
function AppliedLine({
  query,
  options,
  t,
  locale,
}: {
  query: LibraryQuery
  options: LibraryFilterOptions
  t: Copy
  locale: 'ar' | 'en'
}) {
  const named = (ids: string[] | undefined, rows: Array<{ id: string; name: string }>): string[] =>
    (ids ?? []).map((id) => rows.find((r) => r.id === id)?.name ?? id)

  const parts = [
    ...named(query.client_ids, options.clients).map((n) => `${t.client}: ${n}`),
    ...named(query.project_ids, options.projects).map((n) => `${t.project}: ${n}`),
    ...(query.providers ?? []).map((p) => `${t.platform}: ${providerLabel(p, locale)}`),
    ...(query.objectives ?? []).map((o) => `${t.objective}: ${objectiveLabel(o, locale)}`),
    ...(query.paths ?? []).map((p) => `${t.path}: ${marketingPathLabel(p, locale)}`),
    ...(query.kinds ?? []).map((k) => `${t.kind}: ${KIND_LABEL(k, locale === 'ar')}`),
    ...named(query.campaign_ids, options.campaigns).map((n) => `${t.campaign}: ${n}`),
  ]

  if (parts.length === 0) return null

  return (
    <div className="flex flex-wrap items-center gap-1.5" data-testid="creative-applied-filters">
      {parts.map((part) => <span key={part} title={part} className="inline-flex items-center rounded-full bg-brand-500/10 px-2.5 py-1 text-xs font-semibold text-text-secondary">{part.split(': ').slice(1).join(': ') || part}</span>)}
    </div>
  )
}
