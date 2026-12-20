import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { FileText, Plus } from 'lucide-react'
import { listPortalRequests, type PortalRequestCard } from '../clientPortalApi'
import { PortalShell } from './PortalShell'
import { usePortalGuard } from './usePortalGuard'
import { formatDate } from './portalAccountApi'
import { useUi } from '@/stores/ui'
import { useClientSpacePath } from './clientSpace'
import { RequestSteps } from './RequestSteps'
import { PortalWorkCard, PortalStatusStrip } from './PortalWorkCards'
import { QueryFailure } from '@/components/ui/QueryFailure'

function statusTone(s: string): string {
  if (['completed', 'delivered'].includes(s)) return 'bg-success/15 text-success'
  if (['rejected', 'cancelled'].includes(s)) return 'bg-surface-secondary text-text-muted'
  if (s === 'waiting_client' || s === 'information_requested') return 'bg-warning/15 text-warning'
  return 'bg-brand-primary-soft text-brand-700'
}

export function ClientRequestsPage() {
  const ar = useUi((s) => s.locale) === 'ar'
  const spaceTo = useClientSpacePath()
  const q = useQuery({ queryKey: ['client', 'requests'], queryFn: listPortalRequests, retry: false })
  usePortalGuard(q.isError, q.error)

  const rows = q.data?.requests ?? []
  const [statusFilter, setStatusFilter] = useState('')
  const activeFilter = rows.some((row) => row.status === statusFilter) ? statusFilter : ''
  const visible = rows.filter((row) => !activeFilter || row.status === activeFilter)

  return (
    <PortalShell title={ar ? 'طلباتي' : 'My requests'} nav showLogout>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-extrabold text-text-primary">{ar ? 'طلباتي' : 'My requests'}</h1>
        </div>
        <Link to={spaceTo('/requests/new')} className="flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700"><Plus size={16} /> {ar ? 'طلب جديد' : 'New request'}</Link>
      </div>

      {q.isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2">{[0, 1].map((i) => <div key={i} className="h-28 animate-pulse rounded-2xl bg-surface-secondary" />)}</div>
      ) : q.isError ? (
        <QueryFailure error={q.error} ar={ar} onRetry={() => void q.refetch()} fallbackTitle={ar ? 'تعذّر تحميل الطلبات.' : 'Could not load requests.'} testId="portal-failure" />
      ) : rows.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-border bg-surface p-12 text-center text-text-muted"><FileText size={26} /><span className="text-sm">{ar ? 'لا توجد طلبات بعد.' : 'No requests yet.'}</span></div>
      ) : (
        <>
          <PortalStatusStrip rows={rows.map((row) => row.status)} value={activeFilter} onChange={setStatusFilter}
            label={(status) => { const row = rows.find((r) => r.status === status); return (ar ? row?.status_label : row?.status_label_en) ?? status }} ar={ar} />
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            {visible.map((r) => <RequestCard key={r.reference} r={r} ar={ar} />)}
          </div>
        </>
      )}
    </PortalShell>
  )
}

function RequestCard({ r, ar }: { r: PortalRequestCard; ar: boolean }) {
  const spaceTo = useClientSpacePath()
  return (
    <PortalWorkCard to={spaceTo(`/requests/${r.reference}`)} icon={FileText} reference={r.reference}
      status={{ label: ar ? r.status_label : r.status_label_en, tone: statusTone(r.status) }}
      date={<span className="tnum">{formatDate(r.updated_at)}</span>} details={ar ? 'التفاصيل' : 'Details'}>
      <div className="mb-2 min-w-0 break-words font-bold text-text-primary">{ar ? r.type_ar : r.type}</div>
      <RequestSteps status={r.status} ar={ar} />
    </PortalWorkCard>
  )
}
