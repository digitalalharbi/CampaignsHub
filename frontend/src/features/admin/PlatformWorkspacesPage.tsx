import { useEffect, useState, type ReactNode } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  AlertTriangle, ArrowDownAZ, Bot, Building2, CircleDashed, Clock3, Copy, FolderKanban, KeyRound, LifeBuoy, LogIn, Megaphone, Plus, Search,
  Settings2, ShieldCheck, ShieldOff, Sparkles, Unplug, Users, type LucideIcon,
} from 'lucide-react'
import { enterWorkspaceAsOwner, fetchTenants, setTenantStatus, type PlatformTenant, type WorkspaceSort } from './api'
import { accountTypeLabel, workspacePlanLabel } from './labels'
import { WorkspaceDetail } from './WorkspaceDetail'
import { SupportAccessDialog } from './SupportAccessDialog'
import { CreateWorkspaceDialog } from './CreateWorkspaceDialog'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { ErrorState, Skeleton } from '@/components/ui/States'
import { Pager } from '@/components/fit/Pager'
import { Num } from '@/components/ui/Num'
import { initialOf, toneOf } from '@/features/settings/access/people'
import { relativeTime } from '@/features/projects/integrationsControl'
import { deleteData, getData, toApiError } from '@/lib/api/client'
import { useReasonGate } from './ReasonedSave'
import { ReasonPicker } from './ReasonPicker'
import { useUi } from '@/stores/ui'

type Filter = 'all' | 'active' | 'suspended' | 'trial' | 'onboarding'

const FILTERS: Filter[] = ['all', 'active', 'suspended', 'trial', 'onboarding']
const SORTS: WorkspaceSort[] = ['name', 'newest', 'active']

/** What each tile asks the server for. */
const QUERY: Record<Filter, { status?: string; plan?: string; onboarding?: 'pending' }> = {
  all: {}, active: { status: 'active' }, suspended: { status: 'suspended' }, trial: { plan: 'trial' }, onboarding: { onboarding: 'pending' },
}

/**
 * ADMIN-WORKSPACES-002 — every workspace on the platform, and everything the owner does to one, on one page.
 *
 * «دخول المساحات» and «المستأجرون» were two pages about the same rows: one only entered a workspace, the other only managed
 * it. The tiles count the whole platform and are the filters; each row says who the workspace is (its owner), how large it
 * is and whether anybody uses it, and carries the three things done to a workspace without opening it — enter as its owner,
 * enter for support, suspend or reactivate. Everything else opens in its detail, in parts. The filter, the order and the
 * search live in the address, so a link opens the same view.
 *
 * PLATFORM-OWNER-ACCESS-001 still holds: entering as the owner asks for the password only when this browser has not confirmed
 * one in the last 8 hours, needs an authenticator app on the account, and ends in a full page load.
 */
