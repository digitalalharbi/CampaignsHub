import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, Check, CheckCircle2, ChevronDown, Clock3, FolderKanban, Link2Off, Loader2, RefreshCw, Search, TriangleAlert, X } from 'lucide-react'
import { FitPage } from '@/components/fit/FitPage'
import { Pager } from '@/components/fit/Pager'
import { Skeleton } from '@/components/ui/States'
import { ProviderMark } from '@/components/ProviderMark'
import { providerLabel } from '@/features/campaigns/labels'
import { projects as countedProjects } from '@/lib/counted'
import { canonicalPlatform, sortByPlatform } from '@/lib/platforms'
import { useUi } from '@/stores/ui'
import { accountHealthLabel } from './accountHealth'
import { fetchClientsIntegrationOverview, syncAccountNow, type ClientIntegrationRow } from './api'
import { useAuth } from '@/stores/auth'
import { dataAge, syncFailureLabel } from './syncFailureLabel'

/**
 * INTEGRATIONS-ALL-CLIENTS-002 (Owner 2026-12-25: «الصفحات التي تخص كل المشاريع … بدائية تحتاج تواكب تطور النظام») —
 * every project the agency reaches as one board, in the system's card logic:
 *
 * - four tiles that ARE the filter (every project / needs action / healthy / no sources), one stacked bar of the split;
 * - a search box and one chip per platform (its logo, how many projects use it, a dot when one of them needs a hand);
 * - one compact row per project (Owner 21:07: «خلها بنفس الشكل السابق صفوف لكن تكون اكثر ابداعية»): a stripe in its state's
 *   colour, its name and client, what happened → what is required in the sync's own words, every platform with its own
 *   state, and the action at the end.
 *
 * Still one read (`/integrations/clients-overview`); opening a card makes that project the working one, as before.
 * No list to pick from (Owner: no dropdowns), and no sideways scroll at any width.
 */
type StatusFilter = 'all' | 'action' | 'healthy' | 'none'
type Issue = ClientIntegrationRow['issues'][number]

const PER_PAGE = 15

const stateOf = (r: ClientIntegrationRow): Exclude<StatusFilter, 'all'> => (r.sources === 0 ? 'none' : r.needs_action ? 'action' : 'healthy')

/** A refused grant or a failed run stops the data; an old or never-run sync only delays it. */
const issueTone = (i: Issue): 'danger' | 'warning' => (i.reason === 'failed' || i.reason === 'access_lost' ? 'danger' : 'warning')

/**
 * INTEGRATIONS-SCOPE-001 — with a client chosen in the top bar but no project (a client of no project yet), the board is
 * that client's rows, with a chip that says so and clears it.
 */
