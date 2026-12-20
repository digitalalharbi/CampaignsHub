import { useEffect, useMemo, useState } from 'react'
import { FunnelBoard } from '@/features/analytics/FunnelBoard'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, Maximize2, Minus, Plus, RotateCcw } from 'lucide-react'
import { AdPreviewDialog } from './AdPreviewDialog'
import { CreativeVideoPlayer } from './CreativeVideoPlayer'
import { PlatformEmbed } from './PlatformEmbed'
import { embedSource } from './embedSource'
import { WatchOnPlatform } from './WatchOnPlatform'
import { ContentEvaluation } from './CreativeDetailTabs'
import { CreativeCarousel } from './CreativeCarousel'
import { AdCreativeCard } from './AdCreativeCard'
import { formatMetric, metricLabel, metricState } from './metrics'
import { formatBytes, imageLoading } from './format'
import { absenceLabel, posterSource, readPreview } from './adPreview'
import { getCreativeInReach, type CreativeMetrics } from './api'
import { MetricLineChart, KpiSparkline } from '@/features/analytics/charts'
import { StatCard, StatGrid } from '@/components/ui/StatCard'
import { PerformanceNotice } from '@/features/disclaimers/PerformanceNotice'
import { useDisclaimer } from '@/features/disclaimers/api'
import { DateRangePicker } from '@/components/ui/DateRangePicker'
import { usePeriod } from '@/lib/period/usePeriod'
import { CreativeVerdict } from './CreativeVerdict'
import { ErrorState, Skeleton } from '@/components/ui/States'
import { useUi } from '@/stores/ui'
import { marketingPathLabel, objectiveLabel, providerLabel } from '@/features/campaigns/labels'
import { creativeMoney } from './creativeMoney'
import { Num } from '@/components/ui/Num'
import { ProviderMark } from '@/components/ProviderMark'

/**
 * §15.6 — one creative, on its own page.
 *
 * ## Why this is a page and not a bigger modal
 *
 * The viewer answers «what does this look like». This answers «should we keep running it», and that
 * is a question people send to each other. A modal has no address: it cannot be linked to, it does
 * not survive a refresh, and Back closes it instead of returning to where the reader came from. So
 * the creative gets a real route, and the library's filters travel in the query string — the reader
 * goes back to the same shelf they took the creative off, not to an unfiltered library.
 *
 * ## No project id in the address
 *
 * The library spans projects and a card does not carry one, so a route that required a project id
 * could not be linked to from the page that lists them. The ceiling is the caller's membership,
 * applied to the LOOKUP rather than checked after it, and a creative outside it answers 404.
 *
 * ## The only control here is the period
 *
 * Platform, campaign, objective and marketing path are PROPERTIES of this creative, not filters over
 * it — a dropdown offering «platform» on a page about one creative would change nothing, which the
 * contract rightly calls a dead control. The period genuinely changes every figure on the page, and
 * it is in the address, so a shared link shows the reader the same window the sender was looking at.
 *
 * ## Nothing preloads, nothing plays by itself
 *
 * The video mounts with `preload="metadata"` and no autoplay, and the player is keyed by the
 * creative, so arriving at a different creative builds a new player rather than inheriting the old
 * one's armed state and playback position.
 */

