import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { BarChart3, CheckCircle2, Coffee, Hand, ShieldCheck, Users } from 'lucide-react'
import { usePortalPath } from '@/app/portalPath'
import { FitPage } from '@/components/fit/FitPage'
import { BoardTile } from '@/components/board/Board'
import { TILE_ROW } from '@/components/board/boardTone'
import { Switch } from '@/components/ui/Switch'
import { OpsHubBar } from '@/features/ops/OpsHubBar'
import { ProjectChooser } from '@/features/projects/ProjectChooser'
import { fmtClock, fmtDateTime } from '@/lib/datetime'
import { useAuth } from '@/stores/auth'
import { useProject } from '@/stores/project'
import { useUi } from '@/stores/ui'
import { setRoutine, type AgentRoutineRow, type AgentThreadSummary, type TeamMember } from './api'
import { AUTONOMY } from './agentCopy'
import { periodWindow, tallies, type AgentTally } from './agentActivity'
import { AgentAvatar } from './AgentAvatar'
import { AgentComposer, SideCard, WaitingRequest, num, useAgentsData, useDecide } from './AgentsShared'
import { PERSONAS, TEAMS, personaKeyOf, personaName, personaOf, personaTitle, type Persona, type TeamKey } from './personas'

/**
 * OPS-V2-AGENTS-001 — «الوكلاء»: the specialists as a department (Owner, 2026-12-20). You at the head, two teams under you,
 * a desk per agent (who it is, what it is doing now, what it finished today, what waits for you), the morning round of the
 * scheduled runs, and the requests waiting for your signature. Every figure is read from the team, routines, requests and
 * conversations the server keeps; the on-duty switch is the agent's own scheduled runs.
 */
export function AgentsTeamPage() {
  const ar = useUi((s) => s.locale) === 'ar'
  const { currentProjectId } = useProject()
  const title = ar ? 'الوكلاء' : 'Agents'

  if (!currentProjectId) {
    return (
      <FitPage testid="agents-team" title={title} fit={false} toolbar={<OpsHubBar />}>
        <ProjectChooser purpose="recommendations" />
      </FitPage>
    )
  }

  return <Board projectId={currentProjectId} ar={ar} title={title} />
}

