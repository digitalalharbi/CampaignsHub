import { BodyPortal } from '@/components/ui/BodyPortal'
import { campaignStatusLabel } from '@/features/campaigns/labels'
import { creativeKindLabel } from './creativeKind'
import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { AdPoster } from './AdPoster'
import { WatchOnPlatform } from './WatchOnPlatform'
import { CreativeCarousel } from './CreativeCarousel'
import { CreativeVideoPlayer } from './CreativeVideoPlayer'
import { PlatformEmbed } from './PlatformEmbed'
import { embedSource } from './platformEmbed'
import { assetAspect, measuredAspect, readPreview, type MediaAspect } from './adPreview'
import { canonicalObjectiveLabel, canonicalOfRaw } from '@/features/campaigns/canonicalObjectives'
import { providerLabel } from '@/features/campaigns/labels'
import type { CreativeCard } from './api'
import type { Locale } from '@/stores/ui'
import { Num } from '@/components/ui/Num'
import { useQuery } from '@tanstack/react-query'
import { getCreativeInReach } from './api'
import { ReportAdDeepFigures } from '@/features/reports/ReportAdDeepFigures'
import type { ReportAd } from '@/features/reports/ReportAdsSection'
import { MetricLineChart } from '@/features/analytics/charts'

/**
 * AD-PREVIEW-001 — one ad, opened where the reader is standing.
 *
 * ## Why a dialog and not a route
 *
 * The surfaces that list ads are comparison surfaces: a ranked grid, a sortable table. A reader
 * asking «what does this one look like» is in the middle of comparing eight of them, and a
 * navigation costs them the comparison, the sort, the scroll position and the filters — so they
 * stop asking, and decide from a name and a number what the ad actually shows.
 *
 * ## What it carries
 *
 * The still, then the facts that answer «which ad is this?» — platform, format, status — then
 * whatever figures the surface that opened it already has. The figures are passed in rather than
 * fetched: the row the reader clicked is the figure they are looking at, and a second query here
 * would eventually disagree with it over a window boundary.
 *
 * ## The media goes through the same reader as everywhere else — CONTENT-DETAIL-MODAL-001
 *
 * This dialog drew every ad as a still. A film showed its poster frame with no way to play it and a
 * carousel showed one card of five — on ANALYTICS, which is the surface that opens it. The content
 * library (`CreativeViewer`) and the shared report (`ReportAdDetail`) both play the film and page
 * the carousel; this one did not, so the same ad looked like two different things depending on which
 * screen a reader opened it from, and a poster frame of a video is a plausible-looking picture of
 * the wrong thing.
 *
 * `readPreview` decides the shape and the same three components render it: the player for a film,
 * the carousel for cards, `AdPoster` for a still or for a stated absence. Nothing here invents a
 * picture — no placeholder, no frame from a sibling ad — and `object-contain` means a 9:16 story is
 * shown whole, since seeing the whole frame is what the reader opened this for.
 */