const COPY = {
  ar: {
    back: 'العودة إلى المكتبة',
    loading: 'جارٍ التحميل…',
    error: 'تعذّر فتح هذا الإعلان.',
    notFound: 'هذا الإعلان غير متاح لك، أو لم يعد موجودًا.',
    from: 'من',
    to: 'إلى',
    period: 'الفترة',
    previousPeriod: 'الفترة السابقة',
    fullscreen: 'ملء الشاشة',
    zoomIn: 'تكبير',
    zoomOut: 'تصغير',
    reset: 'الحجم الأصلي',
    noPreview: 'لا تتوفر معاينة',
    // Not an absence: the format has no fixed asset. One short state, not an explanation.
    catalogTitle: 'إعلان كتالوج — بلا أصل ثابت',
    catalogWhy: 'تُركّب المنصة الإعلان لكل منتج عند العرض.',
    identity: 'التعريف والمصدر',
    aiMedia: 'وسائط مولَّدة بالذكاء الاصطناعي',
    aiMediaNotDeclared: 'غير مُعلَن',
    platform: 'المنصة',
    campaign: 'الحملة',
    adSet: 'المجموعة',
    ad: 'الإعلان',
    objective: 'الهدف',
    path: 'المسار التسويقي',
    kind: 'نوع الإعلان',
    firstSeen: 'أول ظهور',
    lastActive: 'آخر نشاط',
    lastSync: 'آخر مزامنة',
    sourceUpdated: 'آخر تحديث من المصدر',
    freshness: 'حداثة البيانات',
    currency: 'العملة',
    timezone: 'المنطقة الزمنية',
    attribution: 'الإسناد',
    demo: 'وضع تجريبي',
    live: 'بيانات مزامنة',
    dimensions: 'الأبعاد',
    ratio: 'النسبة',
    size: 'حجم الملف',
    duration: 'المدة',
    copy: 'نص الإعلان',
    headline: 'العنوان',
    body: 'النص',
    cta: 'زر الإجراء',
    destination: 'الرابط الوجهة',
    figures: 'المؤشرات حسب الهدف',
    figuresHint: 'المؤشرات التي اشتُري هذا الإعلان لتحقيقها — لا قائمة موحدة لكل الأهداف.',
    change: 'التغير عن الفترة السابقة',
    funnel: 'قمع التحويل',
    funnelHint: 'المراحل التي أرسلتها المنصة فقط.',
    retention: 'أين توقّف المشاهدون',
    retentionHint: 'كل ربع من الفيديو، ونسبة من وصل إليه ممّن وصل إلى الربع الذي قبله.',
    funnelMissing: 'مراحل لا ترسلها هذه المنصة',
    funnelNone: 'لم ترسل المنصة أي مرحلة يمكن بناء فانل منها.',
    trend: 'الاتجاه الزمني',
    daily: 'يومي',
    weekly: 'أسبوعي',
    noTrend: 'لا توجد أيام نشاط داخل هذه الفترة.',
    byPlatform: 'الأداء حسب المنصة',
    byCampaign: 'الأداء حسب الحملة',
    onePlatform: 'هذا الإعلان يعمل على منصة واحدة، فلا توجد مقارنة بين المنصات.',
    peers: 'المقارنة بإعلانات المسار نفسه',
    peersNone: 'لا توجد إعلانات أخرى على المسار نفسه للمقارنة بها.',
    peersCount: 'إعلان في المقارنة',
    mine: 'هذا الإعلان',
    average: 'متوسط المسار',
    fatigue: 'حالة الإجهاد',
    evidence: 'الأدلة',
    insights: 'التحليلات والتوصيات',
    insightsNone: 'لا توجد تحليلات لهذا الإعلان في هذه الفترة — لم يتجاوز أي مؤشر عتبة التغير المعتبر.',
    action: 'الإجراء المقترح',
    comparedAgainst: 'المقارنة أُجريت مقابل',
    capped: 'أعلى الإعلانات إنفاقًا فقط',
    confidence: 'مستوى الثقة',
    aiReview: 'يحتاج مراجعة بشرية',
    of: 'من',
    week: 'الأسبوع',
    stage: 'المرحلة',
    count: 'العدد',
    rate: 'التحول من السابقة',
    costPer: 'التكلفة لكل',
    costHidden: 'غير معروضة في هذا الرابط',
    source: 'المصدر',
    notProvided: 'غير مُرسَل',
  },
  en: {
    back: 'Back to the library',
    loading: 'Loading…',
    error: 'Could not open this ad.',
    notFound: 'This ad is not available to you, or no longer exists.',
    from: 'From',
    to: 'To',
    period: 'Period',
    previousPeriod: 'Previous period',
    fullscreen: 'Fullscreen',
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    reset: 'Actual size',
    noPreview: 'No preview available',
    catalogTitle: 'Catalog ad — no fixed asset',
    catalogWhy: 'The platform composes one per product at delivery.',
    identity: 'Identity and source',
    aiMedia: 'AI-generated media',
    aiMediaNotDeclared: 'Not declared',
    platform: 'Platform',
    campaign: 'Campaign',
    adSet: 'Ad set',
    ad: 'Ad',
    objective: 'Objective',
    path: 'Marketing path',
    kind: 'Ad type',
    firstSeen: 'First seen',
    lastActive: 'Last active',
    lastSync: 'Last sync',
    sourceUpdated: 'Source updated at',
    freshness: 'Data freshness',
    currency: 'Currency',
    timezone: 'Timezone',
    attribution: 'Attribution',
    demo: 'Demo',
    live: 'Synced data',
    dimensions: 'Dimensions',
    ratio: 'Ratio',
    size: 'File size',
    duration: 'Duration',
    copy: 'Ad copy',
    headline: 'Headline',
    body: 'Body',
    cta: 'Call to action',
    destination: 'Destination URL',
    figures: 'Metrics for this objective',
    figuresHint: 'The metrics this ad was bought to move — never one list for every objective.',
    change: 'Change vs previous period',
    funnel: 'Funnel',
    funnelHint: 'Only the stages the platform reported.',
    retention: 'Where viewers stopped watching',
    retentionHint: 'Each quarter of the video, and the share who reached it of those who reached the quarter before.',
    funnelMissing: 'Stages this platform does not report',
    funnelNone: 'The platform reported no stage a funnel could be built from.',
    trend: 'Trend over time',
    daily: 'Daily',
    weekly: 'Weekly',
    noTrend: 'No active days inside this period.',
    byPlatform: 'By platform',
    byCampaign: 'By campaign',
    onePlatform: 'This ad runs on one platform, so there is no cross-platform comparison.',
    peers: 'Against ads on the same path',
    peersNone: 'No other ads on the same path to compare against.',
    peersCount: 'ads compared',
    mine: 'This ad',
    average: 'Path average',
    fatigue: 'Fatigue',
    evidence: 'Evidence',
    insights: 'Insights and recommendations',
    insightsNone: 'No findings for this ad in this period — nothing crossed a material threshold.',
    action: 'Suggested action',
    comparedAgainst: 'Compared against',
    capped: 'highest-spending ads only',
    confidence: 'Confidence',
    aiReview: 'Needs human review',
    of: 'of',
    week: 'Week',
    stage: 'Stage',
    count: 'Count',
    rate: 'From previous stage',
    costPer: 'Cost per',
    costHidden: 'Not shown on this link',
    source: 'Source',
    notProvided: 'Not provided',
  },
}

