import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Building2, Check, Plus, UserCheck, Users } from 'lucide-react'
import { fetchAgencyTeam, grantClientScopes, withdrawClientScope, type AgencyTeam, type AgencyTeamMember } from './api'
import { ErrorState, Skeleton } from '@/components/ui/States'
import { toApiError } from '@/lib/api/client'
import { FitPage } from '@/components/fit/FitPage'
import { useTabParam } from '@/components/fit/useTabParam'
import { useUi } from '@/stores/ui'
import { useAuth } from '@/stores/auth'
import { Num } from '@/components/ui/Num'
import { clients as countedClients } from '@/lib/counted'
import { AccessCenter, ACCESS_VIEWS, FITTED_VIEWS } from '@/features/settings/access/AccessCenter'
import { ClientsCoverage } from '@/features/settings/access/ClientsCoverage'
import { initialOf, toneOf } from '@/features/settings/access/people'

/**
 * `/agency/team` — TEAM-PAGE-ONE-001 (Owner 2026-12-26: «بدائية ومعقدة جدا وغير واضحة ابدا … كل التصنيف والاجزاء»).
 *
 * It was three things on one page: its own strip of counts, its own members table (with a select to add a client), a
 * coverage table, and — behind a third tab — the access center with a second strip, a second set of tabs and a second
 * members list. Now the page IS the access center: one strip, one row of tabs (members, client coverage, roles, log), one
 * row a person, and a person's clients are pressed in their drawer. Someone who may read the team but not run its
 * settings gets the same rows read-only, and «متابعة العملاء».
 */
const MEMBERSHIP_ROLE_LABELS: Record<string, { ar: string; en: string }> = {
  owner: { ar: 'مالك', en: 'Owner' },
  member: { ar: 'عضو', en: 'Member' },
  account_manager: { ar: 'مدير الحساب', en: 'Account manager' },
  client_viewer: { ar: 'مُطّلع من جهة العميل', en: 'Client viewer' },
  creator: { ar: 'صانع محتوى', en: 'Creator' },
}

/** The five membership roles the product writes, as names; an unknown value shows as itself. */
export function membershipRoleLabel(role: string, ar: boolean): string {
  const label = MEMBERSHIP_ROLE_LABELS[role]

  return label ? (ar ? label.ar : label.en) : role
}

export function AgencyTeamPage() {
  const ar = useUi((s) => s.locale) === 'ar'
  const runsTeam = useAuth((s) => s.hasPermission('settings.manage'))
  const [view] = useTabParam(ACCESS_VIEWS, 'members', 'view')
  // Members and client coverage page their rows to the screen; the roles, the log and the read-only view flow.
  const fitted = runsTeam && FITTED_VIEWS.includes(view)

  return (
    <FitPage
      testid="team-page"
      introTestid="team-intro"
      fit={fitted}
      title={ar ? 'الفريق' : 'Team'}
      info={ar ? 'من في الفريق، الدور، العملاء، وما يظهر لكل عضو.' : 'Who is on the team, their role, their clients, and what each one sees.'}
    >
      {runsTeam ? <AccessCenter fitted={fitted} /> : <ReadOnlyTeam ar={ar} />}
    </FitPage>
  )
}

