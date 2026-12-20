import { useMemo } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, CalendarClock, CheckCircle2, Hand, History, Percent, TrendingDown } from 'lucide-react'
import { usePortalPath } from '@/app/portalPath'
import { FitPage } from '@/components/fit/FitPage'
import { BoardRing, BoardTile } from '@/components/board/Board'
import { TILE_ROW } from '@/components/board/boardTone'
import { Switch } from '@/components/ui/Switch'
import { KpiSparkline } from '@/features/analytics/charts'
import { OpsHubBar } from '@/features/ops/OpsHubBar'
import { ProjectChooser } from '@/features/projects/ProjectChooser'
import { fmtClock, fmtDateTime } from '@/lib/datetime'
import { useAuth } from '@/stores/auth'
import { useProject } from '@/stores/project'
import { useUi } from '@/stores/ui'
import { setRoutine } from './api'
import { AUTONOMY } from './agentCopy'
import { decisions, periodWindow, tallies, workIn } from './agentActivity'
import { AgentAvatar } from './AgentAvatar'
import { AgentComposer, SideCard, WaitingRequest, num, useAgentsData, useDecide } from './AgentsShared'
import { KIND_WORDS, effectOf } from './agentWords'
import { PERSONAS, TEAMS, personaKeyOf, personaName, personaTitle, type Persona } from './personas'

/**
 * OPS-V2-AGENTS-PROFILE-001 — one agent's file: what it finished this week, how often you accept what it asks, the effect its
 * carried-out requests state, what waits for your signature, its scheduled rounds (its on-duty switch), today's hours, and a
 * box to hand it a job. Everything is read from the same records as the team board.
 */
export function AgentProfilePage() {
  const ar = useUi((s) => s.locale) === 'ar'
  const portal = usePortalPath()
  const { agentKey } = useParams()
  const { currentProjectId } = useProject()
  const persona = PERSONAS.find((p) => p.key === agentKey) ?? null

  if (!persona) return <Navigate to={portal('/agents/team')} replace />
  if (!currentProjectId) {
    return (
      <FitPage testid="agent-profile" title={ar ? `ملف ${persona.ar}` : `${persona.en}'s file`} fit={false} toolbar={<OpsHubBar />}>
        <ProjectChooser purpose="recommendations" />
      </FitPage>
    )
  }

  return <Profile persona={persona} projectId={currentProjectId} ar={ar} />
}

