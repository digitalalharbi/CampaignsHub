import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { FileText, Link2, Plus, Share2, Search } from 'lucide-react'
import { listClientReports, type ClientDetail, type ClientReport } from './api'
import { LiveLinkBuilder } from '@/features/reports/LiveLinkBuilder'
import { ReportBuilder, ShareManager } from '@/features/reports/ReportsPage'
import { useT } from '@/lib/i18n'
import { useUi } from '@/stores/ui'
import { ChoiceSelect } from '@/components/ui/Select'
import { MetricTable } from '@/components/ui/MetricTable'
import { QueryFailure } from '@/components/ui/QueryFailure'
import { InfoTip } from '@/components/fit/InfoTip'
import { Num } from '@/components/ui/Num'

function statusLabel(s: ClientReport['status'], t: ReturnType<typeof useT>): string {
  return { processing: t('rp_processing'), completed: t('rp_completed'), failed: t('rp_failed'), draft: t('rp_draft') }[s]
}
function statusTone(s: ClientReport['status']): string {
  return s === 'completed' ? 'bg-success/15 text-success' : s === 'failed' ? 'bg-danger/15 text-danger' : 'bg-surface-secondary text-text-muted'
}

const COPY = {
  ar: { newReport: 'تقرير جديد', live: 'رابط مباشر', manage: 'المشاركة', project: 'المشروع', hint: 'التقرير الجديد يتيح اختيار «مباشر» (يتحدّث مع البيانات) أو «ثابت» (نسخة للفترة)، ونفس إعدادات الحسابات والمؤشرات والأقسام والهوية في صفحة التقارير.' },
  en: { newReport: 'New report', live: 'Live link', manage: 'Sharing', project: 'Project', hint: 'A new report can be Live (follows the synced data) or a Snapshot (fixed for its period), with the same accounts, metrics, sections and identity controls as the Reports page.' },
}

/**
 * CLIENT-REPORTS-UNIFIED-001 — the client file's Reports tab is the SAME report builder and share manager the Reports page uses.
 *
 * It used to carry a thin form of its own (name, type, audience) and a one-click share that minted a link with no scope, no
 * pause and no revoke. Creation, live links and link management are now the existing components, started from here with this
 * client's projects, so nothing is configured twice and nothing here can drift from the Reports page.
 */
