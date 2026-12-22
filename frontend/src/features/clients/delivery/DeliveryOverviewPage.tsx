import { AgencyFit, FitPanel, useFitCompact } from '@/components/fit/AgencyFit'
import { FitPaged } from '@/components/fit/FitPaged'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useAgencyListScope } from '@/features/agency/scopeAddress'
import { ArrowLeft, ArrowRight, CalendarClock, FileText, Receipt, Target } from 'lucide-react'
import { Num } from '@/components/ui/Num'
import { Badge } from '@/components/ui/Badge'
import { PageIntro } from '@/components/ui/PageIntro'
import { QueryFailure } from '@/components/ui/QueryFailure'
import { money } from '@/features/analytics/format'
import { fmtDateTime } from '@/lib/datetime'
import { useUi } from '@/stores/ui'
import { DELIVERY_LABEL } from '@/features/reports/scheduleDeliveryWords'
import { getDeliveryOverview, type DeliveryOverviewRow, type NextAction } from './deliveryApi'
import { formatPeriodRange } from '@/lib/period/formatPeriodLabel'

/**
 * DELIV-DASH-001 — every client's weekly delivery and billing on one screen.
 *
 * Built for the question an agency asks on a Monday: «who needs something from me?». Each row says where
 * this client's week stands, where their invoice stands, and the single next step — loudest first. It
 * reads the delivery and billing engines' own states and stores nothing; money is shown per client in the
 * invoice's own currency and never added across clients.
 */
const ACTION: Record<NextAction, { ar: string; en: string }> = {
  prepare_pack: { ar: 'جهّز تسليم الأسبوع الماضي', en: 'Prepare last week’s delivery' },
  review_pack: { ar: 'راجع التوصيات والتقرير', en: 'Review the report and recommendations' },
  approve_pack: { ar: 'اعتمد الحزمة', en: 'Approve the pack' },
  send_pack: { ar: 'أرسل الحزمة للعميل', en: 'Send the pack to the client' },
  follow_up_payment: { ar: 'تابع السداد مع العميل', en: 'Follow up the payment' },
  none: { ar: 'لا شيء مطلوب', en: 'Nothing needed' },
}

const PACK = { draft: { ar: 'مسودة', en: 'Draft' }, approved: { ar: 'معتمدة', en: 'Approved' }, sent: { ar: 'أُرسلت', en: 'Sent' } } as const

const INVOICE: Record<string, { ar: string; en: string }> = {
  issued: { ar: 'صادرة', en: 'Issued' }, sent: { ar: 'مُرسلة', en: 'Sent' }, due: { ar: 'مستحقة', en: 'Due' },
  overdue: { ar: 'متأخرة', en: 'Overdue' }, partially_paid: { ar: 'مدفوعة جزئيًا', en: 'Part paid' }, paid: { ar: 'مدفوعة', en: 'Paid' },
}

const RANK = { urgent: 0, attention: 1, ok: 2 } as const

/** «المطلوب» in the client's colour: urgent red, needs attention amber, nothing needed green. */
const REQUIRED: Record<DeliveryOverviewRow['visual'], string> = { urgent: 'bg-danger', attention: 'bg-warning', ok: 'bg-success' }

/* Two cards a row from 1280 px; an odd last card spans the row, so no cell is left empty. */
const LIST = 'grid grid-cols-1 gap-3 xl:grid-cols-2 xl:[&>*:last-child:nth-child(odd)]:col-span-2'


