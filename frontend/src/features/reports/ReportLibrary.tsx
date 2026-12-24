import type { ReactNode } from 'react'
import { CalendarRange, Check, Copy, CopyPlus, Download, ExternalLink, Eye, Layers, Link2, Loader2, MoreHorizontal, Pencil, Plus, RefreshCw, Send, Settings2, Trash2 } from 'lucide-react'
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
 * The page was a table of twenty reports with eleven controls a row, and a report's links lived one dialog away. Here a report is a
 * card: what it covers, its links stated one per line (live or fixed, opened how often and when, marked as the one the client holds),
 * and the four things done with it in the order they are done — copy the link, make another link, copy it for a new period, export.
 * Everything that was on the row is still on the card; the rarely used part sits under «المزيد».
 */

export type LibraryFilter = 'all' | 'shared' | 'linked' | 'nolink' | 'draft' | 'attention'

const hasActive = (links: ReportLinkSummary[]) => links.some((l) => l.state === 'active')
const sharedLink = (links: ReportLinkSummary[]) => links.find((l) => l.shared_with_client_at !== null && l.state === 'active') ?? links.find((l) => l.shared_with_client_at !== null) ?? null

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
  const rank = (r: ReportRow) => (sharedLink(linksOf(r.id)) ? 0 : hasActive(linksOf(r.id)) ? 1 : r.is_draft ? 3 : 2)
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