export function AllClientsIntegrations({ onPick, viewSwitch, clientId = null, onClearClient }: {
  onPick: (clientId: string, projectId: string | null) => void; viewSwitch?: ReactNode; clientId?: string | null; onClearClient?: () => void
}) {
  const locale = useUi((s) => s.locale)
  const ar = locale === 'ar'
  const [status, setStatus] = useState<StatusFilter>('all')
  const canSync = useAuth((s) => s.hasPermission('integrations.connect'))
  const [platform, setPlatform] = useState<string | null>(null)
  const [term, setTerm] = useState('')
  const q = useQuery({ queryKey: ['integrations-clients-overview'], queryFn: fetchClientsIntegrationOverview, retry: false })
  const rows = useMemo(() => (q.data ?? []).filter((r) => clientId === null || r.client_id === clientId), [q.data, clientId])
  const scopedClient = clientId === null ? null : (q.data ?? []).find((r) => r.client_id === clientId)?.client_name ?? null

  const counts = useMemo(() => ({
    all: rows.length,
    action: rows.filter((r) => stateOf(r) === 'action').length,
    healthy: rows.filter((r) => stateOf(r) === 'healthy').length,
    none: rows.filter((r) => stateOf(r) === 'none').length,
  }), [rows])

  /* One chip per platform the agency uses: how many projects carry it, and whether one of them needs a hand there. */
  const platformChips = useMemo(() => {
    const seen = new Map<string, { key: string; n: number; troubled: boolean }>()
    for (const r of rows) {
      for (const p of r.platforms) {
        const key = canonicalPlatform(p)
        const entry = seen.get(key) ?? { key, n: 0, troubled: false }
        entry.n += 1
        entry.troubled ||= r.issues.some((i) => canonicalPlatform(i.provider) === key)
        seen.set(key, entry)
      }
    }

    return sortByPlatform([...seen.values()], (c) => c.key)
  }, [rows])

  const needle = term.trim().toLowerCase()
  const shown = rows.filter((r) =>
    (status === 'all' || stateOf(r) === status)
    && (platform === null || r.platforms.some((p) => canonicalPlatform(p) === platform))
    && (needle === '' || `${r.project_name ?? ''} ${r.client_name}`.toLowerCase().includes(needle)),
  )
  /* Trouble first, then the projects with nothing linked, then the healthy ones — each group in name order. */
  const ordered = [...shown].sort((a, b) => {
    const rank = { action: 0, none: 1, healthy: 2 } as const
    return rank[stateOf(a)] - rank[stateOf(b)] || (a.project_name ?? a.client_name).localeCompare(b.project_name ?? b.client_name, locale)
  })

  const [page, setPage] = useState(1)
  const pages = Math.max(1, Math.ceil(ordered.length / PER_PAGE))
  const current = Math.min(page, pages)
  useEffect(() => { setPage(1) }, [status, platform, needle])
  const pageRows = ordered.slice((current - 1) * PER_PAGE, current * PER_PAGE)
  const filtered = status !== 'all' || platform !== null || needle !== ''

  return (
    <FitPage
      testid="all-clients-integrations"
      fit={false}
      dir={ar ? 'rtl' : 'ltr'}
      introTestid="integrations-intro"
      title={ar ? 'التكاملات' : 'Integrations'}
      info={ar ? 'كل مشروع تصل إليه، وحالة كل منصة فيه — افتح مشروعًا ليصبح هو المشروع الحالي.' : 'Every project you reach and the state of each platform in it — open one to make it the working project.'}
      actions={viewSwitch}
      kpis={
        <div className="flex flex-col gap-2" dir={ar ? 'rtl' : 'ltr'}>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4" data-testid="all-clients-tiles">
            <Tile testid="all-clients-tile-all" active={status === 'all'} onClick={() => setStatus('all')} icon={FolderKanban} tone="brand" n={counts.all} label={ar ? 'كل المشاريع' : 'All projects'} />
            <Tile testid="all-clients-filter-action" countTestid="all-clients-needs-count" active={status === 'action'} onClick={() => setStatus((s) => (s === 'action' ? 'all' : 'action'))} icon={TriangleAlert} tone="warning" n={counts.action} label={ar ? 'يحتاج إجراء' : 'Needs action'} />
            <Tile testid="all-clients-tile-healthy" active={status === 'healthy'} onClick={() => setStatus((s) => (s === 'healthy' ? 'all' : 'healthy'))} icon={CheckCircle2} tone="success" n={counts.healthy} label={ar ? 'سليم' : 'Healthy'} />
            <Tile testid="all-clients-tile-none" active={status === 'none'} onClick={() => setStatus((s) => (s === 'none' ? 'all' : 'none'))} icon={Link2Off} tone="neutral" n={counts.none} label={ar ? 'بلا مصادر' : 'No sources'} />
          </div>
          {counts.all > 0 && (
            <div className="flex h-1.5 overflow-hidden rounded-full bg-surface-secondary" data-testid="all-clients-split" aria-hidden>
              {counts.action > 0 && <span className="bg-warning" style={{ width: `${(100 * counts.action) / counts.all}%` }} />}
              {counts.none > 0 && <span className="bg-text-muted/40" style={{ width: `${(100 * counts.none) / counts.all}%` }} />}
              {counts.healthy > 0 && <span className="bg-success" style={{ width: `${(100 * counts.healthy) / counts.all}%` }} />}
            </div>
          )}
        </div>
      }
      toolbar={
        <div className="flex min-w-0 flex-wrap items-center gap-2" dir={ar ? 'rtl' : 'ltr'}>
          <label className="relative flex h-9 min-w-0 flex-1 basis-56 items-center sm:max-w-xs">
            <Search size={15} className="pointer-events-none absolute start-3 text-text-muted" aria-hidden />
            <input
              type="search"
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              placeholder={ar ? 'ابحث باسم المشروع أو العميل' : 'Search a project or client'}
              aria-label={ar ? 'بحث في المشاريع' : 'Search projects'}
              data-testid="all-clients-search"
              className="h-9 w-full min-w-0 rounded-full border border-border bg-surface ps-9 pe-3 text-sm text-text-primary placeholder:text-text-muted focus:border-brand-500 focus:outline-none"
            />
          </label>
          <div className="flex min-w-0 flex-wrap items-center gap-1.5" role="group" aria-label={ar ? 'المنصة' : 'Platform'} data-testid="all-clients-platforms">
            {platformChips.map((c) => (
              <button
                key={c.key}
                type="button"
                aria-pressed={platform === c.key}
                onClick={() => setPlatform((p) => (p === c.key ? null : c.key))}
                title={providerLabel(c.key, locale)}
                data-testid={`all-clients-platform-${c.key}`}
                className={`relative flex h-9 items-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold transition-colors ${platform === c.key ? 'border-brand-500 bg-brand-primary-soft text-text-primary' : 'border-border bg-surface text-text-secondary hover:bg-surface-hover'}`}
              >
                <ProviderMark provider={c.key} size={16} />
                <span className="tnum">{c.n}</span>
                {c.troubled && <span className="absolute -top-0.5 end-0.5 size-2 rounded-full bg-warning ring-2 ring-surface" aria-label={ar ? 'فيها مشروع يحتاج إجراء' : 'A project needs action here'} />}
              </button>
            ))}
          </div>
          {scopedClient !== null && onClearClient && (
            <button type="button" onClick={onClearClient} data-testid="all-clients-client-scope" title={ar ? 'اعرض كل المشاريع' : 'Show every project'}
              className="flex h-9 min-w-0 items-center gap-1.5 rounded-full border border-brand-500 bg-brand-primary-soft px-3 text-xs font-semibold text-text-primary">
              <span className="max-w-[10rem] truncate">{scopedClient}</span>
              <X size={13} aria-hidden />
            </button>
          )}
          {filtered && (
            <button type="button" onClick={() => { setStatus('all'); setPlatform(null); setTerm('') }} data-testid="all-clients-clear" className="flex h-9 items-center gap-1 rounded-full px-2.5 text-xs font-semibold text-text-secondary hover:bg-surface-hover">
              <X size={13} aria-hidden /> {ar ? 'مسح' : 'Clear'}
            </button>
          )}
          <span className="ms-auto text-xs text-text-muted" data-testid="all-clients-total">{countedProjects(filtered ? ordered.length : rows.length, locale)}</span>
        </div>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col gap-2.5" dir={ar ? 'rtl' : 'ltr'}>
        {q.isLoading ? <Skeleton className="h-40 w-full" /> : q.isError ? (
          <p role="alert" className="text-sm font-semibold text-danger">{ar ? 'تعذّر تحميل المشاريع' : 'Could not load the projects'}</p>
        ) : ordered.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border px-6 py-8 text-center text-xs text-text-secondary" data-testid="all-clients-empty">
            {status === 'action' ? (ar ? 'لا يوجد مشروع يحتاج إجراء' : 'No project needs action') : filtered ? (ar ? 'لا مشروع يطابق البحث' : 'No project matches') : (ar ? 'لا مشاريع' : 'No projects')}
          </p>
        ) : (
          <>
            <ul className="flex flex-col gap-1.5" data-testid="all-clients-grid">
              {pageRows.map((r) => <ProjectRow key={rowKey(r)} row={r} ar={ar} locale={locale} onPick={onPick} canSync={canSync} />)}
            </ul>
            <Pager testid="all-clients-pager" page={current} pages={pages} onPage={setPage} total={ordered.length} ar={ar} hideWhenSingle compact />
          </>
        )}
      </div>
    </FitPage>
  )
}