export function DeliveryOverviewPage() {
  const ar = useUi((s) => s.locale) === 'ar'
  const q = useQuery({ queryKey: ['delivery', 'overview'], queryFn: getDeliveryOverview })
  const { clientId } = useAgencyListScope()
  const rows = (q.data ?? []).filter((r) => clientId === null || String(r.client_id) === clientId).sort((a, b) => RANK[a.visual] - RANK[b.visual] || a.client.localeCompare(b.client))

  return (
    <AgencyFit className="space-y-5" testid="delivery-fit">
      <PageIntro
        title={ar ? 'الجدولة' : 'Delivery'}
        purpose={ar ? 'حالة تقرير كل عميل وفاتورته، والخطوة التالية المطلوبة منك.' : 'Where each client’s report and invoice stand, and the next step for you.'}
      />

      {q.isError ? (
        <QueryFailure error={q.error} ar={ar} onRetry={() => void q.refetch()} fallbackTitle={ar ? 'تعذّر تحميل التسليم الدوري' : 'Could not load the periodic delivery'} />
      ) : q.isLoading ? (
        <div className="h-40 animate-pulse rounded-2xl bg-surface-secondary" />
      ) : rows.length === 0 ? (
        <p className="rounded-2xl border border-border bg-surface p-8 text-center text-sm text-text-muted">{ar ? 'لا عملاء نشطون بعد.' : 'No active clients yet.'}</p>
      ) : (
        <FitPanel>
          <FitPaged
            items={rows}
            itemHeight={200}
            columns={2}
            listClassName={LIST}
            rowKey={(r) => r.client_id}
            render={(r) => <Row r={r} ar={ar} />}
            ar={ar}
            testid="delivery-overview"
            fallback={(items) => (
              <ul className={LIST} data-testid="delivery-overview">
                {items.map((r) => <Row key={r.client_id} r={r} ar={ar} inList />)}
              </ul>
            )}
          />
        </FitPanel>
      )}
    </AgencyFit>
  )
}

/**
 * DELIVERY-CARDS-001 (Owner, 2026-12-21: «ابي بكل النظام والاجزاء بنفس المنطق بشكل واضح») — each client's week is a card in the
 * alert and rule cards' logic instead of a four-column row: the client and its pack at the head, then «ماذا حدث» — the report and
 * the invoice, each on its own line — an arrow, and «المطلوب» in the client's colour (the one next step), then the schedules and
 * the way into the client. The same readings the row carried; money stays per client in its invoice's currency.
 */