export function AdPreviewDialog({
  creative,
  locale,
  figures,
  trend,
  detailsTo,
  period,
  currency,
  onClose,
}: {
  creative: CreativeCard
  locale: Locale
  /** The row's own numbers, already formatted by the surface that owns them. */
  figures?: { key: string; label: string; value: string }[]
  /**
   * This creative's movement over the window, as a NODE the caller supplies.
   *
   * A node rather than data: the dialog is opened from surfaces with different project scopes and
   * different windows, and each already knows its own. Fetching here would make the dialog decide
   * what «this period» means — a second answer to a question the surface above it has already
   * answered, which is exactly the second pipeline the requirement forbids.
   */
  trend?: ReactNode
  /** Where the full page is, when the reader does want to leave. */
  detailsTo?: string
  /**
   * CONTENT-FULL-ANALYSIS-001 — the window the opening surface already reads (never decided here). Given it, the popup
   * reads the creative's own full figures for that window and its daily trend, so every content popup in the product
   * carries the report's full analysis.
   */
  period?: { from?: string; to?: string }
  currency?: string | null
  onClose: () => void
}) {
  const ar = locale === 'ar'
  const reading = readPreview(creative.preview, ar)
  // MEDIA-PLATFORM-EMBED-001 — the platform's player for a post we hold no film for, over our cover when we have one.
  const embed = reading.kind === 'video' ? null : embedSource(creative.preview?.embed_url)
  const embedPoster = reading.kind === 'image' ? reading.src : null
  const detail = useQuery({
    queryKey: ['creative-detail', creative.id, period?.from ?? '', period?.to ?? ''],
    queryFn: () => getCreativeInReach(creative.id, { from: period?.from, to: period?.to }),
    enabled: period !== undefined && creative.id !== '',
    staleTime: 60_000,
  })
  const deepMetrics = detail.data?.metrics ?? creative.metrics ?? null
  const deepCurrency = detail.data?.currency ?? currency ?? null
  const deepAd = { ...(deepMetrics ?? {}), id: creative.id, name: creative.name, provider: creative.provider, objective: creative.objective, preview: creative.preview } as unknown as ReportAd
  const ownTrend = trend ?? (detail.data && detail.data.trend.length > 1
    ? <MetricLineChart data={detail.data.trend} currency={deepCurrency ?? ''} height={180} rightAxisFor="clicks"
        series={[{ key: 'spend', name: ar ? 'الإنفاق' : 'Spend', color: 'var(--brand-600)', kind: 'money' }, { key: 'clicks', name: ar ? 'النقرات' : 'Clicks', color: 'var(--info)', kind: 'num' }]} />
    : null)
  /*
   * The shape the STAGE is sized for — the platform's word first, the asset's own dimensions where
   * it said nothing. One expression, because the stage's height and the fit inside it must not be
   * answering two different questions about one creative.
   */
  // MEDIA-TRUTH-001 — when nobody stated a shape, the browser's own measurement of the decoded asset does.
  const [measured, setMeasured] = useState<MediaAspect | null>(null)
  useEffect(() => setMeasured(null), [creative.id])
  const onMeasured = (w: number, h: number) => setMeasured(measuredAspect(w, h))
  const stageAspect = creative.preview?.aspect ?? assetAspect(creative.width, creative.height, creative.aspect_ratio) ?? measured

  /*
   * «No figures of its own» — the same test the card makes, from the same field.
   *
   * `metrics` null is the platform having answered nothing for this creative in this window. A
   * creative with a metrics object HAS figures, even where some of them are absent, so it gets the
   * figures and no sentence.
   */
  const metricsAbsent = (creative.metrics ?? null) === null

  /*
   * The objective, through the canonical map — and the RAW value when the map has not been taught it.
   *
   * `creative.objective` is a raw `CampaignObjective`, not a canonical key, and the label lookup
   * throws on a key it does not hold. Falling back to the provider's own word is the honest answer:
   * a reader seeing `store_visits` learns something, and a reader seeing a crash learns nothing.
   */
  const canonical = creative.objective === null ? null : canonicalOfRaw(creative.objective)
  const objectiveLabel = creative.objective === null
    ? null
    : canonical === null
      ? creative.objective
      : canonicalObjectiveLabel(canonical, locale)

  /*
   * Escape closes it — CONTENT-DETAIL-MODAL-001.
   *
   * A modal a keyboard cannot leave is a trap, and this one is reached from a grid people navigate
   * with the keyboard. The report's detail had this from the day it shipped; the library's did not.
   */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }

    document.addEventListener('keydown', onKey)

    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <BodyPortal>
    <div
      role="dialog"
      aria-modal="true"
      aria-label={creative.name}
      data-testid="ad-preview-dialog"
      className="fixed inset-0 z-[70] flex items-end justify-center bg-black/60 pt-[env(safe-area-inset-top)] sm:items-center sm:p-6"
      onClick={onClose}
    >
      {/*
        Full height on a phone, a centred sheet above it.

        `h-full` rather than `max-h-[90vh]` on mobile: a detail that leaves a strip of the grid
        showing behind it reads as a popup to be dismissed, and the reader came here to look at the
        media. Above `sm` it is the centred modal the requirement asks for.
      */}
      {/*
        CONTENT-POPUP-SCALE-001 — «larger than the current cramped modal, but NOT full-screen».
        
        It was `max-w-2xl`: 672 pixels of a 1440-pixel screen, one column, with the creative, the
        figures and the chart stacked down it. Measured on the owner's own width, the chart sat
        below the fold — so the panel opened to judge a creative could not show the creative and
        its trend at the same time, which is the whole reason somebody opens it.
        
        A wider single column would not have fixed that: a taller hero pushes the chart further
        down, and the two requirements («the creative visually dominant» and «the chart in the first
        viewport») fight each other in one column at any width. So above `lg` the panel becomes two:
        the media on one side, the reading of it on the other. Below `lg` it stays exactly as it
        was, because on a phone a single column IS the right answer and two would be four.
        
        1024 of 1440 is deliberately short of the screen — the grid behind stays visible, which is
        what keeps this a panel over the library rather than a page the reader navigated to.
      */}
      <div
        /*
         * CONTENT-POPUP-MEDIA-001 — the creative gets the room, and the panel gets the viewport.
         *
         * It was `lg:max-w-5xl` split `1.05fr / 1fr`: a 1024-pixel panel on a 1440-pixel screen with the
         * media given half of it, so the stage measured 497 wide whatever the ad's shape. The figures
         * column had the same width as the thing the panel exists to show.
         *
         * Wider now, and weighted: the media track takes roughly two thirds, which is what «the creative
         * is the hero» means in a grid. `88vw` rather than a fixed pixel width so a larger screen gives
         * the creative more instead of more margin, capped so it never becomes a full-screen takeover —
         * this is a quick review surface and a modal that fills the screen stops reading as one.
         */
        className="flex h-full w-full max-w-2xl flex-col gap-3 overflow-y-auto border-border bg-surface p-4 sm:h-auto sm:max-h-[92dvh] sm:rounded-2xl sm:border lg:grid lg:max-w-[88vw] lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)] lg:items-start lg:gap-x-6"
        onClick={(e) => e.stopPropagation()}
      >
        {/*
          CONTENT-VIEWER-PORTRAIT-001 §10 — the way out stays on screen while the media scrolls.

          On a phone this panel is the whole screen and its content scrolls, so a Close button at the
          top of that column is gone as soon as the reader reaches the figures. Sticky, with the
          panel's own background behind it, so it is a header rather than a button floating over the
          creative.
        */}
        <div className="sticky top-0 z-10 -mx-4 mb-3 flex items-start justify-between gap-3 bg-surface px-4 pb-2 pt-1 sm:static sm:mx-0 sm:bg-transparent sm:px-0 sm:pb-0 sm:pt-0 lg:col-span-2 lg:mb-0">
          <h3 className="text-sm font-bold text-text-primary">{creative.name}</h3>
          <button
            type="button"
            data-testid="ad-preview-dialog-close"
            onClick={onClose}
            className="shrink-0 text-xs font-semibold text-text-muted hover:text-text-primary"
          >
            {ar ? 'إغلاق' : 'Close'}
          </button>
        </div>

        {/*
          The media column. `min-w-0` because a grid track refuses to shrink below its content
          otherwise, and a wide poster would push the figures off their own side.
        */}
        <div data-testid="ad-preview-dialog-media" className="flex min-w-0 flex-col gap-3 lg:col-start-1 lg:row-start-2">
        {/*
          CONTENT-POPUP-MEDIA-001 — a media STAGE, bounded on both axes, that cannot crop any ratio.
          *
          * The poster used to be `h-72 w-full … lg:h-[26rem]` and to pass `object-contain` — which did
          * nothing, because `AdPoster` injected `object-cover` for everything it did not read as portrait
          * and both utilities landed on the element. Measured in a browser on the real panel: computed
          * `object-fit` was `cover`, and a 600×600 creative rendered into a 497×416 box, losing about 16%
          * of its height off the top and bottom. A 1:1 ad is «landscape» to `previewShape`, whose portrait
          * threshold is `height > width * 1.2`, so square and horizontal creatives were the ones being cut.
          *
          * Bounding the asset by `max-h-full max-w-full` inside a centred stage handles EVERY ratio by
          * construction rather than by a rule per format: a 9:16 story is limited by the height, a 16:9 by
          * the width, a square by whichever is tighter, and an asset whose dimensions nobody reported is
          * limited by both. There is no shape this can crop and none it can overflow.
          *
          * The stage keeps its own height in `vh` so the whole panel — creative, figures, trend and the
          * way on — stays inside a 900-pixel-tall viewport without scrolling, which is what the quick
          * review is for. The neutral surface behind it is what stops letter-boxing reading as a fault.
        */}
        {/*
          CONTENT-VIEWER-PORTRAIT-001 — a 9:16 story must actually look like a story.
          *
          * One `46vh` for every shape is the right number for exactly one of them. A 16:9 film fills
          * it; a 9:16 story contained inside it is under a third of a phone's screen — smaller than
          * the card it was opened FROM, which is the opposite of what opening it is for. «The user
          * must be able to see the COMPLETE Story.»
          *
          * So the stage is chosen by the shape and the asset is still bounded by it, which is what
          * keeps «nothing is ever cropped» a property of the construction rather than a rule per
          * format. A portrait creative gets most of the viewport on a phone and still fits beside
          * its figures on a desktop, where the two-column split already gives it the room.
        */}
        <div
          data-testid="ad-preview-dialog-stage"
          className={`flex items-center justify-center overflow-hidden rounded-xl bg-surface-secondary ${
            stageAspect === 'vertical' ? 'h-[68vh] lg:h-[64vh]' : 'h-[46vh] lg:h-[58vh]'
          }`}
        >
        {reading.kind === 'video' ? (
          <CreativeVideoPlayer
              src={reading.src}
              poster={reading.poster}
              aspect={creative.preview?.aspect ?? null}
              bound="container"
              className="h-full w-full"
              onMeasured={onMeasured}
              embedUrl={creative.preview?.embed_url ?? null}
            />
        ) : embed ? (
          // MEDIA-PLATFORM-EMBED-001 — no film of ours, and the platform plays the post itself.
          <PlatformEmbed src={embed} poster={embedPoster} aspect={creative.preview?.aspect ?? null} title={creative.name} />
        ) : (
          <AdPoster
            preview={creative.preview}
            name={creative.name}
            /* The stage owns the box; the asset owns its own proportions inside it. */
            className="max-h-full max-w-full"
            testid="ad-preview-dialog-poster"
            textScale="stage"
            provider={creative.provider}
            eager
            onMeasured={onMeasured}
            width={creative.width}
            height={creative.height}
            aspectRatio={creative.aspect_ratio}
            /*
             * Stated, not inherited. This surface exists to show the ad, so it never crops — and saying so
             * here is what stops a shape rule written for a grid of thumbnails deciding it.
             */
            fit="contain"
          />
        )}
        </div>
        <WatchOnPlatform preview={creative.preview} ar={ar} hasFilm={reading.kind === 'video' || embed !== null} />

        {/*
          CONTENT-PREVIEW-SHAPES-001 — the component decides the kind, not the caller.

          `CreativeCarousel` renders a carousel's slides AND a collection's product tiles, and
          returns null for anything else. Gating it on `kind === 'carousel'` out here put the
          collection back where the component's own docblock says it was rescued from: the hero
          drawn and the products dropped, on a client's report and in the panel an operator opens
          from Analytics. Two callers had the fix and two did not.
        */}
        {creative.preview && <CreativeCarousel preview={creative.preview} locale={locale} />}
        </div>

        {/* The reading of it: why the figures are dashes, the figures, the trend, the detail, the way on. */}
        <div className="flex min-w-0 flex-col lg:col-start-2 lg:row-start-2">

        {/*
          CONTENT-POPUP-VISUAL-001 — the order a reader needs, not the order the fields arrived in.

          «Large creative preview at the top, clear key KPIs beside it or directly under the hero,
          prominent chart near the top — not buried at the bottom, compact performance summary,
          concise metadata, clear CTA.»

          This panel used to read: media, then eight metadata facts, then the figures, then the
          trend, then the link. So the chart — the one thing that answers «is this getting better or
          worse» — was below a fold on every phone, under a stack of ids nobody opened the panel to
          read. The order now is hero → figures → chart → metadata → CTA, which is the order of the
          questions somebody actually has.
        */}

        {/*
          CONTENT-METRIC-ABSENCE-DETAIL-001 — why the figures are dashes, above the figures.

          A creative with no figures of its own is «لم يعمل خلال هذه الفترة» only when the AD did not
          run either. When the ad DID run and the platform declined to break the result down per
          creative — 35 creatives on the owner's own account — that sentence is false in the
          expensive direction: an operator reads it and turns off something that is running.
        */}
        {metricsAbsent && (
          <p
            data-testid="ad-preview-dialog-absence"
            className="mt-3 rounded-lg bg-surface-secondary px-3 py-2 text-[11px] leading-relaxed text-text-secondary"
          >
            {creative.ad_delivered
              ? (ar
                  ? 'هذا الإعلان عمل خلال الفترة، لكن المنصة لم تُرجع مؤشرات على مستوى المحتوى — الأرقام موجودة على مستوى الإعلان.'
                  : 'This ad ran during the period, but the platform returned no metrics at content level — the figures exist at ad level.')
              : (ar
                  ? 'لم يعمل هذا المحتوى خلال هذه الفترة.'
                  : 'This content item did not run in this period.')}
          </p>
        )}

        {/* The figures, directly under the hero — the first thing after seeing the ad. */}
        {figures && figures.length > 0 && (
          <div data-testid="ad-preview-dialog-figures" className="mt-3 grid grid-cols-3 gap-1.5">
            {figures.map((f) => (
              /* The KEY travels with the tile: «the card and the panel state the same figure» is then
                 a question about metrics rather than about wording, in either language. */
              <div key={f.key} data-metric={f.key} className="rounded-lg bg-surface-secondary p-2 text-start">
                <div className="text-[11px] font-semibold leading-tight text-text-muted">{f.label}</div>
                <div className="tnum text-sm font-bold text-text-primary"><Num>{f.value}</Num></div>
              </div>
            ))}
          </div>
        )}

        {/*
          CONTENT-SPEND-ALWAYS-001 — where these figures came from, said once.

          On every provider but Snapchat nothing writes the creative grain, so a creative's numbers
          are summed from the ADS that ran it. That is the same money and a different provenance, and
          a reader studying a figure is entitled to know which one they are holding — the rule this
          replaced protected that distinction by refusing to show any figure at all, which is how the
          owner came to see «—» for spend on a delivering creative.

          One line, under the figures rather than beside each: the grain belongs to the whole set.
        */}
        {(creative.metrics as { grain?: string } | null)?.grain === 'ad' && (
          <p data-testid="ad-preview-dialog-grain" className="mt-1.5 text-[11px] leading-snug text-text-muted">
            {ar
              ? 'هذه الأرقام مجموعة من إعلانات هذا التصميم — المنصة لا تُبلّغ عنها على مستوى التصميم نفسه.'
              : 'Summed from the ads that ran this creative — the platform does not report at creative level.'}
          </p>
        )}

        {/*
          Content Production Recovery — PART of the set came from the ads.

          A creative the platform reports directly can still leave a figure out — on the live Snapchat
          account 90 creatives had their Spend, revenue or landing-page views only on their ads. Those
          figures are now taken from the ads (never added to the creative's own), and `from_ads` names
          them. The provenance is stated once, for the set, exactly as for a wholly ad-grain creative.
        */}
        {(creative.metrics as { grain?: string } | null)?.grain !== 'ad'
          && ((creative.metrics as { from_ads?: unknown } | null)?.from_ads as unknown[] | undefined)?.length ? (
          <p data-testid="ad-preview-dialog-grain-partial" className="mt-1.5 text-[11px] leading-snug text-text-muted">
            {ar
              ? 'بعض هذه الأرقام مجموعة من إعلانات هذا التصميم، حيث لم تُبلّغ عنها المنصة على مستوى التصميم نفسه.'
              : 'Some of these figures are summed from the ads that ran this creative, where the platform did not report them for the creative itself.'}
          </p>
        ) : null}

        {/*
          And the chart, HIGH — the answer to «is this getting better or worse».

          It was last, under eight metadata rows, which on a phone put it off the screen entirely in
          the panel somebody opened to judge a creative.
        */}
        {/* CONTENT-FULL-ANALYSIS-001 — the report's full reading of the content: score, figures, funnel, retention. */}
        {ownTrend && (
          <div data-testid="ad-preview-dialog-trend" className="mt-4">
            <h4 className="mb-1 text-xs font-bold text-text-secondary">{ar ? 'الأداء يوميًا' : 'Daily performance'}</h4>
            {ownTrend}
          </div>
        )}

        {/*
          CONTENT-POPUP-SCALE-001 — the deeper figures come AFTER the trend. They were placed between the
          figures and the chart and pushed the chart ~320px past the first 900px viewport, which the
          content-popup-scale spec (the owner's «creative, KPIs and chart without scrolling») catches.
        */}
        {deepMetrics && (
          <div className="mt-3" data-testid="ad-preview-dialog-deep">
            <ReportAdDeepFigures ad={deepAd} currency={deepCurrency} ar={ar} />
          </div>
        )}

        {/*
          The metadata LAST, and folded away.

          Platform, format, status, objective and the ad-set id answer «which ad is this» — a
          question a reader has already answered by opening the panel from a row they chose. They are
          kept because an operator does occasionally need the id to paste into the platform, and put
          behind a summary so they cost nothing to the reader who does not.
        */}
        <details data-testid="ad-preview-dialog-meta" className="mt-4">
          <summary className="cursor-pointer text-xs font-semibold text-text-secondary">
            {ar ? 'تفاصيل الإعلان' : 'Ad details'}
          </summary>

          <dl className="mt-2 grid grid-cols-2 gap-2 text-[11px]">
            <Fact label={ar ? 'المنصة' : 'Platform'} value={providerLabel(creative.provider, locale)} />
            {/*
              CONTENT-KIND-VOCABULARY-001 — «النوع» is the shape, in the reader's language.

              This row printed `creative.format`, which is the PROVIDER's token: `story_ad`,
              `collection_dynamic`, `text`, `chat_card`. So the field labelled «النوع» answered in
              lowercase English, or in a platform's internal spelling, on an Arabic screen — and the
              five shapes the rest of the page names («صورة», «فيديو», «كاروسيل», «كولكشن»,
              «كتالوج») were nowhere near it.

              The platform's own label is not discarded. It is shown as the platform's, and only
              when it says something the kind does not — an operator pasting it back into the ad
              manager needs it, and a reader deciding what they are looking at does not.
            */}
            <Fact label={ar ? 'النوع' : 'Format'} value={creativeKindLabel(creative.kind, ar)} />
            {/*
              `typeof`, not a null check — the payloads really are partial.

              `format` is declared `string` and arrives undefined from a client report's boundary and
              from older snapshots; `api.ts` says as much about its neighbours. A `!== null` guard
              left `undefined.toLowerCase()` reachable and took the whole dialog down, which
              `grainProvenance.test.tsx` caught on the first run — the same class of defect the
              `ads` field's own comment records from the last time a dialog read a partial payload.
            */}
            {typeof creative.format === 'string'
              && creative.format !== ''
              && creative.format.toLowerCase() !== String(creative.kind ?? '').toLowerCase() && (
                <Fact
                  label={ar ? 'تسمية المنصة' : 'Platform’s own label'}
                  value={creative.format}
                />
              )}
            {/* A partial payload must not print «undefined» where a status belongs. */}
            {typeof creative.status === 'string' && creative.status !== '' && (
              <Fact label={ar ? 'الحالة' : 'Status'} value={campaignStatusLabel(creative.status, locale)} />
            )}
            {creative.campaign_name && <Fact label={ar ? 'الحملة' : 'Campaign'} value={creative.campaign_name} />}
            {/*
              What it was bought FOR. The figures above are chosen by this objective, so a reader
              looking at «CTR 0.4%» without knowing the ad was bought for reach is judging it against
              a target nobody set. Absent rather than «unknown» when no objective is recorded.
            */}
            {objectiveLabel !== null && <Fact label={ar ? 'الهدف' : 'Objective'} value={objectiveLabel} />}
            {/* An id is a poor label and the honest one — it is what a reader pastes into the platform. */}
            {creative.ad_set_id && (
              <Fact label={ar ? 'المجموعة' : 'Ad group'} value={creative.ad_set_id} />
            )}
            {/*
              `?? []` because the type says this is always an array and the payloads disagree. The
              dialog took a whole page down the first time the library opened it, because one
              caller's shape had been taken for the contract.
            */}
            {(creative.ads ?? []).length > 0 && (
              <Fact label={ar ? 'الإعلانات' : 'Ads'} value={String((creative.ads ?? []).length)} />
            )}
          </dl>
        </details>

        {/*
          The way onward, as a CONTROL rather than a line of underlined text.

          «A clear CTA to open the full content analytics page if deeper analysis is needed» — this
          was a small link at the bottom of a text sheet, which is how a route nobody takes looks.
        */}
        {detailsTo && (
          <Link
            to={detailsTo}
            data-testid="ad-preview-dialog-details"
            className="mt-4 inline-flex items-center justify-center rounded-lg bg-brand-600 px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-brand-700"
          >
            {ar ? 'فتح تحليلات هذا المحتوى' : 'Open this content’s analytics'}
          </Link>
        )}
        </div>
      </div>
    </div>
    </BodyPortal>
  )
}

function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-lg bg-surface-secondary px-2 py-1.5">
      <dt className="text-text-muted">{label}</dt>
      <dd className="truncate font-semibold text-text-primary">{value}</dd>
    </div>
  )
}