const FATIGUE_TONE: Record<string, string> = {
  improving: 'bg-success/15 text-success',
  stable: 'bg-surface-hover text-text-secondary',
  watch: 'bg-warning/15 text-warning',
  fatigued: 'bg-danger/15 text-danger',
  insufficient_data: 'bg-surface-hover text-text-secondary',
}

const FATIGUE_LABEL: Record<string, { ar: string; en: string }> = {
  improving: { ar: 'يتحسّن', en: 'Improving' },
  stable: { ar: 'مستقر', en: 'Stable' },
  watch: { ar: 'يحتاج متابعة', en: 'Watch' },
  fatigued: { ar: 'مُجهَد', en: 'Fatigued' },
  insufficient_data: { ar: 'بيانات غير كافية', en: 'Insufficient data' },
}



const ZOOM_MIN = 0.5
const ZOOM_MAX = 4
const ZOOM_STEP = 0.25

/**
 * The library's own filters, carried through so Back returns to the same shelf.
 *
 * `creative` is dropped: it is the address of this page, and leaving it in the back link would send
 * the reader to a library that immediately reopened the viewer on the creative they just left.
 */
function backQuery(params: URLSearchParams): string {
  const next = new URLSearchParams(params)
  next.delete('creative')
  const qs = next.toString()

  return qs === '' ? '' : `?${qs}`
}

