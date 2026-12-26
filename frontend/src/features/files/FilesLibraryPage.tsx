import { useMemo, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowUpLeft, ArrowUpRight, BarChart3, Download, Eye, FileText, FolderGit2, Layers3, Lock, Paperclip } from 'lucide-react'
import { sameName } from '@/lib/nameKey'
import { useAgencyListScope } from '@/features/agency/scopeAddress'
import { FilterBar, FilterSearch } from '@/components/ui/FilterBar'
import { PageIntro } from '@/components/ui/PageIntro'
import { Num } from '@/components/ui/Num'
import { useUi } from '@/stores/ui'
import { useAgencyClient } from '@/stores/agencyClient'
import { useProject } from '@/stores/project'
import { fmtDateTime } from '@/lib/datetime'
import { listClientWorkspaces } from '@/features/projects/api'
import { usePortalPath } from '@/app/portalPath'
import { initialOf, toneOf } from '@/features/settings/access/people'
import { getFilesLibrary, type LibraryFile } from './api'
import { kindOf } from './fileKind'

/**
 * FILES-PAGE-ONE-001 (Owner 2026-12-26: «طور هذا التصنيف … /agency/files») — one board of every file, in the system's own shape.
 *
 * Before: four plain number cards, two drop-down lists (against the Owner's rule: every choice pressed, never picked from a
 * list), a grid of grey tiles that showed only an icon, and a 760px table that scrolled sideways on a phone. With a client
 * chosen in the top bar and no file of its own, every card read 0 and the page said «لا توجد ملفات بعد» over a library
 * that held files.
 *
 * Now:
 * - the tiles ARE the source filter (every file · request attachments · report exports), each with a small visual, and the
 *   Drive tile opens the folders page;
 * - who may see a file is a row of pressed choices on the filter bar, and so is the order;
 * - each file is a row: its kind as a coloured mark, its name, the client's face and what it belongs to (the request, or the
 *   report it was exported from, one press away), who may see it, its size and date, and the download;
 * - the page follows the top bar: a chosen client narrows it, a chosen project narrows that client's report exports to the
 *   project's own (the library now names each export's project), and a client with no file says so and offers every client.
 */
const COPY = {
  ar: {
    title: 'الملفات',
    all_files: 'كل الملفات', requests: 'مرفقات الطلبات', reports: 'تصديرات التقارير', drive: 'مجلدات Drive', manage: 'إدارة',
    search_ph: 'ابحث بالاسم أو العميل…', all: 'الكل',
    src: 'المصدر', src_request: 'طلب', src_report: 'تقرير',
    vis: 'الظهور', vis_internal: 'داخلي', vis_client: 'للعميل',
    order: 'الترتيب', newest: 'الأحدث', name: 'الاسم', size: 'الحجم',
    download: 'تنزيل', no_download: 'غير متاح للتنزيل',
    none: 'لا توجد ملفات بعد', no_match: 'لا ملفات تطابق البحث',
    scoped_none: (who: string) => `لا ملفات لـ ${who}`,
    show_all: (n: number) => `عرض كل العملاء (${n})`, clear: 'مسح البحث',
    loading: 'جارٍ التحميل…', error: 'تعذّر تحميل الملفات.',
    withheld: (shown: number, total: number, left: number) => `أحدث ${shown} من ${total} · ${left} غير معروضة`,
  },
  en: {
    title: 'Files',
    all_files: 'All files', requests: 'Request attachments', reports: 'Report exports', drive: 'Drive folders', manage: 'Manage',
    search_ph: 'Search by name or client…', all: 'All',
    src: 'Source', src_request: 'Request', src_report: 'Report',
    vis: 'Visibility', vis_internal: 'Internal', vis_client: 'Client',
    order: 'Order', newest: 'Newest', name: 'Name', size: 'Size',
    download: 'Download', no_download: 'Not downloadable',
    none: 'No files yet', no_match: 'No files match the search',
    scoped_none: (who: string) => `No files for ${who}`,
    show_all: (n: number) => `Show every client (${n})`, clear: 'Clear search',
    loading: 'Loading…', error: 'Could not load files.',
    withheld: (shown: number, total: number, left: number) => `Latest ${shown} of ${total} · ${left} not listed`,
  },
}
type Copy = (typeof COPY)['ar'] | (typeof COPY)['en']

type Source = 'all' | 'request' | 'report'
type Visibility = 'all' | 'client_visible' | 'internal'
type Order = 'newest' | 'name' | 'size'