const TILE_TONE = {
  brand: { chip: 'bg-brand-primary-soft text-brand-600', ring: 'border-brand-500 ring-1 ring-brand-500' },
  warning: { chip: 'bg-warning-soft text-warning', ring: 'border-warning ring-1 ring-warning' },
  success: { chip: 'bg-success-soft text-success', ring: 'border-success ring-1 ring-success' },
  neutral: { chip: 'bg-surface-secondary text-text-secondary', ring: 'border-text-muted ring-1 ring-text-muted' },
} as const

function Tile({ testid, countTestid, active, onClick, icon: Icon, tone, n, label }: {
  testid: string; countTestid?: string; active: boolean; onClick: () => void; icon: typeof FolderKanban; tone: keyof typeof TILE_TONE; n: number; label: string
}) {
  return (
    <button type="button" aria-pressed={active} onClick={onClick} data-testid={testid}
      className={`flex min-w-0 items-center gap-3 rounded-xl border bg-surface px-3 py-2.5 text-start transition-colors hover:bg-surface-hover ${active ? TILE_TONE[tone].ring : 'border-border'}`}>
      <span className={`flex size-10 shrink-0 items-center justify-center rounded-lg ${TILE_TONE[tone].chip}`}><Icon size={19} aria-hidden /></span>
      <span className="flex min-w-0 flex-col">
        <span className="tnum text-2xl font-extrabold leading-none text-text-primary" data-testid={countTestid}>{n}</span>
        <span className="truncate text-xs font-semibold text-text-secondary">{label}</span>
      </span>
    </button>
  )
}

