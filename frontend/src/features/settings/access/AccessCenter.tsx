import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, Building2, ChevronLeft, ChevronRight, History, Search, ShieldCheck, SlidersHorizontal, UserCheck, UserPlus, Users, X } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Skeleton } from '@/components/ui/States'
import { QueryFailure } from '@/components/ui/QueryFailure'
import { Pager } from '@/components/fit/Pager'
import { useFitRows } from '@/components/fit/useFitRows'
import { fmtDate } from '@/lib/datetime'
import { clients as countedClients } from '@/lib/counted'
import { useUi } from '@/stores/ui'
import { usePortalBase } from '@/app/portalPath'
import { fetchAgencyTeam } from '@/features/agency/api'
import { useAccess, useMemberActivity, type AccessData, type AccessInvitation, type AccessMember, type Category, type Scope } from './accessApi'
import { InviteDialog } from './InviteDialog'
import { AccessDrawer, type DrawerSubject } from './AccessDrawer'
import { CategoriesPanel, CategoryEditor, roleView } from './CategoriesPanel'
import { AccessAuditLog } from './AccessAuditLog'
import { PORTAL_ROLE_LABEL, STATUS_LABEL } from './labels'
import { Num } from '@/components/ui/Num'
import { ActivityCell } from './MemberActivity'
import { RailPreview, SeesStrip } from './MemberSees'
import { ClientsCoverage, type CoverageRow } from './ClientsCoverage'
import { AvatarStack, initialOf, toneOf, type Person } from './people'
import { RolesPanel } from '../tabs/RolesPanel'
import { useTabParam } from '@/components/fit/useTabParam'

type Filter = 'all' | 'team' | 'client' | 'invites'
type View = 'members' | 'clients' | 'roles' | 'log'
export const ACCESS_VIEWS = ['members', 'clients', 'roles', 'log'] as const
/** The views whose rows a fitted page pages through; the roles and the log flow. */
export const FITTED_VIEWS: readonly string[] = ['members', 'clients']

/**
 * ACCESS-CENTER-001, rebuilt as TEAM-PAGE-ONE-001 (Owner 2026-12-26 on /agency/team: «بدائية ومعقدة جدا وغير واضحة ابدا»).
 *
 * The page stacked two strips of counts, two rows of tabs (two of them called «الأعضاء», counting different people) and a
 * sentence of policy above a table. Now: one strip of four figures that are also the filters, one row of tabs, and one
 * row a person — face, role, the clients they reach, how much of the menu opens for them and whether they read money, and
 * when they were last in. «متابعة العملاء» is a tab of the same board, a row a client. The drawer is unchanged.
 */
