import { useEffect, useMemo, useState } from 'react'
import { frozenBeforeWebsiteTab, withDailyRecordsSlides, withEvidenceSlides, withAudienceSlides, withFormatComparisonSlides, withGa4Slides, withStreamsSlide } from './reportSections'
import { useParams, useSearchParams } from 'react-router-dom'
import { getData } from '@/lib/api/client'
import { loadWebsiteVisuals } from './Ga4ReportBlocks'
import { loadStoreAnalytics } from './StoreAnalyticsDeferred'
import { ATTENTION_SLIDE, SlideBody, slideShownTo, type Meta, type ReportData, type Slide } from './InteractiveReport'
import { PrintDocument } from './PrintDocument'
import { PrintPlatformDrilldown } from './PrintPlatformDrilldowns'
import { settlePrintFilms } from './printCover'
import { coverMeta, headerIdentity, printTitle, type SharedBranding } from './sharedBranding'
import { ReportWatermark } from './ReportWatermark'
import { REPORT_NOTE, REPORT_NOTE_MORE, reportFooterItems } from './reportFooter'
import { brand } from '@/lib/brand'
import { Num } from '@/components/ui/Num'

const ATTENTION_PER_PAGE = 2

interface PrintPayload {
  report_id: string
  name: string
  type: 'presentation' | 'document'
  theme: 'light' | 'dark'
  /*
   * Asked for by the share, minted by the SERVER into the print token, never read from the URL.
   *
   * `audience` travels the same way and for the same reason: a flag that decides what a document
   * discloses must not be expressible by whoever holds the address. A watermark a caller could drop
   * from a query string is a mark removable by the person it exists to deter.
   */
  watermark?: boolean
  /** IP-TRACE-001 — the link's opaque reference, minted with the token like `watermark`. */
  trace?: string | null
  audience: string
  currency: string
  is_demo: boolean
  checksum: string | null
  data_version: number | null
  data: ReportData
  /**
   * BRANDING-HIERARCHY-001 — whose document this is, resolved server-side.
   *
   * Resolved there and not here because this route is sessionless by design: headless Chromium
   * fetches it with a short-lived token and no cookie, so it has no tenant to resolve anything with.
   */
  branding?: SharedBranding
  /** The report's own language — the file is titled in it. */
  locale?: 'ar' | 'en'
}

/**
 * Headless-print route (/reports/print/:token). Renders the SAME slide components as the interactive
 * deck — one visible slide per printed page — then signals readiness so Chromium prints only after the
 * data, fonts, charts and images are all settled. Never shown in the app shell.
 */