export function TabReports({ d }: { d: ClientDetail }) {
  const t = useT()
  const ar = useUi((s) => s.locale) === 'ar'
  const c = COPY[ar ? 'ar' : 'en']
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['app', 'client', d.id, 'reports'], queryFn: () => listClientReports(d.id) })
  const [projectId, setProjectId] = useState(d.projects[0]?.id ?? '')
  const [open, setOpen] = useState<'report' | 'live' | null>(null)
  const [sharing, setSharing] = useState<ClientReport | null>(null)

  const [kind, setKind] = useState<'all' | 'live' | 'saved'>('all')
  const [search, setSearch] = useState('')
  const reports = q.data?.reports ?? []
  const filtered = reports.filter((r) => (kind === 'all' || (kind === 'live' ? r.type === 'live' : r.type !== 'live')) && r.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))
  const kinds = [{ key: 'all', label: ar ? 'الكل' : 'All', count: reports.length }, { key: 'live', label: ar ? 'روابط لحظية' : 'Live links', count: reports.filter((r) => r.type === 'live').length }, { key: 'saved', label: ar ? 'تقارير محفوظة' : 'Saved reports', count: reports.filter((r) => r.type !== 'live').length }] as const
  const refresh = () => qc.invalidateQueries({ queryKey: ['app', 'client', d.id, 'reports'] })
  const field = 'h-10 rounded-lg border border-border bg-surface px-3 text-sm outline-none focus:border-brand-500'
  const button = 'flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold'

  return (
    <div className="grid min-w-0 gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5"><p className="text-xs text-text-muted">{t('rp_internal_note')}</p><InfoTip text={c.hint} /></div>
        {d.can.view_reports && (
          <div className="flex flex-wrap items-center gap-2">
            {d.projects.length > 1 && (
              <ChoiceSelect aria-label={c.project} data-testid="client-reports-project" className={field} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                {d.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </ChoiceSelect>
            )}
            <button type="button" data-testid="client-reports-new" disabled={!projectId} onClick={() => setOpen('report')} className={`${button} bg-brand-600 text-white hover:bg-brand-700 disabled:opacity-60`}><Plus size={15} /> {c.newReport}</button>
            <button type="button" data-testid="client-reports-live" disabled={!projectId} onClick={() => setOpen('live')} className={`${button} border border-border text-text-primary hover:bg-surface-secondary disabled:opacity-60`}><Link2 size={15} /> {c.live}</button>
          </div>
        )}
      </div>

      {q.isLoading ? (
        <div className="h-24 animate-pulse rounded-xl bg-surface-secondary" />
      ) : q.isError ? (
        <QueryFailure error={q.error} ar={ar} testId="client-reports-failure" onRetry={() => void q.refetch()} fallbackTitle={ar ? 'تعذّر تحميل التقارير' : 'Reports could not be loaded'} />
      ) : reports.length === 0 ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-border bg-surface p-5 text-center text-text-muted"><FileText size={18} /><span className="text-sm">{t('rp_empty')}</span></div>
      ) : (
        <div className="min-w-0 rounded-xl border border-border bg-surface p-2.5">
          <div className="mb-2 flex min-w-0 flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1" role="group" aria-label={ar ? 'نوع التقرير' : 'Report type'}>
              {kinds.map((k) => <button type="button" key={k.key} data-testid={`client-report-filter-${k.key}`} aria-pressed={kind === k.key} onClick={() => setKind(k.key)} className={`rounded-lg border px-2 py-1.5 text-xs font-semibold ${kind === k.key ? 'border-brand-500 bg-brand-primary-soft text-brand-700' : 'border-border text-text-secondary'}`}>{k.label} <span className="tnum ms-1">{k.count}</span></button>)}
            </div>
            <label className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-border px-2 sm:max-w-xs">
              <Search size={14} className="shrink-0 text-text-muted" />
              <input data-testid="client-reports-search" aria-label={ar ? 'بحث في التقارير' : 'Search reports'} placeholder={ar ? 'بحث في التقارير' : 'Search reports'} className="h-8 min-w-0 flex-1 bg-transparent text-xs outline-none" value={search} onChange={(e) => setSearch(e.target.value)} />
            </label>
          </div>
          {filtered.length === 0 ? <p className="p-3 text-center text-xs text-text-muted">{ar ? 'لا نتائج مطابقة' : 'No matching reports'}</p> : (
            <MetricTable key={kind + ':' + search} testId="client-reports-table" pageSize={Math.min(filtered.length, 8)} stickyEnd
              head={[ar ? 'التقرير' : 'Report', ar ? 'النوع' : 'Type', ar ? 'الجمهور' : 'Audience', ar ? 'الحالة' : 'Status', ar ? 'التاريخ' : 'Date', c.manage]}
              values={filtered.map((r) => [r.name, r.type, r.audience, r.status, r.generated_at ?? r.created_at ?? null, null])}
              rows={filtered.map((r) => [
                <span key="name" title={r.name} className="block min-w-0 max-w-[16rem] truncate font-semibold text-text-primary">{r.name}</span>,
                <span key="type" title={r.type} className="inline-flex items-center gap-1 whitespace-nowrap text-xs text-text-secondary">{r.type === 'live' ? <Link2 size={13} /> : <FileText size={13} />}{r.type === 'live' ? (ar ? 'لحظي' : 'Live') : (ar ? 'محفوظ' : 'Saved')}</span>,
                <span key="audience" className={`rounded px-1.5 py-0.5 text-xs font-semibold ${r.audience === 'internal' ? 'bg-warning/15 text-warning' : 'bg-info/15 text-info'}`}>{t(`rp_aud_${r.audience}` as 'rp_aud_client')}</span>,
                <span key="status" className={`rounded-full px-2 py-0.5 text-xs font-semibold ${statusTone(r.status)}`}>{statusLabel(r.status, t)}</span>,
                <Num key="date" className="tnum whitespace-nowrap text-xs">{(r.generated_at ?? r.created_at)?.slice(0, 10) ?? '—'}</Num>,
                r.shareable && d.can.view_reports ? <button key="share" type="button" data-testid={`client-report-share-${r.id}`} onClick={() => setSharing(r)} className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1.5 text-xs font-semibold text-text-secondary hover:text-text-primary"><Share2 size={13} /> {c.manage}</button> : '—',
              ])}
            />
          )}
        </div>
      )}

      {open === 'report' && projectId && <ReportBuilder projectId={projectId} onClose={() => setOpen(null)} onCreated={() => { setOpen(null); refresh() }} />}
      {open === 'live' && projectId && <LiveLinkBuilder projectId={projectId} onClose={() => { setOpen(null); refresh() }} />}
      {sharing && <ShareManager projectId={sharing.project_id} reportId={sharing.id} onClose={() => setSharing(null)} />}
    </div>
  )
}