export function CreativeDetailPage({ portal }: { portal: 'app' | 'agency' }) {
  const { locale } = useUi()
  const ar = locale === 'ar'
  const t = COPY[ar ? 'ar' : 'en']
  const { creativeId = '' } = useParams()
  const [params] = useSearchParams()

  /*
   * DATE-RANGE-001 on this page too — Owner 2026-11-19: the one period control («هذا الشهر: 1 نوفمبر – 19 نوفمبر 2026»)
   * replaces the two bare «من / إلى» fields. It writes the same `from` / `to` to the address, so a link still opens the
   * same window; until it has, the resolved period is read straight from it.
   */
  const period = usePeriod()
  const from = params.get('from') ?? period.range.from
  const to = params.get('to') ?? period.range.to
  const [grain, setGrain] = useState<'daily' | 'weekly'>('daily')
  const [zoom, setZoom] = useState(1)
  const [fullscreen, setFullscreen] = useState(false)
  /**
   * CONTENT-DETAIL-LAYOUT-001 (Owner 2026-11-25, «رتب وحسن وطور على هذه الصفحة يوجد عشوائية») — the page was nine
   * stacked sections in no reading order. The first screen is the ad and its figures; the rest sits behind four tabs in
   * the order a reader asks: how it performed, how it compares, what to do, and the record. Inactive panels stay in the
   * page (hidden), so nothing the page states is dropped.
   */

  // A new creative opens at its own size: inheriting 3× shows a corner of an image and reads as a
  // rendering fault.
  useEffect(() => setZoom(1), [creativeId])

  const detail = useQuery({
    queryKey: ['creative-detail', creativeId, from, to],
    queryFn: () => getCreativeInReach(creativeId, { from: from || undefined, to: to || undefined }),
    enabled: creativeId !== '',
  })

  const data = detail.data
  const disclaimer = useDisclaimer(data?.project_id ?? null)
  const creative = data?.creative
  const metrics: CreativeMetrics | null = data?.metrics ?? null
  /*
   * CHART-CURRENCY-DEFAULT-001 — no currency is decided for the ad. The fallback was the canonical
   * constant, USD, while every converted figure in this product is in the project's reporting
   * currency: a creative whose payload named no currency printed its spend as dollars. A payload
   * that names none gets bare figures, which read as incomplete rather than as a unit nobody stated.
   */
  const currency = data?.currency ?? ''

  const trendRows = useMemo(() => {
    if (!data) return []
    return grain === 'daily'
      ? data.trend
      : data.weekly.map((w) => ({ ...w, date: `${t.week} ${w.week}` }))
  }, [data, grain, t.week])

  if (detail.isPending) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-80" />
        <Skeleton className="h-48" />
      </div>
    )
  }

  if (detail.isError || !data || !creative) {
    return (
      <div className="space-y-4">
        <Link to={`/${portal}/content${backQuery(params)}`} className="inline-flex items-center gap-1 text-sm text-brand-700 underline-offset-2 hover:underline">
          {ar ? <ArrowRight className="h-4 w-4" aria-hidden /> : <ArrowLeft className="h-4 w-4" aria-hidden />}
          {t.back}
        </Link>
        <ErrorState title={t.error} description={t.notFound} error={detail.error} ar={ar} onRetry={() => void detail.refetch()} />
      </div>
    )
  }

  const preview = creative.preview
  /*
   * OWNER CONTENT P0 — ONE preview decision, the one the card and the popup read.
   *
   * This page decided on its own: state by hand, then `image_url` and nothing else. So a Meta video
   * creative holding only its thumbnail said «no preview» here while the card drew that picture, and
   * a collection whose hero arrived as a thumbnail was a picture on the card and in the popup and an
   * absence on its own page. #505 moved the card and its table row onto `readPreview()`; this is the
   * last surface that had a decision of its own. The reader also refuses what it must — an expired
   * link keeps its thumbnail by design, and drawing it presents a dead asset as the live ad.
   */
  const reading = readPreview(preview, ar)
  const still = posterSource(reading)
  const film = reading.kind === 'video' ? reading.src : null
  // MEDIA-PLATFORM-EMBED-001 — the platform's own player for a post we hold no film for.
  const embed = film ? null : embedSource(preview.embed_url)
  const showing: 'video' | 'embed' | 'image' | 'none' = film ? 'video' : embed ? 'embed' : still ? 'image' : 'none'
  const absence = absenceLabel(reading, ar)
  const sparks = Object.fromEntries(data.headline_metrics.map((key) => [key, creativeSparkPoints(key, metrics, data.trend)]))

  return (
    <div className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to={`/${portal}/content${backQuery(params)}`}
          className="inline-flex items-center gap-1 text-sm text-brand-700 underline-offset-2 hover:underline"
        >
          {ar ? <ArrowRight className="h-4 w-4" aria-hidden /> : <ArrowLeft className="h-4 w-4" aria-hidden />}
          {t.back}
        </Link>

        <DateRangePicker testId="creative-date-range" />
      </div>

      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="break-words line-clamp-2 text-xl font-bold text-text-primary" title={creative.name}>{creative.name}</h1>
          <p className="mt-1 flex min-w-0 flex-wrap items-center gap-1 break-all text-sm text-text-secondary">
            <ProviderMark provider={creative.provider} size={16} className="shrink-0" />
            {providerLabel(creative.provider, locale)}
            {creative.campaign_name ? ` · ${creative.campaign_name}` : ''}
            {creative.objective ? ` · ${objectiveLabel(creative.objective, locale)}` : ''}
            {` · ${marketingPathLabel(data.path, locale)}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/*
            INSUFFICIENT-DATA-EXPLAINED-001 — the header chip carries the reason too.

            The detail page prints the reason lower down, beside the signals, which is right for a
            reader who scrolls. This chip is what the reader sees first, and «بيانات غير كافية» with
            nothing attached reads as a fault in the data rather than as a creative that started on
            Thursday.
          */}
          {data.fatigue.status !== 'insufficient_data' && (
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${FATIGUE_TONE[data.fatigue.status] ?? ''}`}
              title={(ar ? data.fatigue.reason_ar : data.fatigue.reason_en) || undefined}
            >
              {FATIGUE_LABEL[data.fatigue.status]?.[ar ? 'ar' : 'en'] ?? data.fatigue.status}
            </span>
          )}
          {creative.is_demo && <span className="rounded-full bg-warning/15 px-2.5 py-0.5 text-xs font-semibold text-warning">{t.demo}</span>}
        </div>
      </header>

      {/*
        CONTENT-DETAIL-MEDIA-FIRST-VIEWPORT-001 — the stage and the figures share the first screen.

        A story-shaped film is capped at 70vh, which at 1366×768 is 538 px of player under a 263 px
        header: the objective figures — the question this page answers — began at 825 px, below the
        fold. On a wide screen the two sit side by side; on a phone they stack as before.
      */}
      <div data-testid="creative-first-screen" className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,400px)_minmax(0,1fr)] lg:items-start">
      {/* ---- the asset itself, and the ad as the platform shows it (CONTENT-AD-CARD-001) ------------- */}
      <div className="min-w-0 space-y-4">
      <section className="rounded-2xl border border-border bg-surface p-4">
        {/* The frame is sized for what it holds. A still or a film gets a stage; an absence gets its
            one sentence and no more — at 1366×768 an empty 256 px stage pushed the creative's own
            figures off the first screen, which is the opposite of what a reader without media needs. */}
        <div
          data-testid="creative-media-frame"
          data-state={showing}
          className={`flex items-center justify-center overflow-auto rounded-md bg-surface-secondary p-3 ${showing === 'none' ? 'min-h-20' : 'min-h-64'}`}
        >
          {showing === 'video' && film ? (
            <CreativeVideoPlayer
              /* Keyed by the CREATIVE, not the file: two creatives sharing one asset produce an
                 identical url key, and React would reuse the player across a navigation — landing
                 the reader on a new creative already mid-play. */
              key={creative.id}
              src={film}
              poster={reading.kind === 'video' ? reading.poster : null}
              // The shape the ad ran in — a story is 9:16, not a letterboxed landscape frame.
              aspect={preview.aspect ?? null}
              durationHint={creative.duration_seconds}
              className="w-full max-w-3xl"
              embedUrl={preview.embed_url ?? null}
            />
          ) : showing === 'embed' && embed ? (
            <div className="h-[60vh] w-full max-w-3xl">
              <PlatformEmbed key={creative.id} src={embed} poster={still} aspect={preview.aspect ?? null} title={creative.name} />
            </div>
          ) : showing === 'image' && still ? (
            <img
              src={still}
              alt={creative.name}
              loading={imageLoading(still)}
              decoding="async"
              style={{ transform: `scale(${zoom})`, transformOrigin: 'center' }}
              className="max-h-[60vh] max-w-full object-contain transition-transform"
            />
          ) : reading.kind === 'catalog' ? (
            /*
             * CONTENT-PREVIEW-SHAPES-001 — a catalog ad is NOT a missing asset.
             *
             * `readPreview()` has returned `kind: 'catalog'` since the shapes requirement shipped,
             * with the note that «nothing is missing, and no media would send an operator looking for
             * a sync fault that does not exist». This page never asked, so a dynamic product ad said
             * «no preview available — the platform did not expose the content asset»: a false
             * accusation against the provider for doing exactly what the format is.
             *
             * ONE short state, not a paragraph — the platform composes the creative per product at
             * delivery, so there is no fixed asset to have fetched.
             */
            <div className="max-w-md p-3 text-center" data-testid="creative-catalog-state">
              <p className="text-sm font-medium text-text-primary">{t.catalogTitle}</p>
              <p className="mt-1 text-xs text-text-secondary">{t.catalogWhy}</p>
            </div>
          ) : (
            <div className="max-w-md p-3 text-center text-sm text-text-secondary">
              <p className="font-medium">{t.noPreview}</p>
              {/* The REASON, not a shrug: «expired» and «the platform does not expose this» call for
                  completely different actions, and one grey box asks for neither. */}
              {absence && <p className="mt-2 text-xs">{absence}</p>}
            </div>
          )}
        </div>
        <WatchOnPlatform preview={preview} ar={ar} hasFilm={film !== null} />

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          {/* Only what the platform sent: an unsent size or length is stated once, in «التفاصيل», not beside the ad. */}
          <dl className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-text-secondary">
            {creative.width !== null && creative.height !== null && <Fact k={t.dimensions} v={`${creative.width}×${creative.height}`} ltr />}
            {(creative.aspect_ratio ?? aspectOf(creative.width ?? creative.dimensions?.width ?? null, creative.height ?? creative.dimensions?.height ?? null)) && (
              <Fact k={t.ratio} v={(creative.aspect_ratio ?? aspectOf(creative.width ?? creative.dimensions?.width ?? null, creative.height ?? creative.dimensions?.height ?? null))!} ltr />
            )}
            {formatBytes(creative.file_size) && <Fact k={t.size} v={formatBytes(creative.file_size)!} ltr />}
            {creative.duration_seconds !== null && <Fact k={t.duration} v={`${creative.duration_seconds}s`} ltr />}
          </dl>

          <div className="flex items-center gap-1">
            {showing === 'image' && (
              <>
                <button type="button" aria-label={t.zoomOut} onClick={() => setZoom((z) => Math.max(z - ZOOM_STEP, ZOOM_MIN))} className="rounded border border-border p-1.5 hover:bg-surface-hover">
                  <Minus className="h-4 w-4" aria-hidden />
                </button>
                <span className="w-12 text-center text-xs tabular-nums" dir="ltr">{Math.round(zoom * 100)}%</span>
                <button type="button" aria-label={t.zoomIn} onClick={() => setZoom((z) => Math.min(z + ZOOM_STEP, ZOOM_MAX))} className="rounded border border-border p-1.5 hover:bg-surface-hover">
                  <Plus className="h-4 w-4" aria-hidden />
                </button>
                <button type="button" aria-label={t.reset} onClick={() => setZoom(1)} className="rounded border border-border p-1.5 hover:bg-surface-hover">
                  <RotateCcw className="h-4 w-4" aria-hidden />
                </button>
              </>
            )}
            {showing !== 'none' && showing !== 'embed' && (
              <button
                type="button"
                onClick={() => setFullscreen(true)}
                className="ms-1 inline-flex items-center gap-1 rounded border border-border px-2 py-1.5 text-xs hover:bg-surface-hover"
              >
                <Maximize2 className="h-3.5 w-3.5" aria-hidden /> {t.fullscreen}
              </button>
            )}
          </div>
        </div>
      </section>
      <AdCreativeCard data={data} locale={locale} download={preview.can_download === false ? null : (film ?? still ?? null)} />
      </div>

      {/* ---- the figures first: the question this page answers (directive §7) ---------------- */}
      <div className="min-w-0 space-y-4">
      <section className="rounded-2xl border border-border bg-surface p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-text-primary">{t.figures}</h2>
          {data.previous && <span className="text-xs text-text-muted">{t.change}</span>}
        </div>
        <StatGrid columns="grid-cols-2 sm:grid-cols-3" sparks={Object.values(sparks).some((points) => points.length >= 2)}>
          {data.headline_metrics.map((key) => (
            <MetricBlock
              key={key}
              metricKey={key}
              metrics={metrics}
              previous={data.previous}
              locale={locale}
              currency={currency}
              points={sparks[key]}
            />
          ))}
        </StatGrid>
      </section>

      {/* ---- CONTENT-WHY-DETAIL-001: why it worked, why it did not ------------------------------ */}
      <CreativeVerdict data={data} ar={ar} mediaHref={film ?? still ?? null} />
      </div>
      </div>

      {/* ---- CONTENT-EVALUATION-001: is this content working, and what to change ------------------ */}
      {/*
        CONTENT-DETAIL-VISUAL-001 (Owner 2026-12-01, «خلها بنفس الطريقة هذي … الباقي شيله … لا احتاج نصوص») — below the first
        screen the page reads like the client report's content detail: the rating ring and its stage cards, the carousel,
        the path from impression to order, the watch-through, and the daily line. No tabs, no paragraphs, no tables; the
        comparison, advice and record tabs are gone from this page (the same figures live in Analytics and the report).
      */}
      <ContentEvaluation data={data} compact />

      <CreativeCarousel preview={creative.preview} locale={locale} />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2" data-testid="creative-visual">
        {data.funnel.stages.length > 0 && (
          <div data-testid="creative-funnel" className="xl:col-span-2">
            {/* CREATIVE-DETAIL-FUNNEL-001 — `ar` was left off, so a stage larger than the one above it wore an English chip here. FUNNEL-BOARD-001: the one board. */}
            <FunnelBoard
              title={t.funnel}
              stages={data.funnel.stages.map((s) => ({ stage: s.key, label: ar ? s.label_ar : s.label_en, count: s.count, cost_per: !s.cost_hidden && currency && metricState(metrics, 'spend').kind === 'value' ? s.cost_per : null, step_rate: s.rate_from_previous }))}
              series={data.trend}
              previous={Object.fromEntries(data.funnel.stages.map((s) => {
                const value = metricState(data.previous, s.key)
                return [s.key, value.kind === 'value' ? value.value : null]
              }))}
              ar={ar}
              differLabel={ar ? 'تعريفات مختلفة' : 'Definitions differ'}
              currency={currency}
            />
          </div>
        )}
        {(data.video_retention?.stages.length ?? 0) > 0 && (
          <div data-testid="creative-video-retention" className="xl:col-span-2">
            <FunnelBoard
              title={t.retention}
              stages={data.video_retention!.stages.map((s) => ({ label: ar ? s.label_ar : s.label_en, count: s.count, cost_per: null, step_rate: s.rate_from_previous }))}
              ar={ar}
              currency={currency}
            />
          </div>
        )}
        {trendRows.length > 0 && (
          <section className="rounded-2xl border border-border bg-surface p-4 xl:col-span-2" data-testid="creative-trend">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-text-primary">{t.trend}</h2>
              <div className="flex rounded-md border border-border p-0.5" role="group" aria-label={t.trend}>
                {(['daily', 'weekly'] as const).map((option) => (
                  <button key={option} type="button" aria-pressed={grain === option} onClick={() => setGrain(option)}
                    className={`rounded px-2 py-1 text-xs ${grain === option ? 'bg-surface-hover text-text-primary' : 'text-text-secondary'}`}>{t[option]}</button>
                ))}
              </div>
            </div>
            <MetricLineChart
              data={trendRows as Array<Record<string, unknown>>}
              currency={currency}
              series={[
                { key: 'spend', name: metricLabel('spend', locale), kind: 'money' },
                { key: 'clicks', name: metricLabel('clicks', locale), kind: 'compact' },
                { key: 'conversions', name: metricLabel('conversions', locale), kind: 'num' },
              ]}
            />
          </section>
        )}
      </div>

      <PerformanceNotice data={disclaimer.data} variant="footer" />

      {fullscreen && (
        <AdPreviewDialog
          creative={creative}
          locale={locale}
          onClose={() => setFullscreen(false)}
        />
      )}
    </div>
  )
}