function reasonText(i: Issue, ar: boolean): string {
  switch (i.reason) {
    case 'failed': return syncFailureLabel(i.error_category, ar)
    case 'access_lost': return accountHealthLabel('access_lost', ar)
    case 'never': return ar ? 'لم تتزامن بعد' : 'Never synced'
    default: return `${ar ? 'آخر مزامنة ناجحة' : 'Last good sync'} ${dataAge(i.last_synced_at, ar)}`
  }
}

/** What the person does about it, in one or two words. */
function requiredText(i: Issue, ar: boolean): string {
  switch (i.reason) {
    case 'access_lost': return ar ? 'أعد ربط الحساب' : 'Reconnect the account'
    case 'failed': return ar ? 'راجع الربط وأعد المزامنة' : 'Check the link and resync'
    case 'never': return ar ? 'شغّل أول مزامنة' : 'Run the first sync'
    default: return ar ? 'زامن الآن' : 'Sync now'
  }
}

/** A project's own id; a client that has no project yet is keyed by itself. */
const rowKey = (r: ClientIntegrationRow) => r.project_id ?? r.client_id

type Source = NonNullable<ClientIntegrationRow['accounts']>[number]
type SyncState = 'queued' | 'failed' | 'running'

function ProjectRow({ row, ar, locale, onPick, canSync }: { row: ClientIntegrationRow; ar: boolean; locale: 'ar' | 'en'; onPick: (clientId: string, projectId: string | null) => void; canSync: boolean }) {
  const name = row.project_name ?? row.client_name
  const state = stateOf(row)
  const issues = sortByPlatform(row.issues, (i) => i.provider)
  const sources = row.accounts ?? []
  const first = issues[0]
  const [open, setOpen] = useState(false)
  const [synced, setSynced] = useState<Record<string, SyncState>>({})
  const troubleOf = (key: string): 'danger' | 'warning' | null => {
    const mine = issues.filter((i) => canonicalPlatform(i.provider) === key)
    if (mine.length === 0) return null
    return mine.some((i) => issueTone(i) === 'danger') ? 'danger' : 'warning'
  }
  const tone = state === 'action' ? (first && issueTone(first) === 'danger' ? 'danger' : 'warning') : state === 'healthy' ? 'success' : 'neutral'
  const stripe = { danger: 'bg-danger', warning: 'bg-warning', success: 'bg-success', neutral: 'bg-border' }[tone]
  const Arrow = ar ? ArrowLeft : ArrowRight
  const allIssues = issues.map((i) => `${providerLabel(i.provider, locale)}${i.account ? ` · ${i.account}` : ''}: ${reasonText(i, ar)}`)
  /* A refused grant is not fixed by a sync: those sources are reconnected from the project, the rest can be asked for now. */
  const syncable = sources.filter((a) => a.reason !== 'access_lost')
  const busy = Object.values(synced).includes('running')

  const syncOne = async (id: string) => {
    if (row.project_id === null) return
    setSynced((s) => ({ ...s, [id]: 'running' }))
    try {
      await syncAccountNow(row.project_id, id)
      setSynced((s) => ({ ...s, [id]: 'queued' }))
    } catch {
      setSynced((s) => ({ ...s, [id]: 'failed' }))
    }
  }
  const syncAll = async () => { for (const a of syncable) await syncOne(a.id) }
  const queuedAll = syncable.length > 0 && syncable.every((a) => synced[a.id] === 'queued')

  return (
    <li className="min-w-0" data-testid={`all-clients-row-${rowKey(row)}`} data-needs-action={row.needs_action ? 'true' : 'false'} data-state={state}>
      <div className="relative overflow-hidden rounded-xl border border-border bg-surface transition-colors hover:bg-surface-hover/40">
        <span className={`absolute inset-y-0 start-0 w-1 ${stripe}`} aria-hidden />
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 py-2 ps-4 pe-2 lg:flex-nowrap">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-secondary text-sm font-extrabold text-text-primary" aria-hidden>{name.trim().charAt(0)}</span>
          <span className="flex min-w-0 flex-1 flex-col lg:w-52 lg:flex-none">
            {/* The name opens the project too, as «افتح» does: the row reads as the way in, not only the button at its end. */}
            {row.project_id !== null ? (
              <button type="button" onClick={() => onPick(row.client_id, row.project_id)} title={name} data-testid={`all-clients-name-${rowKey(row)}`} data-untranslatable
                className="min-w-0 truncate text-start text-sm font-bold text-text-primary hover:text-brand-600 focus-visible:text-brand-600 focus-visible:outline-none">{name}</button>
            ) : <span className="truncate text-sm font-bold text-text-primary" title={name}>{name}</span>}
            <span className="truncate text-xs text-text-muted" title={row.client_name}>{row.project_id === null ? (ar ? 'لا مشروع بعد' : 'No project yet') : row.client_name !== name ? row.client_name : (ar ? 'المشروع الرئيسي' : 'Main project')}</span>
          </span>
          <StateBadge state={state} tone={tone} ar={ar} testid={state === 'none' ? undefined : `all-clients-badge-${rowKey(row)}`} className="lg:order-last" />

          {/* What happened → what is required, on one line; the full list of issues is the line's tooltip. */}
          <span className={`flex min-w-0 items-center gap-1.5 text-xs lg:order-none lg:w-auto lg:flex-1 ${state === 'none' ? 'order-2 flex-1' : 'order-last w-full'}`} title={allIssues.join('\n')}>
            {state === 'action' && first ? (
              <>
                <span className={`flex min-w-0 items-center gap-1 rounded-md px-2 py-1 font-semibold text-text-primary ${tone === 'danger' ? 'bg-danger-soft' : 'bg-warning-soft'}`}>
                  <ProviderMark provider={first.provider} size={13} bare />
                  <span className="truncate">{reasonText(first, ar)}</span>
                  {issues.length > 1 && <span dir="ltr" className="tnum shrink-0 rounded bg-surface/60 px-1 text-text-secondary">+{issues.length - 1}</span>}
                </span>
                <Arrow size={13} className={`shrink-0 ${tone === 'danger' ? 'text-danger' : 'text-warning'}`} aria-hidden />
                <span className={`shrink-0 truncate font-bold ${tone === 'danger' ? 'text-danger' : 'text-warning'}`}>{requiredText(first, ar)}</span>
              </>
            ) : state === 'none' ? (
              <span className="flex min-w-0 items-center gap-1.5 text-text-muted"><Link2Off size={13} className="shrink-0" aria-hidden /><span className="truncate">{ar ? 'لا منصة مربوطة بعد' : 'No platform linked yet'}</span></span>
            ) : (
              <span className="flex min-w-0 items-center gap-1.5 text-text-secondary"><CheckCircle2 size={13} className="shrink-0 text-success" aria-hidden /><span className="truncate">{ar ? 'كل المصادر تتزامن' : 'Every source syncs'}{row.last_success_at ? ` · ${dataAge(row.last_success_at, ar)}` : ''}</span></span>
            )}
          </span>

          {row.sources > 0 && (
            <span className="hidden shrink-0 items-center gap-1 text-xs text-text-muted xl:flex" title={ar ? 'آخر مزامنة ناجحة' : 'Last good sync'} data-testid={`all-clients-last-${rowKey(row)}`}>
              <Clock3 size={12} aria-hidden /> {row.last_success_at ? dataAge(row.last_success_at, ar) : (ar ? 'لم تتزامن' : 'Never')}
            </span>
          )}
          {/* Below lg the name keeps the first line to itself (with its state); the platforms and the actions share the second. */}
          <span className="order-1 basis-full lg:hidden" aria-hidden />
          <span className="order-2 flex shrink-0 items-center gap-1.5 lg:order-none" data-testid={`all-clients-marks-${rowKey(row)}`}>
            {sortByPlatform(row.platforms, (k) => k).map((k) => {
              const trouble = troubleOf(canonicalPlatform(k))
              return (
                <span key={k} className="relative" title={`${providerLabel(k, locale)} — ${trouble ? (ar ? 'يحتاج إجراء' : 'needs action') : (ar ? 'سليم' : 'healthy')}`}>
                  <ProviderMark provider={k} size={18} />
                  <span className={`absolute -bottom-0.5 -end-0.5 size-2 rounded-full ring-2 ring-surface ${trouble === 'danger' ? 'bg-danger' : trouble === 'warning' ? 'bg-warning' : 'bg-success'}`} aria-hidden />
                </span>
              )
            })}
            {row.sources > 0 && <span className="tnum text-xs font-semibold text-text-muted" title={ar ? 'عدد الحسابات المربوطة' : 'Linked accounts'}>{row.sources}</span>}
          </span>

          <span className="order-2 ms-auto flex shrink-0 items-center gap-1 lg:order-last lg:ms-0">
            {canSync && syncable.length > 0 && row.project_id !== null && (
              <button type="button" onClick={() => void syncAll()} disabled={busy || queuedAll} data-testid={`all-clients-sync-${rowKey(row)}`}
                title={ar ? 'زامن كل حسابات المشروع الآن' : 'Sync every account of the project now'}
                className="flex h-8 items-center gap-1 rounded-lg border border-border px-2.5 text-xs font-semibold text-text-primary hover:bg-surface disabled:opacity-60">
                {busy ? <Loader2 size={13} className="animate-spin" aria-hidden /> : queuedAll ? <Check size={13} className="text-success" aria-hidden /> : <RefreshCw size={13} aria-hidden />}
                {queuedAll ? (ar ? 'في الطابور' : 'Queued') : (ar ? 'زامن' : 'Sync')}
              </button>
            )}
            <button
              type="button"
              onClick={() => onPick(row.client_id, row.project_id)}
              data-testid={`all-clients-open-${rowKey(row)}`}
              className={`flex h-8 shrink-0 items-center rounded-lg px-3 text-xs font-bold transition-colors ${state === 'healthy' ? 'border border-border text-text-primary hover:bg-surface' : 'bg-brand-500 text-white hover:bg-brand-600'}`}
            >
              {row.project_id === null ? (ar ? 'أضف مشروعًا' : 'Add a project') : state === 'action' ? (first?.reason === 'access_lost' ? (ar ? 'أعد الربط' : 'Reconnect') : (ar ? 'عالج' : 'Fix')) : state === 'none' ? (ar ? 'اربط منصة' : 'Link a platform') : (ar ? 'افتح' : 'Open')}
            </button>
            {sources.length > 0 && (
              <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} data-testid={`all-clients-expand-${rowKey(row)}`}
                aria-label={ar ? 'حسابات المشروع' : 'Project accounts'}
                className="flex size-8 items-center justify-center rounded-lg text-text-secondary hover:bg-surface">
                <ChevronDown size={16} className={`transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
              </button>
            )}
          </span>
        </div>

        {open && (
          <ul className="grid min-w-0 grid-cols-1 gap-1.5 border-t border-border bg-surface-secondary/40 py-2 ps-4 pe-2 sm:grid-cols-2 xl:grid-cols-3" data-testid={`all-clients-accounts-${rowKey(row)}`}>
            {sources.map((a) => <SourceChip key={a.id} source={a} ar={ar} locale={locale} canSync={canSync && row.project_id !== null} state={synced[a.id]} onSync={() => void syncOne(a.id)} />)}
          </ul>
        )}
      </div>
    </li>
  )
}

/** One account of the project: its platform, its name, its own state, and a sync of its own. */
function SourceChip({ source: a, ar, locale, canSync, state, onSync }: { source: Source; ar: boolean; locale: 'ar' | 'en'; canSync: boolean; state?: SyncState; onSync: () => void }) {
  const tone = a.reason === null ? 'success' : a.reason === 'failed' || a.reason === 'access_lost' ? 'danger' : 'warning'
  const said = a.reason === null
    ? `${ar ? 'تعمل' : 'Working'}${a.last_synced_at ? ` · ${dataAge(a.last_synced_at, ar)}` : ''}`
    : reasonText({ provider: a.provider, account: a.name, reason: a.reason, error_category: a.error_category, last_synced_at: a.last_synced_at }, ar)

  return (
    <li className="flex min-w-0 items-center gap-2 rounded-lg border border-border bg-surface px-2 py-1.5" data-testid={`all-clients-account-${a.id}`} data-reason={a.reason ?? 'ok'}>
      <ProviderMark provider={a.provider} size={18} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-xs font-semibold text-text-primary" title={a.name ?? providerLabel(a.provider, locale)}>{a.name ?? providerLabel(a.provider, locale)}</span>
        <span className={`truncate text-xs ${tone === 'success' ? 'text-text-muted' : tone === 'danger' ? 'text-danger' : 'text-warning'}`}>{said}</span>
      </span>
      {canSync && a.reason !== 'access_lost' && (
        <button type="button" onClick={onSync} disabled={state === 'running' || state === 'queued'} data-testid={`all-clients-account-sync-${a.id}`}
          aria-label={ar ? 'زامن هذا الحساب' : 'Sync this account'} title={state === 'failed' ? (ar ? 'تعذّرت المزامنة — أعد المحاولة' : 'Could not sync — try again') : (ar ? 'زامن هذا الحساب' : 'Sync this account')}
          className={`flex size-7 shrink-0 items-center justify-center rounded-md hover:bg-surface-hover disabled:opacity-70 ${state === 'failed' ? 'text-danger' : 'text-text-secondary'}`}>
          {state === 'running' ? <Loader2 size={13} className="animate-spin" aria-hidden /> : state === 'queued' ? <Check size={13} className="text-success" aria-hidden /> : <RefreshCw size={13} aria-hidden />}
        </button>
      )}
    </li>
  )
}

function StateBadge({ state, tone, ar, testid, className = '' }: { state: Exclude<StatusFilter, 'all'>; tone: 'danger' | 'warning' | 'success' | 'neutral'; ar: boolean; testid?: string; className?: string }) {
  const cls = { danger: 'bg-danger-soft text-danger', warning: 'bg-warning-soft text-warning', success: 'bg-success-soft text-success', neutral: 'bg-surface-secondary text-text-secondary' }[tone]
  const label = state === 'none' ? (ar ? 'لا مصادر' : 'No sources') : state === 'action' ? (ar ? 'يحتاج إجراء' : 'Needs action') : (ar ? 'سليم' : 'Healthy')

  return <span data-testid={testid} className={`flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold ${cls} ${className}`}><span className="size-1.5 rounded-full bg-current" aria-hidden />{label}</span>
}