function Row({ r, ar, inList = false }: { r: DeliveryOverviewRow; ar: boolean; inList?: boolean }) {
  const lang = ar ? 'ar' : 'en'
  const inv = r.invoice
  const action = ACTION[r.next_action]
  const sched = r.scheduled !== undefined && r.scheduled.active > 0 ? r.scheduled : null
  /* AF2 — on a fitted page a row is a fixed-height card in a paged list, not a list item of its own. */
  const compact = useFitCompact()
  const Tag = inList ? 'li' : 'div'
  const Arrow = ar ? ArrowLeft : ArrowRight

  return (
    <Tag data-testid={`delivery-row-${r.client_id}`} data-visual={r.visual} className={`@container flex min-w-0 flex-col justify-between gap-2.5 rounded-2xl border border-border bg-surface p-3.5 ${compact ? 'h-full overflow-hidden' : ''}`}>
      <header className="flex min-w-0 flex-col gap-0.5">
        <div className="flex min-w-0 items-center gap-2">
          <h3 className="min-w-0 truncate text-sm font-bold text-text-primary" title={r.client}>{r.client}</h3>
          {r.pack !== null && <Badge tone={r.pack.status === 'sent' ? 'success' : r.pack.status === 'approved' ? 'info' : 'neutral'}>{PACK[r.pack.status][lang]}</Badge>}
        </div>
        <div className="text-xs text-text-muted">
          {r.pack !== null
            ? formatPeriodRange(r.pack.period.from, r.pack.period.to, ar ? 'ar' : 'en')
            : sched === null
              ? (ar ? 'لا توجد حزمة بعد' : 'No pack yet')
              : null}
        </div>
      </header>

      {/* «ماذا حدث → المطلوب», side by side at every width, as the rule card's «إذا → إذن». */}
      <div className="flex items-stretch gap-1.5 @lg:gap-2" data-testid={`delivery-sentence-${r.client_id}`}>
        <div className="flex min-h-16 min-w-0 flex-[5] flex-col justify-center gap-1 rounded-xl bg-surface-secondary px-2.5 py-2 text-xs">
          <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <FileText size={13} aria-hidden className="shrink-0 text-text-muted" />
            <span className="font-bold text-text-muted">{ar ? 'التقرير' : 'Report'}</span>
            {r.report !== null && r.report.undecided_recommendations > 0 && (
              <span className="font-semibold text-warning">{ar ? `${r.report.undecided_recommendations} توصية بلا قرار` : `${r.report.undecided_recommendations} undecided`}</span>
            )}
            <span className="text-text-secondary">
              {r.last_viewed_at === null ? (ar ? 'لم يُفتح بعد' : 'Not opened yet') : `${ar ? 'فُتح' : 'Opened'} ${fmtDateTime(r.last_viewed_at)}`}
            </span>
            {r.evidence !== null && <span className="text-text-muted">{ar ? `إثبات: ${r.evidence}` : `Evidence: ${r.evidence}`}</span>}
          </span>
          <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <Receipt size={13} aria-hidden className="shrink-0 text-text-muted" />
            <span className="font-bold text-text-muted">{ar ? 'الفاتورة' : 'Invoice'}</span>
            {inv === null ? (
              <span className="text-text-muted">{ar ? 'لا فاتورة' : 'No invoice'}</span>
            ) : (
              <>
                <Badge tone={inv.status === 'overdue' ? 'danger' : inv.status === 'paid' ? 'success' : 'neutral'}>{(INVOICE[inv.status] ?? { ar: inv.status, en: inv.status })[lang]}</Badge>
                <span className="tnum text-sm font-bold text-text-primary"><Num>{inv.amount_due === null ? '—' : money(inv.amount_due, inv.currency)}</Num></span>
                {inv.due_date !== null && <span className="text-text-muted"><Num>{inv.due_date}</Num></span>}
              </>
            )}
          </span>
        </div>
        <span className="flex shrink-0 items-center justify-center text-text-muted" aria-hidden><Arrow size={18} strokeWidth={2.6} /></span>
        <div className={`flex min-h-16 min-w-0 flex-[4] items-center gap-2.5 rounded-xl px-2.5 py-2 text-white dark:text-slate-950 ${REQUIRED[r.visual]}`} data-testid={`delivery-required-${r.client_id}`}>
          <span className="hidden size-9 shrink-0 items-center justify-center rounded-xl bg-white/20 @lg:flex"><Target size={16} aria-hidden /></span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-xs font-bold leading-snug">{ar ? 'المطلوب' : 'Required'}</span>
            <span className="line-clamp-2 text-sm font-bold leading-tight">{action[lang]}</span>
          </span>
        </div>
      </div>

      <footer className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        {/* CONS-DELIVERY-SCHEDULED — what the client's schedules actually did, read from the schedules themselves. */}
        {sched !== null ? (
          <div data-testid={`delivery-scheduled-${r.client_id}`} className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs">
            <Badge tone="info"><CalendarClock size={12} className="inline" /> {ar ? `تقرير مجدول${sched.active > 1 ? ` ×${sched.active}` : ''}` : `Scheduled report${sched.active > 1 ? ` ×${sched.active}` : ''}`}</Badge>
            <span className="text-text-muted">
              {sched.last_run_at === null
                ? (ar ? 'لم يُرسل بعد' : 'Not run yet')
                : `${ar ? 'آخر إرسال' : 'Last run'} ${fmtDateTime(sched.last_run_at)}`}
            </span>
            {sched.next_run_at !== null && <span className="text-text-muted">{ar ? 'التالي' : 'Next'} {fmtDateTime(sched.next_run_at)}</span>}
            {Object.entries(sched.deliveries).map(([status, n]) => {
              const meta = DELIVERY_LABEL[status] ?? { ar: status, tone: 'neutral' as const }
              return <Badge key={status} tone={meta.tone}>{ar ? meta.ar : status.replace(/_/g, ' ')}: <span className="tnum">{n}</span></Badge>
            })}
          </div>
        ) : <span />}
        <Link
          to={`/agency/clients/${r.client_id}`}
          data-testid={`delivery-action-${r.client_id}`}
          className="ms-auto inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-brand-600 px-3 text-xs font-bold text-white hover:bg-brand-700"
        >
          {ar ? 'افتح العميل' : 'Open the client'}
          <ArrowRight size={13} className="rtl:rotate-180" aria-hidden />
        </Link>
      </footer>
    </Tag>
  )
}