/** A labelled value. An empty value renders «not provided» upstream — never a bare colon. */
function Fact({ k, v, ltr = false, block = false }: { k: string; v: string; ltr?: boolean; block?: boolean }) {
  if (block) {
    return (
      <div className="min-w-0">
        <dt className="text-text-secondary">{k}</dt>
        <dd className="truncate font-medium text-text-primary" dir={ltr ? 'ltr' : undefined}>{v}</dd>
      </div>
    )
  }

  return (
    <div className="flex gap-1">
      <dt className="text-text-muted">{k}</dt>
      <dd className="font-medium text-text-primary" dir={ltr ? 'ltr' : undefined}>{v}</dd>
    </div>
  )
}

/**
 * One headline metric, with what it did against the previous window.
 *
 * The change is shown only when BOTH sides are real numbers. A «+100%» computed against a previous
 * period the platform did not report is not a rise; it is an artefact of treating silence as zero.
 */
/** Ratios that are normally a share of a whole, so exceeding it needs saying rather than printing. */
const RATE_KEYS = new Set(['conversion_rate', 'view_rate', 'completion_rate', 'video_completion_rate', 'engagement_rate', 'ctr'])

/** Only complete additive daily rows that reconcile to the same headline may draw a trend. */
function creativeSparkPoints(metricKey: string, metrics: CreativeMetrics | null, trend: Array<Record<string, number | string | null>>): number[] {
  if (!['spend', 'revenue', 'impressions', 'clicks', 'conversions', 'video_views', 'video_p100'].includes(metricKey)) return []
  const now = metricState(metrics, metricKey)
  if (now.kind !== 'value' || !Number.isFinite(now.value)) return []
  const points = trend.map((row) => row[metricKey])
  const measured = points.filter((point): point is number => typeof point === 'number' && Number.isFinite(point))
  return measured.length >= 2 && measured.length === points.length
    && Math.abs(measured.reduce((sum, point) => sum + point, 0) - now.value) <= Math.abs(now.value) * 0.02 ? measured : []
}

