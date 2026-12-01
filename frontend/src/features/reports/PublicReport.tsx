import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Download, Lock } from 'lucide-react'
import { downloadSharedFile, fetchSharedReport, sharedBranding, sharedDownloadUrl } from './api'
import type { ReportFormat } from './api'
import { BrandMark } from '@/components/brand/BrandMark'
import { coverMeta, headerIdentity, reportPageTitle, type SharedBranding } from './sharedBranding'
import { LiveSharedReport } from './LiveSharedReport'
import { clientBlurb } from './reportProduct'
import { lazyPage } from '@/app/lazyPage'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { useUi } from '@/stores/ui'
import { CampaignsHubBrandFooter } from '@/components/brand/CampaignsHubBrandFooter'
import { ReportWatermark } from './ReportWatermark'
import { setCodeMarks } from '@/lib/money/mark'
import { formatPeriodRange } from '@/lib/period/formatPeriodLabel'

/*
 * PERF-RECOVERY-001 — the live link loads only what the live dashboard draws.
 *
 * `/r/:token` serves two products: a SNAPSHOT (the generated document, `InteractiveReport`, with its
 * creative library and attribution appendix) and a LIVE dashboard (`LiveSharedReport`). Statically,
 * the page imported both, so a client opening a live link downloaded the whole slide renderer and
 * the carousel before a single number. The snapshot halves arrive when `report.mode` says so; the
 * live half stays static because it is what the route is for. `routeBudget` holds the figure.
 */
const InteractiveReport = lazyPage(() => import('./InteractiveReport'), 'InteractiveReport')
const SharedAttributionSection = lazyPage(() => import('./SharedAttributionSection'), 'SharedAttributionSection')
const SharedCreativeSection = lazyPage(() => import('./SharedCreativeSection'), 'SharedCreativeSection')
// Loaded when the report draws it, like the sections above: most links carry no widget, and the route stays inside its budget.
const SharedWidgetsSection = lazyPage(() => import('@/features/widgets/SharedWidgetsSection'), 'SharedWidgetsSection')

interface Shared {
  name: string
  currency: string
  is_demo: boolean
  generated_at: string | null
  /** The report's own language — its title follows it, not the viewer's interface. */
  locale?: 'ar' | 'en'
  /** The period the report's downloads cover — on a live link it can differ from the window on screen. */
  period?: { from: string | null; to: string | null; mode?: 'fixed' | 'rolling'; rolling_from?: string | null }
  /** LIVEREP-001 — `live` renders the filterable dashboard; `snapshot` renders the generated document. */
  mode?: 'live' | 'snapshot'
  /**
   * REPORT-LINKS-13 — what the report IS, independent of where its numbers come from.
   *
   * A reader who opens a five-page summary needs to know it is a summary, or the absence of the
   * per-platform pages reads as data missing rather than as a deliberately shorter document.
   */
  form?: 'executive_summary' | 'detailed'
  branding?: { name: string | null; logo_url: string | null; accent: string | null }
  settings: { allow_download: boolean; watermark: boolean; trace_mark?: string | null }
  /**
   * §15.12 — what this link may show about the content, stated before anything is drawn.
   *
   * Read here rather than discovered by calling the creative endpoint and handling its refusal: a
   * section that appears and then fails is worse than one that never appears, and a client cannot
   * tell the difference between «not shared» and «broken».
   */
  creatives?: { creatives: boolean }
  /**
   * ATTRIB-VIS-001 — which optional sections this link may open.
   *
   * Read for the same reason as `creatives` above: the section is mounted only when the link
   * carries it, so there is no path that renders a control which then answers 404.
   */
  sections?: { attribution: boolean }
  data: Record<string, unknown>
}

/** Client-facing report at /reports/share/:token — no app chrome, token-gated, optional password. */
/**
 * PORTAL-FULL-REPORTS-001 — `token` / `embedded`: the same report, opened inside the client portal. The token is then
 * `portal:{reportId}` (see sharedBase.ts), the portal's own shell carries the identity, and the page drops its full-screen frame.
 */
