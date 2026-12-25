import { Fragment, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown, BarChart3, CalendarPlus, Check, ChevronDown, Copy, CopyPlus, Download, ExternalLink, Eye, Layers, Link2, Loader2, MoreHorizontal, Pause, Pencil, Play, Plus, RefreshCw, Search, Send, Settings2, Trash2, X } from 'lucide-react'
import { FitMenu } from './FitMenu'
import { PeriodText } from '@/components/ui/PeriodText'
import { Num } from '@/components/ui/Num'
import { fmtDate } from '@/lib/datetime'
import { days as countedDays } from '@/lib/counted'
import { formatPeriodDay, formatPeriodRange } from '@/lib/period/formatPeriodLabel'
import type { ReportLinkSummary, ReportRow } from './api'
import { ReportVersionHistory } from './ReportVersionHistory'
import { exportFailureCopy } from './exportFailureCopy'

/**
 * REPORTS-BY-CLIENT-001 (Owner 2026-12-24 20:32) — the reports page as the team actually uses it.
 *
 * «الفكرة احتاج الفريق ادارة المشاريع يدخل يحصل رابط تقرير او الالية واضحة وسهلة لتصدير التقارير … حافظ على الاعدادات الحالية لكن
 * بسط تجربة المستخدم وحسن التصنيف … وساعات اضيف اي تقرير فعليا رابطه تم مشاركته مع العميل».
 *
 * The page was a table of twenty reports with eleven controls a row, and a report's links lived one dialog away. Now a row says
 * what the report covers, whether it has a link and whether the client holds it, and how often it was opened (a bar against the
 * busiest), and its links open under it one per line. The actions come in the order they are done; the rarely used sit under «…».
 * Owner 21:36–21:37: a table rather than cards, a creative side, the opens made clear, and the unused links picked for removal.
 */

export type LibraryFilter = 'all' | 'shared' | 'linked' | 'busy' | 'idle' | 'nolink' | 'draft' | 'attention'

const hasActive = (links: ReportLinkSummary[]) => links.some((l) => l.state === 'active')
const sentLink = (links: ReportLinkSummary[]) => links.find((l) => l.shared_with_client_at !== null && l.state === 'active') ?? links.find((l) => l.shared_with_client_at !== null) ?? null

/** Which group a report belongs to. A report can be in more than one («عند العميل» is also «له رابط»), as a filter, not a drawer. */
/**
 * REPORT-LINK-ACTIVITY-001 (Owner 2026-12-24 23:09) — a link's pulse: «نشط» when people viewed it in the last five days, «خامل» when
 * it was viewed before and not since, nothing when it was never viewed.
 */
export type LinkPulse = 'busy' | 'idle' | 'none'
export const linkPulse = (l: ReportLinkSummary): LinkPulse => {
  if ((l.recent_views ?? 0) > 0) return 'busy'
  // Idle needs a view, and the last one older than the window (a link previewed today by a chat app is not idle, nor busy).
  const last = l.last_viewed_at ? Date.parse(l.last_viewed_at) : Number.NaN
  return l.view_count > 0 && Number.isFinite(last) && Date.now() - last > RECENT_DAYS * 86_400_000 ? 'idle' : 'none'
}
/** The window «نشط» is read over, the server's `ReportLinksController::RECENT_DAYS`. */
export const RECENT_DAYS = 5

/**
 * «كيف احدد انه عند العميل؟» — a link is LIKELY with the client when it is open, not yet marked, was viewed in the last five days and
 * on more than one device. It is offered as a suggestion to confirm with one press, never marked by itself: the mark is a statement
 * the team makes.
 */
export const likelyWithClient = (l: ReportLinkSummary): boolean =>
  l.shared_with_client_at === null && l.state === 'active' && (l.recent_views ?? 0) > 0 && (l.visitors ?? 0) >= 2

export function inFilter(r: ReportRow, links: ReportLinkSummary[], f: LibraryFilter): boolean {
  switch (f) {
    case 'busy': return links.some((l) => linkPulse(l) === 'busy')
    case 'idle': return links.length > 0 && links.some((l) => linkPulse(l) === 'idle') && !links.some((l) => linkPulse(l) === 'busy')
    case 'shared': return links.some((l) => l.shared_with_client_at !== null)
    case 'linked': return hasActive(links)
    case 'nolink': return !r.is_draft && r.status !== 'failed' && !hasActive(links)
    case 'draft': return r.is_draft === true
    case 'attention': return r.status === 'failed' || r.status === 'processing'
    default: return true
  }
}

/** The order a person looks for a report in: the one with the client first, then any with a link, then the newest. */
export function libraryOrder(rows: ReportRow[], linksOf: (id: string) => ReportLinkSummary[]): ReportRow[] {
  const rank = (r: ReportRow) => (sentLink(linksOf(r.id)) ? 0 : hasActive(linksOf(r.id)) ? 1 : r.is_draft ? 3 : 2)
  return [...rows].sort((a, b) => rank(a) - rank(b) || String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')))
}

export interface LibraryActions {
  open: (r: ReportRow) => void
  editOriginal: (r: ReportRow) => void
  /** «تكرار لفترة جديدة»: the editor on an independent copy; its link is offered as soon as it is ready. */
  duplicate: (r: ReportRow) => void
  /** The report's links dialog: every link's settings, and a new one. */
  manageLinks: (r: ReportRow) => void
  /** Copy one link's address; without a link id the report's own rule chooses (the one sent, else the only one). */
  copyLink: (r: ReportRow, shareId?: string) => void
  openLink: (r: ReportRow, shareId: string) => void
  markShared: (r: ReportRow, shareId: string, on: boolean) => void
  regenerate: (r: ReportRow) => void
  toggleDrilldown: (r: ReportRow, on: boolean) => void
  /** REPORT-MAIL-NOW-001 — send the report by email now (or say plainly why it cannot be). */
  send: (r: ReportRow) => void
  remove: (r: ReportRow) => void
  /** The link's open statistics (anonymous, aggregated). */
  insights: (r: ReportRow, shareId: string) => void
  /** Pause a link (on) or activate it again: reversible, the address and settings stay. */
  pause: (r: ReportRow, shareId: string, on: boolean) => void
  /** Push the link's expiry a month from today. */
  extend: (r: ReportRow, shareId: string) => void
  /** Remove one link for good — behind the page's confirmation. */
  revoke: (r: ReportRow, shareId: string) => void
}

/**
 * REPORTS-TABLE-SORT-001 (Owner 2026-12-24 22:49 «رآس الجدول فيه تصاعدي وتنازلي … تنازلي لروابط الاكثر فتح واخر فتح»): a column
 * header orders the reports by what it shows; pressed again it turns. `default` is the library's own order (sent first).
 */
export type LibrarySortKey = 'default' | 'name' | 'links' | 'views' | 'last'
export type LibrarySort = { key: LibrarySortKey; dir: 'asc' | 'desc' }

const viewsOf = (links: ReportLinkSummary[]) => links.reduce((n, l) => n + l.view_count, 0)
const lastOf = (links: ReportLinkSummary[]) => links.map((l) => l.last_viewed_at).filter((x): x is string => x !== null).sort().pop() ?? null

/** The rows in the chosen order; a report with nothing to compare (never opened) sorts after the ones that have it, either way. */
export function sortLibrary(rows: ReportRow[], linksOf: (id: string) => ReportLinkSummary[], sort: LibrarySort): ReportRow[] {
  if (sort.key === 'default') return rows
  const sign = sort.dir === 'asc' ? 1 : -1
  const val = (r: ReportRow): string | number | null => {
    const links = linksOf(r.id)
    switch (sort.key) {
      case 'name': return r.name.toLocaleLowerCase()
      case 'links': return links.filter((l) => l.state === 'active').length
      case 'views': return viewsOf(links)
      case 'last': return lastOf(links)
      default: return null
    }
  }

  return [...rows].sort((a, b) => {
    const x = val(a)
    const y = val(b)
    if (x === y) return 0
    if (x === null) return 1
    if (y === null) return -1
    return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'ar')) * sign
  })
}