function Board({ projectId, ar, title }: { projectId: string; ar: boolean; title: string }) {
  const portal = usePortalPath()
  const user = useAuth((s) => s.user)
  const canDecide = useAuth((s) => s.hasPermission('campaigns.pause') || s.hasPermission('campaigns.budget.change'))
  const data = useAgentsData(projectId)
  const decide = useDecide(projectId)
  const today = useMemo(() => periodWindow('today'), [])
  const month = useMemo(() => periodWindow('month'), [])
  const tally = useMemo(() => tallies(data.proposals, data.threads, today), [data.proposals, data.threads, today])
  const pending = data.proposals.filter((p) => p.status === 'pending')
  const enabled = PERSONAS.filter((p) => memberOf(data.members, p)?.enabled !== false && data.members.length > 0)
  const executedMonth = data.proposals.filter((p) => p.status === 'executed' && personaKeyOf(p.agent) && p.executed_at && new Date(p.executed_at) >= month.from)
  const doneToday = tally.reduce((s, t) => s + t.done, 0)
  const unknown = data.failed ? '—' : undefined

  return (
    <FitPage
      testid="agents-team"
      title={title}
      info={ar ? 'فريقك من الوكلاء: كل وكيل يتابع جزءًا من حملاتك، ويقترح، ولا يغيّر شيئًا إلا بموافقتك أو بتفويضك.' : 'Your agents: each watches part of your campaigns, proposes, and changes nothing without your approval or mandate.'}
      actions={(
        <span className="flex items-center gap-2">
          <Link to={portal('/agents/performance')} data-testid="agents-to-performance" className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-sm font-bold text-text-primary hover:border-brand-400">
            <BarChart3 size={15} className="text-brand-600" aria-hidden />{ar ? 'إنجاز الوكلاء' : 'Agents performance'}
          </Link>
        </span>
      )}
      kpis={(
        <div className={TILE_ROW} data-testid="agents-team-tiles">
          <BoardTile testId="agents-tile-on" label={ar ? 'على رأس العمل' : 'On duty'} n={enabled.length} display={unknown ?? (data.members.length ? `${enabled.length} / ${PERSONAS.length}` : '—')} tone="success" icon={<Users size={18} />} names={enabled.map((p) => personaName(p, ar))} />
          <BoardTile testId="agents-tile-done" label={ar ? 'أنجز الوكلاء اليوم' : 'Done today'} n={doneToday} display={unknown} tone="info" icon={<CheckCircle2 size={18} />} names={topNames(tally, ar)} />
          <BoardTile testId="agents-tile-executed" label={ar ? 'نُفّذ هذا الشهر' : 'Carried out this month'} n={executedMonth.length} display={unknown} tone="success" icon={<ShieldCheck size={18} />}
            names={[`${ar ? 'مؤكَّد' : 'Confirmed'} ${num(executedMonth.filter((p) => p.verification === 'verified').length)}`]} />
          <BoardTile testId="agents-tile-waiting" label={ar ? 'تنتظر توقيعك' : 'Awaiting your signature'} n={pending.length} display={unknown} tone={pending.length > 0 ? 'warning' : 'success'} icon={<Hand size={18} />}
            names={[...new Set(pending.map((p) => personaOf(p.agent)).filter((p): p is Persona => p !== null).map((p) => personaName(p, ar)))]} />
        </div>
      )}
      toolbar={(
        <div className="flex flex-col gap-2">
          <OpsHubBar />
          <AgentComposer projectId={projectId} ar={ar} placeholder={ar ? 'كلّف الوكلاء بمهمة… و«مساعدك» يوجّهها للوكيل المختص' : 'Give the agents a job… «Your assistant» routes it to the right one'} />
        </div>
      )}
    >
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,22rem)]">
        <div className="flex min-h-0 min-w-0 flex-col gap-3 overflow-y-auto" data-fit-scroll data-testid="agents-org">
          <div className="flex justify-center">
            <div className="inline-flex max-w-full items-center gap-3 rounded-2xl bg-text-primary px-4 py-2.5 text-surface" data-testid="agents-manager">
              <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-surface/15 text-base font-bold">{(user?.name ?? '؟').slice(0, 1)}</span>
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-sm font-bold" title={user?.name}>{ar ? 'أنت' : 'You'}</span>
                <span className="truncate text-xs opacity-75">{ar ? 'المدير · تعتمد وتكلّف' : 'Manager · you approve and assign'}</span>
              </span>
              <span className="rounded-full bg-surface/15 px-2.5 py-1 text-xs font-semibold">{ar ? `${PERSONAS.length} وكلاء` : `${PERSONAS.length} agents`}</span>
            </div>
          </div>
          {(Object.keys(TEAMS) as TeamKey[]).map((team) => (
            <section key={team} data-testid={`agents-squad-${team}`} className="flex min-w-0 flex-col gap-2">
              <h2 className="flex items-center gap-2 text-sm font-bold text-text-primary">
                <span className="h-px w-6 bg-border" aria-hidden />{ar ? TEAMS[team].ar : TEAMS[team].en}
                <span className="text-xs font-semibold text-text-muted">{ar ? TEAMS[team].jobsAr : TEAMS[team].jobsEn}</span>
              </h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {PERSONAS.filter((p) => p.team === team).map((p) => (
                  <Desk key={p.key} persona={p} ar={ar} projectId={projectId} member={memberOf(data.members, p)}
                    routines={data.routines.filter((r) => r.agent === p.key)} tally={tally.find((t) => t.persona === p.key)!}
                    working={data.threads.find((t) => t.agent === p.key && t.status === 'thinking') ?? null} />
                ))}
              </div>
            </section>
          ))}
        </div>

        <aside className="flex min-h-0 min-w-0 flex-col gap-3">
          <SideCard testid="agents-standup" grow title={ar ? 'جولة الصباح' : 'Morning round'} icon={<Coffee size={15} className="text-brand-600" aria-hidden />}>
            <Standup routines={data.routines} threads={data.threads} ar={ar} />
          </SideCard>
          <SideCard testid="agents-waiting" title={ar ? 'تنتظر توقيعك' : 'Awaiting your signature'} icon={<Hand size={15} className="text-warning" aria-hidden />}
            aside={pending.length > 0 ? <Link to={portal('/agents/approvals')} className="text-xs font-semibold text-brand-700 hover:underline">{ar ? 'الكل' : 'All'} {num(pending.length)}</Link> : null}>
            {pending.length === 0
              ? <p className="text-xs text-text-muted">{ar ? 'لا شيء ينتظرك.' : 'Nothing waits for you.'}</p>
              : (
                <ul className="flex flex-col gap-1.5">
                  {pending.slice(0, 4).map((p) => (
                    <WaitingRequest key={p.id} p={p} ar={ar} canDecide={canDecide} busy={decide.isPending} onDecide={(decision) => decide.mutate({ id: p.id, decision })} />
                  ))}
                </ul>
              )}
          </SideCard>
        </aside>
      </div>
    </FitPage>
  )
}