export function PrintReport() {
  const { token = '' } = useParams()
  const [sp] = useSearchParams()
  const [payload, setPayload] = useState<PrintPayload | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    getData<PrintPayload>(`/reports/print/${token}`).then(setPayload).catch(() => {
      setFailed(true)
      ;(window as Window & { __REPORT_ERROR__?: boolean }).__REPORT_ERROR__ = true
    })
  }, [token])

  const type = (sp.get('type') as 'presentation' | 'document') || payload?.type || 'presentation'
  const theme = (sp.get('theme') as 'light' | 'dark') || payload?.theme || 'light'

  const slides = useMemo<Slide[]>(() => {
    const d = payload?.data
    if (!d) return []
    const visible = (d.slides ?? [])
      .filter((s) => s.visible)
      .filter((s) => slideShownTo(s, d))
      .filter((s) => s.type !== 'next_steps' || (d.next_steps?.length ?? 0) > 0)
      .sort((a, b) => a.order - b.order)
    /*
     * REPORT-DRILLDOWN-001 — one page per platform, straight after the platform comparison, only when
     * the operator enabled the section (the server sends nothing otherwise).
     */
    const drill = (d.platform_drilldowns ?? []).map((b, i) => ({ id: `__drilldown_${b.provider}`, type: '__platform_drilldown', order: 0, visible: true, provider: b.provider, index: i }))
    if (drill.length > 0) {
      const at = visible.findIndex((s) => s.type === 'platform_comparison')
      visible.splice(at === -1 ? Math.max(0, visible.length) : at + 1, 0, ...(drill as unknown as Slide[]))
    }
    /*
     * REPORT-RECOMMENDATION-BLOCKS-001 — the same attention blocks the deck and the shared link draw,
     * two to a fixed page so no block is cut by the page edge the layout gate measures.
     */
    for (let i = 0; i < (d.attention?.length ?? 0); i += ATTENTION_PER_PAGE) {
      visible.push({ ...ATTENTION_SLIDE, id: `${ATTENTION_SLIDE.id}-${i}`, range: [i, i + ATTENTION_PER_PAGE] })
    }
    if (frozenBeforeWebsiteTab(d)) {
      // A snapshot frozen before the website tab prints in its frozen order: daily records, streams, then the store pages.
      withDailyRecordsSlides(visible, d)
      withStreamsSlide(visible, d)
      withGa4Slides(visible, d, true)
      withFormatComparisonSlides(visible, d, true)
    } else {
      withStreamsSlide(visible, d)
      // REPORT-WEBSITE-TAB-001 — the website pages in the live tab's order, each table split into fixed pages of eight rows; then the tables view (daily records).
      withGa4Slides(visible, d, true)
      withFormatComparisonSlides(visible, d, true)
      withDailyRecordsSlides(visible, d)
    }
    // AUDIENCE-001 — the audience pages the server left in, after the report proper.
    withAudienceSlides(visible, d as never)
    // WD-EVIDENCE-001 — the platform screenshots close the deck, as its appendix.
    withEvidenceSlides(visible, d)
    // REPORT-FOOTER-001 — no methodology page: the footer of every page carries the one note.
    return visible
  }, [payload])

  // Apply the report theme + Arabic direction to the document root for the whole print.
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    document.documentElement.setAttribute('dir', 'rtl')
    document.documentElement.setAttribute('lang', 'ar')
  }, [theme])

  // Document title → PDF /Title metadata. INTERNAL audience carries verifiable provenance (report id
  // + checksum + data version) so an audit tool can confirm the snapshot. CLIENT/EXECUTIVE files must
  // NOT leak those internal identifiers into metadata — they get a clean, client-safe title.
  useEffect(() => {
    if (!payload) return
    /*
     * The identity in the PDF's own metadata — BRANDING-HIERARCHY-001.
     *
     * This was «CampaignsHub» for every report, so an agency's client PDF announced the product in
     * the file's title bar and beside the attachment in a mail client. The internal arm keeps its
     * provenance exactly as before: rid/checksum/data-version are what make an internal snapshot
     * auditable, and they are still withheld from client and executive files.
     */
    /*
      This document is `lang="ar" dir="rtl"` — it is printed in Arabic, always.
      
      The identity's fallback is the PRODUCT's name, and with no locale it answered «CampaignsHub»,
      so an Arabic PDF a client keeps credited the platform in Latin. The client's or agency's own
      name still leads where they have one; this is only what stands in when they do not.
    */
    const who = headerIdentity(payload.branding, 'ar').name

    // REPORT BRANDING: a client file is titled like its link; an internal file keeps its provenance.
    document.title = printTitle(payload, who)
  }, [payload])

  // Readiness protocol — Chromium waits on these before printing. Also publishes a per-page layout
  // audit (utilization / overflow / empty / footer) that the print script uses as a hard gate.
  useEffect(() => {
    // The document layout publishes its own readiness/layout signals (see PrintDocument).
    if (!payload || type === 'document') return
    let cancelled = false
    const w = window as Window & {
      __REPORT_DATA_READY__?: boolean; __REPORT_CHARTS_READY__?: boolean; __REPORT_IMAGES_READY__?: boolean; __REPORT_LAYOUT__?: unknown
    }
    ;(async () => {
      w.__REPORT_DATA_READY__ = true
      // The website slides draw from a chunk of their own; it is settled before anything is measured.
      await loadWebsiteVisuals().catch(() => {})
      await loadStoreAnalytics().catch(() => {})
      const fonts = (document as Document & { fonts?: FontFaceSet }).fonts
      if (fonts?.ready) await fonts.ready.catch(() => {})
      await new Promise((r) => setTimeout(r, 500))
      const imgs = Array.from(document.images)
      await Promise.all(imgs.map((img) => (img.complete ? Promise.resolve() : new Promise((res) => {
        img.onload = img.onerror = () => res(null)
        setTimeout(() => res(null), 4000)
      }))))
      /*
        CREATIVE-VIEWER-FORMATS-001 — a film's first frame is a cover in the deck too: the slide's
        content tiles (`AdPoster`) and the drilldowns draw one for every film with no still. Each is
        given a bounded chance to paint; one that does not is replaced by its sentence, never printed
        as a black box.
      */
      await settleSlideFilms()
      await settlePrintFilms()
      if (cancelled) return
      w.__REPORT_CHARTS_READY__ = true
      fitSlides() // scale any slightly-too-tall slide to fit exactly one page (readable floor 0.82)
      await new Promise((r) => setTimeout(r, 120))
      w.__REPORT_LAYOUT__ = measureLayout()
      w.__REPORT_IMAGES_READY__ = true
    })()
    return () => { cancelled = true }
  }, [payload, slides.length])

  if (failed) return <div className="p-10 text-center text-danger">تعذّر تحميل بيانات الطباعة (رمز غير صالح أو منتهٍ).</div>
  if (!payload) return <div className="p-10 text-center text-text-muted">جارٍ التحضير…</div>

  // English, LTR, A4-portrait document flow (distinct from the RTL slide deck).
  if (type === 'document') {
    return (
      <PrintDocument
        data={payload.data}
        reportName={payload.name}
        reportLocale={payload.locale}
        currency={payload.currency}
        // The same resolved identity this file already uses for the PDF's metadata and for the
        // slide deck. The document layout was the one surface never given it.
        identity={headerIdentity(payload.branding, 'ar')}
        watermark={payload.watermark ?? false}
        trace={payload.trace ?? null}
      />
    )
  }

  const d = payload.data
  const meta: Meta = { reportName: payload.name, platforms: (d.platforms ?? []).map((p) => String(p.provider)), isDemo: payload.is_demo, ...coverMeta(headerIdentity(payload.branding, 'ar')) }
  const landscape = type === 'presentation'
  /*
   * The year this report belongs to, read from its own dates before the clock — the period it
   * covers first, then when it was generated. A deck is a record, and a record does not restamp
   * itself every time somebody opens it.
   */
  const coverYear = (() => {
    for (const candidate of [d.period?.to, d.period?.from, d.generated_at]) {
      const year = Number(String(candidate ?? '').slice(0, 4))
      if (Number.isFinite(year) && year > 2000) return year
    }

    return new Date().getFullYear()
  })()
  const total = slides.length + 1 // + the closing notes page
  const footerFacts = { updatedAt: d.generated_at ?? null, period: d.period ?? null, currency: payload.currency, timezone: d.timezone ?? 'Asia/Riyadh', objective: typeof d.objective === 'string' ? d.objective : null }

  return (
    <div className={`report-print ${type}`} data-theme={theme} dir="rtl" lang="ar">
      <style>{printCss(landscape)}</style>
      {slides.map((s, i) => (
        <section key={s.id} className="report-slide" data-print-page={i + 1} data-slide-type={s.type}>
          {/*
            On EVERY page, not only the cover.

            A watermark that marks the first sheet marks the sheet nobody forwards on its own. The
            deck is printed one section per page, so the mark belongs per section — and `.report-slide`
            is already `position: relative`, which is what the overlay positions against.
          */}
          {payload.watermark && <ReportWatermark locale="ar" trace={payload.trace ?? null} />}
          <div className="report-slide-inner">
            {/*
              `paged` — this is a fixed A4 slide, not a scrolling page.

              The deck shares `SlideBody` with the on-screen report, so a section that is merely
              long there becomes one that cannot fit here. See the prop's note in InteractiveReport.
            */}
            {s.type === '__platform_drilldown'
              ? <PrintPlatformDrilldown block={d.platform_drilldowns![(s as unknown as { index: number }).index]} locale="ar" currency={payload.currency} />
              : <SlideBody slide={s} data={d} meta={meta} paged />}
            {/*
              Verifiable provenance on the methodology page — INTERNAL only.

              It read `audience !== 'client'`, which put `checksum`, `data_version`, `daily_metrics`
              and `attribution_window` on the page of the EXECUTIVE file — the one a client's own
              management reads. Twenty lines above, the same file already treats executive as
              client-facing and withholds exactly these fields from the PDF's title, so one document
              was making both statements at once: the metadata said «a client file», the methodology
              page printed the checksum.

              CLIENT-DIAGNOSTIC-SEPARATION-001 settles it, and both places now ask the SAME question:
              an audience that is client-facing gets provenance in the PDF's metadata, where an
              auditor can still find it, and never as visible engineering text.
            */}
          </div>
          {/*
            BRAND-ATTRIBUTION-001 — the credit, ONCE, on the cover.

            The per-page footer below already names whoever the report belongs to, and repeating
            «Powered by CampaignsHub» under every page of a client's deck would be the thing the
            owner ruled out: «لا تحوّل تقارير العميل إلى إعلانات». The cover carries no footer at
            all, so the credit goes there — a real hyperlink, because a PDF's link has to be a link
            and not printed text somebody retypes.

            The year is the report's OWN: a snapshot reopened next year is a record of its period,
            not a document that quietly restamps itself as current.
          */}
          {s.type === 'cover' && (
            <footer className="report-cover-credit" data-testid="print-cover-credit">
              <a href={`https://${brand.domain}`} target="_blank" rel="noopener noreferrer">
                {/* The document is Arabic; so is the attribution on its cover. */}
                © {coverYear} {brand.lockup.nameAr} — جميع الحقوق محفوظة · {brand.domain}
              </a>
            </footer>
          )}

          {/* Professional per-page footer — never on the cover; one per page, inside the safe area. */}
          {s.type !== 'cover' && (
            <footer className="report-slide-footer">
              {/* REPORT-FOOTER-001 — the one note, small and muted; its facts share ONE row with the page number so the
                  band is no taller than the single note it replaced (the layout gate measures the safe area above it). */}
              <div className="report-footer-note" data-testid="print-footer-note">
                <p>{REPORT_NOTE.ar}</p>
              </div>
              <div className="report-footer-meta">
                <span className="report-footer-brand" data-testid="print-footer-meta">
                  {reportFooterItems({ updatedAt: d.generated_at ?? null, period: d.period ?? null, currency: payload.currency, timezone: d.timezone ?? 'Asia/Riyadh', objective: typeof d.objective === 'string' ? d.objective : null }, 'ar').map(([k, v]) => `${k}: ${v}`).join(' | ')}
                </span>
                <span className="report-footer-page"><Num>{i + 1} / {total}</Num></span>
              </div>
            </footer>
          )}
        </section>
      ))}
      {/*
        DISCLAIMER-COPY-001 (Owner, 2026-11-08) — the full approved note, on the report's LAST page. Pages carry
        the short note in their footer; the long explanation is printed once here, where it can be read in full
        without shrinking any page of data. Same text as «معرفة المزيد» on the live link.
      */}
      <section className="report-slide" data-print-page={total} data-slide-type="notes">
        <div className="report-slide-inner">
          <div data-testid="print-notes-full" style={{ paddingTop: '6mm' }}>
            <p style={{ fontSize: '0.8rem', fontWeight: 700, margin: '0 0 3mm' }}>{REPORT_NOTE.ar}</p>
            <p style={{ fontSize: '0.8rem', lineHeight: 1.9, margin: 0 }}>{REPORT_NOTE_MORE.ar}</p>
          </div>
        </div>
        <footer className="report-slide-footer">
          <div className="report-footer-meta">
            <span className="report-footer-brand">
              {reportFooterItems(footerFacts, 'ar').map(([k, v]) => `${k}: ${v}`).join(' | ')}
            </span>
            <span className="report-footer-page"><Num>{total} / {total}</Num></span>
          </div>
        </footer>
      </section>
    </div>
  )
}