function fmtSize(bytes: number | null): string {
  if (bytes === null) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toLocaleString('en-US', { maximumFractionDigits: 1 })} KB`
  return `${(bytes / 1024 / 1024).toLocaleString('en-US', { maximumFractionDigits: 1 })} MB`
}

export function FilesLibraryPage() {
  const portalTo = usePortalPath()
  const inAgency = useLocation().pathname.startsWith('/agency')
  const locale = useUi((s) => s.locale)
  const ar = locale === 'ar'
  const c = COPY[locale]

  const [term, setTerm] = useState('')
  const [source, setSource] = useState<Source>('all')
  const [visibility, setVisibility] = useState<Visibility>('all')
  const [order, setOrder] = useState<Order>('newest')

  const q = useQuery({ queryKey: ['files', 'library'], queryFn: getFilesLibrary })
  const clients = useQuery({ queryKey: ['agency-scope', 'clients'], queryFn: listClientWorkspaces, enabled: inAgency, retry: false })
  const setClient = useAgencyClient((s) => s.setCurrentClientId)
  const setProject = useProject((s) => s.setCurrentProjectId)
  const { clientId, onlyProjectId } = useAgencyListScope()

  const everything = useMemo(() => q.data?.files ?? [], [q.data])
  /* The top bar's scope: a client narrows every file; a project narrows that client's report exports to its own. */
  const files = useMemo(() => everything.filter((f) => {
    if (clientId === null) return true
    if (String(f.client_id) !== clientId) return false
    if (onlyProjectId !== null && f.source === 'report' && f.project_id) return f.project_id === onlyProjectId
    return true
  }), [everything, clientId, onlyProjectId])
  const driveLinks = q.data?.drive_links ?? 0
  // Both describe the whole library, so they are read only when no client narrows it (FILES-LIBRARY-001).
  const withheld = clientId === null ? q.data?.files_withheld ?? 0 : 0
  const total = clientId === null ? q.data?.files_total ?? files.length : files.length
  const requests = files.filter((f) => f.source === 'request')
  const reports = files.filter((f) => f.source === 'report')
  const scopeName = clientId === null ? null
    : clients.data?.find((x) => x.id === clientId)?.name ?? everything.find((f) => String(f.client_id) === clientId)?.client_name ?? null
  const logoOf = (id: string | null) => (id === null ? null : clients.data?.find((x) => x.id === id)?.logo_url ?? null)

  const bySource = useMemo(() => (source === 'all' ? files : files.filter((f) => f.source === source)), [files, source])
  const visCount = (v: Visibility) => (v === 'all' ? bySource.length : bySource.filter((f) => f.visibility === v).length)
  const needle = term.trim().toLowerCase()
  const items = useMemo(() => {
    const kept = bySource.filter((f) => {
      if (visibility !== 'all' && f.visibility !== visibility) return false
      if (needle && !`${f.name} ${f.client_name ?? ''} ${f.related.label ?? ''} ${f.project_name ?? ''}`.toLowerCase().includes(needle)) return false
      return true
    })
    const at = (f: LibraryFile) => (f.uploaded_at === null ? 0 : Date.parse(f.uploaded_at))
    return [...kept].sort((a, b) => (order === 'name' ? a.name.localeCompare(b.name, ar ? 'ar' : 'en')
      : order === 'size' ? (b.size ?? -1) - (a.size ?? -1) : at(b) - at(a)))
  }, [bySource, visibility, needle, order, ar])

  const srcLabel = (s: string) => (s === 'request' ? c.src_request : s === 'report' ? c.src_report : s)
  const pickSource = (s: Source) => setSource((cur) => (cur === s ? 'all' : s))
  const formats = Object.entries(reports.reduce<Record<string, number>>((m, f) => { const k = kindOf(f).label; m[k] = (m[k] ?? 0) + 1; return m }, {}))
  const Arrow = ar ? ArrowUpLeft : ArrowUpRight

  return (
    <div className="flex w-full min-w-0 flex-col gap-3" data-testid="files-page">
      <PageIntro testid="files-intro" title={c.title} />

      <ul className="grid grid-cols-2 gap-2 lg:grid-cols-4" data-testid="files-tiles">
        <Tile testId="files-tile-all" icon={Layers3} label={c.all_files} n={total} pressed={source === 'all'} onClick={() => setSource('all')}
          visual={<SplitBar requests={requests.length} reports={reports.length} ar={ar} />} />
        <Tile testId="files-tile-request" icon={Paperclip} tone="info" label={c.requests} n={requests.length} pressed={source === 'request'} onClick={() => pickSource('request')}
          visual={<Faces names={[...new Set(requests.map((f) => f.client_name ?? ''))].filter(Boolean)} />} />
        <Tile testId="files-tile-report" icon={BarChart3} tone="ok" label={c.reports} n={reports.length} pressed={source === 'report'} onClick={() => pickSource('report')}
          visual={formats.length > 0 ? (
            <span className="flex gap-1" data-testid="files-formats">
              {formats.slice(0, 3).map(([k, n]) => <span key={k} className="tnum rounded-full bg-surface-secondary px-1.5 py-0.5 text-2xs font-semibold text-text-secondary">{k} {n}</span>)}
            </span>
          ) : undefined} />
        <li className="min-w-0">
          <Link to={portalTo('/files/drive')} data-testid="files-tile-drive"
            className="flex h-full w-full min-w-0 items-center gap-3 rounded-2xl border border-border bg-surface px-3 py-2.5 text-start transition-colors hover:bg-surface-hover">
            <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-surface-secondary text-text-secondary"><FolderGit2 size={17} /></span>
            <span className="min-w-0 flex-1">
              <span className="tnum block text-xl font-extrabold leading-tight text-text-primary">{driveLinks.toLocaleString('en-US')}</span>
              <span className="block truncate text-xs text-text-muted">{c.drive}</span>
            </span>
            <span className="hidden shrink-0 items-center gap-0.5 text-xs font-semibold text-brand-600 sm:flex">{c.manage} <Arrow size={13} aria-hidden /></span>
          </Link>
        </li>
      </ul>

      {/* No silent caps (FILES-LIBRARY-001): the endpoint lists at most five hundred, and the gap is said where the count is read. */}
      {withheld > 0 && (
        <span className="tnum w-fit rounded-full bg-surface-secondary px-2.5 py-0.5 text-xs font-semibold text-text-secondary" data-testid="files-withheld">
          {c.withheld(files.length, total, withheld)}
        </span>
      )}

      <FilterBar
        id="files"
        ar={ar}
        applied={[
          ...(source === 'all' ? [] : [{ key: `source:${source}`, axis: c.src, label: srcLabel(source), onRemove: () => setSource('all') }]),
          ...(visibility === 'all' ? [] : [{ key: `visibility:${visibility}`, axis: c.vis, label: visibility === 'internal' ? c.vis_internal : c.vis_client, onRemove: () => setVisibility('all') }]),
        ]}
        onReset={() => { setSource('all'); setVisibility('all') }}
        trailing={
          <Pressed label={c.order} testId="files-order" value={order} onChange={(v) => setOrder(v as Order)}
            options={[{ value: 'newest', label: c.newest }, { value: 'name', label: c.name }, { value: 'size', label: c.size }]} />
        }
      >
        <FilterSearch value={term} placeholder={c.search_ph} testid="files-search" onChange={setTerm} />
        <Pressed label={c.vis} testId="files-visibility" value={visibility} onChange={(v) => setVisibility(v as Visibility)}
          options={[
            { value: 'all', label: c.all, n: visCount('all') },
            { value: 'client_visible', label: c.vis_client, n: visCount('client_visible'), icon: Eye },
            { value: 'internal', label: c.vis_internal, n: visCount('internal'), icon: Lock },
          ]} />
      </FilterBar>

      {q.isLoading ? (
        <p className="rounded-2xl border border-dashed border-border p-10 text-center text-sm text-text-secondary">{c.loading}</p>
      ) : q.isError ? (
        <p className="rounded-2xl border border-danger/30 bg-danger/5 p-10 text-center text-sm text-danger">{c.error}</p>
      ) : items.length === 0 ? (
        <Empty>
          {files.length === 0 && clientId !== null && everything.length > 0 ? (
            <>
              <span className="text-sm font-semibold text-text-primary" data-testid="files-scoped-empty">{c.scoped_none(scopeName ?? '—')}</span>
              <button type="button" data-testid="files-scope-all" onClick={() => { setProject(null); setClient(null) }}
                className="rounded-full border border-brand-500 px-3 py-1 text-sm font-semibold text-brand-600 hover:bg-brand-primary-soft">
                {c.show_all(everything.length)}
              </button>
            </>
          ) : files.length === 0 ? (
            <span className="text-sm" data-testid="files-none">{c.none}</span>
          ) : (
            <>
              <span className="text-sm" data-testid="files-no-match">{c.no_match}</span>
              {needle !== '' && <button type="button" onClick={() => setTerm('')} className="text-sm font-semibold text-brand-600 underline underline-offset-2">{c.clear}</button>}
            </>
          )}
        </Empty>
      ) : (
        <ul className="flex flex-col gap-2" data-testid="files-list">
          {items.map((f) => (
            <FileRow key={`${f.source}-${f.id}`} f={f} c={c} inAgency={inAgency} portalTo={portalTo} logo={logoOf(f.client_id)} srcLabel={srcLabel(f.source)} />
          ))}
        </ul>
      )}
    </div>
  )
}

function FileRow({ f, c, inAgency, portalTo, logo, srcLabel }: {
  f: LibraryFile; c: Copy; inAgency: boolean; portalTo: (p: string) => string; logo: string | null; srcLabel: string
}) {
  const kind = kindOf(f)
  const client = f.client_name ?? '—'
  const related = f.related.label ?? srcLabel
  /* What the file belongs to, one press away: its request (agency only: the advertiser has no request page), or the reports. */
  const relatedTo = f.source === 'request' ? (inAgency && f.related.id ? portalTo(`/requests/${f.related.id}`) : null) : f.source === 'report' ? portalTo('/reports') : null
  const clientTo = inAgency && f.client_id ? portalTo(`/clients/${f.client_id}`) : null
  const internal = f.visibility === 'internal'

  return (
    <li data-testid={`file-row-${f.source}-${f.id}`}
      className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-border bg-surface px-3 py-2.5 transition-colors hover:bg-surface-hover sm:flex-nowrap">
      <span aria-hidden data-testid={`file-kind-${f.id}`}
        className={`flex size-10 shrink-0 items-center justify-center rounded-xl text-2xs font-extrabold tracking-wide ${kind.tone}`}>{kind.label}</span>

      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-text-primary" title={f.name} data-untranslatable>{f.name}</span>
        {/* Whose it is and what it belongs to. On a phone the two wrap onto their own lines rather than cutting each other short. */}
        <span className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-text-muted sm:flex-nowrap" title={`${client} · ${related}`}>
          <span className="inline-flex min-w-0 max-w-full items-center gap-1.5">
            <Face name={client} logo={logo} />
            {clientTo
              ? <Link to={clientTo} className="min-w-0 truncate hover:text-brand-600" data-untranslatable>{client}</Link>
              : <span className="min-w-0 truncate" data-untranslatable>{client}</span>}
          </span>
          <span className="inline-flex min-w-0 max-w-full items-center gap-1">
            {f.source === 'request' ? <Paperclip size={12} aria-hidden className="shrink-0" /> : <BarChart3 size={12} aria-hidden className="shrink-0" />}
            {relatedTo
              ? <Link to={relatedTo} data-testid={`file-related-${f.id}`} className="min-w-0 truncate font-semibold text-text-secondary hover:text-brand-600" data-untranslatable>{related}</Link>
              : <span className="min-w-0 truncate" data-untranslatable>{related}</span>}
          </span>
          {/* A project named like its client is said once (the client's face already carries it). */}
          {f.project_name && !sameName(f.project_name, client) && <span data-testid={`file-project-${f.id}`} className="hidden min-w-0 max-w-[10rem] truncate rounded-full bg-surface-secondary px-1.5 md:inline" title={f.project_name} data-untranslatable>{f.project_name}</span>}
        </span>
      </span>

      {/* On a phone this is the row's second line, under the name; from `sm` up it sits at the row's end. */}
      <span className="flex w-full min-w-0 items-center gap-2 ps-[3.25rem] sm:w-auto sm:ps-0">
        <span data-testid={`file-visibility-${f.id}`} data-internal={internal}
          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-2xs font-semibold ${internal ? 'bg-surface-secondary text-text-secondary' : 'bg-info/15 text-info'}`}>
          {internal ? <Lock size={11} aria-hidden /> : <Eye size={11} aria-hidden />}{internal ? c.vis_internal : c.vis_client}
        </span>
        <span className="flex shrink-0 flex-col items-center leading-tight sm:w-32">
          <Num className="tnum text-xs font-semibold text-text-secondary">{fmtSize(f.size)}</Num>
          {f.uploaded_at && <Num className="tnum text-2xs text-text-muted">{fmtDateTime(f.uploaded_at)}</Num>}
        </span>
        <span className="ms-auto shrink-0 sm:ms-0">
          {f.download_url ? (
            <a href={f.download_url} target="_blank" rel="noopener noreferrer" data-testid={`file-download-${f.id}`} title={c.download} aria-label={c.download}
              className="inline-flex size-9 items-center justify-center rounded-xl border border-border text-text-secondary transition-colors hover:border-brand-500 hover:text-brand-600">
              <Download size={15} />
            </a>
          ) : (
            <span title={c.no_download} aria-label={c.no_download} className="inline-flex size-9 items-center justify-center rounded-xl border border-dashed border-border text-text-muted"><FileText size={15} /></span>
          )}
        </span>
      </span>
    </li>
  )
}

