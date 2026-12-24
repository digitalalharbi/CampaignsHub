import { Fragment, useState, type ReactNode } from 'react'
import { Check, ChevronDown, Copy, CopyPlus, Download, ExternalLink, Eye, Layers, Link2, Loader2, MoreHorizontal, Pencil, Plus, RefreshCw, Send, Settings2, Trash2 } from 'lucide-react'
import { HoverMenu } from '@/features/campaigns/HoverMenu'
import { PeriodText } from '@/components/ui/PeriodText'
import { Num } from '@/components/ui/Num'
import { fmtDate } from '@/lib/datetime'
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

export type LibraryFilter = 'all' | 'shared' | 'linked' | 'nolink' | 'draft' | 'attention'

const hasActive = (links: ReportLinkSummary[]) => links.some((l) => l.state === 'active')
const sentLink = (links: ReportLinkSummary[]) => links.find((l) => l.shared_with_client_at !== null && l.state === 'active') ?? links.find((l) => l.shared_with_client_at !== null) ?? null

/** Which group a report belongs to. A report can be in more than one («عند العميل» is also «له رابط»), as a filter, not a drawer. */
export function inFilter(r: ReportRow, links: ReportLinkSummary[], f: LibraryFilter): boolean {
  switch (f) {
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
  /** The honest notice: no mail path exists here. */
  send: (r: ReportRow) => void
  remove: (r: ReportRow) => void
}

const CHIP = 'inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-surface-secondary px-2 py-0.5 text-[11px] font-semibold text-text-secondary'
const ACTION = 'inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-border px-2.5 text-xs font-semibold text-text-secondary hover:bg-surface-hover hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-50'
const PRIMARY = 'inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg bg-brand-600 px-3 text-xs font-bold text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50'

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
    <span aria-hidden className="block h-1.5 w-full min-w-[56px] overflow-hidden rounded-full bg-surface-secondary">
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
  return fmtDate(iso)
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

  return (
    <li data-testid={`report-link-${link.id}`} data-state={link.state} className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl border px-2.5 py-2 ${picked ? 'border-danger/50 bg-danger/5' : sent ? 'border-success/40 bg-success/5' : 'border-border bg-surface'}`}>
      <input type="checkbox" data-testid={`report-link-pick-${link.id}`} checked={picked} onChange={(e) => onPick(e.target.checked)}
        aria-label={ar ? 'تحديد هذا الرابط للحذف' : 'Pick this link for removal'} className="h-4 w-4 shrink-0 accent-danger" />
      <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold text-text-primary">
        <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${st.dot}`} />
        {ar ? st.ar : st.en}
        <span className="text-text-muted">·</span>
        <span className="text-text-secondary">{link.mode === 'live' ? (ar ? 'أرقام مباشرة' : 'Live figures') : (ar ? 'نسخة محفوظة' : 'Saved copy')}</span>
      </span>
      <span className="flex min-w-[150px] flex-1 items-center gap-2 text-[11px] text-text-muted sm:max-w-[260px]" title={ar ? 'مرات فتح الرابط، ومنها فتح الفريق' : 'Times the link was opened, the team’s own included'}>
        <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-text-primary"><Eye size={12} aria-hidden className="text-text-muted" /><Num className="tnum">{link.view_count.toLocaleString('en-US')}</Num></span>
        <ViewsBar views={link.view_count} max={maxViews} tone={sent ? 'success' : 'brand'} />
        <span className="shrink-0 whitespace-nowrap">{when ? (ar ? `آخر فتح ${when}` : `last ${when}`) : (ar ? 'لم يُفتح' : 'never opened')}</span>
      </span>
      <span className="ms-auto flex items-center gap-1">
        <button
          type="button"
          data-testid={`report-link-sent-${link.id}`}
          aria-pressed={sent}
          onClick={() => actions.markShared(r, link.id, !sent)}
          title={sent ? (ar ? 'هذا الرابط عند العميل — اضغط لإلغاء التحديد' : 'The client holds this link — press to unmark') : (ar ? 'حدّده كالرابط المرسل للعميل' : 'Mark it as the link sent to the client')}
          className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-bold ${sent ? 'border-success bg-success/10 text-success' : 'border-border text-text-muted hover:bg-surface-hover hover:text-text-primary'}`}
        >
          {sent ? <Check size={12} aria-hidden /> : <Send size={12} aria-hidden />}
          {sent ? (ar ? 'عند العميل' : 'With client') : (ar ? 'أُرسل للعميل؟' : 'Sent?')}
        </button>
        <button type="button" data-testid={`report-link-copy-${link.id}`} onClick={() => actions.copyLink(r, link.id)} disabled={link.state !== 'active'}
          title={ar ? 'نسخ عنوان هذا الرابط' : 'Copy this link’s address'}
          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-border text-text-secondary hover:bg-surface-hover hover:text-text-primary disabled:opacity-40">
          <Copy size={13} aria-hidden /><span className="sr-only">{ar ? 'نسخ' : 'Copy'}</span>
        </button>
        <button type="button" data-testid={`report-link-open-${link.id}`} onClick={() => actions.openLink(r, link.id)} disabled={link.state !== 'active'}
          title={ar ? 'فتح الرابط كما يراه العميل' : 'Open the link as the client sees it'}
          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-border text-text-secondary hover:bg-surface-hover hover:text-text-primary disabled:opacity-40">
          <ExternalLink size={13} aria-hidden /><span className="sr-only">{ar ? 'فتح' : 'Open'}</span>
        </button>
      </span>
    </li>
  )
}

const FORM: Record<string, { ar: string; en: string }> = {
  executive_summary: { ar: 'ملخص', en: 'Summary' },
  detailed: { ar: 'تفصيلي', en: 'Detailed' },
}

const MENU_ITEM = 'flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-sm font-semibold text-text-primary hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-50'

/**
 * REPORTS-BY-CLIENT-001, corrected by the Owner 2026-12-24 21:36 «خلها على هيئة جدول افضل وليست مربعات»: the reports as a table,
 * one row each. What a row answers at a glance: which report, which period, whether it has a link and whether the client holds it,
 * how often it was opened — and the actions in the order they are done. A report's links open under its row.
 * Below 768px the rows stack (`.stack-rows`), so a phone never scrolls sideways.
 */
export function ReportLibraryTable({ rows, linksOf, linksKnown, ar, actions, exportSlot, picked, onPick, pickedLinks, onPickLinks }: {
  rows: ReportRow[]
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
  const allLinks = rows.flatMap((r) => linksOf(r.id).map((l) => ({ r, l })))
  const maxLinkViews = Math.max(0, ...allLinks.map(({ l }) => l.view_count))
  const reportViews = (r: ReportRow) => linksOf(r.id).reduce((n, l) => n + l.view_count, 0)
  const maxReportViews = Math.max(0, ...rows.map(reportViews))
  const unused = allLinks.filter(({ l }) => isUnusedLink(l)).map(({ r, l }) => linkKey(r.id, l.id))
  const pickLink = (key: string, on: boolean) => onPickLinks(on ? [...new Set([...pickedLinks, key])] : pickedLinks.filter((k) => k !== key))
  const all = rows.length > 0 && rows.every((r) => picked.includes(r.id))
  const th = 'px-3 py-2.5 text-start text-xs font-semibold text-text-muted'

  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-surface" data-testid="reports-library">
      {linksKnown && unused.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2 text-xs" data-testid="reports-unused-links">
          <span className="text-text-secondary">
            {ar ? <>روابط غير مستخدمة: <Num className="tnum font-bold text-text-primary">{unused.length}</Num> (ما انفتحت أو موقوفة، وليست عند العميل)</> : <>Unused links: <Num className="tnum font-bold text-text-primary">{unused.length}</Num> (never opened or off, and not with the client)</>}
          </span>
          <button type="button" data-testid="reports-pick-unused-links" onClick={() => onPickLinks([...new Set([...pickedLinks, ...unused])])}
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-border px-2 font-semibold text-text-secondary hover:bg-surface-hover hover:text-text-primary">
            <Check size={12} aria-hidden /> {ar ? 'حدّدها للحذف' : 'Pick them for removal'}
          </button>
        </div>
      )}
      <div className="overflow-x-auto max-md:overflow-visible">
        <table className="stack-rows w-full min-w-[1040px] text-sm">
          <thead>
            <tr className="border-b border-border bg-surface-secondary/50">
              <th data-col="actions" className="w-10 px-3 py-2.5 text-start">
                <input type="checkbox" aria-label={ar ? 'تحديد كل التقارير' : 'Select every report'} data-testid="reports-pick-all" checked={all}
                  onChange={(e) => onPick(e.target.checked ? rows.map((r) => r.id) : [])} className="h-4 w-4 accent-brand-600" />
              </th>
              <th className={th}>{ar ? 'التقرير' : 'Report'}</th>
              <th className={th}>{ar ? 'الفترة' : 'Period'}</th>
              <th className={th}>{ar ? 'الروابط' : 'Links'}</th>
              <th className={th}>{ar ? 'الفتحات' : 'Opens'}</th>
              <th data-col="actions" className={`${th} text-end`}>{ar ? 'الإجراءات' : 'Actions'}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const links = linksOf(r.id)
              const live = links.filter((l) => l.state === 'active')
              const paused = links.filter((l) => l.state !== 'active')
              const sent = sentLink(links)
              const ready = r.status === 'completed'
              const rolling = r.config?.period_mode === 'rolling'
              const form = FORM[r.form ?? ''] ?? null
              const drill = r.config?.breakdowns?.pdf?.platform_drilldown === true
              const views = links.reduce((n, l) => n + l.view_count, 0)
              const lastOpened = links.map((l) => l.last_viewed_at).filter((x): x is string => x !== null).sort().pop() ?? null
              const isOpen = open === r.id
              const failed = [...r.exports].reverse().find((e) => e.status === 'failed')
              const toggle = () => setOpen(isOpen ? null : r.id)

              return (
                <Fragment key={r.id}>
                  <tr data-testid={`report-row-${r.id}`} className={`border-b border-border align-middle hover:bg-surface-secondary/40 ${isOpen ? 'bg-surface-secondary/40' : ''}`}>
                    <td className="w-10 px-3 py-3">
                      <input type="checkbox" aria-label={ar ? `تحديد «${r.name}»` : `Select “${r.name}”`} data-testid="reports-pick" checked={picked.includes(r.id)}
                        onChange={(e) => onPick(e.target.checked ? [...picked, r.id] : picked.filter((id) => id !== r.id))} className="h-4 w-4 accent-brand-600" />
                    </td>
                    <td className="min-w-[200px] max-w-[240px] px-3 py-3">
                      <button type="button" onClick={() => actions.open(r)} data-testid="report-card" className="text-start">
                        <span className="line-clamp-2 break-words font-bold text-text-primary hover:text-brand-600" title={r.name}>{r.name}</span>
                      </button>
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        {form && <span className={CHIP}>{ar ? form.ar : form.en}</span>}
                        {r.status !== 'completed' && (
                          <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${r.status === 'failed' ? 'bg-danger/10 text-danger' : 'bg-surface-secondary text-text-secondary'}`}>
                            {r.status === 'processing' && <Loader2 size={11} className="animate-spin" aria-hidden />}
                            {r.is_draft ? (ar ? 'مسودة' : 'Draft') : r.status === 'failed' ? (ar ? 'تعذّر الإنشاء' : 'Failed') : (ar ? 'جارٍ الإنشاء' : 'Generating')}
                          </span>
                        )}
                      </div>
                      {failed && (
                        <p data-testid={`export-failure-note-${r.id}`} className="mt-1 break-words text-xs leading-snug text-danger">
                          {`${failed.format.toUpperCase()}: ${exportFailureCopy(failed.failure_reason, ar)}`}
                        </p>
                      )}
                    </td>
                    <td data-label={ar ? 'الفترة' : 'Period'} className="px-3 py-3 text-text-secondary" data-testid={`report-period-mode-${r.id}`}>
                      {rolling ? (
                        <span className="text-xs">
                          <span className="font-semibold text-text-primary">{ar ? 'متحرك' : 'Rolling'}</span>
                          {r.period.from && <> {ar ? 'من' : 'from'} <Num className="tnum">{fmtDate(r.period.from)}</Num></>}
                          <span className="block text-[11px] text-text-muted">{ar ? 'يتحدث تلقائيًا' : 'updates itself'}</span>
                        </span>
                      ) : r.period.from && r.period.to ? (
                        <Num className="tnum whitespace-nowrap text-xs"><PeriodText from={r.period.from} to={r.period.to} /></Num>
                      ) : '—'}
                    </td>
                    <td data-label={ar ? 'الروابط' : 'Links'} className="px-3 py-3">
                      {r.is_draft ? <span className="text-xs text-text-muted">—</span> : !linksKnown ? null : links.length === 0 ? (
                        ready ? (
                          <button type="button" data-testid={`report-new-link-empty-${r.id}`} onClick={() => actions.manageLinks(r)} className={ACTION}>
                            <Plus size={13} aria-hidden /> {ar ? 'إنشاء رابط' : 'Create a link'}
                          </button>
                        ) : <span className="text-xs text-text-muted">{ar ? 'بعد اكتمال التقرير' : 'Once the report is complete'}</span>
                      ) : (
                        <button type="button" data-testid={`report-links-toggle-${r.id}`} aria-expanded={isOpen} onClick={toggle}
                          className="inline-flex items-center gap-1.5 rounded-lg px-1.5 py-1 text-xs font-semibold text-text-primary hover:bg-surface-hover">
                          {live.length > 0 && <span className="inline-flex items-center gap-1"><span aria-hidden className="h-2 w-2 rounded-full bg-success" /><Num className="tnum">{live.length}</Num> {ar ? 'فعّال' : 'active'}</span>}
                          {paused.length > 0 && <span className="inline-flex items-center gap-1 text-text-muted"><span aria-hidden className="h-2 w-2 rounded-full bg-warning" /><Num className="tnum">{paused.length}</Num> {ar ? 'موقوف' : 'off'}</span>}
                          <ChevronDown size={13} aria-hidden className={`text-text-muted transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                        </button>
                      )}
                      {(() => {
                        const n = links.filter((l) => pickedLinks.includes(linkKey(r.id, l.id))).length
                        return n > 0 ? <span className="mt-1 block text-[11px] font-semibold text-danger"><Num className="tnum">{n}</Num> {ar ? 'محدد للحذف' : 'picked for removal'}</span> : null
                      })()}
                      {!r.is_draft && linksKnown && <div className="mt-1.5">
                      {sent ? (
                        <button type="button" data-testid={`report-sent-quick-${r.id}`} aria-pressed onClick={toggle}
                          title={ar ? 'الرابط اللي عند العميل — اضغط لعرض الروابط' : 'The link the client holds — press to see the links'}
                          className="inline-flex h-7 items-center gap-1 rounded-lg border border-success bg-success/10 px-2 text-[11px] font-bold text-success">
                          <Check size={12} aria-hidden /> {ar ? 'عند العميل' : 'With client'}
                        </button>
                      ) : live.length === 1 ? (
                        <button type="button" data-testid={`report-sent-quick-${r.id}`} aria-pressed={false} onClick={() => actions.markShared(r, live[0].id, true)}
                          title={ar ? 'حدّد رابطه الفعّال كالرابط المرسل للعميل' : 'Mark its active link as the one sent to the client'}
                          className="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-lg border border-border px-2 text-[11px] font-bold text-text-muted hover:bg-surface-hover hover:text-text-primary">
                          <Send size={12} aria-hidden /> {ar ? 'أُرسل للعميل؟' : 'Sent?'}
                        </button>
                      ) : live.length > 1 ? (
                        <button type="button" data-testid={`report-sent-quick-${r.id}`} aria-pressed={false} onClick={() => setOpen(r.id)}
                          className="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-lg border border-border px-2 text-[11px] font-bold text-text-muted hover:bg-surface-hover hover:text-text-primary">
                          <Send size={12} aria-hidden /> {ar ? 'حدّد الرابط' : 'Pick the link'}
                        </button>
                      ) : null}
                      </div>}
                    </td>
                    <td data-label={ar ? 'الفتحات' : 'Opens'} className="px-3 py-3">
                      {links.length > 0 ? (
                        <span className="flex w-full min-w-[110px] max-w-[160px] flex-col gap-1 text-xs" title={ar ? 'مرات فتح روابط التقرير، ومنها فتح الفريق' : 'Opens of the report’s links, the team’s own included'}>
                          <span className="inline-flex items-center gap-1 font-semibold text-text-primary"><Eye size={12} aria-hidden className="text-text-muted" /><Num className="tnum">{views.toLocaleString('en-US')}</Num></span>
                          <ViewsBar views={views} max={maxReportViews} tone={sent ? 'success' : 'brand'} />
                          <span className="text-[11px] text-text-muted">{lastOpened ? (ar ? `آخر فتح ${openedWhen(lastOpened, ar)}` : `last ${openedWhen(lastOpened, ar)}`) : (ar ? 'لم يُفتح' : 'never opened')}</span>
                        </span>
                      ) : <span className="text-xs text-text-muted">—</span>}
                    </td>
                    <td data-col="actions" className="px-3 py-3">
                      <div className="flex items-center justify-end gap-1.5 max-md:flex-wrap max-md:justify-start" data-testid={`report-card-actions-${r.id}`}>
                        {r.is_draft ? (
                          <button type="button" data-testid={`report-draft-continue-${r.id}`} onClick={() => actions.open(r)} className={PRIMARY}>
                            <Pencil size={13} aria-hidden /> {ar ? 'متابعة تحرير المسودة' : 'Continue editing draft'}
                          </button>
                        ) : (
                          <>
                            {!(linksKnown && live.length === 0) && (
                              <button type="button" data-testid={`report-copy-link-${r.id}`}
                                onClick={() => actions.copyLink(r, sent?.state === 'active' ? sent.id : live.length === 1 ? live[0].id : undefined)}
                                title={ar ? 'نسخ رابط العميل كما هو — لا يُنشأ رابط جديد' : 'Copy the client’s link as it is — no new link is made'}
                                className={PRIMARY}>
                                <Copy size={13} aria-hidden /> {ar ? 'نسخ الرابط' : 'Copy link'}
                              </button>
                            )}
                            <button type="button" data-testid={`report-duplicate-${r.id}`} onClick={() => actions.duplicate(r)} className={ACTION}
                              title={ar ? 'تكرار لفترة جديدة: نسخة مستقلة من هذا التقرير تختار لها فترة جديدة، ثم رابطها' : 'Duplicate for a new period: an independent copy, then its link'}>
                              <CopyPlus size={13} aria-hidden /> {ar ? 'تكرار' : 'Duplicate'}
                            </button>
                            <button type="button" data-testid={`report-edit-original-${r.id}`} onClick={() => actions.editOriginal(r)} className={ACTION}
                              title={ar ? 'تعديل هذا التقرير نفسه — رابطه المُرسَل يبقى كما هو' : 'Edit this same report — the link already sent stays the same'}>
                              <Pencil size={13} aria-hidden /> {ar ? 'تعديل الأصل' : 'Edit original'}
                            </button>
                            {ready && (
                              <HoverMenu
                                testid={`report-export-menu-${r.id}`}
                                summaryTestid={`report-export-open-${r.id}`}
                                label={ar ? 'تصدير' : 'Export'}
                                width={300}
                                summaryClassName={ACTION}
                                summary={<><Download size={13} aria-hidden /> {ar ? 'تصدير' : 'Export'}</>}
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
                              </HoverMenu>
                            )}
                          </>
                        )}
                        <HoverMenu
                          testid={`report-more-menu-${r.id}`}
                          summaryTestid={`report-more-open-${r.id}`}
                          label={ar ? 'المزيد' : 'More'}
                          width={250}
                          chevron={false}
                          summaryClassName={`${ACTION} w-8 justify-center px-0`}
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
                              <div className="px-3 py-1.5"><ReportVersionHistory report={r} /></div>
                              {ready && (
                                <button type="button" data-testid={`report-send-${r.id}`} title={ar ? 'الإرسال بالبريد غير متاح' : 'Email sending is not available'} onClick={() => { close(); actions.send(r) }} className={`${MENU_ITEM} text-text-muted`}>
                                  <Send size={14} aria-hidden /> {ar ? 'الإرسال بالبريد (غير متاح)' : 'Send by email (not available)'}
                                </button>
                              )}
                              <button type="button" data-testid={`report-delete-${r.id}`} onClick={() => { close(); actions.remove(r) }} className={`${MENU_ITEM} text-danger`}>
                                <Trash2 size={14} aria-hidden /> {ar ? 'حذف التقرير' : 'Delete report'}
                              </button>
                            </div>
                          )}
                        </HoverMenu>
                      </div>
                    </td>
                  </tr>
                  {isOpen && links.length > 0 && (
                    <tr className="border-b border-border bg-surface-secondary/30" data-testid={`report-links-${r.id}`}>
                      <td colSpan={6} className="px-3 pb-3 pt-1 md:ps-14">
                        <ul className="flex flex-col gap-1.5">
                          {links.map((l) => (
                            <LinkLine key={l.id} r={r} link={l} ar={ar} actions={actions} maxViews={maxLinkViews}
                              picked={pickedLinks.includes(linkKey(r.id, l.id))} onPick={(on) => pickLink(linkKey(r.id, l.id), on)} />
                          ))}
                        </ul>
                        <button type="button" data-testid={`report-manage-links-${r.id}`} onClick={() => actions.manageLinks(r)}
                          className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline">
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
    </div>
  )
}

const FILTERS: Array<{ key: LibraryFilter; ar: string; en: string; always?: boolean }> = [
  { key: 'all', ar: 'الكل', en: 'All', always: true },
  { key: 'shared', ar: 'عند العميل', en: 'With the client', always: true },
  { key: 'linked', ar: 'لها رابط فعّال', en: 'Has an active link', always: true },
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
    <div role="group" aria-label={ar ? 'تصنيف التقارير' : 'Report groups'} className="flex flex-wrap gap-1.5" data-testid="reports-groups">
      {FILTERS.map((f) => {
        const n = rows.filter((r) => inFilter(r, linksOf(r.id), f.key)).length
        if (!f.always && n === 0) return null
        const on = value === f.key
        return (
          <button key={f.key} type="button" aria-pressed={on} data-testid={`reports-group-${f.key}`} onClick={() => onChange(f.key)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold ${on ? 'border-brand-600 bg-brand-600 text-white' : 'border-border text-text-secondary hover:bg-surface-hover hover:text-text-primary'}`}>
            {ar ? f.ar : f.en}
            <Num className={`tnum rounded-full px-1.5 text-[11px] ${on ? 'bg-white/20' : 'bg-surface-secondary'}`}>{n.toLocaleString('en-US')}</Num>
          </button>
        )
      })}
    </div>
  )
}