export function PublicReport({ token: tokenProp, embedded = false }: { token?: string; embedded?: boolean } = {}) {
  const params = useParams()
  const token = tokenProp ?? params.token ?? ''
  const Body = embedded ? 'div' : 'main'
  // REPORT-CURRENCY-CODE-001 — the shared report names its currency by code (USD, SAR), set before any figure renders.
  setCodeMarks(true)
  useEffect(() => () => setCodeMarks(false), [])
  const { locale } = useUi()
  const [state, setState] = useState<'loading' | 'password' | 'ready' | 'error'>('loading')
  const [report, setReport] = useState<Shared | null>(null)
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState('')
  /** SHARED-DOWNLOAD-PASSWORD-001 — a protected file that did not arrive says so beside the buttons. */
  const [downloadFailed, setDownloadFailed] = useState(false)

  /*
   * The password that actually worked, kept so the live endpoint can be called with it.
   *
   * Separate from `password`, which is bound to the input and is whatever the reader has typed at this
   * instant — including a wrong guess, or an empty field after a re-render. Sending that to the live
   * endpoint on every filter change would start 401-ing partway through a session that is working fine.
   */
  const [accepted, setAccepted] = useState<string | undefined>(undefined)

  const load = async (pw?: string) => {
    setState('loading')
    const { status, envelope } = await fetchSharedReport(token, pw)
    if (status === 200) {
      setReport(envelope.data)
      setAccepted(pw)
      setState('ready')
    } else if (status === 401) {
      setState('password')
      setMessage(pw ? 'كلمة المرور غير صحيحة.' : '')
    } else {
      setState('error')
      setMessage(envelope.message ?? 'الرابط غير صالح أو انتهت صلاحيته.')
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token])

  const filesPeriod = report?.period?.from && report.period.to ? formatPeriodRange(report.period.from, report.period.to, 'ar') : null
  const platforms = ((report?.data?.platforms as Array<Record<string, unknown>>) ?? []).map((p) => String(p.provider))

  /*
   * Asked separately from the report, and deliberately not gated on it: the header is the frame
   * around the password prompt too, so a reader who has not yet unlocked the report still has to be
   * shown WHOSE report they are being asked to unlock.
   */
  const [branding, setBranding] = useState<SharedBranding | undefined>(undefined)
  useEffect(() => {
    let alive = true
    if (embedded) return () => { alive = false }
    sharedBranding(token)
      .then((b) => alive && setBranding(b))
      // A failed branding lookup must never take the report down with it: `headerIdentity`
      // already answers «CampaignsHub, no mark» for undefined, which is the honest fallback.
      .catch(() => undefined)

    return () => { alive = false }
  }, [token])

  const identity = headerIdentity(branding, locale)

  /*
   * REPORT-TITLE-METADATA-001 on the CLIENT's page — the one route the title rule had not reached.
   *
   * `index.html` ships the marketing line, the authenticated app replaces it per section, and this
   * page replaced nothing: a client opening their own report got a tab, a bookmark and a history
   * entry reading «كل حملاتك الإعلانية المدفوعة في مكان واحد» — the product's advertising, on a
   * document about their account. Somebody with two clients' links open cannot tell them apart.
   *
   * A shared report keeps the CLIENT's title rather than taking the product's: the report's own name
   * under whoever the header says this document belongs to. `headerIdentity` has already resolved
   * that hierarchy — the client's name, else the agency's, else the product's — so the tab and the
   * masthead cannot disagree.
   */
  useEffect(() => {
    const previous = document.title
    /*
     * «·» and not «—», because both halves already contain one: «التقرير الأسبوعي — الأداء» under
     * «Demo Store — Analytics» produced «… — … — … — …», four names and three identical separators
     * with nothing to say where the report stops and the client starts.
     */
    // REPORT BRANDING (Owner): the report's name ending with the product's, in the REPORT's language.
    if (report) document.title = reportPageTitle(report.name, report.locale)

    // Restored on the way out, so a client link cannot rename the tab the reader goes back to.
    return () => { document.title = previous }
  }, [report])

  return (
    <div dir={locale === 'ar' ? 'rtl' : 'ltr'} className={embedded ? 'text-text-primary' : 'min-h-screen bg-background text-text-primary'} data-embedded={embedded ? 'true' : undefined}>
      <header className={embedded ? 'pb-2' : 'sticky top-0 z-10 border-b border-border bg-surface/85 px-4 py-3 backdrop-blur-md sm:px-8'}>
        <div className="mx-auto flex max-w-[1240px] items-center justify-between gap-3">
          {/*
            BRANDING-HIERARCHY-001 — the client's own identity, or the agency's, or the product's.
          
            This was `report.branding.name ?? 'CampaignsHub'` with no mark at all, so a report whose
            stored config carried no branding put the PRODUCT's name on an agency's client report. The
            chain is resolved by the backend, which alone knows the tenant; `logoUrl` is null rather
            than a URL that 404s, because a broken image here reads as a broken report.
          */}
          <span className={embedded ? 'hidden' : 'flex min-w-0 items-center gap-2'}>
            {/*
              REPORT-IDENTITY-PROPORTION-001 — the subject's mark and the preparer's share one plate
              size, so the header reads as two identities rather than as two unrelated images. They
              were `h-7` and `h-4` with free widths, which drew them at different heights and, for a
              tall crest, six pixels wide.
            */}
            {identity.logoUrl && (
              <BrandMark src={identity.logoUrl} testid="shared-report-logo" size="sm" />
            )}
            <span className="flex min-w-0 flex-col sm:flex-row sm:items-baseline sm:gap-2">
            <span className="truncate font-heading text-base font-extrabold tracking-tight sm:text-lg" data-testid="shared-report-name">{identity.name}</span>
            {identity.by && (
              <span className="flex min-w-0 items-center gap-1.5 text-xs text-text-secondary" data-testid="shared-report-by">
                {/* The words truncate on their own; the mark keeps its size beside them rather than escaping the line. */}
                {/*
                  With its mark, the agency is «by» and the mark — the logo carries the name (and says it
                  to a screen reader), so a phone header is not «by» and a truncated name beside a logo
                  that already says it. Without a mark, the name is the words.
                */}
                <span className="min-w-0 truncate">
                  {/*
                    REPORT-IDENTITY-001 — «من إعداد» rather than «بواسطة».

                    «بواسطة» is a byline; this is a report somebody PREPARED for somebody else, and
                    the two words carry different weight on a document a client receives. The
                    subject's identity leads the header, so the pair reads «العميل … من إعداد
                    الشركة».
                  */}
                  {identity.byLogoUrl ? (locale === 'ar' ? 'من إعداد' : 'Prepared by') : (locale === 'ar' ? `من إعداد ${identity.by}` : `Prepared by ${identity.by}`)}
                </span>
                {identity.byLogoUrl && (
                  <BrandMark src={identity.byLogoUrl} alt={identity.by} testid="shared-report-agency-logo" size="sm" />
                )}
              </span>
            )}
            </span>
          </span>
          {report && (
            <div className="flex shrink-0 items-center gap-2">
              {report.is_demo && <span className="rounded-full bg-[var(--warning-background)] px-2 py-0.5 text-xs font-semibold text-warning">Demo</span>}
              {report.settings.allow_download && state === 'ready' && (
                <div className="flex items-center gap-1">
                  {/*
                    A live link's figures follow the window the client picks; its files are the saved
                    report for the report's own period. Said beside the buttons, so a spend that
                    differs between the page and the file is explained where the file is taken.
                  */}
                  {filesPeriod && report.mode === 'live' && (
                    <span data-testid="shared-report-download-period" className="tnum hidden text-[11px] text-text-muted sm:inline">
                      {locale === 'ar' ? 'الملفات:' : 'Files:'} <bdi dir="ltr">{filesPeriod}</bdi>
                    </span>
                  )}
                  {downloadFailed && (
                    <span role="alert" data-testid="shared-report-download-failed" className="text-[11px] text-danger">
                      {locale === 'ar' ? 'تعذّر تنزيل الملف' : 'The file could not be downloaded'}
                    </span>
                  )}
                  {(['pdf', 'xlsx', 'csv'] as ReportFormat[]).map((f) => (
                    <a key={f} href={sharedDownloadUrl(token, f)} data-testid={`shared-report-download-${f}`} onClick={accepted ? (e) => { e.preventDefault(); void downloadSharedFile(token, f, accepted).catch(() => setDownloadFailed(true)) } : undefined} title={filesPeriod ?? undefined} aria-label={`${locale === 'ar' ? 'تنزيل' : 'Download'} ${f.toUpperCase()}${filesPeriod ? ` — ${filesPeriod}` : ''}`} className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs font-semibold hover:bg-surface-hover">
                      <Download size={12} aria-hidden /> <span className="hidden sm:inline">{f.toUpperCase()}</span>
                    </a>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </header>

      {/* A page has one <main>: embedded in the portal, the portal's own shell owns it. */}
      <Body className={embedded ? '' : 'mx-auto max-w-[1240px] px-4 py-6 sm:px-8 sm:py-8'}>
        {/* A shape rather than a sentence: the page is about to be a dashboard, so it looks like one while it loads. */}
        {state === 'loading' && (
          <div data-testid="shared-report-loading" aria-busy="true" aria-label={locale === 'ar' ? 'جارٍ التحميل' : 'Loading'} className="grid gap-4">
            <div className="h-10 w-2/3 animate-pulse rounded-xl bg-surface-secondary" />
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[0, 1, 2, 3].map((i) => <div key={i} className="h-32 animate-pulse rounded-2xl bg-surface-secondary" />)}
            </div>
            <div className="h-72 animate-pulse rounded-2xl bg-surface-secondary" />
          </div>
        )}

        {state === 'password' && (
          <div className="mx-auto max-w-sm rounded-2xl border border-border bg-surface p-6 shadow-[var(--shadow-small)]">
            <div className="mb-4 flex items-center gap-2">
              <Lock size={18} className="text-brand-600" />
              <h1 className="text-lg font-bold">تقرير محمي بكلمة مرور</h1>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                load(password)
              }}
            >
              <Field label="كلمة المرور" error={message || undefined}>
                <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-xl border border-border bg-surface px-3 py-2.5 text-base outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20" />
              </Field>
              <Button className="mt-3 w-full">عرض التقرير</Button>
            </form>
          </div>
        )}

        {state === 'error' && (
          <div className="mx-auto max-w-md rounded-2xl border border-border bg-surface p-8 text-center shadow-[var(--shadow-small)]">
            <p className="text-lg font-bold">تعذّر فتح التقرير</p>
            <p className="mt-2 text-sm text-text-secondary">{message}</p>
          </div>
        )}

        {state === 'ready' && report && (
          <div className="relative">
            {report.settings.watermark && <ReportWatermark locale={locale} trace={report.settings.trace_mark ?? null} />}
            <div className="relative z-[1]">
              <h1 className="mb-2 font-heading text-xl font-extrabold tracking-tight sm:text-2xl">{report.name}</h1>

              {/*
                Says which document this is, beside its own title. Without it, a client opening the
                summary sees no per-platform section and reasonably concludes the report is
                incomplete — the one reading the trimming was meant to prevent.
              */}
              <p data-testid="report-form-label" className="mb-4 text-xs font-semibold text-text-secondary">
                {clientBlurb(report.mode ?? 'snapshot', locale)}
              </p>

              {/*
                A live link is a dashboard the client filters; a snapshot link is the document that was
                signed off. They get different readers, so they get different components — see the note
                at the top of LiveSharedReport for why folding them together would force the page to
                mislabel one half of itself.
              */}
              {report.mode === 'live' ? (
                <LiveSharedReport token={token} password={accepted} currency={report.currency} form={report.form ?? 'detailed'} periodMode={report.period?.mode} rollingFrom={report.period?.rolling_from ?? null} />
              ) : (
                <>
                  <InteractiveReport
                    data={report.data as never}
                    meta={{ reportName: report.name, platforms, isDemo: report.is_demo, ...coverMeta(identity) }}
                  />
                </>
              )}

              {/*
                The creative library, for a SNAPSHOT link. A live link's content has its own home — the
                Content mode, platform → content → one piece — and stacking this library under every
                live mode (the short summary included) would give each mode a second content surface
                at its foot. What keeps a snapshot honest is its ceiling: the link's window stops where
                the document does, so the section cannot show weeks the rest of the report never covered.
              */}
              {/*
                ATTRIB-VIS-001 — the answer to «why does your report say 1,169 orders when my shop
                recorded 640?», for the links whose operator chose to give it.
              */}
              {report.sections?.attribution && <SharedAttributionSection token={token} password={accepted} />}
              {/* WIDGET-REGISTRY-001 — the widgets this link's owner switched on; renders nothing for a link with none. */}
              <SharedWidgetsSection token={token} password={accepted} />
              {report.mode !== 'live' && report.creatives?.creatives && (
                <SharedCreativeSection
                  token={token}
                  password={accepted}
                  currency={report.currency}
                  form={report.form === 'executive_summary' ? 'executive_summary' : 'detailed'}
                />
              )}
            </div>
          </div>
        )}

        {/*
          BRAND-ATTRIBUTION-001 — the credit, on the one report surface a client actually keeps.
          Secondary by construction: the header above already names whoever the report belongs to,
          per BRANDING-HIERARCHY-001, and this sits under the content as a footer row rather than
          over their brand. The invitation is offered HERE and not in print, because a shared link
          is a live surface somebody can act from and a printed page is not.
          The year comes from the report's own period, so a snapshot opened next year is not
          restamped as current.
        */}
        <div className="mx-auto w-full max-w-6xl px-4 pb-10">
          <CampaignsHubBrandFooter
            locale={locale === 'ar' ? 'ar' : 'en'}
            year={reportYear(report?.generated_at)}
            cta
          />
        </div>
      </Body>
    </div>
  )
}

/**
 * The year this report belongs to. A snapshot is a record of when it was generated, and re-opening
 * it later must not quietly restamp its copyright as today — so the clock is the last resort, used
 * only when the report has no date of its own yet.
 */
function reportYear(generatedAt?: string | null): number {
  const parsed = generatedAt ? Number(String(generatedAt).slice(0, 4)) : Number.NaN

  return Number.isFinite(parsed) && parsed > 2000 ? parsed : new Date().getFullYear()
}