function MetricBlock({
  metricKey,
  metrics,
  previous,
  locale,
  currency,
  points,
}: {
  metricKey: string
  metrics: CreativeMetrics | null
  previous: CreativeMetrics | null
  locale: 'ar' | 'en'
  currency: string
  points: number[]
}) {
  const now = metricState(metrics, metricKey)
  const then = metricState(previous, metricKey)


  /*
   * RATE-OVER-WHOLE-001 — «معدل التحويل 136.51%», printed flat.
   *
   * 172 orders against 126 clicks. Both figures are real and the ratio is arithmetically right: a
   * view-through conversion needs no click, and the two are counted on different attribution
   * windows, so conversions genuinely can exceed clicks. Printed without a word, «136.51%» reads as
   * a bug in the product and teaches the reader to distrust the whole panel.
   *
   * This is the treatment FUNNEL-NOT-NESTED-001 established for «166%» one screen over: the figure
   * is not hidden, corrected or clamped — nothing here knows which side is wrong — it is marked, and
   * the marker explains itself on hover.
   */
  const overWhole = RATE_KEYS.has(metricKey) && now.kind === 'value' && now.value > 1

  /*
   * Owner defect 95 — money through the money contract, on the grid a reader looks at FIRST.
   *
   * The per-platform table lower down this same file already does this, and its comment says why:
   * «`metricState` reads the CONVERTED column only, so a withheld spend rendered as … every other
   * surface reads `creativeMoney`; this one did not». That correction was applied to the table and not
   * to this grid — «the figures this creative was bought to move», the first section of the page.
   *
   * So on the owner's own account, where FX-001 withholds by design because no USD→SAR rate exists,
   * this grid printed «Not provided» over real measured money while the card the reader clicked to get
   * here printed «412.50 USD» and the table further down printed it too: one creative, three readings.
   * And it was the most confident possible way to be wrong — `reported.spend` is FALSE for a withheld
   * row by construction, so the page stated that the platform does not send spend about a creative
   * whose spend the platform sent.
   *
   * Only `spend` and `revenue` change hands. A cost-per is a derived ratio already in the reporting
   * currency, and `metricState` is right for it: when the spend behind it was withheld the ratio is
   * genuinely absent, and «no data» is the true answer rather than an amount in another currency.
   */
  const text = metricKey === 'spend' || metricKey === 'revenue'
    ? creativeMoney(metrics, metricKey, currency, locale).text
    : formatMetric(now, metricKey, locale, currency)

  return (
    <StatCard
      testid={`creative-stat-${metricKey}`}
      label={metricLabel(metricKey, locale)}
      value={<Num>{text}
        {overWhole && (
          <span
            className="ms-1 cursor-help text-xs font-normal text-text-muted"
            title={locale === 'ar'
              ? 'أكبر من 100% لأن التحويلات لا تتطلب نقرة — تُحتسب مشاهدات الإعلان أيضًا، وبنافذة إسناد مختلفة عن النقرات.'
              : 'Above 100% because a conversion does not require a click — view-throughs count too, on a different attribution window from clicks.'}
          >ⓘ</span>
        )}</Num>}
      delta={{ metric: metricKey, current: now.kind === 'value' ? now.value : null, previous: then.kind === 'value' ? then.value : null }}
      spark={points.length >= 2 ? <div data-testid={`creative-spark-${metricKey}`}><KpiSparkline points={points} height={36} /></div> : undefined}
    />
  )
}

/** The funnel as numbers, beside the bars — a bar chart alone cannot say «not shown on this link». */


export function aspectOf(w: number | null, h: number | null): string | null {
  if (!w || !h) return null
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b))
  const g = gcd(w, h)
  return `${w / g}:${h / g}`
}

/** One finding — with the creative, the window, the figures behind it, and what to do. */