/**
 * SlideContentFitter: scales a slide's content to fit exactly one page when it is slightly too tall,
 * so nothing bleeds onto a near-empty extra page. Has a readable floor (0.82) — a slide needing more
 * shrink than that is left alone so the layout gate flags it for a real content fix.
 */
function fitSlides() {
  document.querySelectorAll<HTMLElement>('.report-slide').forEach((el) => {
    const inner = el.querySelector<HTMLElement>('.report-slide-inner')
    if (!inner) return
    const cs = getComputedStyle(el)
    const footer = el.querySelector<HTMLElement>('.report-slide-footer')
    const avail = el.clientHeight - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0) - (footer ? footer.offsetHeight + 8 : 0)
    inner.style.transform = ''
    delete inner.dataset.fitScale
    const needed = inner.scrollHeight
    if (needed > avail + 2) {
      const ideal = avail / needed
      // Readable floor: never shrink below 0.85. If the content would need more than that, it is NOT
      // silently crammed — we cap the scale and the layout gate flags "scaledBelowReadableLimit" so the
      // content gets split / trimmed to an Appendix instead.
      const scale = Math.max(0.85, ideal)
      inner.style.transformOrigin = 'top center'
      inner.style.transform = `scale(${scale})`
      inner.dataset.fitScale = String(Math.round((ideal < 0.85 ? ideal : scale) * 1000) / 1000)
    }
  })
}

