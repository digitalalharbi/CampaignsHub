import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlarmClock, ArrowLeft, ArrowRight, CheckCircle2, CircleSlash, ExternalLink, History, Link2Off, MailWarning, RefreshCw, Sparkles, Target, UserPlus, WalletMinimal } from 'lucide-react'
import { usePortalPath } from '@/app/portalPath'
import { useUi } from '@/stores/ui'
import { assignTask, closeTask, getTask, listAssignees, snoozeTask, type FollowupTask, type TaskKind } from './followupApi'
import { useCopy } from './centerCopy'
import { dayMonth, daysLate, daysLabel } from './briefDates'
import { ChoiceSelect } from '@/components/ui/Select'
import { Num } from '@/components/ui/Num'

/**
 * NOTIF-V2-FOLLOWUP-001 — the follow-up task list (Owner spec §6), used by the centre's «متابعة» tab (compact rows) and by the full
 * page. Each task: its project, the reason, the date, the button to the exact place, snooze, assign, and — on the page — its
 * history (opened, closed, by whom). A task that is done by itself says so.
 *
 * FOLLOWUP-BRIEF-VISUAL-001 — on the page each task is a CARD: its kind as an icon inside a ring that fills with the days it is
 * late, the project, a «+N يوم» badge, one wide «افتح» and the other actions as icon buttons (named for screen readers and on
 * hover). The reason is the card's tooltip rather than a line of text. Most late first.
 *
 * FOLLOWUP-CARDS-001 — the automation board's card logic (Owner 2026-12-21): the head names the project, the card's middle is
 * one sentence drawn as «ماذا حدث» (the reason) → «المطلوب» (the task's own step) in the lateness colour, the actions at the
 * foot. Two cards a row from 1024 px; an odd last card spans the row.
 */
const fmt = (iso: string | null) => (iso ? new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('en-CA') : '')
const todayIso = () => new Date().toLocaleDateString('en-CA')

const KIND_ICON: Record<TaskKind, typeof RefreshCw> = {
  renew_budget: RefreshCw,
  set_budget: WalletMinimal,
  relink_platform: Link2Off,
  review_held_message: MailWarning,
  decide_recommendation: Sparkles,
}

export function TaskList({ tasks, projectWord, compact = false, onNavigate, today }: { tasks: FollowupTask[]; projectWord: string; compact?: boolean; onNavigate?: () => void; today?: string }) {
  const c = useCopy()

  if (tasks.length === 0) return <p data-testid="followup-empty" className="p-6 text-center text-sm text-text-muted">{c('followup_empty')}</p>

  if (compact) {
    return (
      <ul className="flex flex-col">
        {tasks.map((t) => <TaskRow key={t.id} task={t} projectWord={projectWord} onNavigate={onNavigate} />)}
      </ul>
    )
  }

  const day = today ?? todayIso()
  const ordered = [...tasks].sort((a, b) => daysLate(b.due_on, day) - daysLate(a.due_on, day))

  return (
    <ul className="grid grid-cols-1 gap-3 p-4 lg:grid-cols-2 lg:[&>*:last-child:nth-child(odd)]:col-span-2" data-testid="followup-cards">
      {ordered.map((t) => <TaskCard key={t.id} task={t} projectWord={projectWord} today={day} />)}
    </ul>
  )
}

function useTaskActions(task: FollowupTask) {
  const qc = useQueryClient()
  const [menu, setMenu] = useState<null | 'snooze' | 'assign' | 'history'>(null)
  const refresh = () => qc.invalidateQueries({ queryKey: ['followup'] })
  const snooze = useMutation({ meta: { feedback: 'none' }, mutationFn: (p: '1h' | 'tomorrow' | 'next_week') => snoozeTask(task.id, p), onSuccess: () => { setMenu(null); void refresh() } })
  const close = useMutation({ meta: { feedback: 'none' }, mutationFn: () => closeTask(task.id), onSuccess: refresh })
  const assign = useMutation({ meta: { feedback: 'none' }, mutationFn: (userId: number) => assignTask(task.id, userId), onSuccess: () => { setMenu(null); void refresh() } })
  const assignees = useQuery({ queryKey: ['followup', 'assignees', task.id], queryFn: () => listAssignees(task.id), enabled: menu === 'assign' })
  const history = useQuery({ queryKey: ['followup', 'task', task.id], queryFn: () => getTask(task.id), enabled: menu === 'history' })
  const live = task.status === 'open' || task.status === 'snoozed'

  return { menu, setMenu, snooze, close, assign, assignees, history, live }
}