const memberOf = (members: TeamMember[], p: Persona) => members.find((m) => m.key === p.key) ?? null

const topNames = (t: AgentTally[], ar: boolean) => [...t].filter((x) => x.done > 0).sort((a, b) => b.done - a.done).slice(0, 3)
  .map((x) => `${personaName(PERSONAS.find((p) => p.key === x.persona)!, ar)} ${num(x.done)}`)

function Desk({ persona, ar, projectId, member, routines, tally, working }: {
  persona: Persona
  ar: boolean
  projectId: string
  member: TeamMember | null
  routines: AgentRoutineRow[]
  tally: AgentTally
  working: AgentThreadSummary | null
}) {
  const portal = usePortalPath()
  const qc = useQueryClient()
  const canManage = useAuth((s) => s.hasPermission('ai.manage'))
  const onDuty = routines.some((r) => r.enabled)
  const state: 'on' | 'idle' | 'off' = member?.enabled === false ? 'off' : working || onDuty ? 'on' : 'idle'
  const toggle = useMutation({
    mutationFn: async (on: boolean) => { for (const r of routines) if (r.enabled !== on) await setRoutine(projectId, r.key, on) },
    onSettled: () => qc.invalidateQueries({ queryKey: ['agent-routines', projectId] }),
  })
  const next = routines.filter((r) => r.enabled && r.next_run_at).map((r) => r.next_run_at!).sort()[0] ?? null
  const live = state === 'off'
    ? (ar ? 'غير متاح الآن' : 'Not available now')
    : working ? `${ar ? 'يعمل الآن' : 'Working now'} · ${working.title ?? ''}`
      : member?.last_activity_at ? `${ar ? 'آخر نشاط' : 'Last active'} ${fmtDateTime(member.last_activity_at)}`
        : next ? `${ar ? 'الجولة القادمة' : 'Next round'} ${fmtDateTime(next)}` : (ar ? 'جاهز لمهمتك' : 'Ready for your job')

  return (
    <article data-testid={`agent-desk-${persona.key}`} data-state={state} className={`flex min-w-0 flex-col gap-2.5 rounded-2xl border border-border bg-surface p-3 ${state === 'off' ? 'opacity-75' : ''}`}>
      <div className="flex items-start gap-2.5">
        <AgentAvatar persona={persona} size={48} state={state} label={personaName(persona, ar)} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-base font-bold text-text-primary">{personaName(persona, ar)}</span>
            {tally.waiting > 0 && <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-info px-1.5 text-xs font-bold text-white tabular-nums" title={ar ? 'ينتظرك' : 'Waiting for you'}>{num(tally.waiting)}</span>}
          </span>
          <span className="truncate text-xs font-semibold text-text-secondary" title={personaTitle(persona, ar)}>{personaTitle(persona, ar)}</span>
          {member && <span className="truncate text-xs text-text-muted">{ar ? AUTONOMY[member.autonomy].ar : AUTONOMY[member.autonomy].en}</span>}
        </span>
        {routines.length > 0 && (
          <Switch checked={onDuty} disabled={!canManage || toggle.isPending} onCheckedChange={(on: boolean) => toggle.mutate(on)} ariaLabel={ar ? `دوام ${persona.ar}` : `${persona.en} on duty`} testId={`agent-duty-${persona.key}`} />
        )}
      </div>
      <p className={`truncate rounded-lg px-2.5 py-1.5 text-xs font-semibold ${persona.soft} ${persona.text}`} title={live} data-testid="agent-desk-live">{live}</p>
      <dl className="grid grid-cols-3 gap-1.5 text-center">
        <Stat label={ar ? 'أنجز اليوم' : 'Done today'} value={tally.done} />
        <Stat label={ar ? 'آخر 7 أيام' : 'Last 7 days'} value={tally.week.reduce((s, n) => s + n, 0)} />
        <Stat label={ar ? 'ينتظرك' : 'Waiting'} value={tally.waiting} strong={tally.waiting > 0} />
      </dl>
      <div className="flex gap-1.5">
        <Link to={portal(`/agents/team/${persona.key}`)} data-testid={`agent-desk-${persona.key}-profile`} className="inline-flex h-9 flex-1 items-center justify-center rounded-xl bg-text-primary text-sm font-bold text-surface hover:opacity-90">
          {ar ? 'ملفه وتكليفه' : 'Profile & assign'}
        </Link>
      </div>
    </article>
  )
}

function Stat({ label, value, strong = false }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className="rounded-lg bg-surface-secondary px-1 py-1.5">
      <dd className={`text-lg font-bold tabular-nums ${strong ? 'text-info' : 'text-text-primary'}`}>{num(value)}</dd>
      <dt className="truncate text-xs text-text-muted">{label}</dt>
    </div>
  )
}