/**
 * Per-page layout audit read by the print script as a hard gate. Utilization is measured over ACTUAL
 * visible content (text + charts + images) via grid sampling of the safe content area — NOT the page
 * background or a container that stretches to fill. Decorative/absolute/hidden elements and the footer
 * are excluded, so a full-bleed cover gradient does not inflate the ratio.
 */
function measureLayout() {
  const COLS = 48
  const ROWS = 32
  const pages: Array<Record<string, unknown>> = []

  document.querySelectorAll<HTMLElement>('.report-slide').forEach((el, i) => {
    const isCover = !!el.querySelector('.report-cover')
    // Methodology is a legitimate text page; like the cover it is exempt from the "sparse" heuristic.
    // So is an attention page holding a single block: its content is complete, not missing.
    const isTextPage = ['__attention', 'notes'].includes(el.getAttribute('data-slide-type') ?? '')
    const pr = el.getBoundingClientRect()
    const cs = getComputedStyle(el)
    const padT = parseFloat(cs.paddingTop) || 0
    const padB = parseFloat(cs.paddingBottom) || 0
    const padL = parseFloat(cs.paddingLeft) || 0
    const padR = parseFloat(cs.paddingRight) || 0
    const footer = el.querySelector<HTMLElement>('.report-slide-footer')
    const fr = footer?.getBoundingClientRect()
    // Safe content area: page minus padding, minus the footer band.
    const top = pr.top + padT
    const bottom = (fr ? fr.top - 6 : pr.bottom - padB)
    const left = pr.left + padL
    const right = pr.right - padR
    const areaW = Math.max(1, right - left)
    const areaH = Math.max(1, bottom - top)

    // Collect real content rects (leaf text / charts / images), excluding decoration + footer.
    const scope = el.querySelector<HTMLElement>('.report-slide-inner') ?? el
    const rects: Array<[number, number, number, number, boolean]> = [] // x0,y0,x1,y1,isChart
    scope.querySelectorAll<HTMLElement>('*').forEach((n) => {
      const s = getComputedStyle(n)
      if (s.visibility === 'hidden' || s.display === 'none' || parseFloat(s.opacity) === 0) return
      if (s.position === 'absolute' || s.position === 'fixed') return
      const tag = n.tagName.toLowerCase()
      // A chart drawn in HTML (the funnel's bars) says so with `data-print-chart`: it is ink, not an empty box (PDF-WEBSITE-FUNNEL-PAGE-001).
      const isChart = n.classList.contains('recharts-surface') || tag === 'svg' || tag === 'canvas' || tag === 'img' || n.dataset.printChart !== undefined
      const hasText = Array.from(n.childNodes).some((c) => c.nodeType === 3 && (c.textContent ?? '').trim().length > 0)
      if (!isChart && !hasText) return
      const r = n.getBoundingClientRect()
      const x0 = Math.max(r.left, left), y0 = Math.max(r.top, top), x1 = Math.min(r.right, right), y1 = Math.min(r.bottom, bottom)
      if (x1 - x0 > 3 && y1 - y0 > 3) rects.push([x0, y0, x1, y1, isChart])
    })

    // Rasterise onto a grid: 0 empty, 1 text, 2 chart.
    const grid = new Uint8Array(COLS * ROWS)
    const mark = (rc: [number, number, number, number, boolean]) => {
      const c0 = Math.floor(((rc[0] - left) / areaW) * COLS), c1 = Math.ceil(((rc[2] - left) / areaW) * COLS)
      const r0 = Math.floor(((rc[1] - top) / areaH) * ROWS), r1 = Math.ceil(((rc[3] - top) / areaH) * ROWS)
      for (let r = Math.max(0, r0); r < Math.min(ROWS, r1); r++) for (let c = Math.max(0, c0); c < Math.min(COLS, c1); c++) {
        grid[r * COLS + c] = rc[4] ? 2 : Math.max(grid[r * COLS + c], 1)
      }
    }
    rects.forEach(mark)
    let covered = 0, chart = 0, text = 0
    for (let k = 0; k < grid.length; k++) { if (grid[k]) covered++; if (grid[k] === 2) chart++; if (grid[k] === 1) text++ }
    const total = COLS * ROWS
    const contentUtilization = Math.round((covered / total) * 100) / 100
    const chartCoverage = Math.round((chart / total) * 100) / 100
    const textDensity = Math.round((text / total) * 100) / 100
    const largestEmptyRegion = Math.round(largestEmptyRect(grid, COLS, ROWS) * 100) / 100

    // Overflow measured from the POST-fit rendered box (getBoundingClientRect reflects the scale
    // transform), so a fitted slide that now fits is not falsely flagged, but one that hit the
    // readable floor and still spills is.
    const innerRect = scope.getBoundingClientRect()
    const overflow = innerRect.bottom > bottom + 4
    const overflowX = el.scrollWidth > el.clientWidth + 2
    const footerCoverage = fr ? Math.round(((fr.height) / pr.height) * 100) / 100 : 0
    /*
     * REPORT-PDF-EMPTY-001 — «empty» means BLANK, not «short».
     *
     * A recommendations page carrying one real recommendation covers well under a tenth of the sheet and
     * is still a correct page; the gate called it empty whenever the day's data produced few of them, which
     * failed the PDF export of a healthy report on CI while it passed an hour earlier on the same code. A
     * page is blank when it covers almost nothing AND says almost nothing.
     */
    const spokenChars = (scope.innerText ?? '').replace(/\s+/g, ' ').trim().length
    const empty = !isCover && !isTextPage && contentUtilization < 0.1 && spokenChars < 80
    const sparse = !isCover && !isTextPage && largestEmptyRegion > 0.42

    // Fit / clipping integrity — overflow:hidden must never HIDE important content.
    const fitScale = scope.dataset.fitScale ? parseFloat(scope.dataset.fitScale) : 1
    const scaledBelowReadableLimit = fitScale < 0.85
    // Count real content elements whose painted box escapes the page content box (would be clipped).
    let clipped = 0
    scope.querySelectorAll<HTMLElement>('*').forEach((n) => {
      const s2 = getComputedStyle(n)
      if (s2.position === 'absolute' || s2.position === 'fixed' || s2.visibility === 'hidden' || s2.display === 'none') return
      const tag = n.tagName.toLowerCase()
      const isChart = n.classList.contains('recharts-surface') || tag === 'svg' || tag === 'canvas' || tag === 'img' || n.dataset.printChart !== undefined
      const hasText = Array.from(n.childNodes).some((c) => c.nodeType === 3 && (c.textContent ?? '').trim().length > 0)
      if (!isChart && !hasText) return
      const r = n.getBoundingClientRect()
      if (r.width < 3 || r.height < 3) return
      if (r.bottom > bottom + 6 || r.top < top - 6 || r.right > right + 6 || r.left < left - 6) clipped++
    })

    pages.push({
      page: i + 1, slideType: el.getAttribute('data-slide-type') ?? '', areaH: Math.round(areaH), footerH: Math.round(fr?.height ?? 0), isCover, contentUtilization, chartCoverage, textDensity, largestEmptyRegion,
      footerCoverage, overflow, overflowX, empty, sparse, footerDetected: !!footer || isCover,
      fitScale, scaledBelowReadableLimit, clippedElements: clipped,
    })
  })
  return pages
}