function TaskMenus({ task, a }: { task: FollowupTask; a: ReturnType<typeof useTaskActions> }) {
  const c = useCopy()

  return (
    <>
      {a.menu === 'snooze' && (
        <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label={c('snooze')}>
          {(['1h', 'tomorrow', 'next_week'] as const).map((p) => (
            <button key={p} type="button" data-testid={`followup-snooze-${p}-${task.id}`} onClick={() => a.snooze.mutate(p)} className="h-9 rounded-lg bg-surface-secondary px-3 text-xs font-semibold text-text-primary hover:bg-surface-hover">
              {p === '1h' ? c('snooze_1h') : p === 'tomorrow' ? c('snooze_tomorrow') : c('snooze_next_week')}
            </button>
          ))}
        </div>
      )}
      {a.menu === 'assign' && (
        <div className="mt-2">
          <ChoiceSelect aria-label={c('assign')} data-testid={`followup-assign-select-${task.id}`} defaultValue="" onChange={(e) => e.target.value && a.assign.mutate(Number(e.target.value))}
            className="h-10 w-full max-w-full rounded-lg border border-border bg-surface px-2 text-sm text-text-primary">
            <option value="" disabled>{c('pick_person')}</option>
            {(a.assignees.data ?? []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </ChoiceSelect>
        </div>
      )}
      {a.menu === 'history' && (
        <ol data-testid={`followup-history-list-${task.id}`} className="mt-2 flex flex-col gap-1 border-s-2 border-border ps-3 text-xs text-text-secondary">
          {(a.history.data?.history ?? []).map((h, i) => (
            <li key={i}><span className="font-semibold text-text-primary">{h.label}</span> · {h.by} · <span dir="ltr" className="tnum">{h.at ? new Date(h.at).toLocaleString('en-CA') : ''}</span></li>
          ))}
        </ol>
      )}
    </>
  )
}

type TaskTone = 'success' | 'danger' | 'warning' | 'brand'
const REQUIRED_BG: Record<TaskTone, string> = { success: 'bg-success', danger: 'bg-danger', warning: 'bg-warning', brand: 'bg-info' }

/** FOLLOWUP-CARDS-001 — one lateness reading for the card and the drawer row: closed → green, over 14 days late → red, late → amber. */
function taskTone(task: FollowupTask, today: string): { late: number; tone: TaskTone; live: boolean } {
  const live = task.status === 'open' || task.status === 'snoozed'
  const late = live ? daysLate(task.due_on, today) : 0

  return { late, live, tone: !live ? 'success' : late > 14 ? 'danger' : late > 0 ? 'warning' : 'brand' }
}

/** FOLLOWUP-CARDS-001 — «ماذا حدث» (the reason) → «المطلوب» (the task's own step) in the lateness colour; the page card and the drawer row draw the same sentence. */
function TaskSentence({ task, tone, live, compact = false }: { task: FollowupTask; tone: TaskTone; live: boolean; compact?: boolean }) {
  const c = useCopy()
  const ar = useUi((s) => s.locale) === 'ar'
  const Arrow = ar ? ArrowLeft : ArrowRight
  const box = compact ? 'min-h-12 px-2 py-1.5' : 'min-h-16 px-2.5 py-2'

  return (
    <div className="flex items-stretch gap-1.5 @lg:gap-2" data-testid={`followup-sentence-${task.id}`}>
      <div className={`flex min-w-0 flex-[5] flex-col justify-center gap-0.5 rounded-xl ${compact ? 'bg-surface-secondary' : 'bg-surface'} ${box}`}>
        <span className="text-[11px] font-semibold text-text-muted">{c('what_happened')}</span>
        <p className={`line-clamp-2 font-semibold text-text-primary ${compact ? 'text-xs' : 'text-sm'}`}>{task.reason}</p>
      </div>
      <span className="flex shrink-0 items-center text-text-muted" aria-hidden="true"><Arrow size={compact ? 16 : 18} strokeWidth={2.6} /></span>
      <div data-testid={`followup-required-${task.id}`} data-tone={tone}
        className={`flex min-w-0 flex-[4] items-center gap-2.5 rounded-xl text-white dark:text-slate-950 ${box} ${REQUIRED_BG[tone]}`}>
        {!compact && <span className="hidden size-9 shrink-0 items-center justify-center rounded-lg bg-white/20 @lg:flex" aria-hidden="true"><Target size={17} /></span>}
        <span className="flex min-w-0 flex-col">
          <span className="text-[11px] font-semibold opacity-85">{c('required')}</span>
          <span className={`line-clamp-2 font-bold ${compact ? 'text-xs' : 'text-sm'}`}>{live ? task.title : c('nothing_now')}</span>
        </span>
      </div>
    </div>
  )
}

function TaskCard({ task, projectWord, today }: { task: FollowupTask; projectWord: string; today: string }) {
  const c = useCopy()
  const ar = useUi((s) => s.locale) === 'ar'
  const navigate = useNavigate()
  const portalPath = usePortalPath()
  const a = useTaskActions(task)
  const { late, tone } = taskTone(task, today)
  const ink = { success: 'text-success', danger: 'text-danger', warning: 'text-warning', brand: 'text-brand-500' }[tone]
  const soft = { success: 'bg-success-soft', danger: 'bg-danger-soft', warning: 'bg-warning-soft', brand: 'bg-brand-50' }[tone]
  const fill = !a.live ? 100 : Math.max(4, Math.min(100, Math.round((100 * late) / 30)))
  const Icon = KIND_ICON[task.kind] ?? CircleSlash
  const iconBtn = 'inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-surface text-text-secondary hover:bg-surface-hover aria-expanded:bg-surface-hover'

  return (
    <li data-testid={`followup-${task.id}`} data-kind={task.kind} data-status={task.status} data-due={task.due_on ?? ''} title={task.reason}
      className="@container flex min-w-0 flex-col gap-2.5 rounded-2xl bg-surface-secondary p-3.5">
      <div className="flex items-center gap-3">
        <div className="relative size-11 shrink-0">
          <svg viewBox="0 0 36 36" className="size-11 -rotate-90" aria-hidden="true">
            <circle cx="18" cy="18" r="15.5" fill="none" strokeWidth="3.5" stroke="currentColor" className="text-border" />
            <circle cx="18" cy="18" r="15.5" fill="none" strokeWidth="3.5" stroke="currentColor" className={ink} pathLength={100} strokeDasharray={`${fill} 100`} strokeLinecap="round" />
          </svg>
          <span className={`absolute inset-0 flex items-center justify-center ${ink}`}><Icon size={17} aria-hidden="true" /></span>
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          {task.project_name
            ? <p className="truncate text-sm font-bold text-text-primary" data-testid="followup-project" title={projectWord}>{task.project_name}</p>
            : <p className="truncate text-sm font-bold text-text-primary">{task.title}</p>}
          <span className="flex min-w-0 items-center gap-1.5 text-xs">
            {task.workspace_name && <span className="shrink-0 rounded-full bg-surface px-2 py-0.5 font-semibold text-text-muted" data-testid="followup-workspace">{task.workspace_name}</span>}
            {task.assigned_name && (
              <span className="flex min-w-0 items-center gap-1 text-text-secondary">
                <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-brand-500 text-[10px] font-bold text-white" aria-hidden="true">{task.assigned_name.slice(0, 1)}</span>
                <span className="truncate">{task.assigned_name}</span>
              </span>
            )}
          </span>
        </div>
        {late > 0 && <span data-testid={`followup-late-${task.id}`} className={`tnum shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${soft} ${ink}`}>+{daysLabel(late, ar)}</span>}
        {task.status === 'done' && <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${soft} ${ink}`}>{task.closed_how === 'auto' ? c('closed_auto') : c('closed_manual')}</span>}
        {task.status === 'snoozed' && task.snoozed_until && <span className="tnum shrink-0 rounded-full bg-surface px-2.5 py-1 text-xs font-semibold text-text-muted"><AlarmClock size={12} className="me-1 inline" aria-hidden="true" />{dayMonth(task.snoozed_until.slice(0, 10), ar)}</span>}
      </div>

      <TaskSentence task={task} tone={tone} live={a.live} />

      <div className="mt-auto flex items-center gap-1.5">
        {task.action_url && a.live && (
          <button type="button" data-testid={`followup-open-${task.id}`} onClick={() => navigate(portalPath(task.action_url!))}
            className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-brand-500 px-3 text-sm font-semibold text-white hover:bg-brand-600">
            <ExternalLink size={15} aria-hidden="true" /> {c('open')}
          </button>
        )}
        {a.live && (
          <>
            <button type="button" data-testid={`followup-close-${task.id}`} onClick={() => a.close.mutate()} aria-label={c('done')} title={c('done')} className={iconBtn}><CheckCircle2 size={17} aria-hidden="true" /></button>
            <button type="button" data-testid={`followup-snooze-${task.id}`} aria-expanded={a.menu === 'snooze'} onClick={() => a.setMenu(a.menu === 'snooze' ? null : 'snooze')} aria-label={c('snooze')} title={c('snooze')} className={iconBtn}><AlarmClock size={17} aria-hidden="true" /></button>
            <button type="button" data-testid={`followup-assign-${task.id}`} aria-expanded={a.menu === 'assign'} onClick={() => a.setMenu(a.menu === 'assign' ? null : 'assign')} aria-label={c('assign')} title={c('assign')} className={iconBtn}><UserPlus size={17} aria-hidden="true" /></button>
          </>
        )}
        <button type="button" data-testid={`followup-history-${task.id}`} aria-expanded={a.menu === 'history'} onClick={() => a.setMenu(a.menu === 'history' ? null : 'history')} aria-label={c('history')} title={c('history')} className={iconBtn}><History size={17} aria-hidden="true" /></button>
      </div>

      <TaskMenus task={task} a={a} />
    </li>
  )
}

function TaskRow({ task, projectWord, onNavigate }: { task: FollowupTask; projectWord: string; onNavigate?: () => void }) {
  const c = useCopy()
  const navigate = useNavigate()
  const portalPath = usePortalPath()
  const a = useTaskActions(task)
  const ar = useUi((s) => s.locale) === 'ar'
  const { late, tone, live } = taskTone(task, todayIso())
  const lateInk = tone === 'danger' ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning'

  return (
    <li data-testid={`followup-${task.id}`} data-kind={task.kind} data-status={task.status} className="@container border-b border-border/60 px-3 py-3 last:border-0">
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            {task.project_name
              ? <p className="truncate text-sm font-bold text-text-primary" data-testid="followup-project" title={projectWord}>{task.project_name}</p>
              : <p className="truncate text-sm font-bold text-text-primary">{task.title}</p>}
            <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-text-muted">
              <span data-testid="followup-workspace">{task.workspace_name}</span>
              {task.due_on && <span>{c('due')}: <Num className="tnum">{fmt(task.due_on)}</Num></span>}
              <span>{task.assigned_name ? `${c('assigned_to')} ${task.assigned_name}` : c('unassigned')}</span>
            </span>
          </span>
          {late > 0 && <span data-testid={`followup-late-${task.id}`} className={`tnum shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${lateInk}`}>+{daysLabel(late, ar)}</span>}
          {task.status === 'done' && <span className="shrink-0 text-[11px] font-semibold text-success">{task.closed_how === 'auto' ? c('closed_auto') : c('closed_manual')}</span>}
          {task.status === 'snoozed' && task.snoozed_until && <span className="shrink-0 text-[11px] text-text-muted">{c('status_snoozed')} <Num className="tnum">{fmt(task.snoozed_until)}</Num></span>}
        </div>
        <TaskSentence task={task} tone={tone} live={live} compact />
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {task.action_url && a.live && (
          <button type="button" data-testid={`followup-open-${task.id}`} onClick={() => { onNavigate?.(); navigate(portalPath(task.action_url!)) }}
            className="inline-flex h-9 items-center gap-1 rounded-lg bg-brand-500 px-3 text-xs font-semibold text-white hover:bg-brand-600">
            <ExternalLink size={13} /> {c('open')}
          </button>
        )}
        {a.live && (
          <>
            <button type="button" data-testid={`followup-snooze-${task.id}`} aria-expanded={a.menu === 'snooze'} onClick={() => a.setMenu(a.menu === 'snooze' ? null : 'snooze')}
              className="inline-flex h-9 items-center gap-1 rounded-lg border border-border px-3 text-xs font-semibold text-text-secondary hover:bg-surface-hover"><AlarmClock size={13} /> {c('snooze')}</button>
            <button type="button" data-testid={`followup-assign-${task.id}`} aria-expanded={a.menu === 'assign'} onClick={() => a.setMenu(a.menu === 'assign' ? null : 'assign')}
              className="inline-flex h-9 items-center gap-1 rounded-lg border border-border px-3 text-xs font-semibold text-text-secondary hover:bg-surface-hover"><UserPlus size={13} /> {c('assign')}</button>
            <button type="button" data-testid={`followup-close-${task.id}`} onClick={() => a.close.mutate()}
              className="inline-flex h-9 items-center gap-1 rounded-lg border border-border px-3 text-xs font-semibold text-text-secondary hover:bg-surface-hover"><CheckCircle2 size={13} /> {c('done')}</button>
          </>
        )}
      </div>

      <TaskMenus task={task} a={a} />
    </li>
  )
}