export function AccessCenter({ fitted = false }: { fitted?: boolean }) {
  const ar = useUi((u) => u.locale) === 'ar'
  const inAgency = usePortalBase() === '/agency'
  const q = useAccess()
  // Who manages each client lives on the agency's own team answer; another portal never asks it.
  const coverage = useQuery({ queryKey: ['agency', 'team'], queryFn: fetchAgencyTeam, enabled: q.data?.agency === true && inAgency, retry: false })
  const [view, setView] = useTabParam<View>(ACCESS_VIEWS, 'members', 'view')
  const [filter, setFilter] = useState<Filter>('all')
  const [show, setShow] = useState<'all' | 'uncovered'>('all')
  const [inviting, setInviting] = useState(false)
  const [subject, setSubject] = useState<DrawerSubject | null>(null)
  const [role, setRole] = useState<string | null>(null)
  const [levels, setLevels] = useState<Category | null>(null)

  if (q.isLoading) return <div className="space-y-3"><Skeleton className="h-20" /><Skeleton className="h-64" /></div>
  if (q.isError || !q.data) {
    return <QueryFailure error={q.error} ar={ar} testId="access-failure" fallbackTitle={ar ? 'تعذّر تحميل الفريق.' : 'The team could not be loaded.'} />
  }
  const data = q.data
  const team = data.members.filter((m) => m.audience === 'team')
  const portalPeople = data.members.filter((m) => m.audience !== 'team')
  const pending = data.invitations.filter((i) => i.status === 'pending')
  const expired = data.invitations.filter((i) => i.status === 'expired')

  const rows = coverageRows(coverage.data?.coverage ?? [], team)
  const hasClients = rows.length > 0
  const uncovered = rows.filter((r) => r.managers.length === 0).length
  const active: View = view === 'clients' && !hasClients ? 'members' : view

  const pick = (next: Filter) => { setView('members'); setFilter((f) => (f === next && active === 'members' ? 'all' : next)) }
  const tabs: Array<{ key: View; label: string; icon: typeof Users; n?: number; warn?: boolean }> = [
    { key: 'members', label: ar ? 'الأعضاء' : 'Members', icon: Users, n: data.members.length + data.invitations.length },
    ...(hasClients ? [{ key: 'clients' as const, label: ar ? 'متابعة العملاء' : 'Client coverage', icon: UserCheck, n: rows.length, warn: uncovered > 0 }] : []),
    { key: 'roles', label: ar ? 'الأدوار' : 'Roles', icon: ShieldCheck, n: data.categories.length },
    { key: 'log', label: ar ? 'السجل' : 'Log', icon: History },
  ]

  return (
    <div className={fitted ? 'flex min-h-0 flex-1 flex-col gap-3' : 'space-y-3'} data-testid="access-center">
      <ul className="grid grid-cols-2 gap-2 lg:grid-cols-4" data-testid="access-counts">
        <Tile testId="count-team" icon={Users} label={ar ? 'الفريق' : 'Team'} n={team.length} pressed={active === 'members' && filter === 'team'} onClick={() => pick('team')}
          visual={<AvatarStack people={team.map((m) => ({ key: m.email, name: m.name }))} />} />
        <Tile testId="count-clients" icon={Building2} label={ar ? 'بوابة العملاء' : 'Client portal'} n={portalPeople.length} pressed={active === 'members' && filter === 'client'} onClick={() => pick('client')}
          visual={<AvatarStack people={portalPeople.map((m) => ({ key: m.email, name: m.name }))} />} />
        <Tile testId="count-pending" icon={UserPlus} label={ar ? 'بانتظار القبول' : 'Awaiting acceptance'} n={pending.length} pressed={active === 'members' && filter === 'invites'} onClick={() => pick('invites')}
          visual={hasClients && expired.length > 0 ? <span data-testid="count-expired" className="tnum rounded-full bg-[var(--warning-background)] px-2 py-0.5 text-xs font-semibold text-warning">{ar ? 'انتهت' : 'Expired'} {expired.length}</span> : undefined} />
        {hasClients ? (
          <Tile testId="count-uncovered" icon={uncovered > 0 ? AlertTriangle : UserCheck} tone={uncovered > 0 ? 'warn' : 'ok'} label={ar ? 'عملاء بلا مدير' : 'Clients with no manager'} n={uncovered}
            pressed={active === 'clients' && show === 'uncovered'} onClick={() => { setView('clients'); setShow((s) => (s === 'uncovered' && active === 'clients' ? 'all' : 'uncovered')) }}
            visual={<CoverageRing covered={rows.length - uncovered} total={rows.length} ar={ar} />} />
        ) : (
          <Tile testId="count-expired" icon={AlertTriangle} tone={expired.length > 0 ? 'warn' : undefined} label={ar ? 'دعوات انتهت' : 'Expired invitations'} n={expired.length}
            pressed={false} onClick={() => pick('invites')} />
        )}
      </ul>

      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label={ar ? 'الفريق والصلاحيات' : 'Team and permissions'} className="flex w-full gap-1 overflow-x-auto rounded-[13px] border border-border bg-surface-secondary p-1 sm:w-fit sm:max-w-full" data-testid="access-tabs">
          {tabs.map((t) => (
            <button key={t.key} type="button" role="tab" aria-selected={active === t.key} onClick={() => setView(t.key)} data-testid={`access-tab-${t.key}`}
              className={`flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-2 py-1.5 text-xs font-semibold transition-colors sm:flex-none sm:px-3 sm:text-sm ${active === t.key ? 'bg-surface text-text-primary shadow-sm' : 'text-text-secondary hover:text-text-primary'}`}>
              <t.icon size={14} aria-hidden className="hidden sm:block" />{t.label}
              {t.n !== undefined && <span className={`tnum rounded-full px-1.5 text-xs ${t.warn ? 'bg-[var(--warning-background)] text-warning' : 'bg-surface-secondary text-text-muted'}`}>{t.n}</span>}
            </button>
          ))}
        </div>
        <Button size="sm" className="ms-auto" onClick={() => setInviting(true)} data-testid="access-invite"><UserPlus size={14} aria-hidden /> {ar ? 'دعوة عضو' : 'Invite'}</Button>
      </div>

      {active === 'members' && <Board data={data} ar={ar} fitted={fitted} filter={filter} onClear={() => setFilter('all')} onOpen={setSubject} />}
      {active === 'clients' && (
        <ClientsCoverage rows={rows} ar={ar} fitted={fitted} show={show} onShow={setShow} clientLink={(id) => `/agency/clients/${id}`} />
      )}
      {active === 'roles' && (() => {
        // TEAM-ROLES-RAIL-001 — the roles as rows, then the picked one as the side menu it opens. A ready-made role is
        // ticked here; a role the workspace made is granted by levels, so its menu is shown and its levels are one press away.
        const picked = data.categories.find((c) => c.slug === role)
          ?? data.categories.find((c) => c.slug === 'project-manager') ?? data.categories.find((c) => c.kind !== 'owner') ?? data.categories[0]
        return (
          <>
            <CategoriesPanel data={data} ar={ar} picked={picked?.slug ?? null} onPick={setRole} />
            {picked && picked.kind === 'custom' ? (
              <section data-testid="custom-role-panel" className="rounded-2xl border border-border bg-surface p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-text-primary">{ar ? `صفحات ${picked.name_ar}` : `Pages of ${picked.name_en}`}</h2>
                  {data.me.is_owner && <Button size="sm" variant="secondary" onClick={() => setLevels(picked)} data-testid="custom-role-levels">{ar ? 'عدّل مستوياته' : 'Edit its levels'}</Button>}
                </div>
                <RailPreview view={roleView(picked)} ar={ar} testid="role-sees" title={ar ? 'ما يظهر لهذا الدور' : 'What this role sees'} />
              </section>
            ) : picked && (
              <RolesPanel slug={picked.slug} onSlug={setRole} fullKeys={picked.permissions}
                onEditLevels={data.me.is_owner ? () => setLevels(picked) : undefined} />
            )}
            {levels && <CategoryEditor editing={{ mode: 'edit', cat: levels }} data={data} ar={ar} onClose={() => setLevels(null)} />}
          </>
        )
      })()}
      {active === 'log' && <AccessAuditLog data={data} ar={ar} defaultOpen />}
      <InviteDialog open={inviting} onClose={() => setInviting(false)} data={data} ar={ar} />
      <AccessDrawer subject={subject} onClose={() => setSubject(null)} data={data} ar={ar} />
    </div>
  )
}

