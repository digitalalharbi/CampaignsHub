import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, CircleSlash, Link2Off, ListChecks, Mail, MailWarning, RefreshCw, Sparkles, Wallet, WalletMinimal } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { Brief, TaskKind } from './followupApi'
import { usePortalPath } from '@/app/portalPath'
import { useCopy, type CopyKey } from './centerCopy'
import { useUi } from '@/stores/ui'
import { dayMonth, daysLabel, daysLate } from './briefDates'
import { Num } from '@/components/ui/Num'

/**
 * FOLLOWUP-BRIEF-VISUAL-001 — the morning brief drawn, not written (Owner 2026-12-02: «ابعد كل البعد عن النصوص، رسوم بيانية
 * ودائرية»). The same facts as before, as pictures:
 * - one tile per non-empty count: a big figure, one pip per item, the projects as chips;
 * - the state of every follow-up as a ring (closed / open / snoozed), the closed share in its middle;
 * - each budget nearing its end as a half gauge of the days it still covers (out of seven);
 * - how many days each open follow-up is late, as bars, latest first.
 * A part with nothing in it is not drawn («show only what's available»). No shadow (NO-SHADOW-001).
 *
 * FOLLOWUP-CARDS-001 — the tiles and the boards wrap and grow (Owner: never an empty cell): one tile fills the row, an orphan
 * on the last row stretches to its end.
 */
type Tone = 'danger' | 'warning' | 'success' | 'info'

/**
 * BRIEF-LATE-SAYS-TASK-001 — Owner 2026-12-03: «أيام التأخير … كرم النخيل 15 يوم، ما فهمت وش المطلوب». A late bar names the
 * follow-up it measures (its icon and what to do) and opens the page where it is done — the same place as the task's own button.
 */
const KIND_ICON: Record<TaskKind, typeof RefreshCw> = {
  renew_budget: RefreshCw,
  set_budget: WalletMinimal,
  relink_platform: Link2Off,
  review_held_message: MailWarning,
  decide_recommendation: Sparkles,
}
const kindPath = (kind: TaskKind, projectId: string | null | undefined): string => {
  const q = projectId ? `?project=${encodeURIComponent(projectId)}` : ''
  switch (kind) {
    case 'renew_budget':
    case 'set_budget': return `/budgets${q}`
    case 'relink_platform': return `/integrations${q}`
    case 'review_held_message': return '/settings/workspace?tab=notifications&section=external'
    case 'decide_recommendation': return '/agents/approvals'
    default: return '/followup'
  }
}
const TONE: Record<Tone, { text: string; soft: string; bar: string }> = {
  danger: { text: 'text-danger', soft: 'bg-danger-soft', bar: 'bg-danger' },
  warning: { text: 'text-warning', soft: 'bg-warning-soft', bar: 'bg-warning' },
  success: { text: 'text-success', soft: 'bg-success-soft', bar: 'bg-success' },
  info: { text: 'text-brand-500', soft: 'bg-brand-50', bar: 'bg-brand-500' },
}