/** Largest all-empty axis-aligned rectangle area as a fraction of the grid (maximal-rectangle histogram). */
function largestEmptyRect(grid: Uint8Array, cols: number, rows: number): number {
  const heights = new Array(cols).fill(0)
  let best = 0
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) heights[c] = grid[r * cols + c] ? 0 : heights[c] + 1
    // largest rectangle in histogram
    const stack: number[] = []
    for (let c = 0; c <= cols; c++) {
      const h = c === cols ? 0 : heights[c]
      while (stack.length && heights[stack[stack.length - 1]] >= h) {
        const height = heights[stack.pop()!]
        const width = stack.length ? c - stack[stack.length - 1] - 1 : c
        best = Math.max(best, height * width)
      }
      stack.push(c)
    }
  }
  return best / (cols * rows)
}

/**
 * REPORT-PDF-16-9-001 (master task 10) — a presentation page is a 16:9 slide, exactly the size of what is on it.
 *
 * It printed on A4 landscape (1.414) while `report-print.mjs` measures and fits every slide in Chromium's default 1280×720 viewport
 * (16:9): the layout the gate approved was not the page that was printed, and the difference was blank space under every slide.
 * 338.67mm × 190.5mm IS 1280×720 CSS px, so the printed page is the measured one, margin 0.
 */