/** Who reaches a client: the active team members it is named for, and the ones who hold every client. */
export function coverageRows(coverage: Array<{ id: string; name: string; managers: string[] }>, team: AccessMember[]): CoverageRow[] {
  const live = team.filter((m) => m.status === 'active')
  return coverage.map((c) => ({
    id: c.id,
    name: c.name,
    managers: c.managers,
    reach: live
      .filter((m) => m.is_owner || m.scope.all || m.scope.clients.some((x) => x.id === c.id))
      .map((m): Person => ({ key: m.email, name: m.name })),
  }))
}

function Tile({ testId, icon: Icon, label, n, pressed, onClick, visual, tone }: {
  testId: string; icon: typeof Users; label: string; n: number; pressed: boolean; onClick: () => void; visual?: React.ReactNode; tone?: 'warn' | 'ok'
}) {
  const iconTone = tone === 'warn' ? 'bg-[var(--warning-background)] text-warning' : tone === 'ok' ? 'bg-success-soft text-success' : 'bg-brand-primary-soft text-brand-600'
  return (
    <li className="min-w-0">
      <button type="button" onClick={onClick} aria-pressed={pressed} data-testid={testId}
        className={`flex h-full w-full min-w-0 items-center gap-3 rounded-2xl border px-3 py-2.5 text-start transition-colors ${pressed ? 'border-brand-500 bg-brand-primary-soft/40' : 'border-border bg-surface hover:bg-surface-hover'}`}>
        <span aria-hidden className={`flex size-9 shrink-0 items-center justify-center rounded-xl ${iconTone}`}><Icon size={17} /></span>
        <span className="min-w-0 flex-1">
          <span className={`tnum block text-xl font-extrabold leading-tight ${tone === 'warn' && n > 0 ? 'text-warning' : 'text-text-primary'}`}>{n.toLocaleString('en-US')}</span>
          <span className="block truncate text-xs text-text-muted">{label}</span>
        </span>
        {visual && <span className="hidden shrink-0 sm:flex">{visual}</span>}
      </button>
    </li>
  )
}

