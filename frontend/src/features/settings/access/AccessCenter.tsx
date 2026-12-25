import { useMemo, useState } from 'react'
import { History, Search, ShieldCheck, SlidersHorizontal, UserPlus, Users } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Skeleton } from '@/components/ui/States'
import { QueryFailure } from '@/components/ui/QueryFailure'
import { fmtDate } from '@/lib/datetime'
import { clients as countedClients } from '@/lib/counted'
import { useUi } from '@/stores/ui'
import { useAccess, useMemberActivity, type AccessData, type AccessInvitation, type AccessMember, type Scope } from './accessApi'
import { ChipPicker } from './AreaControls'
import { InviteDialog } from './InviteDialog'
import { AccessDrawer, type DrawerSubject } from './AccessDrawer'
import { CategoriesPanel } from './CategoriesPanel'
import { AccessAuditLog } from './AccessAuditLog'
import { PORTAL_ROLE_LABEL, STATUS_LABEL } from './labels'
import { Num } from '@/components/ui/Num'
import { ActivityCell } from './MemberActivity'
import { SeesStrip } from './MemberSees'
import { RolesPanel } from '../tabs/RolesPanel'
import { useTabParam } from '@/components/fit/useTabParam'

type Filter = 'all' | 'team' | 'client' | 'invites'

/**
 * ACCESS-CENTER-001 — «الفريق والنطاقات»: the one board of every member and every invitation, for every portal.
 *
 * Counts on top, the category spread as one bar, then one row per person — category chip, clients chip, status,
 * last activity — and a row opens its drawer. One «دعوة» button for every audience. Phone width stacks the row;
 * nothing scrolls sideways.
 */
type View = 'members' | 'roles' | 'log'
const VIEWS = ['members', 'roles', 'log'] as const

/**
 * TEAM-ACCESS-TABS-001 (Owner 2026-12-25: «الصلاحيات للفريق … ما ادري وش آلي يظهر لهم») — the page was the members board,
 * the roles matrix, a second roles editor and the log stacked into one 2,600px column. Now three pills in the address:
 * the members (each row draws the side menu they get), the roles (the matrix, and under it the boxes of the role picked
 * in it — one editor, not two side by side), and the log.
 */
