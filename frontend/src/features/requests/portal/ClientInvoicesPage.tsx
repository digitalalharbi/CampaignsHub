import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Receipt } from 'lucide-react'
import { listPortalInvoices, formatDate, formatMoney, type PortalInvoice } from './portalAccountApi'
import { PortalShell } from './PortalShell'
import { PortalListCeiling } from './PortalListCeiling'
import { QueryFailure } from '@/components/ui/QueryFailure'
import { usePortalGuard } from './usePortalGuard'
import { useUi } from '@/stores/ui'
import { useClientSpacePath } from './clientSpace'
import { Num } from '@/components/ui/Num'
import { PortalWorkCard, PortalStatusStrip } from './PortalWorkCards'

const COPY = {
  ar: {
    title: 'الفواتير', subtitle: 'اطّلع على فواتيرك وحالة السداد.',
    none: 'لا توجد فواتير بعد.', error: 'تعذّر تحميل الفواتير.',
    due: 'تاريخ الاستحقاق', details: 'التفاصيل',
  },
  en: {
    title: 'Invoices', subtitle: 'See your invoices and their payment status.',
    none: 'No invoices yet.', error: 'Could not load invoices.',
    due: 'Due', details: 'Details',
  },
}

export const INVOICE_STATUS: Record<string, { ar: string; en: string; tone: string }> = {
  paid: { ar: 'مدفوعة', en: 'Paid', tone: 'bg-success/15 text-success' },
  partially_paid: { ar: 'مدفوعة جزئياً', en: 'Partially paid', tone: 'bg-warning/15 text-warning' },
  unpaid: { ar: 'غير مدفوعة', en: 'Unpaid', tone: 'bg-warning/15 text-warning' },
  refunded: { ar: 'مستردّة', en: 'Refunded', tone: 'bg-surface-secondary text-text-muted' },
  void: { ar: 'ملغاة', en: 'Void', tone: 'bg-surface-secondary text-text-muted' },
}

export function invoiceStatusMeta(status: string, ar: boolean) {
  const m = INVOICE_STATUS[status] ?? { ar: status, en: status, tone: 'bg-surface-secondary text-text-muted' }
  return { label: ar ? m.ar : m.en, tone: m.tone }
}

export function ClientInvoicesPage() {
  const ar = useUi((s) => s.locale) === 'ar'
  const t = ar ? COPY.ar : COPY.en
  const q = useQuery({ queryKey: ['client', 'invoices'], queryFn: listPortalInvoices, retry: false })
  usePortalGuard(q.isError, q.error)

  const rows = q.data?.items ?? []
  const [statusFilter, setStatusFilter] = useState('')
  const activeFilter = rows.some((row) => row.payment_status === statusFilter) ? statusFilter : ''
  const visible = rows.filter((row) => !activeFilter || row.payment_status === activeFilter)

  return (
    <PortalShell title={t.title} nav showLogout>
      <div className="mb-5">
        <h1 className="font-heading text-2xl font-extrabold text-text-primary">{t.title}</h1>
      </div>

      {q.isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2">{[0, 1].map((i) => <div key={i} className="h-32 animate-pulse rounded-2xl bg-surface-secondary" />)}</div>
      ) : q.isError ? (
        <QueryFailure error={q.error} ar={ar} onRetry={() => void q.refetch()} fallbackTitle={t.error} testId="portal-failure" />
      ) : rows.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-border bg-surface p-12 text-center text-text-muted"><Receipt size={26} /><span className="text-sm">{t.none}</span></div>
      ) : (
        <>
          <PortalStatusStrip rows={rows.map((row) => row.payment_status)} value={activeFilter} onChange={setStatusFilter} label={(status) => invoiceStatusMeta(status, ar).label} ar={ar} />
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            {visible.map((invoice) => <InvoiceCard key={invoice.id} invoice={invoice} ar={ar} t={t} />)}
          </div>
        </>
      )}

      <PortalListCeiling withheld={q.data?.withheld} total={q.data?.total} ar={ar} />
    </PortalShell>
  )
}

function InvoiceCard({ invoice, ar, t }: { invoice: PortalInvoice; ar: boolean; t: typeof COPY.ar }) {
  const spaceTo = useClientSpacePath()
  const status = invoiceStatusMeta(invoice.payment_status, ar)
  return (
    <PortalWorkCard to={spaceTo(`/invoices/${invoice.id}`)} icon={Receipt} reference={invoice.number} status={status}
      date={<>{t.due}: <span className="tnum">{formatDate(invoice.due_date)}</span></>} details={t.details}>
      <div className="tnum break-words text-xl font-extrabold text-text-primary"><Num>{formatMoney(invoice.total, invoice.currency)}</Num></div>
    </PortalWorkCard>
  )
}