function Tile({ testId, icon: Icon, label, n, pressed, onClick, visual, tone }: {
  testId: string; icon: typeof Layers3; label: string; n: number; pressed: boolean; onClick: () => void; visual?: ReactNode; tone?: 'info' | 'ok'
}) {
  const iconTone = tone === 'info' ? 'bg-info/15 text-info' : tone === 'ok' ? 'bg-success-soft text-success' : 'bg-brand-primary-soft text-brand-600'
  return (
    <li className="min-w-0">
      <button type="button" onClick={onClick} aria-pressed={pressed} data-testid={testId}
        className={`flex h-full w-full min-w-0 items-center gap-3 rounded-2xl border px-3 py-2.5 text-start transition-colors ${pressed ? 'border-brand-500 bg-brand-primary-soft/40' : 'border-border bg-surface hover:bg-surface-hover'}`}>
        <span aria-hidden className={`flex size-9 shrink-0 items-center justify-center rounded-xl ${iconTone}`}><Icon size={17} /></span>
        <span className="min-w-0 flex-1">
          <span className="tnum block text-xl font-extrabold leading-tight text-text-primary">{n.toLocaleString('en-US')}</span>
          <span className="block truncate text-xs text-text-muted">{label}</span>
        </span>
        {visual && <span className="hidden shrink-0 sm:flex">{visual}</span>}
      </button>
    </li>
  )
}

