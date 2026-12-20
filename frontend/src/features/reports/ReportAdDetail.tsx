import { BodyPortal } from '@/components/ui/BodyPortal'
import { useEffect, useState, type ReactNode } from 'react'
import { WatchOnPlatform } from '@/features/content/WatchOnPlatform'
import { AdPoster } from '@/features/content/AdPoster'
import { CreativeCarousel } from '@/features/content/CreativeCarousel'
import { CreativeVideoPlayer } from '@/features/content/CreativeVideoPlayer'
import { PlatformEmbed } from '@/features/content/PlatformEmbed'
import { embedSource } from '@/features/content/embedSource'
import { measuredAspect, readPreview, type MediaAspect } from '@/features/content/adPreview'
import { providerLabel, objectiveLabel } from '@/features/campaigns/labels'
import type { ReportAd } from './ReportAdsSection'
import type { Locale } from '@/stores/ui'
import { Num } from '@/components/ui/Num'
import { formatMoneyParts, formatMoneyReading, moneyParts, readMoney, type MoneyTotals } from '@/lib/money/contract'
import { withMark } from '@/lib/money/mark'
import { ReportAdDeepFigures } from './ReportAdDeepFigures'

/**
 * REPORT-AD-PREVIEW-001 §C — an ad in a client's report opens its own detail.
 *
 * ## What production did
 *
 * The cards rendered as `<article>`, with no handler and `cursor: auto`. A client pressing the ad
 * they were deciding about got nothing — and a card that looks pressable and is not is worse than
 * one that plainly is not, because the reader concludes the report is broken rather than finished.
 *
 * ## Read-only, and bounded by the share
 *
 * This shows what the report payload already carries and nothing else: no fetch, no account ids, no
 * diagnostics, no destination the share did not include. A shared link's detail view must not become
 * a way to ask the product questions the share never authorised — the figures are the ones already
 * printed on the card, at more room, and a second query here would eventually disagree with the card
 * over a window boundary anyway.
 *
 * ## The media is the product's one reader
 *
 * `readPreview` decides, and then the same three components the content library uses render it: the
 * carousel for cards, the player for a film, `AdPoster` for a still or for a stated absence. Nothing
 * here invents a picture, borrows one from a sibling ad, or reaches a fourth conclusion about an ad
 * whose file the platform withheld — it says on this screen exactly what it says on the card.
 */