/** The scheduled runs as a morning round: one line per routine that ran, newest first, and the next one when none ran yet. */
function Standup({ routines, threads, ar }: { routines: AgentRoutineRow[]; threads: AgentThreadSummary[]; ar: boolean }) {
  const portal = usePortalPath()
  const rows = [...routines].sort((a, b) => (b.last_run_at ?? '').localeCompare(a.last_run_at ?? ''))
  if (rows.length === 0) return <p className="text-xs text-text-muted">{ar ? 'لا جولات مجدولة لهذا المشروع.' : 'No scheduled rounds for this project.'}</p>

  return (
    <ul className="flex flex-col gap-1.5">
      {rows.map((r) => {
        const who = personaOf(r.agent)
        const thread = threads.find((t) => t.id === r.last_thread_id) ?? null
        const line = r.last_run_at
          ? `${ar ? r.ar : r.en} · ${fmtClock(r.last_run_at)}`
          : `${ar ? r.ar : r.en} · ${r.enabled ? (ar ? r.when_ar : r.when_en) : (ar ? 'متوقفة' : 'Off')}`
        const body = (
          <span className="flex min-w-0 items-center gap-2 rounded-xl bg-surface-secondary px-2.5 py-2">
            {who && <AgentAvatar persona={who} size={30} label={personaName(who, ar)} />}
            <span className="flex min-w-0 flex-col">
              <span className={`truncate text-xs font-bold ${who?.text ?? 'text-text-primary'}`}>{who ? personaName(who, ar) : r.agent}</span>
              <span className="truncate text-xs text-text-secondary" title={thread?.title ?? line}>{thread?.title ?? line}</span>
            </span>
          </span>
        )

        return (
          <li key={r.key} data-testid={`standup-${r.key}`}>
            {r.last_thread_id ? <Link to={portal(`/agents?thread=${encodeURIComponent(r.last_thread_id)}`)} className="block hover:opacity-90">{body}</Link> : body}
          </li>
        )
      })}
    </ul>
  )
}