export function BriefBoard({ brief, counts }: { brief: Brief; counts: { open: number; snoozed: number; done: number } | null }) {
  const c = useCopy()
  const ar = useUi((s) => s.locale) === 'ar'
  const portalPath = usePortalPath()
  const Chevron = ar ? ChevronLeft : ChevronRight
  const s = brief.sections
  const ext = s.external_yesterday
  const late = s.tasks.items
    .map((t) => ({ id: t.id, kind: t.kind as TaskKind, name: t.project_name ?? '', days: daysLate(t.due_on, brief.date), to: kindPath(t.kind as TaskKind, t.project_id) }))
    .filter((t) => t.days > 0)
    .sort((a, b) => b.days - a.days)
  const maxLate = late[0]?.days ?? 0
  const total = counts ? counts.open + counts.snoozed + counts.done : 0
  const extTotal = ext.sent + ext.held + ext.unsubscribed
  const anything = s.tasks.count + s.budgets_ending.length + s.no_budget.length + s.recommendations + s.problems.length + extTotal > 0

  // Nothing needs anyone today: one quiet «all clear», never a board of empty tiles.
  if (!anything) {
    return (
      <div className="flex min-w-0 flex-col gap-3" data-testid="brief">
        <div data-testid="brief-summary" className="flex items-center gap-3 rounded-2xl border border-border bg-surface p-4">
          <span className="flex size-10 items-center justify-center rounded-xl bg-success-soft text-success" aria-hidden="true"><CheckCircle2 size={20} /></span>
          <span className="text-sm font-semibold text-text-primary">{brief.summary}</span>
        </div>
        {counts && total > 0 && <div className="flex flex-wrap gap-3 [&>*]:min-w-0 [&>*]:grow [&>*]:basis-72"><StatusRing counts={counts} total={total} /></div>}
      </div>
    )
  }

  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="brief">
      <div data-testid="brief-summary" className="flex flex-wrap gap-3 [&>*]:min-w-0 [&>*]:grow [&>*]:basis-56" aria-label={brief.summary}>
        {s.tasks.count > 0 && (
          <Tile testId="brief-tasks" label={c('kpi_tasks')} n={s.tasks.count} tone="danger" icon={<ListChecks size={18} />} names={[]} />
        )}
        {s.budgets_ending.length > 0 && (
          <Tile testId="brief-ending-tile" label={c('brief_budgets_ending')} n={s.budgets_ending.length} tone="warning" icon={<Wallet size={18} />} names={[]} />
        )}
        {s.no_budget.length > 0 && (
          <Tile testId="brief-no-budget" label={c('brief_no_budget')} n={s.no_budget.length} tone="danger" icon={<CircleSlash size={18} />} names={s.no_budget.map((p) => p.project_name)} />
        )}
        {s.recommendations > 0 && (
          <Tile testId="brief-reco" label={c('brief_recommendations')} n={s.recommendations} tone="success" icon={<Sparkles size={18} />} names={[]} />
        )}
        {s.problems.length > 0 && (
          <Tile testId="brief-problems" label={c('brief_problems')} n={s.problems.length} tone="warning" icon={<AlertTriangle size={18} />} names={s.problems.map((p) => p.project_name)} />
        )}
        {extTotal > 0 && (
          <div data-testid="brief-external" className="flex min-w-0 flex-col gap-3 rounded-2xl border border-border bg-surface p-4">
            <TileHead label={c('brief_external')} tone="info" icon={<Mail size={18} />} />
            <div className="grid grid-cols-3 gap-2 text-center">
              {([['brief_sent', ext.sent, 'success'], ['brief_held', ext.held, 'warning'], ['brief_unsub', ext.unsubscribed, 'danger']] as const).map(([k, n, tone]) => (
                <div key={k} className={`rounded-xl ${TONE[tone].soft} px-1 py-2`}>
                  <div className={`tnum text-2xl font-bold leading-none ${TONE[tone].text}`}>{n}</div>
                  <div className="mt-1 text-xs text-text-secondary">{c(k)}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {(total > 0 || s.budgets_ending.length > 0 || late.length > 0) && (
        <div className="flex flex-wrap gap-3 [&>*]:min-w-0 [&>*]:grow [&>*]:basis-72">
          {counts && total > 0 && <StatusRing counts={counts} total={total} />}

          {s.budgets_ending.length > 0 && (
            <section data-testid="brief-ending" className="min-w-0 rounded-2xl border border-border bg-surface p-4">
              <h3 className="mb-3 text-sm font-bold text-text-primary">{c('brief_budgets_ending')}</h3>
              <div className="grid grid-cols-2 gap-2">
                {s.budgets_ending.map((b) => <Gauge key={b.project_id} name={b.project_name} days={b.days} until={b.until} ar={ar} todayWord={c('ends_today')} />)}
              </div>
            </section>
          )}

          {late.length > 0 && (
            <section data-testid="brief-late" className="min-w-0 rounded-2xl border border-border bg-surface p-4">
              <h3 className="mb-3 text-sm font-bold text-text-primary">{c('chart_late')}</h3>
              <ul className="flex flex-col gap-3">
                {late.map((t) => {
                  const tone: Tone = t.days > 14 ? 'danger' : 'warning'
                  const Icon = KIND_ICON[t.kind] ?? CircleSlash
                  return (
                    <li key={t.id}>
                      <Link to={portalPath(t.to)} data-testid={`brief-late-${t.id}`} data-kind={t.kind}
                        className="grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-x-2.5 gap-y-1.5 rounded-xl px-1 py-1 hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600">
                        <span className={`flex size-8 items-center justify-center rounded-lg ${TONE[tone].soft} ${TONE[tone].text}`} aria-hidden="true"><Icon size={16} /></span>
                        <span className="flex min-w-0 flex-col">
                          <span className="truncate text-xs font-bold text-text-primary">{t.name}</span>
                          <span className="truncate text-xs font-semibold text-text-secondary">{c(`do_${t.kind}` as CopyKey)}</span>
                        </span>
                        <b className={`tnum shrink-0 text-xs ${TONE[tone].text}`}>{daysLabel(t.days, ar)}</b>
                        <Chevron size={14} className="text-text-muted" aria-hidden="true" />
                        <span className="col-span-4 h-2 rounded-full bg-surface-secondary">
                          <span className={`block h-2 rounded-full ${TONE[tone].bar}`} style={{ width: `${Math.max(6, Math.round((100 * t.days) / maxLate))}%` }} />
                        </span>
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  )
}

function TileHead({ label, tone, icon }: { label: string; tone: Tone; icon: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-sm font-semibold text-text-secondary">{label}</span>
      <span className={`flex size-9 shrink-0 items-center justify-center rounded-xl ${TONE[tone].soft} ${TONE[tone].text}`} aria-hidden="true">{icon}</span>
    </div>
  )
}

function Tile({ testId, label, n, tone, icon, names }: { testId: string; label: string; n: number; tone: Tone; icon: React.ReactNode; names: string[] }) {
  return (
    <div data-testid={testId} className="flex min-w-0 flex-col gap-3 rounded-2xl border border-border bg-surface p-4">
      <TileHead label={label} tone={tone} icon={icon} />
      <div className="flex items-end justify-between gap-2">
        <span className={`tnum text-4xl font-bold leading-none ${TONE[tone].text}`}>{n}</span>
        <span className="flex gap-1" aria-hidden="true">
          {Array.from({ length: Math.min(n, 8) }, (_, i) => <span key={i} className={`h-7 w-2.5 rounded ${TONE[tone].bar}`} />)}
        </span>
      </div>
      {names.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {names.slice(0, 6).map((name, i) => <span key={i} className="max-w-full truncate rounded-full bg-surface-secondary px-2 py-0.5 text-xs font-semibold text-text-secondary">{name}</span>)}
        </div>
      )}
    </div>
  )
}

/** The ring: closed · open · snoozed as arcs of one circle (pathLength 100), the closed share in the middle. */
function StatusRing({ counts, total }: { counts: { open: number; snoozed: number; done: number }; total: number }) {
  const c = useCopy()
  const parts = [
    { key: 'done' as const, n: counts.done, cls: 'text-success', label: c('status_done') },
    { key: 'open' as const, n: counts.open, cls: 'text-danger', label: c('status_open') },
    { key: 'snoozed' as const, n: counts.snoozed, cls: 'text-text-muted', label: c('status_snoozed') },
  ]
  const pct = Math.round((100 * counts.done) / total)
  let offset = 0

  return (
    <section data-testid="brief-status" className="min-w-0 rounded-2xl border border-border bg-surface p-4">
      <h3 className="mb-3 text-sm font-bold text-text-primary">{c('chart_status')}</h3>
      <div className="flex flex-wrap items-center justify-around gap-4">
        <div className="relative size-36">
          <svg viewBox="0 0 36 36" className="size-36 -rotate-90" role="img" aria-label={`${pct}% ${c('closed_share')}`}>
            <circle cx="18" cy="18" r="15.5" fill="none" strokeWidth="4" stroke="currentColor" className="text-surface-secondary" />
            {parts.filter((p) => p.n > 0).map((p) => {
              const len = (100 * p.n) / total
              const el = <circle key={p.key} cx="18" cy="18" r="15.5" fill="none" strokeWidth="4" pathLength={100} stroke="currentColor" className={p.cls}
                strokeDasharray={`${len} ${100 - len}`} strokeDashoffset={-offset} />
              offset += len
              return el
            })}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <Num className="tnum text-3xl font-bold leading-none text-text-primary">{pct}%</Num>
            <span className="mt-1 text-xs text-text-muted">{c('closed_share')}</span>
          </div>
        </div>
        <ul className="flex min-w-28 flex-col gap-2">
          {parts.map((p) => (
            <li key={p.key} className="flex items-center gap-2 text-sm">
              <span className={`size-2.5 rounded-sm bg-current ${p.cls}`} aria-hidden="true" />
              <span className="flex-1 text-text-secondary">{p.label}</span>
              <b className="tnum text-text-primary" dir="ltr">{p.n}</b>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

/** A half gauge: the days a budget still covers, out of seven. «اليوم» when it ends today. */
function Gauge({ name, days, until, ar, todayWord }: { name: string; days: number; until: string | null; ar: boolean; todayWord: string }) {
  const d = Math.max(0, days)
  const tone: Tone = d <= 1 ? 'danger' : 'warning'
  const fill = Math.max(3, Math.min(100, Math.round((100 * d) / 7)))

  return (
    <div className="flex min-w-0 flex-col items-center gap-1 rounded-xl bg-surface-secondary px-2 py-3">
      <svg viewBox="0 0 120 66" className="h-16 w-28" role="img" aria-label={`${name}: ${d === 0 ? todayWord : daysLabel(d, ar)}`}>
        <path d="M10 60a50 50 0 0 1 100 0" fill="none" strokeWidth="11" strokeLinecap="round" stroke="currentColor" className="text-border" />
        <path d="M10 60a50 50 0 0 1 100 0" fill="none" strokeWidth="11" strokeLinecap="round" stroke="currentColor" className={TONE[tone].text}
          pathLength={100} strokeDasharray={`${fill} 100`} />
      </svg>
      <span className={`-mt-6 tnum text-lg font-bold ${TONE[tone].text}`}>{d === 0 ? todayWord : daysLabel(d, ar)}</span>
      <span className="max-w-full truncate text-sm font-semibold text-text-primary">{name}</span>
      {until && <span className="tnum text-xs text-text-muted">{dayMonth(until, ar)}</span>}
    </div>
  )
}
