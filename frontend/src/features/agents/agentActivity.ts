import type { AgentThreadSummary, Proposal } from './api'
import { PERSONAS, personaKeyOf } from './personas'
import type { SpecialistKey } from './api'

/**
 * OPS-V2-AGENTS-001 — what each agent did, read only from records the server already keeps: the change requests it filed
 * (`agent-proposals`, with when each was filed, decided and carried out) and its conversations and scheduled runs
 * (`agent-threads`). Nothing is estimated: a figure the records cannot give is absent, never zero.
 */
export type PeriodKey = 'today' | 'yesterday' | 'week' | 'month'
export const PERIODS: readonly PeriodKey[] = ['today', 'yesterday', 'week', 'month']

export interface Window { from: Date; to: Date }

const DAY = 86_400_000

/** The reader's own calendar: today since midnight, yesterday whole, the week from Sunday, the month from the 1st. */
export function periodWindow(key: PeriodKey, now: Date = new Date()): Window {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  if (key === 'yesterday') return { from: new Date(start.getTime() - DAY), to: new Date(start.getTime() - 1) }
  if (key === 'week') return { from: new Date(start.getTime() - start.getDay() * DAY), to: now }
  if (key === 'month') return { from: new Date(now.getFullYear(), now.getMonth(), 1), to: now }

  return { from: start, to: now }
}

export function inWindow(iso: string | null | undefined, w: Window): boolean {
  if (!iso) return false
  const t = new Date(iso).getTime()

  return Number.isFinite(t) && t >= w.from.getTime() && t <= w.to.getTime()
}

export type WorkKind = 'stop' | 'resume' | 'cut' | 'raise' | 'change' | 'talk' | 'run'

/** The kind of a request, from its action and, for a budget, from whether it lowers or raises the figure it was asked on. */
export function kindOf(p: Proposal): WorkKind {
  if (p.action === 'pause') return 'stop'
  if (p.action === 'resume') return 'resume'
  if (p.action === 'set_daily_budget') {
    const { before, after } = budgetPair(p)
    if (before !== null && after !== null && after !== before) return after < before ? 'cut' : 'raise'
  }

  return 'change'
}

/** A daily budget's before and after in ONE currency: the reader's when the server converted both, else the platform's. */
export function budgetPair(p: Proposal): { before: number | null; after: number | null; currency: string | null } {
  const d = p.display
  if (d && typeof d.daily_budget === 'number' && typeof d.current_daily_budget === 'number') {
    return { before: d.current_daily_budget, after: d.daily_budget, currency: d.currency }
  }
  const after = typeof p.payload?.daily_budget === 'number' ? p.payload.daily_budget : null
  const before = typeof p.current_daily_budget === 'number' ? p.current_daily_budget : null

  return { before, after, currency: p.currency }
}

export interface WorkItem {
  id: string
  persona: SpecialistKey
  kind: WorkKind
  /** When it last moved: carried out, decided, or filed; for a conversation, its last update. */
  at: string
  proposal: Proposal | null
  thread: AgentThreadSummary | null
}

const DONE_STATUSES = new Set(['approved', 'executing', 'executed'])
const DECIDED = new Set(['approved', 'executing', 'executed', 'failed', 'rejected'])

const movedAt = (p: Proposal): string | null => p.executed_at ?? p.decided_at ?? p.created_at

/** Every record of an agent's work that moved inside the window, newest first. */
export function workIn(proposals: Proposal[], threads: AgentThreadSummary[], w: Window): WorkItem[] {
  const items: WorkItem[] = []
  for (const p of proposals) {
    const persona = personaKeyOf(p.agent)
    const at = movedAt(p)
    if (!persona || !at) continue
    if (![p.created_at, p.decided_at, p.executed_at].some((t) => inWindow(t, w))) continue
    items.push({ id: `p:${p.id}`, persona, kind: kindOf(p), at, proposal: p, thread: null })
  }
  for (const t of threads) {
    const persona = personaKeyOf(t.agent)
    if (!persona || !inWindow(t.updated_at, w)) continue
    items.push({ id: `t:${t.id}`, persona, kind: t.shared ? 'run' : 'talk', at: t.updated_at!, proposal: null, thread: t })
  }

  return items.sort((a, b) => b.at.localeCompare(a.at))
}

export interface AgentTally {
  persona: SpecialistKey
  /** Requests carried out or approved in the window, plus finished conversations and scheduled runs. */
  done: number
  /** Requests still waiting for a person (any age; an expired one is not waiting). */
  waiting: number
  /** Lowered daily budgets carried out in the window, summed in one currency; null when none or currencies differ. */
  dailyCut: { amount: number; currency: string } | null
  stops: number
  /**
   * What was finished on each of the last seven days, oldest first — by the same rule as `done`. It counted every request the
   * agent touched (filed, blocked by a rule, expired), so a desk read «آخر 7 أيام 200» beside «أنجز اليوم 0» (Production 2026-12-21).
   */
  week: number[]
}

/** A record finished inside the window: a request carried out or approved in it, or a conversation or round that ended. */
export function isDone(i: WorkItem, w: Window): boolean {
  if (i.thread) return i.thread.status === 'idle' && inWindow(i.thread.updated_at, w)

  return DONE_STATUSES.has(i.proposal!.status) && (inWindow(i.proposal!.executed_at, w) || inWindow(i.proposal!.decided_at, w))
}

/** One tally per agent, in the registry's order. */
export function tallies(proposals: Proposal[], threads: AgentThreadSummary[], w: Window, now: Date = new Date()): AgentTally[] {
  const items = workIn(proposals, threads, w)
  const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - 6 * DAY
  const doneByDay = Array.from({ length: 7 }, (_, d) => {
    const day = { from: new Date(weekStart + d * DAY), to: new Date(weekStart + (d + 1) * DAY - 1) }

    return workIn(proposals, threads, day).filter((i) => isDone(i, day))
  })

  return PERSONAS.map(({ key }) => {
    const mine = items.filter((i) => i.persona === key)
    const done = mine.filter((i) => isDone(i, w))
    const waiting = proposals.filter((p) => personaKeyOf(p.agent) === key && p.status === 'pending').length
    const cuts = mine.filter((i) => i.kind === 'cut' && i.proposal!.status === 'executed' && inWindow(i.proposal!.executed_at, w))
    const pairs = cuts.map((i) => budgetPair(i.proposal!)).filter((b) => b.before !== null && b.after !== null && b.currency)
    const currencies = new Set(pairs.map((b) => b.currency))
    const dailyCut = pairs.length > 0 && currencies.size === 1
      ? { amount: pairs.reduce((s, b) => s + (b.before! - b.after!), 0), currency: pairs[0].currency! }
      : null
    const stops = mine.filter((i) => i.kind === 'stop' && i.proposal!.status === 'executed' && inWindow(i.proposal!.executed_at, w)).length
    const week = doneByDay.map((day) => day.filter((i) => i.persona === key).length)

    return { persona: key, done: done.length, waiting, dailyCut, stops, week }
  })
}

/** How the person decided on an agent's requests: approved (carried out or not), rejected; null when none was decided. */
export function decisions(proposals: Proposal[], persona: SpecialistKey): { approved: number; rejected: number; rate: number } | null {
  const mine = proposals.filter((p) => personaKeyOf(p.agent) === persona && DECIDED.has(p.status))
  if (mine.length === 0) return null
  const rejected = mine.filter((p) => p.status === 'rejected').length
  const approved = mine.length - rejected

  return { approved, rejected, rate: Math.round((approved / mine.length) * 100) }
}