const CHIP = 'inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-surface-secondary px-2 py-0.5 text-2xs font-semibold md:text-xs text-text-secondary'
const PRIMARY_SM = 'inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-lg bg-brand-600 px-2.5 text-xs font-bold md:h-8 md:px-3 text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50'

const STATE: Record<ReportLinkSummary['state'], { ar: string; en: string; dot: string }> = {
  active: { ar: 'فعّال', en: 'Active', dot: 'bg-success' },
  paused: { ar: 'موقوف', en: 'Paused', dot: 'bg-warning' },
  expired: { ar: 'منتهي', en: 'Expired', dot: 'bg-text-muted' },
}

/** One link, named across the table: a link is picked for removal by this key. */
export const linkKey = (reportId: string, shareId: string) => `${reportId}:${shareId}`

/**
 * A link that serves no one: not the one marked as with the client, and either never opened or no longer open (paused, expired).
 * Owner 2026-12-24 21:37: «احتاج تحديد الروابط الهامش للحذف» — these are what «حدّد الروابط غير المستخدمة» picks; a person still confirms.
 */
export const isUnusedLink = (l: ReportLinkSummary) => l.shared_with_client_at === null && (l.view_count === 0 || l.state !== 'active')

/** How often a link (or a report's links) was opened, against the most-opened in view: a bar, so a busy link stands out from noise. */
function ViewsBar({ views, max, tone = 'brand' }: { views: number; max: number; tone?: 'brand' | 'success' }) {
  const pct = max > 0 ? Math.max(views > 0 ? 4 : 0, Math.round((views / max) * 100)) : 0
  return (
    <span aria-hidden className="block h-1.5 w-full min-w-[36px] overflow-hidden rounded-full bg-surface-secondary">
      <span className={`block h-full rounded-full ${tone === 'success' ? 'bg-success' : 'bg-brand-500'}`} style={{ width: `${pct}%` }} />
    </span>
  )
}

/** «اليوم» / «أمس» / the date: when a link was last opened, as a person says it. */
function openedWhen(iso: string | null, ar: boolean): string | null {
  if (!iso) return null
  const d = new Date(iso)
  const today = new Date()
  const days = Math.round((Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) - Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())) / 86_400_000)
  if (days <= 0) return ar ? 'اليوم' : 'today'
  if (days === 1) return ar ? 'أمس' : 'yesterday'
  if (days < 30) return ar ? `قبل ${countedDays(days, 'ar')}` : `${countedDays(days, 'en')} ago`
  return formatPeriodDay(iso.slice(0, 10), ar ? 'ar' : 'en')
}

