import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Archive, ArrowLeftRight, Building2, CalendarClock, CircleDashed, FolderKanban, FolderOpen, Plus, RotateCcw, Search, Trash2, XCircle } from 'lucide-react'
import { createProject, listClientWorkspaces, listProjects, type Project } from '@/features/projects/api'
import { getData, toApiError } from '@/lib/api/client'
import { Field } from '@/components/ui/Field'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Button } from '@/components/ui/Button'
import { Alert } from '@/components/ui/Alert'
import { EmptyState, Skeleton } from '@/components/ui/States'
import { QueryFailure } from '@/components/ui/QueryFailure'
import { usePortalPath } from '@/app/portalPath'
import { useUi } from '@/stores/ui'
import { formatWholePercent } from '@/lib/percent'
import { fmtDate } from '@/lib/datetime'
import { sameName } from '@/lib/nameKey'
import { initialOf, toneOf } from '@/features/settings/access/people'
import { lifecycleLabel, lifecycleTone, listTrashedProjects, lt, projectRowActions, type ProjectRowAction } from '@/lib/projectLifecycle'
import { ProjectLifecycleDialog, useLifecyclePermissions, type LifecycleDialogState } from '@/features/projects/lifecycle/ProjectLifecycleDialogs'

/** `unfinished` is the active projects whose setup is not complete — a narrower view of «النشطة», not a fourth state. */
type Filter = 'active' | 'unfinished' | 'archived' | 'trash'

type Row = Pick<Project, 'id' | 'name' | 'client_workspace_id' | 'client_name' | 'setup_completion' | 'lifecycle_status' | 'purge_after'> & { status: string }

const ACTION_ICONS: Record<ProjectRowAction, typeof Archive> = {
  open: FolderOpen, archive: Archive, restore: RotateCcw, delete: Trash2, purge: XCircle, move: ArrowLeftRight,
}

const TONE_CLASS: Record<string, string> = {
  success: 'bg-success-soft text-success', warning: 'bg-warning-soft text-warning', danger: 'bg-danger-soft text-danger',
  neutral: 'bg-surface-secondary text-text-secondary', info: 'bg-info/15 text-info',
}

const setupOf = (p: Row) => Math.max(0, Math.min(100, p.setup_completion ?? 0))

/**
 * Workspace settings → projects (PROJECT-LIFECYCLE-001 §8; SETTINGS-PROJECTS-003).
 *
 * One board in the shape of the other settings sections: tiles that are the filters (active, setup not finished,
 * archived, deleted), the search, and one row per project — the project leads, its client follows once (never again
 * beside a project of the same name), its state as a chip, its setup as a ring, and the steps its state and the
 * person's permissions allow (`projectRowActions`) as icons. Every destructive step still opens its impact window
 * first (`ProjectLifecycleDialog`); nothing about the lifecycle itself changes here.
 */