export const SLIDE_PAGE = '338.67mm 190.5mm'

function printCss(landscape: boolean): string {
  return `
  @page { size: ${landscape ? SLIDE_PAGE : 'A4 portrait'}; margin: 0; }
  html, body { background: var(--surface); }
  .report-print { background: var(--surface); color: var(--text-primary); }
  .report-slide {
    position: relative;
    box-sizing: border-box;
    width: 100%;
    /* Exactly one printable page each — height (not min-height) + hidden overflow prevents a slide
       from bleeding a sliver onto a second (near-empty) page. The layout gate guarantees content fits
       before printing, so nothing is clipped in a passing report. */
    height: 100vh;
    padding: ${landscape ? '26px 34px 46px' : '30px 30px 50px'};
    break-after: page; page-break-after: always;
    break-inside: avoid; page-break-inside: avoid;
    overflow: hidden;
    display: flex; flex-direction: column;
  }
  .report-slide:last-child { break-after: auto; page-break-after: auto; }
  .report-slide-inner { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
  .report-slide-inner > * { flex: 1 1 auto; }
  /* Cover fills its page (no large empty band under it). */
  .report-cover { height: 100%; }
  .report-slide-footer {
    position: absolute; left: 34px; right: 34px; bottom: 12px;
    display: flex; flex-direction: column; gap: 3px;
    border: 1px solid var(--border); border-radius: 8px; padding: 4px 10px; text-align: center;
  }
  .report-footer-note { font-size: 8.5px; line-height: 1.3; color: var(--text-muted); }
  .report-footer-note p { margin: 0; }
  .report-footer-meta { display: flex; align-items: center; justify-content: space-between; gap: 12px; border-top: 1px solid var(--border); padding-top: 3px; }
  .report-footer-brand { flex: 1 1 auto; text-align: center; font-size: 8.5px; color: var(--text-muted); white-space: normal; line-height: 1.3; }
  .report-footer-page { font-size: 8.5px; color: var(--text-muted); white-space: nowrap; }
  /*
    The cover's one line of attribution. Small, at the foot of the page, and a real anchor so the
    PDF carries a clickable link rather than a URL somebody has to retype.
  */
  .report-cover-credit { position: absolute; inset-inline: 0; bottom: 10mm; text-align: center; }
  .report-cover-credit a { font-size: 9px; color: var(--text-muted); text-decoration: none; }
  .report-provenance { margin-top: 14px; padding-top: 8px; border-top: 1px dashed var(--border);
    font-size: 9px; color: var(--text-muted); word-break: break-all; line-height: 1.6; }
  /* Never split a chart, card, or table row across pages. */
  .recharts-wrapper, table, .rounded-2xl, .rounded-xl { break-inside: avoid; page-break-inside: avoid; }
  `
}

/**
 * The deck's tile films (`AdPoster` → `VideoPoster`, `data-cover="video-first-frame"`), waited for with
 * a budget just past `VideoPoster`'s own eight-second give-up, which swaps in the typed cover — so a
 * tile is printed as a frame or as its cover, never cut mid-decode.
 */
async function settleSlideFilms(budgetMs = 8500): Promise<void> {
  const films = Array.from(document.querySelectorAll<HTMLVideoElement>('video[data-cover="video-first-frame"]:not([data-print-film])'))
  await Promise.all(films.map((video) => new Promise<void>((resolve) => {
    if (video.error || video.readyState >= 2) { resolve(); return }
    const timer = setTimeout(resolve, budgetMs)
    const settle = () => { clearTimeout(timer); resolve() }
    video.addEventListener('loadeddata', settle, { once: true })
    video.addEventListener('error', settle, { once: true })
  })))
  // VideoPoster gives up at 8s and swaps in the typed cover; let that render land before the cut.
  await new Promise((r) => setTimeout(r, 150))
}