function LinkLine({ r, link, ar, actions, maxViews, picked, onPick }: {
  r: ReportRow
  link: ReportLinkSummary
  ar: boolean
  actions: LibraryActions
  maxViews: number
  picked: boolean
  onPick: (on: boolean) => void
}) {
  const sent = link.shared_with_client_at !== null
  const when = openedWhen(link.last_viewed_at, ar)
  const st = STATE[link.state]
  const pulse = linkPulse(link)
  const likely = likelyWithClient(link)

  return (
    <li data-testid={`report-link-${link.id}`} data-state={link.state} className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl border px-2.5 py-2 ${picked ? 'border-danger/50 bg-danger/5' : sent ? 'border-success/40 bg-success/5' : 'border-border bg-surface'}`}>
      <input type="checkbox" data-testid={`report-link-pick-${link.id}`} checked={picked} onChange={(e) => onPick(e.target.checked)}
        aria-label={ar ? 'تحديد هذا الرابط للحذف' : 'Pick this link for removal'} className="h-4 w-4 shrink-0 accent-danger" />
      <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold text-text-primary">
        <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${st.dot}`} />
        {ar ? st.ar : st.en}
        <span className="text-text-muted">·</span>
        <span className="text-text-secondary">{link.mode === 'live' ? (ar ? 'أرقام مباشرة' : 'Live figures') : (ar ? 'نسخة محفوظة' : 'Saved copy')}</span>
        {pulse !== 'none' && (
          <span data-testid={`report-link-pulse-${link.id}`} data-pulse={pulse}
            data-tip={pulse === 'busy' ? (ar ? `${link.recent_views ?? 0} مشاهدة خلال آخر 5 أيام` : `${link.recent_views ?? 0} views in the last 5 days`) : (ar ? 'ما له مشاهدات خلال آخر 5 أيام' : 'No views in the last 5 days')}
            className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-2xs font-bold ${pulse === 'busy' ? 'bg-success/10 text-success' : 'bg-surface-secondary text-text-muted'}`}>
            {pulse === 'busy' ? (ar ? 'نشط' : 'Active') : (ar ? 'خامل' : 'Idle')}
          </span>
        )}
      </span>
      <span className="flex min-w-[150px] flex-1 items-center gap-2 text-2xs text-text-muted md:text-xs sm:max-w-[260px]" data-tip={ar ? 'مشاهدات الرابط، ومنها مشاهدات الفريق' : 'Views of the link, the team’s own included'}>
        <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-text-primary"><Eye size={12} aria-hidden className="text-text-muted" /><Num className="tnum">{link.view_count.toLocaleString('en-US')}</Num></span>
        <ViewsBar views={link.view_count} max={maxViews} tone={sent ? 'success' : 'brand'} />
        <span className="shrink-0 whitespace-nowrap">{when ? (ar ? `آخر مشاهدة ${when}` : `last viewed ${when}`) : (ar ? 'لا مشاهدات بعد' : 'no views yet')}</span>
      </span>
      <span className="ms-auto flex flex-wrap items-center gap-1 max-md:w-full max-md:justify-end">
        <button
          type="button"
          data-testid={`report-link-sent-${link.id}`}
          aria-pressed={sent}
          onClick={() => actions.markShared(r, link.id, !sent)}
          data-tip={sent ? (ar ? 'عند العميل — اضغط للإلغاء' : 'With the client — press to unmark') : (ar ? 'حدّده كالرابط اللي أُرسل للعميل' : 'Mark it as the link sent to the client')}
          className={`group/sent inline-flex h-7 md:h-8 items-center gap-1 rounded-lg border px-2 text-2xs md:text-xs font-bold ${sent ? 'border-success bg-success/10 text-success hover:border-danger hover:bg-danger/10 hover:text-danger' : likely ? 'border-dashed border-success/60 text-success hover:bg-success/10' : 'border-border text-text-muted hover:bg-surface-hover hover:text-text-primary'}`}
        >
          {sent ? <><Check size={12} aria-hidden className="group-hover/sent:hidden" /><X size={12} aria-hidden className="hidden group-hover/sent:inline" /></> : likely ? <Check size={12} aria-hidden /> : <Send size={12} aria-hidden />}
          {sent ? (ar ? 'عند العميل' : 'With client') : likely ? (ar ? 'غالبًا عند العميل — ثبّت' : 'Likely with client — mark') : (ar ? 'أُرسل للعميل؟' : 'Sent?')}
        </button>
        {link.state !== 'expired' && (
          <button type="button" data-testid={`report-link-pause-${link.id}`} aria-pressed={link.state === 'paused'} onClick={() => actions.pause(r, link.id, link.state !== 'paused')}
            data-tip={link.state === 'paused' ? (ar ? 'تفعيل الرابط بنفس عنوانه وإعداداته' : 'Activate the link at the same address and settings') : (ar ? 'وقّف الرابط مؤقتًا — العنوان والإعدادات باقية' : 'Pause the link — the address and settings stay')}
            className={`inline-flex h-7 md:h-8 items-center gap-1 rounded-lg px-2 text-2xs md:text-xs font-bold ${link.state === 'paused' ? 'bg-brand-600 text-white hover:bg-brand-700' : 'border border-warning text-warning hover:bg-warning/10'}`}>
            {link.state === 'paused' ? <Play size={12} aria-hidden /> : <Pause size={12} aria-hidden />}
            {link.state === 'paused' ? (ar ? 'تفعيل' : 'Activate') : (ar ? 'إيقاف' : 'Pause')}
          </button>
        )}
        <button type="button" data-testid={`report-link-insights-${link.id}`} onClick={() => actions.insights(r, link.id)}
          data-tip={ar ? 'مشاهدات الرابط: الزوار والأجهزة والأوقات' : 'The link’s views: visitors, devices and times'}
          className="inline-flex h-7 md:h-8 items-center gap-1 rounded-lg border border-border px-2 text-2xs md:text-xs font-semibold text-text-secondary hover:bg-surface-hover hover:text-text-primary">
          <BarChart3 size={12} aria-hidden /> {ar ? 'المشاهدات' : 'Views'}
        </button>
        <button type="button" data-testid={`report-link-copy-${link.id}`} onClick={() => actions.copyLink(r, link.id)} disabled={link.state !== 'active'}
          data-tip={ar ? 'نسخ الرابط' : 'Copy the link'}
          className="inline-flex h-7 md:h-8 w-7 items-center justify-center rounded-lg border border-border text-text-secondary hover:bg-surface-hover hover:text-text-primary disabled:opacity-40">
          <Copy size={13} aria-hidden /><span className="sr-only">{ar ? 'نسخ' : 'Copy'}</span>
        </button>
        <button type="button" data-testid={`report-link-open-${link.id}`} onClick={() => actions.openLink(r, link.id)} disabled={link.state !== 'active'}
          data-tip={ar ? 'افتح الرابط كما يشوفه العميل' : 'Open the link as the client sees it'}
          className="inline-flex h-7 md:h-8 w-7 items-center justify-center rounded-lg border border-border text-text-secondary hover:bg-surface-hover hover:text-text-primary disabled:opacity-40">
          <ExternalLink size={13} aria-hidden /><span className="sr-only">{ar ? 'فتح' : 'Open'}</span>
        </button>
        <FitMenu
          testid={`report-link-more-${link.id}`}
          summaryTestid={`report-link-more-open-${link.id}`}
          label={ar ? 'خيارات الرابط' : 'Link options'}
          summaryClassName="inline-flex h-7 md:h-8 w-7 items-center justify-center rounded-lg border border-border text-text-secondary hover:bg-surface-hover hover:text-text-primary"
          summary={<><MoreHorizontal size={13} aria-hidden /><span className="sr-only">{ar ? 'خيارات الرابط' : 'Link options'}</span></>}
        >
          {(close) => (
            <div className="flex flex-col p-1">
              <button type="button" data-testid={`report-link-extend-${link.id}`} onClick={() => { close(); actions.extend(r, link.id) }} className={MENU_ITEM}>
                <CalendarPlus size={14} aria-hidden /> {ar ? 'تمديد شهر' : 'Extend a month'}
              </button>
              <button type="button" data-testid={`report-link-edit-${link.id}`} onClick={() => { close(); actions.manageLinks(r) }} className={MENU_ITEM}>
                <Settings2 size={14} aria-hidden /> {ar ? 'تعديل أو تحويل لحظي/ثابت' : 'Edit, or switch live/fixed'}
              </button>
              <button type="button" data-testid={`report-link-revoke-${link.id}`} onClick={() => { close(); actions.revoke(r, link.id) }} className={`${MENU_ITEM} text-danger`}>
                <Trash2 size={14} aria-hidden /> {ar ? 'إلغاء الرابط نهائيًا' : 'Revoke the link'}
              </button>
            </div>
          )}
        </FitMenu>
      </span>
    </li>
  )
}

const FORM: Record<string, { ar: string; en: string }> = {
  executive_summary: { ar: 'ملخص', en: 'Summary' },
  detailed: { ar: 'تفصيلي', en: 'Detailed' },
}

const MENU_ITEM = 'flex w-full items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-start text-sm font-semibold text-text-primary hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-50'

/**
 * REPORTS-BY-CLIENT-001, corrected by the Owner 2026-12-24 21:36 «خلها على هيئة جدول» and 22:42 «قلل الابعاد قد ما تقدر … لا احتاج
 * فراغات احتاج ضغط الخلايا او تمديدها بشكل متوازي دائماً»: one table whose columns share the width in fixed proportions (no cell
 * grows its own column), one line per report. On a phone a row is a three-line block of its own — name and period, links and
 * opens, the actions — with no labels and no empty cells. A report's links open under its row.
 */
export function ReportLibraryTable({ rows, linksOf, linksKnown, ar, actions, exportSlot, picked, onPick, pickedLinks, onPickLinks, sort, onSort }: {
  rows: ReportRow[]
  /** The order in force, and the header press that changes it (the rows arrive already in that order). */
  sort: LibrarySort
  onSort: (s: LibrarySort) => void
  linksOf: (id: string) => ReportLinkSummary[]
  /** The links were read. Until then a row says nothing about them and keeps «نسخ الرابط» open (it asks the server itself). */
  linksKnown: boolean
  ar: boolean
  actions: LibraryActions
  /** A report's export chips, drawn by the page (their states and retries live there). */
  exportSlot: (r: ReportRow) => ReactNode
  picked: string[]
  onPick: (ids: string[]) => void
  /** Links picked for removal, as `linkKey`s. Removing them is the page's, behind a confirmation. */
  pickedLinks: string[]
  onPickLinks: (keys: string[]) => void
}) {
  const [open, setOpen] = useState<string | null>(null)
  const maxLinkViews = Math.max(0, ...rows.flatMap((r) => linksOf(r.id).map((l) => l.view_count)))
  const reportViews = (r: ReportRow) => linksOf(r.id).reduce((n, l) => n + l.view_count, 0)
  const maxReportViews = Math.max(0, ...rows.map(reportViews))
  const pickLink = (key: string, on: boolean) => onPickLinks(on ? [...new Set([...pickedLinks, key])] : pickedLinks.filter((k) => k !== key))
  const all = rows.length > 0 && rows.every((r) => picked.includes(r.id))
  const th = 'whitespace-nowrap px-2 py-2.5 text-start text-xs font-semibold text-text-muted'
  const sortable = (key: Exclude<LibrarySortKey, 'default'>, label: string, firstDir: 'asc' | 'desc', extra = '') => {
    const on = sort.key === key
    const Icon = !on ? ArrowUpDown : sort.dir === 'asc' ? ArrowUp : ArrowDown
    return (
      <th className={`${th} ${extra}`} aria-sort={on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
        <button type="button" data-testid={`reports-sort-${key}`}
          onClick={() => onSort(on ? (sort.dir === firstDir ? { key, dir: firstDir === 'asc' ? 'desc' : 'asc' } : { key: 'default', dir: 'desc' }) : { key, dir: firstDir })}
          title={ar ? 'رتّب بهذا العمود — اضغط مرة أخرى لعكس الترتيب، والثالثة للترتيب الأصلي' : 'Sort by this column — again to reverse, a third time for the original order'}
          className={`inline-flex items-center gap-1 rounded-md px-1 py-0.5 hover:bg-surface-hover hover:text-text-primary ${on ? 'text-brand-600' : ''}`}>
          {label}
          <Icon size={11} aria-hidden className={on ? '' : 'opacity-50'} />
        </button>
      </th>
    )
  }
  const SMALL = 'inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-lg border border-border px-2 text-xs font-semibold md:h-8 md:px-2.5 text-text-secondary hover:bg-surface-hover hover:text-text-primary'

  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-surface" data-testid="reports-library">
      <table className="w-full table-fixed text-sm max-md:block">
        {/*
          Read on Production 2026-12-25 at 1084 and 1470 px: the name had 166 px at 1084 (names cut), and a link count beside
          «عند العميل؟» needs 181 px, so at 190 the pill dropped to a second line and those rows grew to 89 px. Below 1280 px the
          period now sits under the name (as last-viewed sits under the views), and the links column is 200 px: one line a row.
        */}
        <colgroup className="max-md:hidden">
          <col className="w-9" />
          <col />
          <col className="w-[13%] max-xl:w-0" />
          <col className="w-[150px] lg:w-[200px]" />
          <col className="w-[10%] max-xl:w-[17%]" />
          <col className="w-[10%] max-xl:w-0" />
          <col className="w-[230px] lg:w-[290px] 2xl:w-[400px]" />
        </colgroup>
        <thead className="max-md:hidden">
          <tr className="border-b border-border bg-surface-secondary/50">
            <th data-col="actions" className="px-2 py-2 text-start">
              <input type="checkbox" aria-label={ar ? 'تحديد كل التقارير' : 'Select every report'} data-testid="reports-pick-all" checked={all}
                onChange={(e) => onPick(e.target.checked ? rows.map((r) => r.id) : [])} className="h-4 w-4 accent-brand-600" />
            </th>
            {sortable('name', ar ? 'التقرير' : 'Report', 'asc')}
            <th className={`${th} max-xl:invisible max-xl:px-0`}>{ar ? 'الفترة' : 'Period'}</th>
            {sortable('links', ar ? 'الروابط' : 'Links', 'desc')}
            {sortable('views', ar ? 'المشاهدات' : 'Views', 'desc')}
            {sortable('last', ar ? 'آخر مشاهدة' : 'Last viewed', 'desc', 'max-xl:invisible max-xl:px-0')}
            <th data-col="actions" className={`${th} text-end`}>{ar ? 'الإجراءات' : 'Actions'}</th>
          </tr>
        </thead>
        <tbody className="max-md:block">
          {rows.map((r) => {
            const links = linksOf(r.id)
            const live = links.filter((l) => l.state === 'active')
            const paused = links.filter((l) => l.state !== 'active')
            const sent = sentLink(links)
            const ready = r.status === 'completed'
            const rolling = r.config?.period_mode === 'rolling'
            const form = FORM[r.form ?? ''] ?? null
            const drill = r.config?.breakdowns?.pdf?.platform_drilldown === true
            const views = reportViews(r)
            const lastOpened = lastOf(links)
            const lastWhen = lastOpened ? openedWhen(lastOpened, ar) : null
            const pulse: LinkPulse = links.some((l) => linkPulse(l) === 'busy') ? 'busy' : links.some((l) => linkPulse(l) === 'idle') ? 'idle' : 'none'
            const likely = sent ? undefined : live.find(likelyWithClient)
            /* The link the row's pause acts on: the one with the client, else the only open one, else the only paused one. */
            const quick = sent && sent.state !== 'expired' ? sent : live.length === 1 ? live[0] : live.length === 0 && paused.length === 1 && paused[0].state === 'paused' ? paused[0] : undefined
            const isOpen = open === r.id
            const failed = [...r.exports].reverse().find((e) => e.status === 'failed')
            const pickedHere = links.filter((l) => pickedLinks.includes(linkKey(r.id, l.id))).length
            const toggle = () => setOpen(isOpen ? null : r.id)
            const periodTitle = rolling ? (ar ? 'يتحدث تلقائيًا' : 'Updates itself') : r.period.from && r.period.to ? formatPeriodRange(r.period.from, r.period.to, ar ? 'ar' : 'en') : undefined
            const periodNode = rolling ? (
              <span>
                <span className="font-semibold text-text-primary">{ar ? 'متحرك' : 'Rolling'}</span>
                {r.period.from && <> {ar ? 'من' : 'from'} <Num className="tnum">{formatPeriodDay(r.period.from, ar ? 'ar' : 'en')}</Num></>}
              </span>
            ) : r.period.from && r.period.to ? (
              <Num className="tnum max-md:whitespace-nowrap"><PeriodText from={r.period.from} to={r.period.to} /></Num>
            ) : '—'

            return (
              <Fragment key={r.id}>
                <tr data-testid={`report-row-${r.id}`}
                  className={`border-b border-border align-middle hover:bg-surface-secondary/40 max-md:grid max-md:grid-cols-[auto_minmax(0,1fr)_auto] max-md:items-center max-md:gap-x-2 max-md:gap-y-1.5 max-md:px-3 max-md:py-2 ${isOpen ? 'bg-surface-secondary/40' : ''}`}>
                  <td className="px-2 py-2 max-md:p-0 md:py-3">
                    <input type="checkbox" aria-label={ar ? `تحديد «${r.name}»` : `Select “${r.name}”`} data-testid="reports-pick" checked={picked.includes(r.id)}
                      onChange={(e) => onPick(e.target.checked ? [...picked, r.id] : picked.filter((id) => id !== r.id))} className="h-4 w-4 accent-brand-600" />
                  </td>
                  <td className="min-w-0 px-2 py-2 max-md:col-span-2 max-md:p-0 md:py-3">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <button type="button" onClick={() => actions.open(r)} data-testid="report-card" title={r.name} className="min-w-0 break-words text-start font-bold text-text-primary hover:text-brand-600 md:truncate md:text-base">
                        {r.name}
                      </button>
                      {form && <span className={`${CHIP} shrink-0 max-xl:hidden`}>{ar ? form.ar : form.en}</span>}
                      {r.status !== 'completed' && (
                        <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-2xs font-semibold ${r.status === 'failed' ? 'bg-danger/10 text-danger' : 'bg-surface-secondary text-text-secondary'}`}>
                          {r.status === 'processing' && <Loader2 size={10} className="animate-spin" aria-hidden />}
                          {r.is_draft ? (ar ? 'مسودة' : 'Draft') : r.status === 'failed' ? (ar ? 'تعذّر' : 'Failed') : (ar ? 'جارٍ' : 'Generating')}
                        </span>
                      )}
                    </div>
                    <p className="truncate text-2xs text-text-muted xl:hidden md:text-xs">{periodNode}</p>
                    {failed && (
                      <p data-testid={`export-failure-note-${r.id}`} className="truncate text-2xs text-danger" title={`${failed.format.toUpperCase()}: ${exportFailureCopy(failed.failure_reason, ar)}`}>
                        {`${failed.format.toUpperCase()}: ${exportFailureCopy(failed.failure_reason, ar)}`}
                      </p>
                    )}
                  </td>
                  <td className="min-w-0 px-2 py-2 text-xs leading-snug text-text-secondary max-md:hidden md:py-3 md:text-sm max-xl:invisible max-xl:px-0 max-xl:[&>*]:hidden" data-testid={`report-period-mode-${r.id}`} title={periodTitle}>
                    {periodNode}
                  </td>
                  <td className="min-w-0 px-2 py-2 max-md:col-start-2 max-md:p-0 md:py-3">
                    <div className="flex min-w-0 flex-nowrap items-center gap-1 overflow-hidden md:flex-wrap md:gap-y-1 md:overflow-visible">
                      {r.is_draft ? <span className="text-xs text-text-muted">—</span> : !linksKnown ? null : links.length === 0 ? (
                        ready ? (
                          <button type="button" data-testid={`report-new-link-empty-${r.id}`} onClick={() => actions.manageLinks(r)} className={SMALL}>
                            <Plus size={12} aria-hidden /> {ar ? 'إنشاء رابط' : 'Create a link'}
                          </button>
                        ) : <span className="text-xs text-text-muted">—</span>
                      ) : (
                        <button type="button" data-testid={`report-links-toggle-${r.id}`} aria-expanded={isOpen} onClick={toggle}
                          className="inline-flex h-7 items-center gap-1 rounded-lg px-1 text-xs font-semibold text-text-primary hover:bg-surface-hover md:h-8 md:text-sm">
                          {live.length > 0 && <span className="inline-flex items-center gap-1"><span aria-hidden className="h-2 w-2 rounded-full bg-success" /><Num className="tnum">{live.length}</Num> {ar ? 'فعّال' : 'active'}</span>}
                          {paused.length > 0 && <span className="inline-flex items-center gap-1 text-text-muted"><span aria-hidden className="h-2 w-2 rounded-full bg-warning" /><Num className="tnum">{paused.length}</Num> {ar ? 'موقوف' : 'off'}</span>}
                          <ChevronDown size={12} aria-hidden className={`text-text-muted transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                        </button>
                      )}
                      {/*
                        Owner 2026-12-25 00:50 «ما قدرت الغيها» — the pill that set the mark takes it back: pressed again it unmarks (the
                        links list opens from the count beside it). Only a mark in its own table changes; the link, its address and its
                        figures do not.
                      */}
                      {!r.is_draft && linksKnown && (sent ? (
                        <button type="button" data-testid={`report-sent-quick-${r.id}`} aria-pressed onClick={() => actions.markShared(r, sent.id, false)}
                          data-tip={ar ? 'عند العميل — اضغط للإلغاء' : 'With the client — press to unmark'}
                          aria-label={ar ? 'عند العميل — اضغط لإلغاء التحديد' : 'With the client — press to unmark'}
                          className="group/sent inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-full md:h-7 md:px-2.5 bg-success/10 px-2 text-2xs md:text-xs font-bold text-success hover:bg-danger/10 hover:text-danger">
                          <Check size={11} aria-hidden className="group-hover/sent:hidden" /><X size={11} aria-hidden className="hidden group-hover/sent:inline" /> {ar ? 'عند العميل' : 'With client'}
                        </button>
                      ) : likely ? (
                        <button type="button" data-testid={`report-sent-likely-${r.id}`} aria-pressed={false} onClick={() => actions.markShared(r, likely.id, true)}
                          data-tip={ar ? 'شاهده أكثر من جهاز خلال آخر 5 أيام — اضغط لتثبيته كالرابط اللي عند العميل' : 'Viewed on more than one device in the last 5 days — press to mark it as the client’s link'}
                          className="inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-full md:h-7 md:px-2.5 border border-dashed border-success/60 px-2 text-2xs md:text-xs font-bold text-success hover:bg-success/10">
                          <Check size={11} aria-hidden /> {ar ? 'عند العميل؟' : 'With client?'}
                        </button>
                      ) : live.length === 1 ? (
                        <button type="button" data-testid={`report-sent-quick-${r.id}`} aria-pressed={false} onClick={() => actions.markShared(r, live[0].id, true)}
                          title={ar ? 'حدّد رابطه الفعّال كالرابط المرسل للعميل' : 'Mark its active link as the one sent to the client'}
                          className="inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-full md:h-7 md:px-2.5 border border-dashed border-border px-2 text-2xs md:text-xs font-semibold text-text-muted hover:border-success hover:text-success">
                          <Send size={11} aria-hidden /> {ar ? 'أُرسل؟' : 'Sent?'}
                        </button>
                      ) : live.length > 1 ? (
                        <button type="button" data-testid={`report-sent-quick-${r.id}`} aria-pressed={false} onClick={() => setOpen(r.id)}
                          className="inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-full md:h-7 md:px-2.5 border border-dashed border-border px-2 text-2xs md:text-xs font-semibold text-text-muted hover:border-success hover:text-success">
                          <Send size={11} aria-hidden /> {ar ? 'حدّد المرسل' : 'Pick the sent one'}
                        </button>
                      ) : null)}
                      {pickedHere > 0 && <span className="text-2xs font-semibold text-danger"><Num className="tnum">{pickedHere}</Num> {ar ? 'للحذف' : 'to remove'}</span>}
                    </div>
                  </td>
                  <td className="min-w-0 px-2 py-2 max-md:p-0 md:py-3">
                    {links.length > 0 ? (
                      <span className="flex min-w-0 items-center gap-1.5 text-xs max-md:justify-end md:text-sm" data-tip={ar ? 'مشاهدات روابط التقرير، ومنها مشاهدات الفريق' : 'Views of the report’s links, the team’s own included'}>
                        <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-text-primary"><Eye size={12} aria-hidden className="text-text-muted" /><Num className="tnum">{views.toLocaleString('en-US')}</Num></span>
                        <span className="min-w-[36px] flex-1 max-md:w-12 max-md:flex-none"><ViewsBar views={views} max={maxReportViews} tone={sent ? 'success' : 'brand'} /></span>
                        {lastWhen && <span className={`shrink-0 whitespace-nowrap text-2xs xl:hidden ${pulse === 'busy' ? 'text-success' : 'text-text-muted'}`}>{pulse === 'idle' ? (ar ? 'خامل' : 'Idle') : lastWhen}</span>}
                      </span>
                    ) : <span className="text-xs text-text-muted max-md:hidden">—</span>}
                  </td>
                  <td className="min-w-0 truncate px-2 py-2 text-2xs text-text-secondary max-md:hidden md:py-3 md:text-xs max-xl:invisible max-xl:px-0" data-testid={`report-last-opened-${r.id}`} title={lastOpened ? fmtDate(lastOpened) : undefined}>
                    {links.length === 0 ? '—' : (
                      <span className="inline-flex min-w-0 items-center gap-1" data-pulse={pulse}>
                        <span aria-hidden className={`h-1.5 w-1.5 shrink-0 rounded-full ${pulse === 'busy' ? 'bg-success' : pulse === 'idle' ? 'bg-text-muted' : 'bg-border'}`} />
                        <span className="truncate">{pulse === 'idle' ? `${ar ? 'خامل' : 'Idle'} · ${lastWhen}` : lastWhen ?? (ar ? 'لا مشاهدات' : 'No views')}</span>
                      </span>
                    )}
                  </td>
                  <td data-col="actions" className="px-2 py-2 max-md:col-span-2 max-md:col-start-2 max-md:p-0 md:py-3">
                    <div className="flex items-center justify-end gap-1 max-md:[&>*]:min-w-0 max-md:[&>*]:flex-1 max-md:[&>button]:justify-center max-md:[&>button:first-child]:flex-[1.7] max-md:[&>details:last-child]:flex-none" data-testid={`report-card-actions-${r.id}`}>
                      {r.is_draft ? (
                        <button type="button" data-testid={`report-draft-continue-${r.id}`} onClick={() => actions.open(r)} className={PRIMARY_SM}>
                          <Pencil size={12} aria-hidden /> {ar ? 'متابعة تحرير المسودة' : 'Continue editing draft'}
                        </button>
                      ) : (
                        <>
                          {!(linksKnown && live.length === 0) && (
                            <button type="button" data-testid={`report-copy-link-${r.id}`}
                              onClick={() => actions.copyLink(r, sent?.state === 'active' ? sent.id : live.length === 1 ? live[0].id : undefined)}
                              data-tip={ar ? 'نسخ رابط العميل كما هو — بدون رابط جديد' : 'Copy the client’s link as it is — no new link is made'}
                              className={PRIMARY_SM}>
                              <Copy size={12} aria-hidden /> <span className="md:max-lg:sr-only">{ar ? 'نسخ الرابط' : 'Copy link'}</span>
                            </button>
                          )}
                          {quick && (
                            <button type="button" data-testid={`report-pause-${r.id}`} aria-pressed={quick.state === 'paused'} onClick={() => actions.pause(r, quick.id, quick.state !== 'paused')}
                              data-tip={quick.state === 'paused' ? (ar ? 'تفعيل الرابط' : 'Activate the link') : (ar ? (sent ? 'إيقاف رابط العميل مؤقتًا' : 'إيقاف الرابط مؤقتًا') : 'Pause the link')}
                              className={quick.state === 'paused' ? `${PRIMARY_SM} w-7 justify-center px-0 md:w-8 md:px-0` : 'inline-flex h-7 w-7 items-center justify-center rounded-lg border border-warning text-warning hover:bg-warning/10 md:h-8 md:w-8'}>
                              {quick.state === 'paused' ? <Play size={12} aria-hidden /> : <Pause size={12} aria-hidden />}
                              <span className="sr-only">{quick.state === 'paused' ? (ar ? 'تفعيل' : 'Activate') : (ar ? 'إيقاف' : 'Pause')}</span>
                            </button>
                          )}
                          <button type="button" data-testid={`report-duplicate-${r.id}`} onClick={() => actions.duplicate(r)} className={SMALL}
                            data-tip={ar ? 'تكرار لفترة جديدة — نسخة مستقلة ثم رابطها' : 'Duplicate for a new period — an independent copy, then its link'}>
                            <CopyPlus size={12} aria-hidden /> <span className="max-2xl:sr-only max-md:not-sr-only">{ar ? 'تكرار' : 'Duplicate'}</span>
                          </button>
                          <button type="button" data-testid={`report-edit-original-${r.id}`} onClick={() => actions.editOriginal(r)} className={SMALL}
                            data-tip={ar ? 'تعديل التقرير — رابطه المرسل يبقى كما هو' : 'Edit the report — the link already sent stays the same'}>
                            <Pencil size={12} aria-hidden /> <span className="max-2xl:sr-only">{ar ? 'تعديل الأصل' : 'Edit original'}</span><span aria-hidden className="md:hidden">{ar ? 'تعديل' : 'Edit'}</span>
                          </button>
                          {ready && (
                            <FitMenu
                              testid={`report-export-menu-${r.id}`}
                              summaryTestid={`report-export-open-${r.id}`}
                              label={ar ? 'تصدير' : 'Export'}
                              summaryClassName={`${SMALL} max-md:w-full max-md:justify-center`}
                              summary={<><Download size={12} aria-hidden /> <span className="max-2xl:sr-only max-md:not-sr-only">{ar ? 'تصدير' : 'Export'}</span></>}
                            >
                              {() => (
                                <div className="flex flex-col gap-2 p-1.5" data-testid={`report-exports-${r.id}`}>
                                  <div className="flex flex-wrap items-center gap-1.5">{exportSlot(r)}</div>
                                  <button type="button" data-testid={`pdf-drilldown-${r.id}`} aria-pressed={drill} onClick={() => actions.toggleDrilldown(r, !drill)}
                                    title={ar ? 'تفصيل كل منصة في ملف PDF — ثم أعد التصدير' : 'Each platform in detail in the PDF — then export again'}
                                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs font-semibold hover:bg-surface-hover ${drill ? 'border-brand-500 text-brand-600' : 'border-border text-text-muted'}`}>
                                    <Layers size={12} aria-hidden /> {ar ? 'تفصيل المنصات في PDF' : 'Platform detail in the PDF'}
                                  </button>
                                </div>
                              )}
                            </FitMenu>
                          )}
                        </>
                      )}
                      <FitMenu
                        testid={`report-more-menu-${r.id}`}
                        summaryTestid={`report-more-open-${r.id}`}
                        label={ar ? 'المزيد' : 'More'}
                        summaryClassName={`${SMALL} w-7 justify-center px-0 md:w-8 md:px-0`}
                        summary={<><MoreHorizontal size={14} aria-hidden /><span className="sr-only">{ar ? 'المزيد' : 'More'}</span></>}
                      >
                        {(close) => (
                          <div className="flex flex-col p-1">
                            {!r.is_draft && ready && (
                              <button type="button" data-testid={`report-new-link-${r.id}`} onClick={() => { close(); actions.manageLinks(r) }} className={MENU_ITEM}>
                                <Link2 size={14} aria-hidden /> {ar ? 'رابط جديد أو إعدادات الروابط' : 'New link or link settings'}
                              </button>
                            )}
                            {!r.is_draft && (
                              <button type="button" data-testid={`report-regenerate-${r.id}`} onClick={() => { close(); actions.regenerate(r) }} className={MENU_ITEM}>
                                <RefreshCw size={14} aria-hidden /> {ar ? 'إعادة الإنشاء' : 'Regenerate'}
                              </button>
                            )}
                            <ReportVersionHistory report={r} itemClassName={MENU_ITEM} />
                            {ready && (
                              <button type="button" data-testid={`report-send-${r.id}`} onClick={() => { close(); actions.send(r) }} className={MENU_ITEM}>
                                <Send size={14} aria-hidden /> {ar ? 'إرسال بالبريد' : 'Send by email'}
                              </button>
                            )}
                            <button type="button" data-testid={`report-delete-${r.id}`} onClick={() => { close(); actions.remove(r) }} className={`${MENU_ITEM} text-danger`}>
                              <Trash2 size={14} aria-hidden /> {ar ? 'حذف التقرير' : 'Delete report'}
                            </button>
                          </div>
                        )}
                      </FitMenu>
                    </div>
                  </td>
                </tr>
                {isOpen && links.length > 0 && (
                  <tr className="border-b border-border bg-surface-secondary/30 max-md:block" data-testid={`report-links-${r.id}`}>
                    <td colSpan={7} className="px-2 pb-2 pt-1 max-md:block max-md:px-3 md:ps-11">
                      <ul className="flex flex-col gap-1">
                        {links.map((l) => (
                          <LinkLine key={l.id} r={r} link={l} ar={ar} actions={actions} maxViews={maxLinkViews}
                            picked={pickedLinks.includes(linkKey(r.id, l.id))} onPick={(on) => pickLink(linkKey(r.id, l.id), on)} />
                        ))}
                      </ul>
                      <button type="button" data-testid={`report-manage-links-${r.id}`} onClick={() => actions.manageLinks(r)}
                        className="mt-1.5 inline-flex items-center gap-1 text-2xs font-semibold text-brand-600 hover:underline">
                        <Settings2 size={12} aria-hidden /> {ar ? 'رابط جديد أو إعدادات الروابط' : 'New link or link settings'}
                      </button>
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/**
 * The page's one toolbar row (Owner 22:42 «قلل الابعاد … الاجزاء العلوية»): search, the groups with their counts, the group in
 * force as a chip that undoes it, the unused links to pick, and the switch to the schedules — on one line where the width allows.
 */
export function ReportsToolbar({ ar, search, onSearch, rows, linksOf, group, onGroup, unused, onPickUnused, section, onSection, sort, onSort }: {
  /** The table's order; on a phone (no header row) it is pressed here. */
  sort: LibrarySort
  onSort: (s: LibrarySort) => void
  ar: boolean
  search: string
  onSearch: (v: string) => void
  rows: ReportRow[]
  linksOf: (id: string) => ReportLinkSummary[]
  group: LibraryFilter
  onGroup: (g: LibraryFilter) => void
  /** How many links serve no one (`isUnusedLink`); 0 hides the offer. */
  unused: number
  onPickUnused: () => void
  section: 'documents' | 'schedules'
  onSection: (s: 'documents' | 'schedules') => void
}) {
  const sortChips: Array<[Exclude<LibrarySortKey, 'default'>, string]> = [['views', ar ? 'الأكثر مشاهدة' : 'Most viewed'], ['last', ar ? 'آخر مشاهدة' : 'Last viewed'], ['name', ar ? 'الاسم' : 'Name']]
  const switcher = (
    <div className="inline-flex shrink-0 rounded-lg border border-border bg-surface-secondary p-0.5 lg:order-last lg:ms-auto" role="group" aria-label={ar ? 'التقارير أو جدولتها' : 'Reports or their schedules'}>
      {([['documents', ar ? 'التقارير' : 'Reports'], ['schedules', ar ? 'المجدولة' : 'Scheduled']] as const).map(([id, label]) => (
        <button key={id} type="button" data-testid={`reports-section-${id}`} aria-pressed={section === id} onClick={() => onSection(id)}
          className={`h-7 md:h-8 rounded-md px-2.5 text-2xs md:text-xs font-semibold ${section === id ? 'bg-surface text-text-primary' : 'text-text-secondary hover:text-text-primary'}`}>
          <span>{label}</span>
        </button>
      ))}
    </div>
  )

  return (
    <div data-testid="reports-filters" className="rounded-2xl border border-border bg-surface p-2">
      <div data-testid="reports-filters-controls" className="flex min-w-0 flex-wrap items-center gap-2 lg:flex-nowrap">
        {section === 'documents' && (
          <span className="relative block min-w-0 flex-1 md:min-w-[140px] md:max-w-[240px]">
            <Search size={14} aria-hidden className="pointer-events-none absolute end-2.5 top-2 text-text-muted" />
            <input type="search" data-testid="reports-search" value={search} aria-label={ar ? 'ابحث في التقارير' : 'Search reports'}
              placeholder={ar ? 'ابحث في التقارير…' : 'Search reports…'} onChange={(e) => onSearch(e.target.value)}
              className="h-8 w-full rounded-xl border border-border bg-surface pe-8 ps-2.5 text-xs text-text-primary md:text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40" />
          </span>
        )}
        {switcher}
        {section === 'documents' && (
          <>
            <div className="basis-full lg:basis-auto lg:shrink-0">
              <LibraryFilters rows={rows} linksOf={linksOf} value={group} onChange={onGroup} ar={ar} />
            </div>
            {group !== 'all' && (
              <span data-testid="reports-applied" className="inline-flex h-7 md:h-8 items-center gap-1 rounded-full bg-brand-500/10 px-2 text-2xs md:text-xs font-semibold text-brand-600">
                {groupName(group, ar)}
                <button type="button" data-testid="reports-reset" onClick={() => onGroup('all')} aria-label={ar ? 'إلغاء التصنيف' : 'Clear the group'} className="rounded-full p-0.5 hover:bg-brand-500/20">
                  <X size={11} aria-hidden />
                </button>
              </span>
            )}
            {unused > 0 && (
              <button type="button" data-testid="reports-pick-unused-links" onClick={onPickUnused}
                data-tip={ar ? 'روابط بدون مشاهدات أو موقوفة وليست عند العميل — حدّدها للحذف' : 'Links with no views or off, and not with the client — pick them for removal'}
                className="inline-flex h-7 md:h-8 items-center gap-1 whitespace-nowrap rounded-full border border-dashed border-danger/50 px-2.5 text-2xs md:text-xs font-semibold text-danger hover:bg-danger/5 max-xl:hidden">
                <Trash2 size={11} aria-hidden /> <span><Num className="tnum">{unused}</Num> {ar ? 'غير مستخدمة · حدّدها' : 'unused · pick them'}</span>
              </button>
            )}
          </>
        )}
      </div>
      {section === 'documents' && (
        <div className="mt-2 xl:hidden">
          <div role="group" aria-label={ar ? 'ترتيب التقارير' : 'Order the reports'} className={`grid w-full gap-1 xl:hidden ${unused > 0 ? 'grid-cols-4' : 'grid-cols-3'}`} data-testid="reports-sort-phone">
              {sortChips.map(([key, label]) => {
                const on = sort.key === key
                return (
                  <button key={key} type="button" aria-pressed={on} data-testid={`reports-sort-phone-${key}`}
                    onClick={() => onSort(on ? { key, dir: sort.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'name' ? 'asc' : 'desc' })}
                    className={`inline-flex h-7 md:h-8 min-w-0 items-center justify-center gap-1 whitespace-nowrap rounded-full border px-1 text-2xs md:text-xs font-semibold ${on ? 'border-brand-600 text-brand-600' : 'border-border text-text-secondary'}`}>
                    {!on && <ArrowUpDown size={10} aria-hidden className="opacity-50" />}
                    {label}
                    {on && (sort.dir === 'asc' ? <ArrowUp size={11} aria-hidden /> : <ArrowDown size={11} aria-hidden />)}
                  </button>
                )
              })}
              {unused > 0 && (
                <button type="button" data-testid="reports-pick-unused-links-phone" onClick={onPickUnused} aria-label={ar ? `${unused} روابط غير مستخدمة — حدّدها للحذف` : `${unused} unused links — pick them for removal`}
                  className="inline-flex h-7 md:h-8 min-w-0 items-center justify-center gap-1 whitespace-nowrap rounded-full border border-dashed border-danger/50 px-1 text-2xs md:text-xs font-semibold text-danger">
                  <Trash2 size={11} aria-hidden /> <Num className="tnum">{unused}</Num> {ar ? 'غير مستخدمة' : 'unused'}
                </button>
              )}
            </div>
        </div>
      )}
    </div>
  )
}

const FILTERS: Array<{ key: LibraryFilter; ar: string; en: string; always?: boolean }> = [
  { key: 'all', ar: 'الكل', en: 'All', always: true },
  { key: 'shared', ar: 'عند العميل', en: 'With the client', always: true },
  { key: 'linked', ar: 'برابط فعّال', en: 'Active link', always: true },
  { key: 'busy', ar: 'نشطة', en: 'Active' },
  { key: 'idle', ar: 'خاملة', en: 'Idle' },
  { key: 'nolink', ar: 'بدون رابط', en: 'No link', always: true },
  { key: 'draft', ar: 'مسودات', en: 'Drafts' },
  { key: 'attention', ar: 'تحتاج متابعة', en: 'Needs a look' },
]

/** A group's name in the reader's language: the applied chip says which group narrows the list. */
export const groupName = (g: LibraryFilter, ar: boolean): string => {
  const f = FILTERS.find((x) => x.key === g)
  return f ? (ar ? f.ar : f.en) : g
}

/** The groups as pressed choices, each with its count; a group with nothing in it is offered only when it always applies. */
export function LibraryFilters({ rows, linksOf, value, onChange, ar }: {
  rows: ReportRow[]
  linksOf: (id: string) => ReportLinkSummary[]
  value: LibraryFilter
  onChange: (f: LibraryFilter) => void
  ar: boolean
}) {
  return (
    <div role="group" aria-label={ar ? 'تصنيف التقارير' : 'Report groups'} className="flex flex-wrap gap-1 max-md:grid max-md:grid-cols-4 lg:flex-nowrap" data-testid="reports-groups">
      {FILTERS.map((f) => {
        const n = rows.filter((r) => inFilter(r, linksOf(r.id), f.key)).length
        if (!f.always && n === 0) return null
        const on = value === f.key
        return (
          <button key={f.key} type="button" aria-pressed={on} data-testid={`reports-group-${f.key}`} onClick={() => onChange(f.key)}
            className={`inline-flex h-7 md:h-8 min-w-0 items-center justify-center gap-1 whitespace-nowrap rounded-full border px-2.5 text-2xs md:text-xs font-semibold max-md:px-1 max-md:text-2xs ${on ? 'border-brand-600 bg-brand-600 text-white' : 'border-border text-text-secondary hover:bg-surface-hover hover:text-text-primary'}`}>
            <span className="min-w-0 truncate">{ar ? f.ar : f.en}</span>
            <Num className={`tnum rounded-full px-1.5 text-2xs ${on ? 'bg-white/20' : 'bg-surface-secondary'}`}>{n.toLocaleString('en-US')}</Num>
          </button>
        )
      })}
    </div>
  )
}