export function ReportAdDetail({
  ad,
  currency,
  locale,
  onClose,
  children,
}: {
  ad: ReportAd
  currency: string | null
  locale: Locale
  onClose: () => void
  /** What a surface adds below the figures — the live link puts the content's own trend here. */
  children?: ReactNode
}) {
  // MEDIA-TRUTH-001 — the stage follows the creative's shape: the platform's word, else the browser's measurement.
  const [measured, setMeasured] = useState<MediaAspect | null>(null)
  const onMeasured = (w: number, h: number) => setMeasured(measuredAspect(w, h))
  const ar = locale === 'ar'
  const preview = ad.preview ?? null
  const reading = readPreview(preview, ar)
  // REPORT-OPENABLE-OPTIONS-001 — a client link's «تكبير الصور» and «تحميل الأصل», as the server set them; absent (not a link) draws nothing.
  const [zoom, setZoom] = useState(1)
  useEffect(() => setZoom(1), [ad.id])
  const still = reading.kind === 'video' ? null : (preview?.image_url ?? preview?.thumbnail_url ?? null)
  // MEDIA-PLATFORM-EMBED-001 — the platform's player for a post we hold no film for.
  const embed = reading.kind === 'video' ? null : embedSource(preview?.embed_url)
  const download = preview?.can_download === true ? (reading.kind === 'video' ? reading.src : still) : null

  /*
   * REPORT-CONTENT-FULL-FRAME-001 (Owner, 2026-10-19) — a reel opened from a report shows the WHOLE frame.
   *
   * An unarmed player holds no file, so it never learns the film's shape, and a platform that sent no
   * aspect left the stage `unknown` — a 288px strip a 9:16 reel is shrunk into. The cover the player
   * already holds IS the film's frame, so it is measured here, before play, exactly as the browser
   * measures a still; the stage then takes the right shape from the first paint.
   */
  const cover = reading.kind === 'video' ? reading.poster : null
  useEffect(() => {
    if (!cover || preview?.aspect || measured) return
    let alive = true
    const probe = new window.Image()
    probe.onload = () => { if (alive && probe.naturalWidth > 0 && probe.naturalHeight > 0) onMeasured(probe.naturalWidth, probe.naturalHeight) }
    probe.src = cover

    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cover])

  /* Escape closes it: a modal a keyboard cannot leave is a trap, and this one opens on a phone. */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)

    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const n = (v: number | null | undefined, digits = 0) =>
    v === null || v === undefined ? null : v.toLocaleString('en-US', { maximumFractionDigits: digits })

  /*
   * ANALYTICS-MONEY-TRUTH-001 — the scope's own currency, or no currency word at all. Never a
   * default: a figure captioned SAR because SAR is the reporting currency is a wrong number, and one
   * screen deeper than the card it is a wrong number with more authority.
   */
  const cash = (v: number | null | undefined, digits = 0) => {
    const text = n(v, digits)

    return text === null ? null : withMark(text, currency)
  }

  /*
   * Only figures the ad actually reported. A «0.00×» return on an ad nobody measured revenue for is
   * the same claim the card used to make, and the modal is where a reader would finally believe it.
   */
  const figures: Array<{ label: string; value: string }> = []
  const add = (label: string, value: string | null) => {
    if (value !== null) figures.push({ label, value })
  }

  /*
   * Spend through the money contract, as the card that opens this dialog reads it. `cash(ad.spend)`
   * is null for a figure withheld for want of a rate, so the card said «412 USD» and this view one
   * click deeper dropped Spend altogether.
   */
  const spendReading = readMoney(ad as MoneyTotals, 'spend', currency ?? null, ar)
  if (spendReading.kind !== 'absent') {
    const fmtCash = (value: number | null | undefined, unit?: string) => {
      const text = n(value, 0)

      return text === null ? '—' : withMark(text, unit)
    }
    // LIVE-LINK-PARTIAL-MONEY-001 — a partly converted spend prints both amounts, never a dash.
    const parts = moneyParts(ad as MoneyTotals, 'spend')
    add(ar ? 'الإنفاق' : 'Spend', parts === null ? formatMoneyReading(spendReading, fmtCash) : formatMoneyParts(parts, currency ?? null, fmtCash))
  }
  add(ar ? 'الظهور' : 'Impressions', n(ad.impressions))
  add(ar ? 'النقرات' : 'Clicks', n(ad.clicks))
  add(
    ar ? 'معدل النقر' : 'CTR',
    ad.ctr === null || ad.ctr === undefined ? null : `${(ad.ctr * 100).toFixed(2)}%`,
  )
  add(ar ? 'النتائج' : 'Results', n(ad.conversions))
  add(ar ? 'تكلفة النتيجة' : 'Cost per result', ad.cpa && ad.cpa > 0 ? cash(ad.cpa, 2) : null)
  add(ar ? 'معدل العائد' : 'ROAS', ad.roas && ad.roas > 0 ? `${ad.roas.toFixed(2)}×` : null)

  const facts = [
    // CLIENT-REPORT-ENTITY-BOUNDARY-001 — the campaign name is gone from here too; the card that
    // opens this dialog no longer shows it, and a detail view that added it back would be the leak.
    ad.provider ? providerLabel(ad.provider, locale) : null,
    ad.objective ? objectiveLabel(ad.objective, locale) : null,
  ].filter(Boolean)

  return (
    <BodyPortal>
    <div
      role="dialog"
      aria-modal="true"
      aria-label={ad.name ?? (ar ? 'تفاصيل الإعلان' : 'Ad detail')}
      data-testid="report-ad-detail"
      className="fixed inset-0 z-[70] flex items-end justify-center bg-black/60 pt-[env(safe-area-inset-top)] sm:items-center sm:p-6"
      onClick={onClose}
    >
      {/* Full height on a phone, a centred sheet above it — the shape the library's dialog uses. */}
      <div
        className="flex max-h-[92dvh] w-full max-w-2xl flex-col gap-3 overflow-y-auto rounded-t-2xl border border-border bg-surface p-3 sm:rounded-2xl lg:grid lg:max-w-5xl lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:items-start"
        onClick={(e) => e.stopPropagation()}
      >
        {/* MOBILE-DIALOG-001 — the title row and its close button stay pinned while the sheet scrolls. */}
        <div className="sticky -top-3 z-10 -mx-3 -mt-3 flex items-start justify-between gap-3 border-b border-border bg-surface px-3 pb-2 pt-3 lg:col-span-2">
          <div className="min-w-0">
            <h3 title={ad.name ?? undefined} className="truncate text-base font-bold text-text-primary">{ad.name ?? '—'}</h3>
            {facts.length > 0 && <p className="truncate text-xs text-text-muted">{facts.join(' · ')}</p>}
          </div>
          <button
            type="button"
            data-testid="report-ad-detail-close"
            aria-label={ar ? 'إغلاق' : 'Close'}
            onClick={onClose}
            className="shrink-0 rounded-lg border border-border px-2 py-1 text-xs font-semibold text-text-muted hover:text-text-primary"
          >
            {ar ? 'إغلاق' : 'Close'}
          </button>
        </div>

        <div className="grid min-w-0 gap-2">
        {(() => {
          const shape: MediaAspect | null = preview?.aspect ?? measured
          // A story is a tall stage with the film at its own width — never a thin strip in a wide box.
          // An unmeasured shape gets room too (contain letterboxes a landscape asset harmlessly), never a strip.
          const stage = shape === 'vertical' ? 'h-[64vh] max-h-[680px]' : shape === 'square' ? 'h-[48vh] max-h-[460px]' : shape === 'horizontal' ? 'h-72' : 'h-[56vh] max-h-[560px]'

          return (
            <div data-testid="report-ad-detail-stage" data-shape={shape ?? 'unknown'} className={`flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-surface-secondary lg:max-h-96 ${stage}`}>
              {reading.kind === 'video' ? (
                <CreativeVideoPlayer src={reading.src} poster={reading.poster} aspect={preview?.aspect ?? measured} bound="container" className="h-full w-full" onMeasured={onMeasured} embedUrl={preview?.embed_url ?? null} />
              ) : embed ? (
                // MEDIA-PLATFORM-EMBED-001 — no film of ours, and the platform plays the post itself.
                <PlatformEmbed src={embed} poster={still} aspect={preview?.aspect ?? measured} title={ad.name ?? undefined} />
              ) : (
                /*
                 * `contain`, stated: the modal is where the reader came to see the whole frame, so
                 * nothing is cut here — and the stage, not the image, owns the box.
                 */
                <div className="flex max-h-full max-w-full items-center justify-center transition-transform" style={zoom === 1 ? undefined : { transform: `scale(${zoom})` }}>
                <AdPoster
                  preview={preview}
                  name={ad.name ?? ''}
                  className="max-h-full max-w-full"
                  fit="contain"
                  testid="report-ad-detail-poster"
                  textScale="stage"
                  forClient
                  provider={ad.provider ?? null}
                  onMeasured={onMeasured}
                  eager
                />
                </div>
              )}
            </div>
          )
        })()}

        <WatchOnPlatform preview={preview} ar={ar} hasFilm={reading.kind === 'video' || embed !== null} />

        {(preview?.can_zoom === true && reading.kind !== 'video' && embed === null && still !== null) || download ? (
          <div className="flex flex-wrap items-center gap-1 text-xs" data-testid="report-ad-detail-tools">
            {preview?.can_zoom === true && reading.kind !== 'video' && embed === null && still !== null && (
              <>
                <button type="button" data-testid="report-ad-detail-zoom-out" onClick={() => setZoom((z) => Math.max(z - 0.25, 0.5))} className="rounded border border-border px-2 py-1">−</button>
                <span className="tnum w-12 text-center"><Num>{`${Math.round(zoom * 100)}%`}</Num></span>
                <button type="button" data-testid="report-ad-detail-zoom-in" onClick={() => setZoom((z) => Math.min(z + 0.25, 4))} className="rounded border border-border px-2 py-1">+</button>
              </>
            )}
            {download && (
              <a href={download} download target="_blank" rel="noopener noreferrer" data-testid="report-ad-detail-download" className="ms-auto rounded-lg border border-border px-2 py-1 font-semibold text-brand-700 hover:bg-surface-hover">
                {ar ? 'تحميل الإعلان' : 'Download the ad'}
              </a>
            )}
          </div>
        ) : null}

        {/*
          CONTENT-PREVIEW-SHAPES-001 — the component decides the kind, not the caller.

          `CreativeCarousel` renders a carousel's slides AND a collection's product tiles, and
          returns null for anything else. Gating it on `kind === 'carousel'` out here put the
          collection back where the component's own docblock says it was rescued from: the hero
          drawn and the products dropped, on a client's report and in the panel an operator opens
          from Analytics. Two callers had the fix and two did not.
        */}
        {preview && <CreativeCarousel preview={preview} locale={locale} />}

        </div>
        <div className="grid min-w-0 gap-2">
        {figures.length > 0 && (
          <dl data-testid="report-ad-detail-figures" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {figures.map((f) => (
              <div key={f.label} className="rounded-lg bg-surface-secondary p-2 text-center">
                <dt className="text-[11px] font-semibold leading-tight text-text-muted">{f.label}</dt>
                <dd className="tnum text-sm font-bold text-text-primary">
                  <Num>{f.value}</Num>
                </dd>
              </div>
            ))}
          </dl>
        )}

        {/* The ranker's own sentence — why this ad is in this list, in the reader's language. */}
        {ad.reason && (
          <p data-testid="report-ad-detail-reason" className="text-xs leading-relaxed text-text-secondary">
            {ad.reason}
          </p>
        )}

        {/* REPORT-CONTENT-DEEP-001 — the content's whole path: extra figures, the viewer journey, the video retention. */}
        <ReportAdDeepFigures ad={ad} currency={currency} ar={ar} />

        {children}
        </div>
      </div>
    </div>
    </BodyPortal>
  )
}