export function PlatformWorkspacesPage() {
  const ar = useUi((s) => s.locale) === 'ar'
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [params, setParams] = useSearchParams()
  const filter: Filter = FILTERS.find((f) => f === params.get('show')) ?? 'all'
  const sort: WorkspaceSort = SORTS.find((s) => s === params.get('sort')) ?? 'name'
  const term = params.get('q') ?? ''
  const page = Math.max(1, Number(params.get('page')) || 1)
  const [q, setQ] = useState(term)
  useEffect(() => setQ(term), [term])

  const set = (next: Record<string, string | null>) => {
    const p = new URLSearchParams(params)
    for (const [k, v] of Object.entries(next)) {
      if (v === null || v === '') p.delete(k)
      else p.set(k, v)
    }
    if (!('page' in next)) p.delete('page')
    setParams(p, { replace: true })
  }

  const [asking, setAsking] = useState<PlatformTenant | null>(null)
  const [needsTwoStep, setNeedsTwoStep] = useState(false)
  const [supporting, setSupporting] = useState<PlatformTenant | null>(null)
  const [switching, setSwitching] = useState<{ tenant: PlatformTenant; next: 'active' | 'suspended' } | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [creating, setCreating] = useState(params.get('new') === '1')

  const list = useQuery({
    queryKey: ['admin', 'workspaces', filter, sort, term, page],
    queryFn: () => fetchTenants({ ...QUERY[filter], q: term || undefined, sort, page }),
    placeholderData: keepPreviousData,
  })

  const enter = useMutation({
    meta: { feedback: 'none' },
    mutationFn: ({ tenant, password }: { tenant: PlatformTenant; password?: string }) => enterWorkspaceAsOwner(tenant.id, password),
    onSuccess: (r) => window.location.assign(r.landing_path),
    onError: (error, { tenant, password }) => {
      const e = toApiError(error)
      if (e.errors?.two_step) {
        setAsking(null)
        setNeedsTwoStep(true)
        return
      }
      // The browser has no confirmation for this window yet: ask once, then every switch for 8 hours goes straight in.
      if (e.errors?.current_password && !password) setAsking(tenant)
    },
  })

  const tenants = list.data?.tenants ?? []
  const counts = list.data?.meta.counts
  const total = list.data?.meta.total ?? 0
  const perPage = list.data?.meta.per_page ?? 25
  const pages = Math.max(1, Math.ceil(total / perPage))
  const now = new Date()

  return (
    <div className="flex w-full flex-col gap-3" data-testid="owner-workspaces">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="flex items-center gap-2 font-heading text-2xl font-extrabold tracking-tight text-text-primary">
          {ar ? 'المساحات' : 'Workspaces'}
          {counts && <span className="tnum rounded-full bg-surface-secondary px-2 py-0.5 text-xs font-bold text-text-secondary">{counts.all.toLocaleString('en-US')}</span>}
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <ConnectorPill ar={ar} />
          <Button size="sm" variant="secondary" data-testid="owner-workspaces-admin" onClick={() => navigate('/admin')}>
            <ShieldCheck size={14} />{ar ? 'لوحة الإدارة' : 'Admin panel'}
          </Button>
          <Button size="sm" data-testid="add-workspace" onClick={() => setCreating(true)}>
            <Plus size={14} />{ar ? 'إنشاء مساحة عمل' : 'Add a workspace'}
          </Button>
        </div>
      </header>

      {/* The tiles are the filters: they count the whole platform, and pressing one narrows the list to it. */}
      <ul role="group" aria-label={ar ? 'تصفية المساحات' : 'Filter workspaces'} data-testid="ws-filters"
        className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5 [&>li]:min-w-0 max-sm:[&>li:last-child]:col-span-2">
        <Tile id="all" icon={Building2} label={ar ? 'كل المساحات' : 'All workspaces'} n={counts?.all} pressed={filter === 'all'} onClick={() => set({ show: null })}
          visual={counts && counts.all > 0 ? <ShareBar part={counts.active} whole={counts.all} title={ar ? `نشطة ${counts.active} من ${counts.all}` : `${counts.active} of ${counts.all} active`} /> : undefined} />
        <Tile id="active" icon={ShieldCheck} tone="success" label={ar ? 'نشطة' : 'Active'} n={counts?.active} pressed={filter === 'active'} onClick={() => set({ show: 'active' })} />
        <Tile id="suspended" icon={ShieldOff} tone="danger" label={ar ? 'موقوفة' : 'Suspended'} n={counts?.suspended} pressed={filter === 'suspended'} onClick={() => set({ show: 'suspended' })} />
        <Tile id="trial" icon={Sparkles} tone="gold" label={ar ? 'على التجربة' : 'On trial'} n={counts?.trial} pressed={filter === 'trial'} onClick={() => set({ show: 'trial' })} />
        <Tile id="onboarding" icon={CircleDashed} tone="warning" label={ar ? 'إعداد غير مكتمل' : 'Setup not finished'} n={counts?.onboarding} pressed={filter === 'onboarding'} onClick={() => set({ show: 'onboarding' })} />
      </ul>

      <section className="rounded-2xl border border-border bg-surface p-3" aria-label={ar ? 'المساحات' : 'Workspaces'}>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <form role="search" className="relative flex h-9 min-w-0 flex-1 basis-52 items-center sm:max-w-xs"
            onSubmit={(e) => { e.preventDefault(); set({ q: q.trim() || null }) }}>
            <Search size={15} className="pointer-events-none absolute start-3 text-text-muted" aria-hidden />
            <input data-testid="owner-workspaces-search" value={q} onChange={(e) => setQ(e.target.value)}
              aria-label={ar ? 'ابحث في المساحات' : 'Search workspaces'} placeholder={ar ? 'ابحث بالاسم أو المعرّف' : 'Search by name or slug'}
              className="h-9 w-full min-w-0 rounded-full border border-border bg-surface ps-9 pe-3 text-sm text-text-primary placeholder:text-text-muted focus:border-brand-500 focus:outline-none" />
          </form>
          <div role="group" aria-label={ar ? 'الترتيب' : 'Order'} className="flex flex-wrap items-center gap-1.5" data-testid="ws-sort">
            <SortChip id="name" icon={ArrowDownAZ} label={ar ? 'الاسم' : 'Name'} pressed={sort === 'name'} onClick={() => set({ sort: null })} />
            <SortChip id="newest" icon={Plus} label={ar ? 'الأحدث' : 'Newest'} pressed={sort === 'newest'} onClick={() => set({ sort: 'newest' })} />
            <SortChip id="active" icon={Clock3} label={ar ? 'آخر استخدام' : 'Last used'} pressed={sort === 'active'} onClick={() => set({ sort: 'active' })} />
          </div>
          {list.isSuccess && <span data-testid="ws-count" className="tnum ms-auto text-xs font-semibold text-text-muted">{tenants.length.toLocaleString('en-US')} / {total.toLocaleString('en-US')}</span>}
        </div>

        {list.isPending && <div className="grid gap-2">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-16 rounded-xl" />)}</div>}
        {list.isError && <ErrorState error={list.error} ar={ar} title={ar ? 'تعذّر تحميل المساحات' : 'Could not load the workspaces'} onRetry={() => void list.refetch()} />}
        {list.isSuccess && tenants.length === 0 && (
          <p data-testid="ws-empty" className="rounded-xl border border-dashed border-border px-4 py-10 text-center text-sm text-text-muted">
            {term || filter !== 'all' ? (ar ? 'لا مساحات تطابق ما اخترت.' : 'No workspace matches what you chose.') : (ar ? 'لا مساحات بعد.' : 'No workspaces yet.')}
          </p>
        )}
        {list.isSuccess && tenants.length > 0 && (
          <div data-testid="owner-workspaces-list">
            <ul data-testid="tenant-list" className="divide-y divide-border overflow-hidden rounded-xl border border-border">
              {tenants.map((t) => (
                <WorkspaceRow key={t.id} t={t} ar={ar} now={now} entering={enter.isPending && enter.variables?.tenant.id === t.id} busy={enter.isPending}
                  onOpen={() => setOpenId(t.id)} onEnter={() => enter.mutate({ tenant: t })} onSupport={() => setSupporting(t)}
                  onSwitch={() => setSwitching({ tenant: t, next: t.status === 'suspended' ? 'active' : 'suspended' })} />
              ))}
            </ul>
            {pages > 1 && (
              <div className="mt-2">
                <Pager testid="ws-pager" ar={ar} page={page} pages={pages} onPage={(n) => set({ page: String(n) })} total={total} compact />
              </div>
            )}
          </div>
        )}
      </section>

      {openId && <WorkspaceDetail id={openId} ar={ar} onClose={() => setOpenId(null)} />}
      {supporting && <SupportAccessDialog tenant={supporting} ar={ar} onClose={() => setSupporting(null)} />}
      <CreateWorkspaceDialog open={creating} onClose={() => { setCreating(false); if (params.has('new')) set({ new: null }) }} ar={ar} />
      {switching && <StatusStep switching={switching} ar={ar} onClose={() => setSwitching(null)} onDone={() => { setSwitching(null); void qc.invalidateQueries({ queryKey: ['admin'] }) }} />}

      {asking && <PasswordStep tenant={asking} ar={ar} pending={enter.isPending} error={enter.isError && enter.variables?.password ? toApiError(enter.error).message : null} onClose={() => setAsking(null)} onSubmit={(password) => enter.mutate({ tenant: asking, password })} />}

      {needsTwoStep && (
        <Modal open onClose={() => setNeedsTwoStep(false)} title={ar ? 'فعّل تطبيق المصادقة' : 'Turn on an authenticator app'}>
          <div className="flex flex-col gap-3" data-testid="owner-two-step-required">
            <p className="text-sm text-text-secondary">
              {ar ? 'الدخول الكامل للمساحات يتطلب التحقق بخطوتين عبر تطبيق مصادقة.' : 'Full access to workspaces needs two-step sign-in with an authenticator app.'}
            </p>
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="secondary" onClick={() => setNeedsTwoStep(false)}>{ar ? 'إغلاق' : 'Close'}</Button>
              <Button size="sm" onClick={() => navigate('/admin/account/security')}>{ar ? 'الأمان والجلسات' : 'Security & sessions'}</Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

const TONE = {
  brand: 'bg-brand-primary-soft text-brand-600',
  success: 'bg-success-soft text-success',
  danger: 'bg-danger-soft text-danger',
  warning: 'bg-warning-soft text-warning',
  info: 'bg-[var(--info-background)] text-info',
  // ADMIN-CONTROL-SAVE-001 (Owner 2026-12-28) — the brand's orange, from the logo, as the console's second accent.
  gold: 'bg-brand-gold/15 text-brand-gold',
} as const

function Tile({ id, icon: Icon, label, n, pressed, onClick, tone = 'brand', visual }: {
  id: Filter; icon: LucideIcon; label: string; n: number | undefined; pressed: boolean; onClick: () => void; tone?: keyof typeof TONE; visual?: ReactNode
}) {
  return (
    <li>
      <button type="button" onClick={onClick} aria-pressed={pressed} data-testid={`ws-filter-${id}`}
        className={`flex h-full w-full min-w-0 items-center gap-3 rounded-2xl border px-3 py-2.5 text-start transition-colors ${pressed ? 'border-brand-500 bg-brand-primary-soft/40' : 'border-border bg-surface hover:bg-surface-hover'}`}>
        <span aria-hidden className={`flex size-9 shrink-0 items-center justify-center rounded-xl ${TONE[tone]}`}><Icon size={17} /></span>
        <span className="min-w-0 flex-1">
          <span className="tnum block text-xl font-extrabold leading-tight text-text-primary">{n === undefined ? '—' : n.toLocaleString('en-US')}</span>
          <span className="block truncate text-xs text-text-muted">{label}</span>
          {/* Under the label, never beside it: beside it, the bar took the label's width and «كل المساحات» read «كل ا…». */}
          {visual && <span className="mt-1 flex">{visual}</span>}
        </span>
      </button>
    </li>
  )
}

/** How much of the platform is active, as one bar. */
function ShareBar({ part, whole, title }: { part: number; whole: number; title: string }) {
  return (
    <span className="flex h-1.5 w-full max-w-24 overflow-hidden rounded-full bg-danger-soft" title={title} data-testid="ws-active-bar">
      <span className="bg-success" style={{ width: `${(part / whole) * 100}%` }} />
    </span>
  )
}

function SortChip({ id, icon: Icon, label, pressed, onClick }: { id: WorkspaceSort; icon: LucideIcon; label: string; pressed: boolean; onClick: () => void }) {
  return (
    <button type="button" data-testid={`ws-sort-${id}`} aria-pressed={pressed} onClick={onClick}
      className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors ${pressed ? 'border-brand-500 bg-brand-primary-soft text-brand-700' : 'border-border text-text-secondary hover:bg-surface-hover'}`}>
      <Icon size={13} aria-hidden />{label}
    </button>
  )
}

/**
 * One workspace: who it is, how large and how used, and the three actions done to a workspace without opening it.
 * The name is the first button and opens the detail.
 */
function WorkspaceRow({ t, ar, now, entering, busy, onOpen, onEnter, onSupport, onSwitch }: {
  t: PlatformTenant; ar: boolean; now: Date; entering: boolean; busy: boolean
  onOpen: () => void; onEnter: () => void; onSupport: () => void; onSwitch: () => void
}) {
  const suspended = t.status === 'suspended'
  const used = relativeTime(t.last_active_at, now, ar)
  const owner = t.owner?.name || t.owner?.email

  return (
    <li data-testid={`tenant-${t.slug}`} data-status={t.status}
      className={`grid grid-cols-1 items-center gap-x-4 gap-y-2 px-3 py-2.5 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_auto_auto] ${suspended ? 'bg-danger-soft/30' : ''}`}>
      <button type="button" onClick={onOpen} data-testid={`ws-open-${t.slug}`} className="flex min-w-0 items-center gap-3 rounded-lg text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600">
        <span aria-hidden className={`flex size-10 shrink-0 items-center justify-center rounded-xl text-sm font-extrabold ${toneOf(t.slug)}`}>{initialOf(t.name)}</span>
        <span className="min-w-0">
          <span className="block w-fit max-w-full truncate text-sm font-bold text-text-primary hover:underline" dir="auto">{t.name}</span>
          <span className="flex min-w-0 items-center gap-1.5 text-2xs text-text-muted">
            {owner && <span className="min-w-0 truncate" dir="auto" title={t.owner?.email ?? undefined}>{owner}</span>}
            {owner && <span aria-hidden>·</span>}
            <Num className="shrink-0 truncate">{t.slug}</Num>
          </span>
        </span>
      </button>

      <span className="flex min-w-0 flex-wrap items-center gap-1.5 text-2xs">
        <Chip>{accountTypeLabel(t.account_type ?? 'unset', ar)}</Chip>
        <Chip>{workspacePlanLabel(t, ar)}</Chip>
        {suspended && <Chip tone="danger" testid={`ws-state-${t.slug}`}>{ar ? 'موقوفة' : 'Suspended'}</Chip>}
        {!t.onboarding_completed && <Chip tone="warning">{ar ? 'إعداد غير مكتمل' : 'Setup not finished'}</Chip>}
      </span>

      <span className="flex items-center gap-3 text-xs text-text-secondary" data-testid={`ws-figures-${t.slug}`}>
        <Figure icon={Users} n={t.people} label={ar ? 'الأعضاء' : 'Members'} />
        <Figure icon={Building2} n={t.client_workspaces} label={ar ? 'العملاء' : 'Clients'} />
        <Figure icon={FolderKanban} n={t.projects} label={ar ? 'المشاريع' : 'Projects'} />
        <Figure icon={Megaphone} n={t.ad_accounts} label={ar ? 'الحسابات الإعلانية' : 'Ad accounts'} />
        <span className="inline-flex min-w-0 items-center gap-1 text-text-muted" data-testid={`ws-used-${t.slug}`} title={t.last_active_at ?? undefined}>
          <Clock3 size={12} aria-hidden />
          <span className="truncate">{used ?? (ar ? 'لم تُستخدم' : 'Never used')}</span>
        </span>
      </span>

      <span className="flex items-center gap-1.5 md:justify-end">
        <Button size="sm" data-testid={`owner-enter-${t.slug}`} disabled={busy} onClick={onEnter}>
          <LogIn size={14} />{entering ? (ar ? 'جارٍ الدخول' : 'Entering') : (ar ? 'دخول' : 'Enter')}
        </Button>
        <IconAction testid={`support-enter-${t.slug}`} icon={LifeBuoy} label={ar ? 'الدخول للدعم' : 'Support access'} onClick={onSupport} />
        <IconAction testid={`ws-manage-${t.slug}`} icon={Settings2} label={ar ? 'إدارة المساحة' : 'Manage'} onClick={onOpen} />
        {suspended
          ? <IconAction testid={`tenant-reactivate-${t.slug}`} icon={ShieldCheck} tone="success" label={ar ? 'إعادة التفعيل' : 'Reactivate'} onClick={onSwitch} />
          : <IconAction testid={`tenant-suspend-${t.slug}`} icon={ShieldOff} tone="danger" label={ar ? 'إيقاف' : 'Suspend'} onClick={onSwitch} />}
      </span>
    </li>
  )
}

function Chip({ children, tone, testid }: { children: ReactNode; tone?: 'danger' | 'warning'; testid?: string }) {
  const cls = tone === 'danger' ? 'bg-danger-soft text-danger' : tone === 'warning' ? 'bg-warning-soft text-warning' : 'bg-surface-secondary text-text-secondary'
  return <span data-testid={testid} className={`max-w-full truncate rounded-full px-2 py-0.5 font-semibold ${cls}`}>{children}</span>
}

function Figure({ icon: Icon, n, label }: { icon: LucideIcon; n: number | undefined; label: string }) {
  return (
    <span className="inline-flex items-center gap-1" title={label} aria-label={`${label}: ${n ?? '—'}`}>
      <Icon size={13} className="text-text-muted" aria-hidden />
      <span className={`tnum font-bold ${n ? 'text-text-primary' : 'text-text-muted'}`}>{n === undefined ? '—' : n.toLocaleString('en-US')}</span>
    </span>
  )
}

function IconAction({ testid, icon: Icon, label, onClick, tone }: { testid: string; icon: LucideIcon; label: string; onClick: () => void; tone?: 'danger' | 'success' }) {
  const hover = tone === 'danger' ? 'hover:border-danger hover:text-danger' : tone === 'success' ? 'hover:border-success hover:text-success' : 'hover:border-brand-500 hover:text-brand-600'
  return (
    <button type="button" data-testid={testid} onClick={onClick} aria-label={label} title={label}
      className={`flex size-8 shrink-0 items-center justify-center rounded-lg border border-border text-text-secondary transition-colors ${hover}`}>
      <Icon size={15} aria-hidden />
    </button>
  )
}

const SUSPEND_REASONS = [
  { ar: 'تأخر الدفع', en: 'Payment overdue' },
  { ar: 'طلب من العميل', en: 'Requested by the customer' },
  { ar: 'مخالفة للشروط', en: 'A breach of the terms' },
]
const RESUME_REASONS = [
  { ar: 'تم الدفع', en: 'Payment received' },
  { ar: 'طلب من العميل', en: 'Requested by the customer' },
  { ar: 'حُلّت المشكلة', en: 'The issue was resolved' },
]

/** Either direction decides who can get in, so either direction asks why (ADMIN-FULL-CONTROL-001). */
function StatusStep({ switching, ar, onClose, onDone }: {
  switching: { tenant: PlatformTenant; next: 'active' | 'suspended' }; ar: boolean; onClose: () => void; onDone: () => void
}) {
  const [reason, setReason] = useState('')
  const change = useMutation({ mutationFn: () => setTenantStatus(switching.tenant.id, switching.next, reason.trim()), onSuccess: onDone })
  const suspend = switching.next === 'suspended'
  const gate = useReasonGate(reason, 3)

  return (
    <Modal open onClose={onClose} title={suspend ? (ar ? `إيقاف ${switching.tenant.name}` : `Suspend ${switching.tenant.name}`) : (ar ? `إعادة تفعيل ${switching.tenant.name}` : `Reactivate ${switching.tenant.name}`)}>
      {suspend ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          <AlertTriangle size={17} className="mt-0.5 shrink-0 text-warning" aria-hidden />
          <span className="text-text-primary">{ar ? 'كل شخص لا يملك مساحة عمل أخرى سيفقد الدخول إلى المنصة فورًا.' : 'Everyone whose only workspace this is will lose access to the product immediately.'}</span>
        </div>
      ) : (
        <p className="text-sm text-text-secondary">{ar ? 'يعود دخول كل أعضاء هذه المساحة إليها فورًا.' : 'Everyone in this workspace gets back in immediately.'}</p>
      )}
      <div className="mt-4">
        <ReasonPicker value={reason} onChange={setReason} ar={ar} missing={gate.missing} min={3} testid="tenant-status-reason-pick" inputTestid="tenant-status-reason"
          ready={suspend ? SUSPEND_REASONS : RESUME_REASONS} />
      </div>
      {change.isError && <p role="alert" className="mt-2 text-xs font-semibold text-danger">{toApiError(change.error).message}</p>}
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>{ar ? 'إلغاء' : 'Cancel'}</Button>
        <Button data-testid="tenant-status-confirm" variant={suspend ? 'danger' : 'primary'} disabled={change.isPending} onClick={() => gate.run(() => change.mutate())}>
          {suspend ? (ar ? 'إيقاف المساحة' : 'Suspend workspace') : (ar ? 'إعادة التفعيل' : 'Reactivate')}
        </Button>
      </div>
    </Modal>
  )
}

type OwnerConnection = { id: string; name: string; platform?: boolean; last_used_at: string | null }

const MCP_ADDRESS = 'mcp.campaignshub.io'

/**
 * MCP-PLATFORM-SCOPE-001 — the platform owner's chat connection, as one pill in the page's head: connected (with the app's
 * name and a way to end it, which also ends its refresh grant) or the one address to add in Claude. Approval happens on
 * «سماح» with the authenticator code; nothing is created here.
 */
function ConnectorPill({ ar }: { ar: boolean }) {
  const qc = useQueryClient()
  const [copied, setCopied] = useState(false)
  const tokens = useQuery({ queryKey: ['me', 'mcp-tokens'], queryFn: () => getData<{ tokens: OwnerConnection[] }>('/me/mcp-tokens') })
  const revoke = useMutation({
    mutationFn: (id: string) => deleteData<{ tokens: OwnerConnection[] }>(`/me/mcp-tokens/${id}`),
    onSuccess: (d) => qc.setQueryData(['me', 'mcp-tokens'], { tokens: d.tokens }),
  })
  const connected = (tokens.data?.tokens ?? []).filter((t) => t.platform)

  return (
    <span className="inline-flex h-8 min-w-0 max-w-full items-center gap-2 rounded-full border border-border bg-surface ps-2 pe-1 text-xs" data-testid="owner-connector">
      <Bot size={14} className="shrink-0 text-text-muted" aria-hidden />
      <span className="shrink-0 font-semibold text-text-primary">{ar ? 'المساعد في المحادثة' : 'Assistant in chat'}</span>
      {connected.length > 0 ? (
        <>
          <span className="min-w-0 truncate text-success" data-testid="owner-connector-on">{ar ? 'متصل' : 'Connected'} · {connected.map((c) => c.name).join('، ')}</span>
          <button type="button" data-testid="owner-connector-revoke" disabled={revoke.isPending} onClick={() => connected.forEach((c) => revoke.mutate(c.id))}
            aria-label={ar ? 'إلغاء الربط' : 'Disconnect'} title={ar ? 'إلغاء الربط' : 'Disconnect'}
            className="flex size-6 shrink-0 items-center justify-center rounded-full text-text-secondary hover:bg-danger-soft hover:text-danger">
            <Unplug size={13} aria-hidden />
          </button>
        </>
      ) : (
        <>
          <Num className="min-w-0 truncate text-text-muted" data-testid="owner-connector-address">{MCP_ADDRESS}</Num>
          <button type="button" data-testid="owner-connector-copy"
            onClick={() => { void navigator.clipboard?.writeText(`https://${MCP_ADDRESS}`).then(() => setCopied(true), () => undefined) }}
            aria-label={copied ? (ar ? 'نُسخ' : 'Copied') : (ar ? 'نسخ الرابط' : 'Copy link')} title={copied ? (ar ? 'نُسخ' : 'Copied') : (ar ? 'نسخ الرابط' : 'Copy link')}
            className="flex size-6 shrink-0 items-center justify-center rounded-full text-text-secondary hover:bg-surface-hover hover:text-text-primary">
            <Copy size={13} aria-hidden />
          </button>
        </>
      )}
    </span>
  )
}

function PasswordStep({ tenant, ar, pending, error, onClose, onSubmit }: {
  tenant: PlatformTenant
  ar: boolean
  pending: boolean
  error: string | null
  onClose: () => void
  onSubmit: (password: string) => void
}) {
  const [password, setPassword] = useState('')

  return (
    <Modal open onClose={onClose} title={tenant.name}>
      <form data-testid="owner-password-form" className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (password) onSubmit(password) }}>
        <label className="flex flex-col gap-1 text-xs font-semibold text-text-secondary">
          <span className="inline-flex items-center gap-1.5"><KeyRound size={13} />{ar ? 'كلمة مرورك للتأكيد' : 'Your password, to confirm'}</span>
          <input
            data-testid="owner-password"
            type="password"
            required
            autoFocus
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="h-10 min-w-0 rounded-lg border border-border bg-surface px-3 text-sm font-normal text-text-primary outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
          />
        </label>
        {error && <p data-testid="owner-password-error" className="text-xs font-semibold text-danger">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" size="sm" variant="secondary" onClick={onClose}>{ar ? 'إلغاء' : 'Cancel'}</Button>
          <Button data-testid="owner-enter-confirm" type="submit" size="sm" disabled={pending || !password}>{ar ? 'دخول' : 'Enter'}</Button>
        </div>
      </form>
    </Modal>
  )
}
