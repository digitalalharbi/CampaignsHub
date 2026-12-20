import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ScrollText } from 'lucide-react'
import { listPortalQuotes, formatDate, formatMoney, type PortalQuote } from './portalAccountApi'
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
    title: 'عروض الأسعار', subtitle: 'راجع العروض المقدّمة لك ووافق عليها أو ارفضها.',
    none: 'لا توجد عروض أسعار بعد.', error: 'تعذّر تحميل عروض الأسعار.',
    total: 'الإجمالي', valid_until: 'صالح حتى', details: 'التفاصيل',
  },
  en: {
    title: 'Quotes', subtitle: 'Review the quotes prepared for you and approve or reject them.',
    none: 'No quotes yet.', error: 'Could not load quotes.',
    total: 'Total', valid_until: 'Valid until', details: 'Details',
  },
}

export const QUOTE_STATUS: Record<string, { ar: string; en: string; tone: string }> = {
  draft: { ar: 'مسودة', en: 'Draft', tone: 'bg-surface-secondary text-text-muted' },
  sent: { ar: 'بانتظار ردّك', en: 'Awaiting you', tone: 'bg-warning/15 text-warning' },
  approved: { ar: 'مقبول', en: 'Approved', tone: 'bg-success/15 text-success' },
  accepted: { ar: 'مقبول', en: 'Accepted', tone: 'bg-success/15 text-success' },
  rejected: { ar: 'مرفوض', en: 'Rejected', tone: 'bg-surface-secondary text-text-muted' },
  expired: { ar: 'منتهي', en: 'Expired', tone: 'bg-surface-secondary text-text-muted' },
}

export function quoteStatusMeta(status: string, ar: boolean) {
  const m = QUOTE_STATUS[status] ?? { ar: status, en: status, tone: 'bg-surface-secondary text-text-muted' }
  return { label: ar ? m.ar : m.en, tone: m.tone }
}

export function ClientQuotesPage() {
  const ar = useUi((s) => s.locale) === 'ar'
  const t = ar ? COPY.ar : COPY.en
  const q = useQuery({ queryKey: ['client', 'quotes'], queryFn: listPortalQuotes, retry: false })
  usePortalGuard(q.isError, q.error)

  const rows = q.data?.items ?? []
  const [statusFilter, setStatusFilter] = useState('')
  const activeFilter = rows.some((row) => row.status === statusFilter) ? statusFilter : ''
  const visible = rows.filter((row) => !activeFilter || row.status === activeFilter)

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
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-border bg-surface p-12 text-center text-text-muted"><ScrollText size={26} /><span className="text-sm">{t.none}</span></div>
      ) : (
        <>
          <PortalStatusStrip rows={rows.map((row) => row.status)} value={activeFilter} onChange={setStatusFilter} label={(status) => quoteStatusMeta(status, ar).label} ar={ar} />
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            {visible.map((quote) => <QuoteCard key={quote.id} quote={quote} ar={ar} t={t} />)}
          </div>
        </>
      )}

      <PortalListCeiling withheld={q.data?.withheld} total={q.data?.total} ar={ar} />
    </PortalShell>
  )
}

function QuoteCard({ quote, ar, t }: { quote: PortalQuote; ar: boolean; t: typeof COPY.ar }) {
  const spaceTo = useClientSpacePath()
  const status = quoteStatusMeta(quote.status, ar)
  return (
    <PortalWorkCard to={spaceTo(`/quotes/${quote.id}`)} icon={ScrollText} reference={quote.number} status={status}
      date={<>{t.valid_until}: <span className="tnum">{formatDate(quote.valid_until)}</span></>} details={t.details}>
      <div className="tnum break-words text-xl font-extrabold text-text-primary"><Num>{formatMoney(quote.total, quote.currency)}</Num></div>
    </PortalWorkCard>
  )
}