/** Request attachments against report exports, as one bar. */
function SplitBar({ requests, reports, ar }: { requests: number; reports: number; ar: boolean }) {
  const all = requests + reports
  if (all === 0) return null
  return (
    <span className="flex h-2 w-16 overflow-hidden rounded-full bg-surface-secondary" data-testid="files-split"
      title={ar ? `الطلبات ${requests} · التقارير ${reports}` : `Requests ${requests} · Reports ${reports}`}>
      <span className="bg-info" style={{ width: `${(requests / all) * 100}%` }} />
      <span className="bg-success" style={{ width: `${(reports / all) * 100}%` }} />
    </span>
  )
}

function Faces({ names }: { names: string[] }) {
  if (names.length === 0) return null
  return (
    <span className="flex -space-x-1.5 rtl:space-x-reverse" title={names.join(' · ')}>
      {names.slice(0, 3).map((n) => <span key={n} className={`flex size-6 items-center justify-center rounded-full text-2xs font-bold ring-2 ring-surface ${toneOf(n)}`}>{initialOf(n)}</span>)}
      {names.length > 3 && <span className="tnum flex size-6 items-center justify-center rounded-full bg-surface-secondary text-2xs font-bold text-text-secondary ring-2 ring-surface">+{names.length - 3}</span>}
    </span>
  )
}