function Profile({ persona, projectId, ar }: { persona: Persona; projectId: string; ar: boolean }) {
  const portal = usePortalPath()
  const qc = useQueryClient()
  const canManage = useAuth((s) => s.hasPermission('ai.manage'))
  const canDecide = useAuth((s) => s.hasPermission('campaigns.pause') || s.hasPermission('campaigns.budget.change'))
  const data = useAgentsData(projectId)
  const decide = useDecide(projectId)
  const week = useMemo(() => periodWindow('week'), [])
  const month = useMemo(() => periodWindow('month'), [])
  const today = useMemo(() => periodWindow('today'), [])
  const weekTally = useMemo(() => tallies(data.proposals, data.threads, week).find((t) => t.persona === persona.key)!, [data.proposals, data.threads, week, persona.key])
  const monthTally = useMemo(() => tallies(data.proposals, data.threads, month).find((t) => t.persona === persona.key)!, [data.proposals, data.threads, month, persona.key])
  const recent = useMemo(() => workIn(data.proposals, data.threads, month).filter((i) => i.persona === persona.key), [data.proposals, data.threads, month, persona.key])
  const hours = useMemo(() => {
    const h = Array.from({ length: 24 }, () => 0)
    for (const i of workIn(data.proposals, data.threads, today)) if (i.persona === persona.key) h[new Date(i.at).getHours()] += 1

    return h
  }, [data.proposals, data.threads, today, persona.key])
  const member = data.members.find((m) => m.key === persona.key) ?? null
  const routines = data.routines.filter((r) => r.agent === persona.key)
  const pending = data.proposals.filter((p) => p.status === 'pending' && personaKeyOf(p.agent) === persona.key)
  const said = decisions(data.proposals, persona.key)
  const effect = effectOf(monthTally, ar)
  const onDuty = routines.some((r) => r.enabled)
  const working = data.threads.find((t) => t.agent === persona.key && t.status === 'thinking') ?? null
  const state: 'on' | 'idle' | 'off' = member?.enabled === false ? 'off' : working || onDuty ? 'on' : 'idle'
  const toggle = useMutation({
    mutationFn: async ({ key, on }: { key: string; on: boolean }) => setRoutine(projectId, key, on),
    onSettled: () => qc.invalidateQueries({ queryKey: ['agent-routines', projectId] }),
  })
  const maxHour = Math.max(1, ...hours)

  return (
    <FitPage
      testid="agent-profile"
      title={ar ? `ملف ${persona.ar}` : `${persona.en}'s file`}
      actions={(
        <span className="flex items-center gap-2">
          <span className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-bold ${state === 'on' ? 'bg-success-soft text-success' : state === 'idle' ? 'bg-warning-soft text-warning' : 'bg-surface-secondary text-text-muted'}`} data-testid="agent-profile-state">
            {state === 'on' ? (working ? (ar ? 'يعمل الآن' : 'Working now') : (ar ? 'على مكتبه' : 'At his desk')) : state === 'idle' ? (ar ? 'جاهز لمهمتك' : 'Ready') : (ar ? 'غير متاح' : 'Unavailable')}
          </span>
          <Link to={portal('/agents/team')} className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-sm font-bold text-text-primary hover:border-brand-400" data-testid="agent-profile-back">
            <ArrowRight size={15} aria-hidden className="ltr:rotate-180" />{ar ? 'الوكلاء' : 'Agents'}
          </Link>
        </span>
      )}
      kpis={(
        <div className={TILE_ROW} data-testid="agent-profile-tiles">
          <BoardTile testId="agent-tile-week" label={ar ? 'أنجز هذا الأسبوع' : 'Done this week'} n={weekTally.done} display={data.failed ? '—' : undefined} tone="success" icon={<CheckCircle2 size={18} />} />
          <BoardTile testId="agent-tile-accept" label={ar ? 'قبولك لطلباته' : 'You accept his requests'} n={said?.rate ?? 0} display={said ? `${said.rate}%` : '—'} tone="info" icon={<Percent size={18} />}
            names={said ? [`${ar ? 'اعتمدت' : 'Approved'} ${num(said.approved)}`, `${ar ? 'رفضت' : 'Rejected'} ${num(said.rejected)}`] : []} />
          <BoardTile testId="agent-tile-effect" label={ar ? 'أثره هذا الشهر' : 'His effect this month'} n={0} display={effect.value} tone="warning" icon={<TrendingDown size={18} />} names={[effect.label]} />
          <BoardTile testId="agent-tile-waiting" label={ar ? 'ينتظر توقيعك' : 'Awaiting your signature'} n={pending.length} tone={pending.length > 0 ? 'warning' : 'success'} icon={<Hand size={18} />} />
        </div>
      )}
      toolbar={<OpsHubBar />}
    >
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[minmax(15rem,18rem)_minmax(0,1fr)_minmax(15rem,20rem)]">
        <section className="flex min-h-0 min-w-0 flex-col items-center gap-2.5 overflow-y-auto rounded-2xl border border-border bg-surface p-3 text-center" data-fit-scroll data-testid="agent-profile-card">
          <AgentAvatar persona={persona} size={88} state={state} label={personaName(persona, ar)} />
          <span className="flex flex-col"><span className="text-xl font-bold text-text-primary">{personaName(persona, ar)}</span><span className="text-xs text-text-secondary">{personaTitle(persona, ar)} · {ar ? TEAMS[persona.team].ar : TEAMS[persona.team].en}</span></span>
          {member && <span className={`rounded-full px-3 py-1 text-xs font-bold ${persona.soft} ${persona.text}`}>{ar ? AUTONOMY[member.autonomy].ar : AUTONOMY[member.autonomy].en}</span>}
          <div className="w-full text-start">
            <p className="mb-1 flex items-center gap-1.5 text-xs font-bold text-text-primary"><CalendarClock size={13} aria-hidden />{ar ? 'جولاته المجدولة' : 'Scheduled rounds'}</p>
            {routines.length === 0
              ? <p className="text-xs text-text-muted">{ar ? 'يعمل حين تكلّفه.' : 'Works when you assign him.'}</p>
              : (
                <ul className="flex flex-col gap-1.5">
                  {routines.map((r) => (
                    <li key={r.key} className="flex items-center gap-2 rounded-lg bg-surface-secondary px-2 py-1.5" data-testid={`agent-routine-${r.key}`}>
                      <span className="flex min-w-0 flex-1 flex-col"><span className="truncate text-xs font-bold text-text-primary">{ar ? r.ar : r.en}</span><span className="truncate text-xs text-text-muted">{ar ? r.when_ar : r.when_en}</span></span>
                      <Switch checked={r.enabled} disabled={!canManage || toggle.isPending} onCheckedChange={(on: boolean) => toggle.mutate({ key: r.key, on })} ariaLabel={ar ? r.ar : r.en} testId={`agent-routine-${r.key}-switch`} />
                    </li>
                  ))}
                </ul>
              )}
          </div>
          <div className="w-full text-start" data-testid="agent-profile-week">
            <p className="flex justify-between text-xs font-bold text-text-primary"><span>{ar ? 'آخر 7 أيام' : 'Last 7 days'}</span><span className="tabular-nums text-text-muted">{num(weekTally.week.reduce((s, n) => s + n, 0))}</span></p>
            <KpiSparkline points={weekTally.week} height={36} />
          </div>
          <div className="mt-auto w-full text-start">
            <p className="mb-1 flex justify-between text-xs font-bold text-text-primary"><span>{ar ? 'عمله اليوم' : 'His day'}</span><span className="tabular-nums text-text-muted">{num(hours.reduce((s, n) => s + n, 0))}</span></p>
            <div aria-hidden className="flex h-12 items-end gap-px">
              {hours.map((v, h) => <span key={h} className={`flex-1 rounded-t-sm ${v > 0 ? persona.disc : 'bg-border'}`} style={{ height: `${Math.max(6, Math.round((v / maxHour) * 100))}%` }} />)}
            </div>
            <p className="mt-0.5 flex justify-between text-xs tabular-nums text-text-muted" dir="ltr"><span>00</span><span>06</span><span>12</span><span>18</span><span>23</span></p>
          </div>
        </section>

        <div className="flex min-h-0 min-w-0 flex-col gap-3">
          <SideCard testid="agent-profile-waiting" title={ar ? 'ينتظر توقيعك' : 'Awaiting your signature'} icon={<Hand size={15} className="text-warning" aria-hidden />}>
            {pending.length === 0
              ? <p className="text-xs text-text-muted">{ar ? 'لا شيء من طلباته ينتظرك.' : 'None of his requests waits for you.'}</p>
              : <ul className="flex flex-col gap-1.5">{pending.slice(0, 3).map((p) => <WaitingRequest key={p.id} p={p} ar={ar} canDecide={canDecide} busy={decide.isPending} onDecide={(decision) => decide.mutate({ id: p.id, decision })} />)}</ul>}
          </SideCard>
          <SideCard testid="agent-profile-recent" grow title={ar ? 'آخر أعماله هذا الشهر' : 'His recent work this month'} icon={<History size={15} className={persona.text} aria-hidden />}
            aside={<Link to={portal('/agents/performance')} className="text-xs font-semibold text-brand-700 hover:underline">{ar ? 'إنجاز الوكلاء' : 'Performance'}</Link>}>
            {recent.length === 0
              ? <p className="text-xs text-text-muted">{ar ? 'لا عمل مسجّل هذا الشهر.' : 'No recorded work this month.'}</p>
              : (
                <ul className="flex flex-col">
                  {recent.slice(0, 12).map((i) => {
                    const k = KIND_WORDS[i.kind]
                    const t = i.proposal ? (i.proposal.target?.name ?? i.proposal.target_external_id) : (i.thread?.title ?? '')

                    return (
                      <li key={i.id} className="flex min-w-0 items-center gap-2 border-b border-border/60 py-1.5 last:border-b-0" data-testid="agent-profile-item">
                        <span className={`inline-flex size-7 shrink-0 items-center justify-center rounded-lg ${k.tone}`} aria-hidden>{k.icon}</span>
                        <span className="min-w-0 flex-1 truncate text-sm text-text-primary" title={t}><b className="font-bold">{ar ? k.ar : k.en}</b> · {t}</span>
                        <span className="shrink-0 text-xs tabular-nums text-text-muted">{fmtDateTime(i.at)}</span>
                      </li>
                    )
                  })}
                </ul>
              )}
          </SideCard>
          <div className="rounded-2xl border border-border bg-surface p-2.5">
            <AgentComposer projectId={projectId} ar={ar} target={persona} testid="agent-profile-composer"
              placeholder={ar ? `كلّف ${persona.ar} بمهمة…` : `Give ${persona.en} a job…`} chips={ar ? ['راجع حملات اليوم', 'ابحث عن هدر هذا الأسبوع'] : ['Review today’s campaigns', 'Find this week’s waste']} />
          </div>
        </div>

        <aside className="flex min-h-0 min-w-0 flex-col gap-3">
          <div className="rounded-2xl border border-border bg-surface p-3">
            <BoardRing testId="agent-profile-decisions" title={ar ? 'قراراتك على طلباته' : 'Your decisions on his requests'} centerLabel={said ? `${said.rate}%` : '—'}
              parts={[
                { key: 'approved', label: ar ? 'اعتمدت' : 'Approved', n: said?.approved ?? 0, tone: 'success' },
                { key: 'rejected', label: ar ? 'رفضت' : 'Rejected', n: said?.rejected ?? 0, tone: 'danger' },
                { key: 'waiting', label: ar ? 'ينتظر' : 'Waiting', n: pending.length, tone: 'warning' },
              ]} />
          </div>
          <SideCard testid="agent-profile-next" grow title={ar ? 'الجولة القادمة' : 'Next round'} icon={<CalendarClock size={15} className={persona.text} aria-hidden />}>
            {routines.filter((r) => r.enabled && r.next_run_at).length === 0
              ? <p className="text-xs text-text-muted">{ar ? 'لا جولة مجدولة.' : 'No round scheduled.'}</p>
              : (
                <ul className="flex flex-col gap-1.5">
                  {routines.filter((r) => r.enabled && r.next_run_at).map((r) => (
                    <li key={r.key} className="flex items-center justify-between gap-2 rounded-lg bg-surface-secondary px-2.5 py-2 text-xs">
                      <span className="truncate font-bold text-text-primary">{ar ? r.ar : r.en}</span>
                      <span className="shrink-0 tabular-nums text-text-secondary">{fmtClock(r.next_run_at)}</span>
                    </li>
                  ))}
                </ul>
              )}
          </SideCard>
        </aside>
      </div>
    </FitPage>
  )
}