function LinkLine({ r, link, ar, actions }: { r: ReportRow; link: ReportLinkSummary; ar: boolean; actions: LibraryActions }) {
  const sent = link.shared_with_client_at !== null
  const when = openedWhen(link.last_viewed_at, ar)
  const st = STATE[link.state]

  return (
    <li data-testid={`report-link-${link.id}`} data-state={link.state} className={`flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-xl border px-2.5 py-2 ${sent ? 'border-success/40 bg-success/5' : 'border-border bg-surface-secondary/40'}`}>
      <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold text-text-primary">
        <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${st.dot}`} />
        {ar ? st.ar : st.en}
        <span className="text-text-muted">·</span>
        <span className="text-text-secondary">{link.mode === 'live' ? (ar ? 'أرقام مباشرة' : 'Live figures') : (ar ? 'نسخة محفوظة' : 'Saved copy')}</span>
      </span>
      <span className="inline-flex items-center gap-1 text-[11px] text-text-muted" title={ar ? 'مرات فتح الرابط، ومنها فتح الفريق' : 'Times the link was opened, the team’s own included'}>
        <Eye size={12} aria-hidden /> <Num className="tnum">{link.view_count.toLocaleString('en-US')}</Num>
        {when && <><span>·</span><span>{ar ? `آخر فتح ${when}` : `last opened ${when}`}</span></>}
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

export function ReportLibraryCard({ r, links, linksKnown, ar, actions, exportSlot, picked, onPick }: {
  r: ReportRow
  links: ReportLinkSummary[]
  /** The links were read. Until then a card says nothing about them and keeps «نسخ الرابط» open (it asks the server itself). */
  linksKnown: boolean
  ar: boolean
  actions: LibraryActions
  /** The export chips, drawn by the page (their states and retries live there). */
  exportSlot: ReactNode
  picked: boolean
  onPick: (on: boolean) => void
}) {
  const rolling = r.config?.period_mode === 'rolling'
  const live = links.filter((l) => l.state === 'active')
  const sent = sharedLink(links)
  const shown = links.slice(0, 3)
  const form = FORM[r.form ?? ''] ?? null
  const drill = r.config?.breakdowns?.pdf?.platform_drilldown === true
  const ready = r.status === 'completed'

  return (
    <article data-testid={`report-library-card-${r.id}`} className={`flex min-w-0 flex-col gap-3 rounded-2xl border bg-surface p-4 ${sent ? 'border-success/40' : 'border-border'}`}>
      <div className="flex items-start gap-2">
        <input type="checkbox" aria-label={ar ? `تحديد «${r.name}»` : `Select “${r.name}”`} data-testid="reports-pick" checked={picked} onChange={(e) => onPick(e.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-brand-600" />
        <button type="button" onClick={() => actions.open(r)} data-testid="report-card" className="min-w-0 flex-1 text-start">
          <span className="line-clamp-2 break-words font-bold text-text-primary hover:text-brand-600" title={r.name}>{r.name}</span>
        </button>
        {r.status !== 'completed' && (
          <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${r.status === 'failed' ? 'bg-danger/10 text-danger' : 'bg-surface-secondary text-text-secondary'}`}>
            {r.status === 'processing' && <Loader2 size={11} className="animate-spin" aria-hidden />}
            {r.is_draft ? (ar ? 'مسودة' : 'Draft') : r.status === 'failed' ? (ar ? 'تعذّر الإنشاء' : 'Failed') : (ar ? 'جارٍ الإنشاء' : 'Generating')}
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {/* A rolling report reads from its start to today; a fixed one is its two dates. */}
        {rolling ? (
          <span className={CHIP} data-testid={`report-period-mode-${r.id}`}>
            <CalendarRange size={12} aria-hidden />
            {ar ? 'متحرك' : 'Rolling'}{r.period.from && <> {ar ? 'من' : 'from'} <Num className="tnum">{fmtDate(r.period.from)}</Num></>} {ar ? '· يتحدث تلقائيًا' : '· updates itself'}
          </span>
        ) : (
          <>
            {r.period.from && r.period.to && (
              <span className={CHIP}><CalendarRange size={12} aria-hidden /><Num className="tnum"><PeriodText from={r.period.from} to={r.period.to} /></Num></span>
            )}
            <span className={CHIP} data-testid={`report-period-mode-${r.id}`}>{ar ? 'فترة ثابتة' : 'Fixed period'}</span>
          </>
        )}
        {form && <span className={CHIP}>{ar ? form.ar : form.en}</span>}
        {r.created_at && <span className="text-[11px] text-text-muted">{ar ? 'أُنشئ' : 'Created'} <Num className="tnum">{fmtDate(r.created_at)}</Num></span>}
      </div>

      {r.status === 'failed' && r.error && <p className="break-words text-xs text-danger">{r.error}</p>}
      {/* A failed EXPORT, said in words an operator can act on — the chip beside it turns red and retries. */}
      {(() => {
        const worst = [...r.exports].reverse().find((e) => e.status === 'failed')
        return worst ? (
          <p data-testid={`export-failure-note-${r.id}`} className="break-words text-xs leading-snug text-danger">
            {`${worst.format.toUpperCase()}: ${exportFailureCopy(worst.failure_reason, ar)}`}
          </p>
        ) : null
      })()}

      {!r.is_draft && linksKnown && (
        links.length === 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-border px-3 py-2">
            <span className="text-xs text-text-muted">
              {ready ? (ar ? 'لا يوجد رابط لهذا التقرير بعد.' : 'This report has no link yet.') : (ar ? 'يُنشأ رابطه حين يكتمل التقرير.' : 'Its link is made once the report is complete.')}
            </span>
            {ready && (
              <button type="button" data-testid={`report-new-link-empty-${r.id}`} onClick={() => actions.manageLinks(r)} className={ACTION}>
                <Plus size={13} aria-hidden /> {ar ? 'إنشاء رابط' : 'Create a link'}
              </button>
            )}
          </div>
        ) : (
          <ul className="flex flex-col gap-1.5" data-testid={`report-links-${r.id}`}>
            {shown.map((l) => <LinkLine key={l.id} r={r} link={l} ar={ar} actions={actions} />)}
            <li className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1">
              <button type="button" data-testid={`report-manage-links-${r.id}`} onClick={() => actions.manageLinks(r)} className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline">
                <Settings2 size={12} aria-hidden /> {ar ? 'إعدادات الروابط' : 'Link settings'}
              </button>
              {links.length > shown.length && (
                <span className="text-[11px] text-text-muted">{ar ? `و${links.length - shown.length} روابط أخرى هناك` : `and ${links.length - shown.length} more there`}</span>
              )}
            </li>
          </ul>
        )
      )}

      {ready && !r.is_draft && (
        <div className="mt-auto flex flex-wrap items-center gap-1.5" data-testid={`report-exports-${r.id}`}>
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-text-muted"><Download size={12} aria-hidden /> {ar ? 'تصدير' : 'Export'}</span>
          {exportSlot}
          <button type="button" data-testid={`pdf-drilldown-${r.id}`} aria-pressed={drill} onClick={() => actions.toggleDrilldown(r, !drill)}
            title={ar ? (drill ? 'ملف PDF يتضمن تفصيل كل منصة — اضغط للإيقاف، ثم أعد التصدير' : 'إضافة تفصيل كل منصة إلى ملف PDF — ثم أعد التصدير') : (drill ? 'The PDF includes each platform in detail — click to turn off, then export again' : 'Add each platform in detail to the PDF — then export again')}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-semibold hover:bg-surface-hover ${drill ? 'border-brand-500 text-brand-600' : 'border-border text-text-muted'}`}>
            <Layers size={12} aria-hidden /> {ar ? 'تفصيل المنصات' : 'Platform detail'}
          </button>
        </div>
      )}

      <div className={`flex flex-wrap items-center gap-1.5 border-t border-border pt-3 ${ready && !r.is_draft ? '' : 'mt-auto'}`} data-testid={`report-card-actions-${r.id}`}>
        {r.is_draft ? (
          <button type="button" data-testid={`report-draft-continue-${r.id}`} onClick={() => actions.open(r)} className={PRIMARY}>
            <Pencil size={13} aria-hidden /> {ar ? 'متابعة تحرير المسودة' : 'Continue editing draft'}
          </button>
        ) : (
          <>
            {/* Hidden, not greyed, when the report has no link to copy: the card's empty line already offers to make one. */}
            {!(linksKnown && live.length === 0) && (
              <button type="button" data-testid={`report-copy-link-${r.id}`}
                onClick={() => actions.copyLink(r, sent?.state === 'active' ? sent.id : live.length === 1 ? live[0].id : undefined)}
                title={ar ? 'نسخ رابط العميل كما هو — لا يُنشأ رابط جديد' : 'Copy the client’s link as it is — no new link is made'}
                className={PRIMARY}>
                <Copy size={13} aria-hidden /> {ar ? 'نسخ الرابط' : 'Copy link'}
              </button>
            )}
            {ready && (
              <button type="button" data-testid={`report-new-link-${r.id}`} onClick={() => actions.manageLinks(r)} className={ACTION}
                title={ar ? 'رابط آخر لهذا التقرير بإعدادات أو مدة مختلفة' : 'Another link to this report, with other settings or expiry'}>
                <Link2 size={13} aria-hidden /> {ar ? 'رابط جديد' : 'New link'}
              </button>
            )}
            <button type="button" data-testid={`report-duplicate-${r.id}`} onClick={() => actions.duplicate(r)} className={ACTION}
              title={ar ? 'نسخة مستقلة من هذا التقرير تختار لها فترة جديدة، ثم رابطها' : 'An independent copy for a new period, then its link'}>
              <CopyPlus size={13} aria-hidden /> {ar ? 'تكرار لفترة جديدة' : 'Duplicate for a new period'}
            </button>
            <button type="button" data-testid={`report-edit-original-${r.id}`} onClick={() => actions.editOriginal(r)} className={ACTION}
              title={ar ? 'تعديل هذا التقرير نفسه — رابطه المُرسَل يبقى كما هو' : 'Edit this same report — the link already sent stays the same'}>
              <Pencil size={13} aria-hidden /> {ar ? 'تعديل الأصل' : 'Edit original'}
            </button>
          </>
        )}
        <HoverMenu
          testid={`report-more-menu-${r.id}`}
          summaryTestid={`report-more-open-${r.id}`}
          label={ar ? 'المزيد' : 'More'}
          width={240}
          chevron={false}
          summaryClassName={`${ACTION} ms-auto`}
          summary={<><MoreHorizontal size={14} aria-hidden /><span className="sr-only">{ar ? 'المزيد' : 'More'}</span></>}
        >
          {(close) => (
            <div className="flex flex-col p-1">
              {!r.is_draft && (
                <button type="button" data-testid={`report-regenerate-${r.id}`} onClick={() => { close(); actions.regenerate(r) }} className="flex items-center gap-2 rounded-lg px-3 py-2 text-start text-sm font-semibold text-text-primary hover:bg-surface-hover">
                  <RefreshCw size={14} aria-hidden /> {ar ? 'إعادة الإنشاء' : 'Regenerate'}
                </button>
              )}
              <div className="px-3 py-1.5"><ReportVersionHistory report={r} /></div>
              {ready && (
                <button type="button" data-testid={`report-send-${r.id}`} title={ar ? 'الإرسال بالبريد غير متاح' : 'Email sending is not available'} onClick={() => { close(); actions.send(r) }} className="flex items-center gap-2 rounded-lg px-3 py-2 text-start text-sm font-semibold text-text-muted hover:bg-surface-hover">
                  <Send size={14} aria-hidden /> {ar ? 'الإرسال بالبريد (غير متاح)' : 'Send by email (not available)'}
                </button>
              )}
              <button type="button" data-testid={`report-delete-${r.id}`} onClick={() => { close(); actions.remove(r) }} className="flex items-center gap-2 rounded-lg px-3 py-2 text-start text-sm font-semibold text-danger hover:bg-surface-hover">
                <Trash2 size={14} aria-hidden /> {ar ? 'حذف التقرير' : 'Delete report'}
              </button>
            </div>
          )}
        </HoverMenu>
      </div>
    </article>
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
