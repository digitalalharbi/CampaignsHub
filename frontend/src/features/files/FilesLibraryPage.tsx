import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useAgencyListScope } from '@/features/agency/scopeAddress'
import { Download, FileSpreadsheet, FileText, FileType, FolderGit2, LayoutGrid, Link2, Rows3 } from 'lucide-react'
import { FilterBar, FilterSearch, FilterSelect } from '@/components/ui/FilterBar'
import { PageIntro } from '@/components/ui/PageIntro'
import { useUi } from '@/stores/ui'
import { fmtDateTime } from '@/lib/datetime'
import { getFilesLibrary } from './api'
import { usePortalPath } from '@/app/portalPath'
import { StatCard } from '@/components/ui/StatCard'
import { Num } from '@/components/ui/Num'

const COPY = {
  ar: {
    title: 'الملفات', subtitle: 'مكتبة موحّدة لكل ملفات مساحة العمل — مرفقات الطلبات وتصديرات التقارير ومجلدات Drive.',
    search_ph: 'ابحث بالاسم أو العميل…', all: 'الكل',
    sum_total: 'إجمالي الملفات', sum_requests: 'مرفقات الطلبات', sum_reports: 'تصديرات التقارير', sum_drive: 'مجلدات Drive',
    src_request: 'طلب', src_report: 'تقرير',
    vis_internal: 'داخلي', vis_client: 'مرئي للعميل',
    col_name: 'الملف', col_source: 'المصدر', col_client: 'العميل', col_related: 'مرتبط بـ', col_size: 'الحجم', col_uploaded: 'أُضيف', col_visibility: 'الظهور',
    download: 'تنزيل', drive_cta: 'إدارة مجلدات Drive', view_grid: 'شبكة', view_table: 'جدول',
    none: 'لا توجد ملفات بعد — تظهر هنا مرفقات الطلبات وتصديرات التقارير.', no_match: 'لا ملفات تطابق البحث أو الفلاتر.',
    loading: 'جارٍ التحميل…', error: 'تعذّر تحميل الملفات.',
  },
  en: {
    title: 'Files', subtitle: 'One library for all workspace files — request attachments, report exports, and Drive folders.',
    search_ph: 'Search by name or client…', all: 'All',
    sum_total: 'Total files', sum_requests: 'Request attachments', sum_reports: 'Report exports', sum_drive: 'Drive folders',
    src_request: 'Request', src_report: 'Report',
    vis_internal: 'Internal', vis_client: 'Client-visible',
    col_name: 'File', col_source: 'Source', col_client: 'Client', col_related: 'Related to', col_size: 'Size', col_uploaded: 'Added', col_visibility: 'Visibility',
    download: 'Download', drive_cta: 'Manage Drive folders', view_grid: 'Grid', view_table: 'Table',
    none: 'No files yet — request attachments and report exports appear here.', no_match: 'No files match your search or filters.',
    loading: 'Loading…', error: 'Could not load files.',
  },
}
function fmtSize(bytes: number | null): string {
  if (bytes === null) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toLocaleString('en-US', { maximumFractionDigits: 1 })} KB`
  return `${(bytes / 1024 / 1024).toLocaleString('en-US', { maximumFractionDigits: 1 })} MB`
}

export function FilesLibraryPage() {
  const portalTo = usePortalPath()
  const locale = useUi((s) => s.locale)
  const c = COPY[locale]

  const [term, setTerm] = useState('')
  const [source, setSource] = useState<'all' | string>('all')
  const [visibility, setVisibility] = useState<'all' | string>('all')
  const [view, setView] = useState<'grid' | 'table'>('grid')

  const q = useQuery({ queryKey: ['files', 'library'], queryFn: getFilesLibrary })
  const { clientId } = useAgencyListScope()
  const files = (q.data?.files ?? []).filter((f) => clientId === null || String(f.client_id) === clientId)
  const driveLinks = q.data?.drive_links ?? 0

  /*
   * FILES-LIBRARY-001 — the total is what EXISTS, not what arrived.
   *
   * The endpoint caps its response at five hundred and said nothing about it, so this card counted
   * the rows it was handed: a workspace holding eight hundred files read «500», indistinguishable
   * from a workspace that holds five hundred. The reader's conclusion is «these are my files».
   */
  // Both counts describe the whole library, so they are read only when no client narrows it.
  const withheld = clientId === null ? q.data?.files_withheld ?? 0 : 0

  const summary = {
    total: clientId === null ? q.data?.files_total ?? files.length : files.length,
    requests: files.filter((f) => f.source === 'request').length,
    reports: files.filter((f) => f.source === 'report').length,
  }

  const needle = term.trim().toLowerCase()

  const items = files.filter((f) => {
    if (source !== 'all' && f.source !== source) return false
    if (visibility !== 'all' && f.visibility !== visibility) return false
    if (needle && !`${f.name} ${f.client_name ?? ''} ${f.related.label ?? ''}`.toLowerCase().includes(needle)) return false
    return true
  })

  const srcLabel = (s: string) => (s === 'request' ? c.src_request : s === 'report' ? c.src_report : s)

  return (
    <div className="flex w-full flex-col gap-4">
      {/*
        UX-PAGE-HERO-001 · PRODUCT-VISUAL-001 §21 — the product's header, with the library's counts in it.

        A sixth hand-drawn `<h1>` at `text-3xl`, and four cards below it answering «what is in here»
        a scroll under the title. Same header as every other surface, and the counts move into it.
      */}
      <PageIntro
        testid="files-intro"
        title={c.title}
        purpose={c.subtitle}
        actions={
          <Link to={portalTo('/files/drive')}
            className="flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-sm font-semibold text-text-secondary hover:border-brand-500 hover:text-brand-600">
            <FolderGit2 size={15} /> {c.drive_cta}
          </Link>
        }
        kpis={
          <>
            <FileSummaryCard label={c.sum_total} value={summary.total} tone="brand" />
            <FileSummaryCard label={c.sum_requests} value={summary.requests} tone="info" />
            <FileSummaryCard label={c.sum_reports} value={summary.reports} tone="success" />
            <FileSummaryCard label={c.sum_drive} value={driveLinks} tone="muted" />
          </>
        }
      />

      {/*
        No silent caps. The endpoint returns at most five hundred files, and a page that shows five
        hundred rows under a heading saying «800» without explaining the gap is a different lie from
        the one this fixed — so the gap is stated where the count is read.
      */}
      {withheld > 0 && (
        <p className="text-xs text-text-muted" data-testid="files-withheld">
          {locale === 'ar'
            ? `يُعرض أحدث ${files.length} من ${summary.total} — ${withheld} غير معروضة`
            : `Showing the most recent ${files.length} of ${summary.total} — ${withheld} not listed`}
        </p>
      )}

      {/*
        Source and visibility, on the page — UX-SWEEP-001.

        SIMPLIFY-003 folded them, and this page has exactly two axes: what a file came from, and
        who may see it. Two controls are not a wall, and «who may see it» is the question a file
        library exists to answer — hiding it behind a button made the page look like a plain list.
      */}
      <FilterBar
        id="files"
        ar={locale === 'ar'}
        applied={[
          ...(source === 'all' ? [] : [{
            key: `source:${source}`,
            axis: c.col_source,
            label: srcLabel(source),
            onRemove: () => setSource('all'),
          }]),
          ...(visibility === 'all' ? [] : [{
            key: `visibility:${visibility}`,
            axis: c.col_visibility,
            label: visibility === 'internal' ? c.vis_internal : c.vis_client,
            onRemove: () => setVisibility('all'),
          }]),
        ]}
        onReset={() => { setSource('all'); setVisibility('all') }}
        trailing={
          <div className="flex overflow-hidden rounded-lg border border-border">
            <button onClick={() => setView('grid')} aria-label={c.view_grid} title={c.view_grid}
              className={`flex items-center px-2.5 py-1.5 ${view === 'grid' ? 'bg-brand-500 text-white' : 'text-text-secondary hover:bg-surface-hover'}`}><LayoutGrid size={14} /></button>
            <button onClick={() => setView('table')} aria-label={c.view_table} title={c.view_table}
              className={`flex items-center px-2.5 py-1.5 ${view === 'table' ? 'bg-brand-500 text-white' : 'text-text-secondary hover:bg-surface-hover'}`}><Rows3 size={14} /></button>
          </div>
        }
      >
        <FilterSearch value={term} placeholder={c.search_ph} testid="files-search" onChange={setTerm} />

        <FilterSelect
          label={c.col_source}
          value={source}
          testid="files-source"
          options={[
            { value: 'all', label: c.all },
            { value: 'request', label: c.src_request },
            { value: 'report', label: c.src_report },
          ]}
          onChange={(v) => setSource(v as typeof source)}
        />

        <FilterSelect
          label={c.col_visibility}
          value={visibility}
          testid="files-visibility"
          options={[
            { value: 'all', label: c.all },
            { value: 'client_visible', label: c.vis_client },
            { value: 'internal', label: c.vis_internal },
          ]}
          onChange={(v) => setVisibility(v as typeof visibility)}
        />
      </FilterBar>

      {/* Body */}
      {q.isLoading ? (
        <p className="rounded-xl border border-dashed border-border p-10 text-center text-sm text-text-secondary">{c.loading}</p>
      ) : q.isError ? (
        <p className="rounded-xl border border-danger/30 bg-danger/5 p-10 text-center text-sm text-danger">{c.error}</p>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border p-12 text-center text-text-secondary">
          <FileText size={24} /><span className="text-sm">{files.length === 0 ? c.none : c.no_match}</span>
        </div>
      ) : view === 'grid' ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {items.map((f) => (
            <div key={`${f.source}-${f.id}`} className="flex flex-col overflow-hidden rounded-2xl border border-border bg-surface">
              {/* Type-honest tile: we never fabricate a thumbnail for a private file. */}
              <div className="flex aspect-video items-center justify-center bg-surface-hover text-text-muted">
                <FileIcon name={f.name} type={f.type} />
              </div>
              <div className="flex flex-col gap-1 p-3">
                <span className="line-clamp-1 text-sm font-semibold text-text-primary" title={f.name}>{f.name}</span>
                {/*
                  The same `title` the name above already carries, for the same reason.

                  This line holds the two things that identify the file — whose it is and what it
                  belongs to — and `line-clamp-1` cuts it: at 1440 the card read «…emo Client ·
                  REQ-DEMO-CLIENT-», with the client's name clipped at the front and the reference
                  at the back, so neither was recoverable. The table view shows both in full, so the
                  information exists; it was only this view that lost it with no way back.
                */}
                <span
                  className="line-clamp-1 text-[11px] text-text-muted"
                  title={`${f.client_name ?? '—'} · ${f.related.label ?? srcLabel(f.source)}`}
                >
                  {f.client_name ?? '—'} · {f.related.label ?? srcLabel(f.source)}
                </span>
                <div className="mt-1 flex items-center justify-between">
                  <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${f.visibility === 'internal' ? 'bg-surface-hover text-text-secondary' : 'bg-info/15 text-info'}`}>
                    {f.visibility === 'internal' ? c.vis_internal : c.vis_client}
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="tnum text-[11px] text-text-muted" dir="ltr">{fmtSize(f.size)}</span>
                    {f.download_url && (
                      <a href={f.download_url} target="_blank" rel="noopener noreferrer" title={c.download} aria-label={c.download}
                        className="text-text-secondary hover:text-brand-600"><Download size={13} /></a>
                    )}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-border">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="bg-surface-hover text-xs text-text-secondary">
              <tr>
                <th className="p-3 text-start font-semibold">{c.col_name}</th>
                <th className="p-3 text-start font-semibold">{c.col_source}</th>
                <th className="p-3 text-start font-semibold">{c.col_client}</th>
                <th className="p-3 text-start font-semibold">{c.col_related}</th>
                <th className="p-3 text-start font-semibold">{c.col_visibility}</th>
                <th className="p-3 text-end font-semibold">{c.col_size}</th>
                <th className="p-3 text-start font-semibold">{c.col_uploaded}</th>
                <th className="p-3" />
              </tr>
            </thead>
            <tbody>
              {items.map((f) => (
                <tr key={`${f.source}-${f.id}`} className="border-t border-border hover:bg-surface-hover">
                  <td className="max-w-[260px] truncate p-3 font-semibold text-text-primary" title={f.name}>{f.name}</td>
                  <td className="p-3"><span className="rounded-full bg-surface-hover px-2 py-0.5 text-[11px] font-semibold text-text-secondary">{srcLabel(f.source)}</span></td>
                  <td className="p-3 text-text-secondary">{f.client_name ?? '—'}</td>
                  <td className="p-3 text-text-secondary">{f.related.label ?? '—'}</td>
                  <td className="p-3">
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${f.visibility === 'internal' ? 'bg-surface-hover text-text-secondary' : 'bg-info/15 text-info'}`}>
                      {f.visibility === 'internal' ? c.vis_internal : c.vis_client}
                    </span>
                  </td>
                  <td className="p-3 text-end text-text-secondary"><span className="tnum" dir="ltr">{fmtSize(f.size)}</span></td>
                  <td className="p-3 text-text-muted"><Num className="tnum">{fmtDateTime(f.uploaded_at)}</Num></td>
                  <td className="p-3 text-end">
                    {f.download_url ? (
                      <a href={f.download_url} target="_blank" rel="noopener noreferrer" title={c.download} aria-label={c.download}
                        className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs font-semibold text-text-secondary hover:border-brand-500 hover:text-brand-600">
                        <Download size={13} />
                      </a>
                    ) : <Link2 size={13} className="text-text-muted" aria-hidden />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}


/**
 * UX-KPI-PRESENTATION-001 — the shared card. The tone dot is this surface's; the design is not.
 *
 * This drew its own copy: the same `p-4`, the same 2px dot, the same `text-2xl` figure. Four files
 * agreed by coincidence, and a row of cards here beside a row on the dashboard lined up only until
 * somebody touched one of them.
 */
function FileSummaryCard({ label, value, tone }: { label: string; value: number; tone: 'brand' | 'info' | 'success' | 'muted' }) {
  // `muted` is this surface's word for «nothing special»; the shared card calls it neutral.
  return <StatCard label={label} value={value} tone={tone === 'muted' ? 'neutral' : tone} dot />
}

/** An honest type icon derived from the file's extension/mime — never a fabricated preview image. */
function FileIcon({ name, type }: { name: string; type: string | null }) {
  const ext = (name.split('.').pop() ?? '').toLowerCase()
  const t = `${type ?? ''} ${ext}`.toLowerCase()
  if (/pdf/.test(t)) return <FileType size={26} />
  if (/csv|xls|sheet/.test(t)) return <FileSpreadsheet size={26} />
  return <FileText size={26} />
}