function Face({ name, logo }: { name: string; logo: string | null }) {
  if (logo) return <img src={logo} alt="" className="size-4 shrink-0 rounded-full object-cover" />
  return <span aria-hidden className={`flex size-4 shrink-0 items-center justify-center rounded-full text-2xs font-bold leading-none ${toneOf(name)}`}>{initialOf(name)}</span>
}

/** A short closed set, every option pressed rather than picked from a list. */
function Pressed({ label, testId, value, options, onChange }: {
  label: string; testId: string; value: string; options: Array<{ value: string; label: string; n?: number; icon?: typeof Eye }>; onChange: (v: string) => void
}) {
  return (
    <div role="radiogroup" aria-label={label} data-testid={testId}
      className="inline-flex h-10 max-w-full items-center overflow-x-auto rounded-xl border border-border bg-surface-secondary p-0.5 [scrollbar-width:none]">
      {options.map((o) => {
        const Icon = o.icon
        return (
          <button key={o.value} type="button" role="radio" aria-checked={value === o.value} data-value={o.value} data-testid={`${testId}-${o.value}`}
            onClick={() => onChange(o.value)}
            className={`inline-flex h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2.5 text-sm font-semibold transition-colors ${value === o.value ? 'bg-surface text-text-primary' : 'text-text-secondary hover:text-text-primary'}`}>
            {Icon && <Icon size={13} aria-hidden />}{o.label}
            {o.n !== undefined && <span className="tnum rounded-full bg-surface-secondary px-1.5 text-2xs text-text-muted">{o.n.toLocaleString('en-US')}</span>}
          </button>
        )
      })}
    </div>
  )
}

function Empty({ children }: { children: ReactNode }) {
  return <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-border p-10 text-center text-text-secondary"><FileText size={24} aria-hidden />{children}</div>
}