export function ProjectsTab() {
  const ar = useUi((u) => u.locale) === 'ar'
  const qc = useQueryClient()
  const portalPath = usePortalPath()
  const can = useLifecyclePermissions()
  const [filter, setFilter] = useState<Filter>('active')
  const [dialog, setDialog] = useState<LifecycleDialogState>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const clients = useQuery({ queryKey: ['settings', 'clients-list'], queryFn: () => listClientWorkspaces() })
  const active = useQuery({ queryKey: ['settings', 'projects', 'active'], queryFn: () => listProjects(false) })
  const archived = useQuery({ queryKey: ['settings', 'projects', 'archived'], queryFn: () => getData<Project[]>('/projects?status=archived') })
  const showTrash = can.restore || can.purge || can.delete
  const trash = useQuery({ queryKey: ['settings', 'projects', 'trash'], queryFn: listTrashedProjects, enabled: showTrash })
  const create = useMutation({ mutationFn: createProject, onSuccess: () => qc.invalidateQueries({ queryKey: ['settings', 'projects'] }) })

  const [form, setForm] = useState({ client_workspace_id: '', name: '' })
  const [err, setErr] = useState('')
  const [term, setTerm] = useState('')

  if (active.isLoading) return <div className="space-y-3"><Skeleton className="h-20" /><Skeleton className="h-48" /></div>
  if (active.isError) {
    return <QueryFailure error={active.error} ar={ar} testId="settings-projects-failure"
      fallbackTitle={ar ? 'تعذّر تحميل المشاريع.' : 'The projects could not be loaded.'} />
  }

  const hasClients = (clients.data?.length ?? 0) > 0
  const clientName = (p: Row) => p.client_name ?? clients.data?.find((c) => c.id === p.client_workspace_id)?.name ?? ''
  // «نقل لعميل آخر» only where there is another client to move to (data-driven, the same code for every workspace type).
  const perms = { ...can, move: can.move && (clients.data?.length ?? 0) > 1 }
  const doCreate = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('')
    if (hasClients && !form.client_workspace_id) { setErr(ar ? 'اختر العميل أولًا.' : 'Choose the client first.'); return }
    // A workspace without a client concept (its hidden default client) sends none: the server resolves it (rule 2).
    try { await create.mutateAsync(hasClients ? form : { name: form.name }); setForm({ client_workspace_id: '', name: '' }) } catch (e2) { setErr(toApiError(e2).message) }
  }

  const activeRows = (active.data ?? []) as Row[]
  const unfinished = activeRows.filter((p) => setupOf(p) < 100)
  const source: Record<Filter, { data?: unknown; isLoading: boolean; isError: boolean; error: unknown }> = {
    active, unfinished: { ...active, data: unfinished }, archived, trash,
  }
  const current = source[filter]
  const stateOf = (p: Row): string => p.lifecycle_status ?? (filter === 'trash' ? 'deleted' : filter === 'archived' ? 'archived' : 'active')
  const needle = term.trim().toLowerCase()
  const rows: Row[] = ((current.data ?? []) as Row[]).filter((p) => needle === '' || `${p.name} ${clientName(p)}`.toLowerCase().includes(needle))
  const total = ((current.data ?? []) as Row[]).length

  const actions = (p: Row) => (
    // On a phone the steps take their own line under the project, so its name keeps the width.
    <div className="flex w-full shrink-0 items-center justify-end gap-0.5 border-t border-border pt-1.5 sm:w-auto sm:border-0 sm:pt-0" data-testid={`settings-project-actions-${p.id}`}>
      {projectRowActions(stateOf(p), perms).map((a) => {
        const Icon = ACTION_ICONS[a]
        const label = lt(`projects.lifecycle.action.${a}`, ar)
        const danger = a === 'delete' || a === 'purge'
        const cls = `flex size-8 shrink-0 items-center justify-center rounded-lg ${danger ? 'text-danger hover:bg-danger-soft' : a === 'open' ? 'text-brand-600 hover:bg-brand-primary-soft' : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary'}`
        if (a === 'open') {
          return <Link key={a} to={portalPath(`/projects/${p.id}`)} aria-label={label} title={label} className={cls} data-testid={`settings-project-open-${p.id}`}><Icon size={15} aria-hidden /></Link>
        }

        return (
          <button key={a} type="button" aria-label={label} title={label} className={cls} data-testid={`settings-project-${a}-${p.id}`}
            onClick={() => setDialog({ kind: a, project: { id: p.id, name: p.name, client_workspace_id: p.client_workspace_id, status: stateOf(p) } })}>
            <Icon size={15} aria-hidden />
          </button>
        )
      })}
    </div>
  )

  return (
    <div className="min-w-0 space-y-3">
      <form onSubmit={doCreate} className="rounded-2xl border border-border bg-surface p-4">
        <h2 className="mb-3 flex items-center gap-2 text-base font-bold text-text-primary"><span className="flex size-7 items-center justify-center rounded-lg bg-brand-primary-soft text-brand-600"><Plus size={15} aria-hidden /></span> {ar ? 'مشروع جديد' : 'New project'}</h2>
        {err && <div className="mb-3"><Alert severity="danger" title={ar ? 'تعذّر الإنشاء' : 'Could not create it'}>{err}</Alert></div>}
        <div className={`grid gap-3 ${hasClients ? 'sm:grid-cols-[1fr_1fr_auto]' : 'sm:grid-cols-[1fr_auto]'}`}>
          {hasClients && <Field label={ar ? 'العميل' : 'Client'} htmlFor="pj-client"><Select id="pj-client" value={form.client_workspace_id} onChange={(e) => setForm({ ...form, client_workspace_id: e.target.value })} options={(clients.data ?? []).map((c) => ({ value: c.id, label: c.name }))} placeholder={ar ? 'اختر العميل' : 'Choose a client'} /></Field>}
          <Field label={ar ? 'اسم المشروع' : 'Project name'} htmlFor="pj-name"><Input id="pj-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></Field>
          <div className="flex items-end"><Button type="submit" disabled={create.isPending}>{ar ? 'إنشاء' : 'Create'}</Button></div>
        </div>
      </form>

      {/* The tiles are the filters: pressing one shows its projects, the pressed one is marked. */}
      <ul role="group" aria-label={ar ? 'تصفية المشاريع' : 'Filter projects'} data-testid="settings-projects-filter"
        className={`grid grid-cols-2 gap-2 ${showTrash ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} [&>li]:min-w-0 ${showTrash ? '' : 'max-lg:[&>li:last-child]:col-span-2'}`}>
        <Tile testId="settings-projects-filter-active" icon={FolderKanban} label={lt('projects.lifecycle.filter.active', ar)} n={activeRows.length} pressed={filter === 'active'} onClick={() => setFilter('active')}
          visual={activeRows.length > 0 ? <SetupBar done={activeRows.length - unfinished.length} all={activeRows.length} ar={ar} /> : undefined} />
        <Tile testId="settings-projects-filter-unfinished" icon={CircleDashed} tone="warning" label={ar ? 'إعداد غير مكتمل' : 'Setup not finished'} n={unfinished.length} pressed={filter === 'unfinished'} onClick={() => setFilter('unfinished')} />
        <Tile testId="settings-projects-filter-archived" icon={Archive} tone="neutral" label={lt('projects.lifecycle.filter.archived', ar)} n={archived.data?.length} pressed={filter === 'archived'} onClick={() => setFilter('archived')} />
        {showTrash && <Tile testId="settings-projects-filter-trash" icon={Trash2} tone="danger" label={lt('projects.lifecycle.filter.trash', ar)} n={trash.data?.length} pressed={filter === 'trash'} onClick={() => setFilter('trash')} />}
      </ul>

      {/* Under the filters, above the list it speaks about: a longer message never moves the tiles under a finger. */}
      {notice !== null && (
        <div role="status" data-testid="settings-project-notice" className="flex items-center justify-between gap-3 rounded-xl border border-success bg-success-soft px-3 py-2 text-sm text-success">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-xs font-semibold opacity-80 hover:opacity-100">{ar ? 'إغلاق' : 'Dismiss'}</button>
        </div>
      )}

      <section className="rounded-2xl border border-border bg-surface p-3" data-testid="settings-projects">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <label className="relative flex h-9 min-w-0 flex-1 basis-52 items-center sm:max-w-xs">
            <Search size={15} className="pointer-events-none absolute start-3 text-text-muted" aria-hidden />
            <input type="search" value={term} onChange={(e) => setTerm(e.target.value)} data-testid="settings-projects-search" placeholder={ar ? 'ابحث بالمشروع أو العميل' : 'Find a project or client'} aria-label={ar ? 'بحث' : 'Search'}
              className="h-9 w-full min-w-0 rounded-full border border-border bg-surface ps-9 pe-3 text-sm text-text-primary placeholder:text-text-muted focus:border-brand-500 focus:outline-none" />
          </label>
          <span className="ms-auto text-xs text-text-muted" data-testid="settings-projects-count"><span className="tnum">{rows.length}</span> / <span className="tnum">{total}</span></span>
        </div>

        {current.isLoading ? <Skeleton className="h-40" /> : current.isError ? (
          <QueryFailure error={current.error} ar={ar} testId="settings-projects-list-failure" fallbackTitle={ar ? 'تعذّر تحميل المشاريع.' : 'The projects could not be loaded.'} />
        ) : rows.length === 0 ? (
          <div className="p-3"><EmptyState title={filter === 'unfinished' ? (ar ? 'كل المشاريع النشطة مكتملة الإعداد' : 'Every active project is set up') : lt(`projects.lifecycle.empty.${filter}`, ar)} /></div>
        ) : (
          <ul className="grid grid-cols-1 gap-1.5 xl:grid-cols-2 [&>li]:min-w-0 xl:[&>li:last-child:nth-child(odd)]:col-span-2" data-testid="settings-projects-list">
            {rows.map((p) => {
              const client = clientName(p)
              const state = stateOf(p)
              const openable = projectRowActions(state, perms).includes('open')
              // `dir="auto"`: a Latin name in an Arabic page is cut at its own end, never at its start.
              const name = <span dir="auto" className="truncate text-sm font-semibold text-text-primary" title={p.name}>{p.name}</span>
              const status = <span data-testid={`settings-project-status-${p.id}`} className={`shrink-0 rounded-full px-1.5 py-0.5 text-xs font-semibold ${TONE_CLASS[lifecycleTone(state)] ?? TONE_CLASS.neutral}`}>{lifecycleLabel(state, ar)}</span>

              return (
                <li key={p.id} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl border border-border px-3 py-2 sm:flex-nowrap" data-testid={`settings-project-card-${p.id}`}>
                  <span aria-hidden className={`flex size-9 shrink-0 items-center justify-center rounded-lg text-sm font-extrabold ${toneOf(client || p.name)}`}>{initialOf(client || p.name)}</span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    {/* Name and state on one line; the client under it. */}
                    <span className="flex min-w-0 items-center gap-2">
                      {openable ? <Link to={portalPath(`/projects/${p.id}`)} className="flex min-w-0 hover:underline" tabIndex={-1}>{name}</Link> : <span className="flex min-w-0">{name}</span>}
                      {status}
                    </span>
                    <span className="flex min-w-0 items-center gap-x-2 text-xs text-text-muted">
                      {client !== '' && !sameName(client, p.name) && (
                        <span className="inline-flex min-w-0 items-center gap-1" data-testid={`settings-project-client-${p.id}`}><Building2 size={11} className="shrink-0" aria-hidden /><span dir="auto" className="truncate" title={client}>{client}</span></span>
                      )}
                      {/* On a phone the ring gives way to its figure, so the row keeps its steps on one line. */}
                      {state !== 'deleted' && <span className="tnum shrink-0 sm:hidden">{formatWholePercent(p.setup_completion)}</span>}
                      {state === 'deleted' && p.purge_after && (
                        <span className="inline-flex shrink-0 items-center gap-1 text-danger" data-testid={`settings-project-purge-${p.id}`}><CalendarClock size={11} aria-hidden />{lt('projects.lifecycle.col.purge_after', ar)} <span className="tnum">{fmtDate(p.purge_after)}</span></span>
                      )}
                    </span>
                  </span>
                  {state !== 'deleted' && <SetupRing id={p.id} value={setupOf(p)} label={lt('projects.lifecycle.col.setup', ar)} raw={p.setup_completion} />}
                  {actions(p)}
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <ProjectLifecycleDialog state={dialog} ar={ar} onClose={() => setDialog(null)} onDone={(message) => { setDialog(null); setNotice(message) }} />
    </div>
  )
}

function Tile({ testId, icon: Icon, label, n, pressed, onClick, visual, tone }: {
  testId: string; icon: typeof Archive; label: string; n: number | undefined; pressed: boolean; onClick: () => void; visual?: ReactNode
  tone?: 'warning' | 'neutral' | 'danger'
}) {
  const iconTone = tone === 'warning' ? 'bg-warning-soft text-warning' : tone === 'danger' ? 'bg-danger-soft text-danger' : tone === 'neutral' ? 'bg-surface-secondary text-text-secondary' : 'bg-brand-primary-soft text-brand-600'
  return (
    <li>
      <button type="button" onClick={onClick} aria-pressed={pressed} data-testid={testId}
        className={`flex h-full w-full min-w-0 items-center gap-3 rounded-2xl border px-3 py-2.5 text-start transition-colors ${pressed ? 'border-brand-500 bg-brand-primary-soft/40' : 'border-border bg-surface hover:bg-surface-hover'}`}>
        <span aria-hidden className={`flex size-9 shrink-0 items-center justify-center rounded-xl ${iconTone}`}><Icon size={17} /></span>
        <span className="min-w-0 flex-1">
          <span className="tnum block text-xl font-extrabold leading-tight text-text-primary">{n === undefined ? '—' : n.toLocaleString('en-US')}</span>
          <span className="block truncate text-xs text-text-muted">{label}</span>
        </span>
        {visual && <span className="hidden shrink-0 sm:flex">{visual}</span>}
      </button>
    </li>
  )
}

/** How many active projects are fully set up, as one bar. */
function SetupBar({ done, all, ar }: { done: number; all: number; ar: boolean }) {
  return (
    <span className="flex h-2 w-16 overflow-hidden rounded-full bg-warning-soft" data-testid="settings-projects-setup-bar"
      title={ar ? `مكتمل الإعداد ${done} من ${all}` : `${done} of ${all} set up`}>
      <span className="bg-success" style={{ width: `${(done / all) * 100}%` }} />
    </span>
  )
}

/** A project's setup as a ring, with its figure beside it. */
function SetupRing({ id, value, label, raw }: { id: string; value: number; label: string; raw: number | null | undefined }) {
  const r = 11
  const c = 2 * Math.PI * r
  return (
    <span className="hidden shrink-0 items-center gap-1.5 sm:flex" data-testid={`settings-project-setup-${id}`} title={`${label} ${formatWholePercent(raw)}`}>
      <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden className="-rotate-90">
        <circle cx="14" cy="14" r={r} fill="none" strokeWidth="3" className="stroke-surface-secondary" />
        <circle cx="14" cy="14" r={r} fill="none" strokeWidth="3" strokeLinecap="round" strokeDasharray={`${(value / 100) * c} ${c}`}
          className={value >= 100 ? 'stroke-success' : 'stroke-brand-500'} />
      </svg>
      <span className="tnum w-9 text-xs text-text-secondary">{formatWholePercent(raw)}</span>
    </span>
  )
}