/** For a reader who may see the team but not run its settings: the same rows, and the clients they may hand out. */
function ReadOnlyTeam({ ar }: { ar: boolean }) {
  const qc = useQueryClient()
  const team = useQuery({ queryKey: ['agency', 'team'], queryFn: fetchAgencyTeam })
  const [tab, setTab] = useState<'members' | 'clients'>('members')
  const [show, setShow] = useState<'all' | 'uncovered'>('all')
  const [open, setOpen] = useState<string | null>(null)
  const done = () => void qc.invalidateQueries({ queryKey: ['agency', 'team'] })
  const grant = useMutation({ mutationFn: ({ id, client }: { id: string; client: string }) => grantClientScopes(id, [client]), onSuccess: done })
  const withdraw = useMutation({ mutationFn: ({ id, client }: { id: string; client: string }) => withdrawClientScope(id, client), onSuccess: done })
  const error = grant.isError ? toApiError(grant.error) : withdraw.isError ? toApiError(withdraw.error) : null

  if (team.isLoading) return <div className="grid gap-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16" />)}</div>
  if (team.isError || !team.data) {
    return <ErrorState error={team.error} title={ar ? 'تعذّر تحميل فريق الوكالة.' : 'The agency team could not be loaded.'} onRetry={() => void team.refetch()} />
  }
  const data: AgencyTeam = team.data
  const live = data.members.filter((m) => m.status === 'active')
  const rows = (data.coverage ?? []).map((c) => ({
    id: c.id, name: c.name, managers: c.managers,
    reach: live.filter((m) => m.has_unrestricted_permission || m.client_scope_ids.includes(c.id)).map((m) => ({ key: m.id, name: m.user.name ?? m.user.email ?? '—' })),
  }))
  const tabs = [
    { key: 'members' as const, label: ar ? 'الأعضاء' : 'Members', icon: Users, n: data.members.length },
    ...(rows.length > 0 ? [{ key: 'clients' as const, label: ar ? 'متابعة العملاء' : 'Client coverage', icon: UserCheck, n: rows.length }] : []),
  ]

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3" data-testid="team-read-only">
      <div role="tablist" aria-label={ar ? 'أقسام الفريق' : 'Team sections'} className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-[13px] border border-border bg-surface-secondary p-1" data-testid="team-tabs">
        {tabs.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)} data-testid={`team-tab-${t.key}`}
            className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 py-1.5 text-sm font-semibold ${tab === t.key ? 'bg-surface text-text-primary shadow-sm' : 'text-text-secondary hover:text-text-primary'}`}>
            <t.icon size={14} aria-hidden />{t.label}<span className="tnum rounded-full bg-surface-secondary px-1.5 text-xs text-text-muted">{t.n}</span>
          </button>
        ))}
      </div>

      {error && <p role="alert" className="rounded-xl bg-[var(--negative-background)] px-3 py-2 text-sm text-danger">{error.message}</p>}

      {tab === 'clients' && rows.length > 0 ? (
        <ClientsCoverage rows={rows} ar={ar} fitted={false} show={show} onShow={setShow} clientLink={(id) => `/agency/clients/${id}`} />
      ) : (
        <ul className="grid grid-cols-1 gap-1.5 [&>li]:min-w-0" data-testid="agency-team">
          {data.members.map((m) => (
            <MemberLine key={m.id} m={m} ar={ar} canManage={data.can_manage} assignable={data.assignable_clients} open={open === m.id}
              onToggle={() => setOpen((x) => (x === m.id ? null : m.id))}
              busy={grant.isPending || withdraw.isPending}
              onPress={(client, on) => (on ? withdraw.mutate({ id: m.id, client }) : grant.mutate({ id: m.id, client }))} />
          ))}
        </ul>
      )}
    </div>
  )
}

function MemberLine({ m, ar, canManage, assignable, open, onToggle, busy, onPress }: {
  m: AgencyTeamMember; ar: boolean; canManage: boolean; assignable: { id: string; name: string }[]; open: boolean; onToggle: () => void; busy: boolean
  onPress: (client: string, on: boolean) => void
}) {
  const name = m.user.name ?? m.user.email ?? '—'
  const editable = canManage && !m.is_self && !m.has_unrestricted_permission
  const reach = m.has_unrestricted_permission ? (ar ? 'كل العملاء' : 'Every client')
    : m.clients.length === 0 ? (ar ? 'بلا عملاء' : 'No clients')
      : m.clients.length === 1 ? (m.clients[0].name ?? (ar ? 'عميل خارج نطاقك' : 'A client outside your access')) : countedClients(m.clients.length, ar ? 'ar' : 'en')

  return (
    <li className="rounded-xl border border-border" data-testid={`team-member-${m.user.email ?? m.id}`}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-3 py-2">
        <span className="flex min-w-0 flex-1 basis-56 items-center gap-2.5">
          <span aria-hidden className={`flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-extrabold ${toneOf(m.user.email ?? m.id)}`}>{initialOf(name)}</span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold text-text-primary">{name}</span>
            <Num className="block truncate text-xs text-text-muted">{m.user.email}</Num>
          </span>
        </span>
        <span data-testid={`team-member-role-${m.id}`} className="shrink-0 rounded-full border border-border px-2 py-0.5 text-xs font-semibold text-text-secondary">{m.role_name || membershipRoleLabel(m.role, ar)}</span>
        <span data-testid={m.has_unrestricted_permission ? 'scope-unrestricted' : m.clients.length === 0 ? 'scope-none' : 'scope-named'}
          title={m.clients.map((c) => c.name ?? '').join('، ')}
          className={`inline-flex min-w-0 max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${m.has_unrestricted_permission ? 'bg-brand-primary-soft text-brand-700' : 'bg-surface-secondary text-text-primary'}`}>
          <Building2 size={12} aria-hidden className="shrink-0" /><span className="truncate">{reach}</span>
        </span>
        {editable && (
          <button type="button" onClick={onToggle} aria-expanded={open} data-testid={`team-member-clients-${m.id}`}
            className="ms-auto inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-text-secondary hover:bg-surface-hover hover:text-text-primary">
            <Plus size={13} aria-hidden />{ar ? 'العملاء' : 'Clients'}
          </button>
        )}
      </div>
      {editable && open && (
        <div className="flex flex-wrap gap-1.5 border-t border-border px-3 py-2" data-testid={`team-member-chips-${m.id}`}>
          {assignable.map((c) => {
            const on = m.client_scope_ids.includes(c.id)
            return (
              <button key={c.id} type="button" aria-pressed={on} disabled={busy} onClick={() => onPress(c.id, on)} data-untranslatable
                className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold disabled:opacity-50 ${on ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-border text-text-secondary'}`}>
                {on && <Check size={12} aria-hidden />}{c.name}
              </button>
            )
          })}
        </div>
      )}
    </li>
  )
}