/** How many of the reachable clients have a project manager, as a ring. */
function CoverageRing({ covered, total, ar }: { covered: number; total: number; ar: boolean }) {
  const pct = total === 0 ? 0 : covered / total
  const r = 14
  const c = 2 * Math.PI * r
  return (
    <span className="relative flex size-9 items-center justify-center" title={ar ? `${covered} من ${total} لهم مدير` : `${covered} of ${total} managed`} data-testid="coverage-ring">
      <svg viewBox="0 0 36 36" className="size-9 -rotate-90" aria-hidden>
        <circle cx="18" cy="18" r={r} fill="none" strokeWidth="4" className="stroke-surface-secondary" />
        <circle cx="18" cy="18" r={r} fill="none" strokeWidth="4" strokeLinecap="round" className="stroke-success" strokeDasharray={`${pct * c} ${c}`} />
      </svg>
      <span className="tnum absolute text-2xs font-bold text-text-secondary">{Math.round(pct * 100)}%</span>
    </span>
  )
}

function Board({ data, ar, fitted, filter, onClear, onOpen }: {
  data: AccessData; ar: boolean; fitted: boolean; filter: Filter; onClear: () => void; onOpen: (s: DrawerSubject) => void
}) {
  const [term, setTerm] = useState('')
  const [page, setPage] = useState(1)
  const fit = useFitRows({ rowHeight: 62, reserve: 36, min: 3, max: 40, fallback: 50 })
  const needle = term.trim().toLowerCase()
  const match = (...xs: Array<string | null | undefined>) => needle === '' || xs.some((x) => (x ?? '').toLowerCase().includes(needle))

  // Invitations first (they wait on somebody), then the team — owners first, disabled last — then the portal people.
  const people = filter === 'team' ? data.members.filter((m) => m.audience === 'team')
    : filter === 'client' ? data.members.filter((m) => m.audience !== 'team')
      : filter === 'invites' ? [] : data.members
  const ordered = [...people].sort((a, b) => Number(b.audience === 'team') - Number(a.audience === 'team') || Number(b.is_owner) - Number(a.is_owner) || Number(a.status === 'disabled') - Number(b.status === 'disabled'))
  const withInvites = filter === 'all' || filter === 'invites'
  const items: Array<{ key: string; node: React.ReactNode }> = [
    ...(withInvites ? data.invitations.filter((i) => match(i.email, i.category_name_ar, i.category_name_en))
      .map((i) => ({ key: `i-${i.id}`, node: <InvitationRow key={`i-${i.id}`} row={i} ar={ar} onOpen={() => onOpen({ kind: 'invitation', row: i })} /> })) : []),
    ...ordered.filter((m) => match(m.name, m.email, m.category_name_ar, m.category_name_en))
      .map((m) => ({ key: `m-${m.id}`, node: <MemberRow key={`m-${m.id}`} row={m} ar={ar} onOpen={() => onOpen({ kind: 'member', row: m })} /> })),
    ...(withInvites ? data.revoked.filter((r) => match(r.email)).map((r) => ({ key: `r-${r.id}`, node: (
      <li key={`r-${r.id}`} className="flex flex-wrap items-center gap-2 px-3 py-1.5 text-xs text-text-muted" data-testid="access-row-revoked">
        <Num className="min-w-0 truncate">{r.email}</Num>
        <StatusChip status="revoked" ar={ar} />
        <span>{fmtDate(r.at)}</span>
      </li>
    ) })) : []),
  ]

  const per = fitted ? fit.rows : Math.max(1, items.length)
  const pages = Math.max(1, Math.ceil(items.length / per))
  useEffect(() => { if (page > pages) setPage(pages) }, [page, pages])
  useEffect(() => setPage(1), [filter, needle])
  const shown = items.slice((page - 1) * per, page * per)
  const filterLabel = filter === 'team' ? (ar ? 'الفريق' : 'Team') : filter === 'client' ? (ar ? 'بوابة العملاء' : 'Client portal') : filter === 'invites' ? (ar ? 'الدعوات' : 'Invitations') : null

  return (
    <section className={fitted ? 'flex min-h-0 flex-1 flex-col gap-2' : 'space-y-2'} data-testid="agency-team">
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative flex h-9 min-w-0 flex-1 basis-52 items-center sm:max-w-xs">
          <Search size={15} className="pointer-events-none absolute start-3 text-text-muted" aria-hidden />
          <input type="search" value={term} onChange={(e) => setTerm(e.target.value)} data-testid="access-search"
            placeholder={ar ? 'ابحث بالاسم أو البريد أو الدور' : 'Search a name, email or role'} aria-label={ar ? 'بحث في الأعضاء' : 'Search members'}
            className="h-9 w-full min-w-0 rounded-full border border-border bg-surface ps-9 pe-3 text-sm text-text-primary placeholder:text-text-muted focus:border-brand-500 focus:outline-none" />
        </label>
        {filterLabel && (
          <button type="button" onClick={onClear} data-testid="access-filter-clear"
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-brand-500 bg-brand-primary-soft px-3 text-xs font-semibold text-text-primary">
            {filterLabel}<X size={13} aria-hidden />
          </button>
        )}
      </div>

      <div ref={fitted ? fit.ref : undefined} className={fitted ? 'flex min-h-0 flex-1 flex-col' : undefined}>
        {shown.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-text-muted" data-testid="access-empty">{ar ? 'لا أحد هنا.' : 'Nobody here.'}</p>
        ) : (
          <ul className="grid grid-cols-1 content-start gap-1.5 [&>li]:min-w-0" data-testid="access-rows">
            {shown.map((it) => it.node)}
          </ul>
        )}
      </div>
      {fitted && <Pager testid="team-pager" ar={ar} page={page} pages={pages} total={items.length} onPage={setPage} compact hideWhenSingle />}
    </section>
  )
}