export function AccessCenter() {
  const ar = useUi((u) => u.locale) === 'ar'
  const q = useAccess()
  const [view, setView] = useTabParam<View>(VIEWS, 'members', 'view')
  const [filter, setFilter] = useState<Filter>('all')
  const [inviting, setInviting] = useState(false)
  const [subject, setSubject] = useState<DrawerSubject | null>(null)
  const [role, setRole] = useState<string | null>(null)

  if (q.isLoading) return <div className="space-y-3"><Skeleton className="h-20" /><Skeleton className="h-64" /></div>
  if (q.isError || !q.data) {
    return <QueryFailure error={q.error} ar={ar} testId="access-failure" fallbackTitle={ar ? 'تعذّر تحميل الفريق.' : 'The team could not be loaded.'} />
  }
  const data = q.data
  const tabs: Array<{ key: View; label: string; icon: typeof Users; n?: number }> = [
    { key: 'members', label: ar ? 'الأعضاء' : 'Members', icon: Users, n: data.members.length + data.invitations.length },
    { key: 'roles', label: ar ? 'الأدوار' : 'Roles', icon: ShieldCheck, n: data.categories.length },
    { key: 'log', label: ar ? 'السجل' : 'Log', icon: History },
  ]

  return (
    <div className="space-y-3" data-testid="access-center">
      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label={ar ? 'الفريق والصلاحيات' : 'Team and permissions'} className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-[13px] border border-border bg-surface-secondary p-1" data-testid="access-tabs">
          {tabs.map((t) => (
            <button key={t.key} type="button" role="tab" aria-selected={view === t.key} onClick={() => setView(t.key)} data-testid={`access-tab-${t.key}`}
              className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 py-1.5 text-sm font-semibold transition-colors ${view === t.key ? 'bg-surface text-text-primary shadow-sm' : 'text-text-secondary hover:text-text-primary'}`}>
              <t.icon size={14} aria-hidden />{t.label}
              {t.n !== undefined && <span className="tnum rounded-full bg-surface-secondary px-1.5 text-xs text-text-muted">{t.n}</span>}
            </button>
          ))}
        </div>
        <Button size="sm" className="ms-auto" onClick={() => setInviting(true)} data-testid="access-invite"><UserPlus size={14} aria-hidden /> {ar ? 'دعوة عضو' : 'Invite'}</Button>
      </div>

      {view === 'members' && <Board data={data} ar={ar} filter={filter} setFilter={setFilter} onOpen={setSubject} />}
      {view === 'roles' && (
        <>
          <CategoriesPanel data={data} ar={ar} picked={role} onPick={setRole} />
          <RolesPanel slug={role ?? undefined} onSlug={setRole} />
        </>
      )}
      {view === 'log' && <AccessAuditLog data={data} ar={ar} defaultOpen />}
      <InviteDialog open={inviting} onClose={() => setInviting(false)} data={data} ar={ar} />
      <AccessDrawer subject={subject} onClose={() => setSubject(null)} data={data} ar={ar} />
    </div>
  )
}

function Board({ data, ar, filter, setFilter, onOpen }: {
  data: AccessData; ar: boolean; filter: Filter; setFilter: (f: Filter) => void; onOpen: (s: DrawerSubject) => void
}) {
  const [term, setTerm] = useState('')
  const team = data.members.filter((m) => m.audience === 'team')
  const clients = data.members.filter((m) => m.audience !== 'team')
  const pending = data.invitations.filter((i) => i.status === 'pending')
  const expired = data.invitations.filter((i) => i.status === 'expired')

  const spread = useMemo(() => {
    const counts = new Map<string, number>()
    for (const m of team) if (m.category) counts.set(m.category, (counts.get(m.category) ?? 0) + 1)
    return data.categories.filter((c) => counts.has(c.slug)).map((c) => ({ slug: c.slug, name: ar ? c.name_ar : c.name_en, n: counts.get(c.slug)! }))
  }, [team, data.categories, ar])

  const showMembers = filter === 'all' || filter === 'team' || filter === 'client'
  const needle = term.trim().toLowerCase()
  const match = (...xs: Array<string | null | undefined>) => needle === '' || xs.some((x) => (x ?? '').toLowerCase().includes(needle))
  const members = (filter === 'team' ? team : filter === 'client' ? clients : data.members).filter((m) => match(m.name, m.email, m.category_name_ar, m.category_name_en))
  const invitations = data.invitations.filter((i) => match(i.email, i.category_name_ar, i.category_name_en))
  const showInvites = filter === 'all' || filter === 'invites'

  return (
    <section className="rounded-2xl border border-border bg-surface p-4">

      <ul className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="access-counts">
        <Count label={ar ? 'الفريق' : 'Team'} n={team.length} testId="count-team" />
        <Count label={ar ? 'العملاء' : 'Clients'} n={clients.length} testId="count-clients" />
        <Count label={ar ? 'بانتظار القبول' : 'Pending'} n={pending.length} testId="count-pending" />
        <Count label={ar ? 'انتهت' : 'Expired'} n={expired.length} testId="count-expired" tone={expired.length > 0 ? 'warn' : undefined} />
      </ul>

      {spread.length > 0 && (
        <div className="mb-3" data-testid="access-spread" aria-label={ar ? 'الفريق حسب الفئة' : 'Team by category'}>
          <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-surface-secondary">
            {spread.map((s, i) => (
              <div key={s.slug} title={`${s.name}: ${s.n}`} style={{ width: `${(s.n / team.length) * 100}%` }} className={SEGMENT[i % SEGMENT.length]} />
            ))}
          </div>
          <ul className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-text-secondary">
            {spread.map((s, i) => (
              <li key={s.slug} className="inline-flex items-center gap-1"><span className={`size-2 rounded-full ${SEGMENT[i % SEGMENT.length]}`} aria-hidden />{s.name} <span className="tnum font-semibold">{s.n.toLocaleString('en-US')}</span></li>
            ))}
          </ul>
        </div>
      )}

      <div className="mb-2 flex flex-wrap items-center gap-2">
        <label className="relative flex h-9 min-w-0 flex-1 basis-52 items-center sm:max-w-xs">
          <Search size={15} className="pointer-events-none absolute start-3 text-text-muted" aria-hidden />
          <input type="search" value={term} onChange={(e) => setTerm(e.target.value)} data-testid="access-search"
            placeholder={ar ? 'ابحث بالاسم أو البريد أو الدور' : 'Search a name, email or role'} aria-label={ar ? 'بحث في الأعضاء' : 'Search members'}
            className="h-9 w-full min-w-0 rounded-full border border-border bg-surface ps-9 pe-3 text-sm text-text-primary placeholder:text-text-muted focus:border-brand-500 focus:outline-none" />
        </label>
        <ChipPicker<Filter> testId="access-filter" label={ar ? 'عرض' : 'Show'} value={filter} onChange={setFilter} options={[
          { value: 'all', label: ar ? 'الكل' : 'All' },
          { value: 'team', label: ar ? 'الفريق' : 'Team', count: team.length },
          { value: 'client', label: ar ? 'العملاء' : 'Clients', count: clients.length },
          { value: 'invites', label: ar ? 'الدعوات' : 'Invitations', count: data.invitations.length },
        ]} />
      </div>

      <ul className="grid grid-cols-1 gap-1.5 [&>li]:min-w-0" data-testid="access-rows">
        {showInvites && invitations.map((i) => <InvitationRow key={`i-${i.id}`} row={i} ar={ar} onOpen={() => onOpen({ kind: 'invitation', row: i })} />)}
        {showMembers && members.map((m) => <MemberRow key={`m-${m.id}`} row={m} ar={ar} onOpen={() => onOpen({ kind: 'member', row: m })} />)}
        {showInvites && data.revoked.map((r) => (
          <li key={`r-${r.id}`} className="flex flex-wrap items-center gap-2 py-2 text-xs text-text-muted" data-testid="access-row-revoked">
            <Num className="min-w-0 truncate">{r.email}</Num>
            <StatusChip status="revoked" ar={ar} />
            <span>{fmtDate(r.at)}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

const SEGMENT = ['bg-brand-600', 'bg-brand-300', 'bg-success', 'bg-warning', 'bg-text-muted']

function Count({ label, n, testId, tone }: { label: string; n: number; testId: string; tone?: 'warn' }) {
  return (
    <li data-testid={testId} className="rounded-xl border border-border px-3 py-2">
      <div className="text-xs text-text-muted">{label}</div>
      <div className={`tnum text-lg font-bold ${tone === 'warn' ? 'text-warning' : 'text-text-primary'}`}>{n.toLocaleString('en-US')}</div>
    </li>
  )
}

function StatusChip({ status, ar }: { status: string; ar: boolean }) {
  const tone = status === 'active' ? 'bg-[var(--positive-background)] text-success'
    : status === 'disabled' || status === 'revoked' ? 'bg-surface-secondary text-text-muted'
      : status === 'expired' ? 'bg-[var(--warning-background)] text-warning' : 'bg-brand-50 text-brand-700'
  return <span data-testid={`status-${status}`} className={`rounded-full px-2 py-0.5 text-xs font-semibold ${tone}`}>{ar ? STATUS_LABEL[status]?.ar : STATUS_LABEL[status]?.en}</span>
}

function CategoryChip({ row, ar }: { row: AccessMember | AccessInvitation; ar: boolean }) {
  const name = row.audience !== 'team'
    ? (ar ? PORTAL_ROLE_LABEL[row.category ?? '']?.ar : PORTAL_ROLE_LABEL[row.category ?? '']?.en) ?? row.category
    : (ar ? row.category_name_ar : row.category_name_en) ?? row.category
  const custom = row.overrides.allow + row.overrides.deny > 0
  return (
    <span className="inline-flex max-w-full items-center gap-1 truncate rounded-full border border-border px-2 py-0.5 text-xs font-semibold text-text-secondary" data-testid="row-category">
      {row.audience !== 'team' && <span className="text-text-muted">{ar ? 'بوابة' : 'Portal'} ·</span>}
      {name}
      {custom && <span className="inline-flex items-center gap-0.5 text-warning" title={ar ? 'مخصّص' : 'Customised'}><SlidersHorizontal size={11} aria-hidden />{ar ? 'مخصّص' : 'custom'}</span>}
    </span>
  )
}

function ScopeChip({ scope, ar }: { scope: Scope; ar: boolean }) {
  if (scope.all) return <span className="rounded-full bg-surface-secondary px-2 py-0.5 text-xs text-text-secondary">{ar ? 'كل العملاء' : 'Every client'}</span>
  if (scope.clients.length === 0) return null
  const label = scope.clients.length === 1 ? scope.clients[0].name : countedClients(scope.clients.length, ar ? 'ar' : 'en')
  return <span className="max-w-[10rem] truncate rounded-full bg-surface-secondary px-2 py-0.5 text-xs text-text-secondary" title={scope.clients.map((c) => c.name).join('، ')}>{label}</span>
}

const AVATAR = ['bg-brand-primary-soft text-brand-600', 'bg-success-soft text-success', 'bg-warning-soft text-warning', 'bg-[var(--info-background)] text-info', 'bg-surface-secondary text-text-primary']
const avatarOf = (seed: string) => AVATAR[[...seed].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR.length]

function MemberRow({ row, ar, onOpen }: { row: AccessMember; ar: boolean; onOpen: () => void }) {
  // MEMBER-ACTIVITY-001 — the pulse, the last sign-in and where from; the drawer carries the rest.
  const activity = useMemberActivity()
  return (
    <li>
      <button type="button" onClick={onOpen} data-testid={`access-row-member-${row.email}`}
        className={`flex w-full min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl border border-border px-3 py-2 text-start transition-colors hover:bg-surface-hover ${row.status === 'disabled' ? 'opacity-60' : ''}`}>
        <span className={`flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-extrabold ${avatarOf(row.email)}`} aria-hidden>{row.name.trim().charAt(0).toUpperCase()}</span>
        <span className="min-w-0 flex-1 basis-40">
          <span className="block truncate text-sm font-semibold text-text-primary">{row.name}{row.is_self && <span className="ms-1 text-xs font-normal text-text-muted">({ar ? 'أنت' : 'you'})</span>}</span>
          <Num className="block truncate text-xs text-text-muted">{row.email}</Num>
        </span>
        <span className="flex min-w-0 flex-wrap items-center gap-1.5">
          <CategoryChip row={row} ar={ar} />
          <ScopeChip scope={row.scope} ar={ar} />
        </span>
        {/* TEAM-SEES-001 — the side menu they get: each category lit or dark, and how many pages open. */}
        <SeesStrip row={row} ar={ar} />
        <StatusChip status={row.status} ar={ar} />
        <ActivityCell a={activity.data?.members[row.id]} lastLogin={row.last_login_at} ar={ar} />
      </button>
    </li>
  )
}

function InvitationRow({ row, ar, onOpen }: { row: AccessInvitation; ar: boolean; onOpen: () => void }) {
  return (
    <li>
      <button type="button" onClick={onOpen} data-testid={`access-row-invitation-${row.email}`} className="flex w-full min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl border border-dashed border-border px-3 py-2 text-start transition-colors hover:bg-surface-hover">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full border border-dashed border-border text-text-muted" aria-hidden><UserPlus size={15} /></span>
        <Num className="min-w-0 flex-1 basis-40 truncate text-sm font-semibold text-text-primary">{row.email}</Num>
        <CategoryChip row={row} ar={ar} />
        <ScopeChip scope={row.scope} ar={ar} />
        <SeesStrip row={row} ar={ar} />
        <StatusChip status={row.status} ar={ar} />
        <span className="tnum text-xs text-text-muted">{fmtDate(row.created_at)}</span>
      </button>
    </li>
  )
}