function StatusChip({ status, ar }: { status: string; ar: boolean }) {
  const tone = status === 'active' ? 'bg-[var(--positive-background)] text-success'
    : status === 'disabled' || status === 'revoked' ? 'bg-surface-secondary text-text-muted'
      : status === 'expired' ? 'bg-[var(--warning-background)] text-warning' : 'bg-brand-50 text-brand-700'
  return <span data-testid={`status-${status}`} className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${tone}`}>{ar ? STATUS_LABEL[status]?.ar : STATUS_LABEL[status]?.en}</span>
}

function CategoryChip({ row, ar }: { row: AccessMember | AccessInvitation; ar: boolean }) {
  const name = row.audience !== 'team'
    ? (ar ? PORTAL_ROLE_LABEL[row.category ?? '']?.ar : PORTAL_ROLE_LABEL[row.category ?? '']?.en) ?? row.category
    : (ar ? row.category_name_ar : row.category_name_en) ?? row.category
  const custom = row.overrides.allow + row.overrides.deny > 0
  return (
    <span className="inline-flex max-w-full shrink-0 items-center gap-1 truncate rounded-full border border-border px-2 py-0.5 text-xs font-semibold text-text-secondary" data-testid="row-category">
      {row.audience !== 'team' && <span className="text-text-muted">{ar ? 'بوابة' : 'Portal'} ·</span>}
      {name ?? <span className="text-text-muted">{ar ? 'بلا دور' : 'No role'}</span>}
      {custom && <span className="inline-flex items-center gap-0.5 text-warning" title={ar ? 'مخصّص' : 'Customised'}><SlidersHorizontal size={11} aria-hidden />{ar ? 'مخصّص' : 'custom'}</span>}
    </span>
  )
}

/** The clients a person reaches, as one chip: every client, one by name, a count, or none. */
/*
 * The server names a client it can no longer find «—» (a client deleted after the member was scoped to it). Such a client
 * is not reach: it is left out of the count and the name, and a member whose only clients are gone reads «عميل محذوف».
 */
const GONE = '—'

function ReachChip({ scope, owner, ar }: { scope: Scope; owner: boolean; ar: boolean }) {
  const all = owner || scope.all
  const live = scope.clients.filter((c) => c.name && c.name !== GONE)
  const gone = !all && live.length === 0 && scope.clients.length > 0
  const one = !all && live.length === 1
  const label = all ? (ar ? 'كل العملاء' : 'Every client')
    : gone ? (ar ? 'عميل محذوف' : 'Deleted client')
      : live.length === 0 ? (ar ? 'بلا عملاء' : 'No clients')
        : one ? live[0].name : countedClients(live.length, ar ? 'ar' : 'en')
  return (
    <span data-testid="row-reach" data-all={all ? 'true' : 'false'} data-gone={gone ? 'true' : undefined} title={all ? undefined : live.map((c) => c.name).join('، ') || undefined}
      className={`inline-flex min-w-0 max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${all ? 'bg-brand-primary-soft text-brand-700' : live.length === 0 ? 'bg-surface-secondary text-text-muted' : 'bg-surface-secondary text-text-primary'}`}>
      <Building2 size={12} aria-hidden className="shrink-0" />
      {one ? <span className="truncate" dir="auto" data-untranslatable>{label}</span> : <span className="truncate">{label}</span>}
    </span>
  )
}

function Face({ name, seed, status }: { name: string; seed: string; status?: 'active' | 'disabled' }) {
  return (
    <span className="relative shrink-0" aria-hidden>
      <span className={`flex size-9 items-center justify-center rounded-full text-sm font-extrabold ${toneOf(seed)}`}>{initialOf(name)}</span>
      {status && <span className={`absolute -bottom-0.5 -end-0.5 size-3 rounded-full ring-2 ring-surface ${status === 'active' ? 'bg-success' : 'bg-text-muted'}`} />}
    </span>
  )
}

/*
 * One row a person. Five even columns from `lg` up — who, role, the clients they reach, what opens for them, when they were
 * last in — so a column of rows reads straight down. Below it, the person takes a whole line and the other four pair up under
 * them, so a phone reads a member in three short lines rather than five.
 */
const ROW = 'grid w-full min-w-0 grid-cols-2 items-center gap-x-3 gap-y-1.5 rounded-xl border px-3 py-2 text-start transition-colors hover:bg-surface-hover sm:gap-x-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,0.9fr)_minmax(0,0.9fr)_minmax(0,1.2fr)_minmax(0,1fr)] [&>*]:min-w-0'

function MemberRow({ row, ar, onOpen }: { row: AccessMember; ar: boolean; onOpen: () => void }) {
  // MEMBER-ACTIVITY-001 — the pulse, the last sign-in and where from; the drawer carries the rest.
  const activity = useMemberActivity()
  const Open = ar ? ChevronLeft : ChevronRight
  return (
    <li>
      <button type="button" onClick={onOpen} data-testid={`access-row-member-${row.email}`} className={`${ROW} border-border ${row.status === 'disabled' ? 'opacity-60' : ''}`}>
        <span className="col-span-2 flex min-w-0 items-center gap-2.5 lg:col-span-1">
          <Face name={row.name} seed={row.email} status={row.status} />
          <span className="min-w-0">
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-sm font-semibold text-text-primary">{row.name}</span>
              {row.is_self && <span className="shrink-0 text-xs text-text-muted">({ar ? 'أنت' : 'you'})</span>}
              {row.status === 'disabled' && <StatusChip status="disabled" ar={ar} />}
            </span>
            <Num className="block truncate text-xs text-text-muted">{row.email}</Num>
          </span>
        </span>
        <span className="flex min-w-0 items-center"><CategoryChip row={row} ar={ar} /></span>
        <span className="flex min-w-0 items-center"><ReachChip scope={row.scope} owner={row.is_owner} ar={ar} /></span>
        {/* TEAM-SEES-001 — the side menu they get, as one bar and its page count. */}
        <SeesStrip row={row} ar={ar} />
        <span className="flex min-w-0 items-center justify-between gap-2">
          <ActivityCell a={activity.data?.members[row.id]} lastLogin={row.last_login_at} ar={ar} />
          <Open size={16} className="shrink-0 text-text-muted" aria-hidden />
        </span>
      </button>
    </li>
  )
}

function InvitationRow({ row, ar, onOpen }: { row: AccessInvitation; ar: boolean; onOpen: () => void }) {
  const Open = ar ? ChevronLeft : ChevronRight
  return (
    <li>
      <button type="button" onClick={onOpen} data-testid={`access-row-invitation-${row.email}`} className={`${ROW} border-dashed border-border`}>
        <span className="col-span-2 flex min-w-0 items-center gap-2.5 lg:col-span-1">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full border border-dashed border-border text-text-muted" aria-hidden><UserPlus size={15} /></span>
          <span className="min-w-0">
            <Num className="block truncate text-sm font-semibold text-text-primary">{row.email}</Num>
            <span className="block truncate text-xs text-text-muted">{ar ? 'أُرسلت' : 'Sent'} {fmtDate(row.created_at)}</span>
          </span>
        </span>
        <span className="flex min-w-0 items-center"><CategoryChip row={row} ar={ar} /></span>
        <span className="flex min-w-0 items-center"><ReachChip scope={row.scope} owner={false} ar={ar} /></span>
        <SeesStrip row={row} ar={ar} />
        <span className="flex min-w-0 items-center justify-between gap-2">
          <StatusChip status={row.status} ar={ar} />
          <Open size={16} className="shrink-0 text-text-muted" aria-hidden />
        </span>
      </button>
    </li>
  )
}
