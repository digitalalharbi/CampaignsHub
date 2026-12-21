import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Eye, FlaskConical, Hand, Pencil, Play, Trash2, Zap } from 'lucide-react'
import { ProviderMark } from '@/components/ProviderMark'
import { Num } from '@/components/ui/Num'
import { Switch } from '@/components/ui/Switch'
import { platformLabel } from '@/lib/platforms'
import type { AutomationRule, Catalog, RuleMode, RunOutcome } from './api'
import { actionIcon, actionTone, bound, lastDays, metricIcon, moreWords } from './ruleIcons'
import { LEVEL_ONE, MODE_SHORT, MODE_WORDS, RESULT_WORDS, conditionsSentence, metricWord } from './ruleCopy'

/**
 * OPS-V2-AUTOMATION-BOARD-001 — one rule as a card (approved design «الأتمتة», Owner 2026-12-20): its switch, name and platforms,
 * the mode as three pressed choices, «إذا» → «إذن» as two blocks (the condition the rule judges, the change it asks for, in the
 * change's colour), and what it did lately — its last ten runs as bars, what it executed this week, what waits for a person —
 * with the steps a person takes on it: try it without acting, run it now, edit, delete.
 *
 * The sentence the old table showed stays, for a screen reader, under `automation-conditions-*`.
 */
export interface RuleCardProps {
  rule: AutomationRule
  catalog: Catalog | undefined
  ar: boolean
  canManage: boolean
  busy: boolean
  approvalsTo: string
  onToggle: (on: boolean) => void
  onMode: (mode: RuleMode) => void
  onDry: () => void
  onRun: () => void
  onEdit: () => void
  onDelete: () => void
}

const MODES: Array<{ k: RuleMode; icon: ReactNode; tone: string }> = [
  { k: 'monitor', icon: <Eye size={13} aria-hidden />, tone: 'text-text-primary' },
  { k: 'recommend', icon: <Hand size={13} aria-hidden />, tone: 'text-info' },
  { k: 'auto', icon: <Zap size={13} aria-hidden />, tone: 'text-success' },
]

const RUN_TONE: Record<RunOutcome, string> = {
  executed: 'bg-success', proposed: 'bg-info', notified: 'bg-warning', blocked: 'bg-warning', failed: 'bg-danger', none: 'bg-border-strong',
}

const RUN_WORDS: Record<RunOutcome, { ar: string; en: string }> = {
  executed: { ar: 'نفّذت تغييرًا', en: 'Executed a change' },
  proposed: { ar: 'طلبت موافقة', en: 'Asked for approval' },
  notified: { ar: 'نبّهت', en: 'Notified' },
  blocked: { ar: 'أوقفتها الحدود', en: 'Stopped by a limit' },
  failed: { ar: 'فشلت', en: 'Failed' },
  none: { ar: 'لا يلزم تغيير', en: 'No change needed' },
}

export function RuleCard({ rule: r, catalog, ar, canManage, busy, approvalsTo, onToggle, onMode, onDry, onRun, onEdit, onDelete }: RuleCardProps) {
  const on = r.enabled
  const act = catalog?.actions.find((a) => a.key === r.action.type)
  const actName = act ? (ar ? act.ar : act.en) : r.action.type
  const pct = r.action.percent ? `${r.action.type === 'budget_decrease' ? '−' : '+'}${r.action.percent}%` : null
  const level = ar ? LEVEL_ONE[r.level].ar : LEVEL_ONE[r.level].en
  /* The budget a percent changes, said once and short; the action's full name stays its title. */
  const budgetWord = r.action.type === 'budget_increase' || r.action.type === 'budget_decrease' ? (ar ? 'الميزانية اليومية' : 'Daily budget') : actName
  const executed = r.activity?.executed_7d ?? 0
  const waiting = r.activity?.waiting ?? 0
  const runs = [...(r.activity?.runs ?? [])].reverse()
  const shownConditions = r.conditions.slice(0, 2)
  const more = r.conditions.length - shownConditions.length
  const windows = [...new Set(r.conditions.map((c) => c.window_days))]
  const period = windows.length === 1 && windows[0] !== undefined ? lastDays(windows[0], ar) : null
  const join = r.logic === 'any' ? (ar ? 'أو' : 'or') : (ar ? 'و' : 'and')
  const last = r.last_result ? (ar ? RESULT_WORDS[r.last_result]?.ar : RESULT_WORDS[r.last_result]?.en) ?? r.last_result : null
  const when = r.last_run_at ? new Date(r.last_run_at).toLocaleString('en-GB', { hour12: false, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : null
  const Arrow = ar ? ArrowLeft : ArrowRight
  const icon = 'flex size-8 items-center justify-center rounded-lg text-text-secondary hover:bg-surface-hover hover:text-text-primary disabled:opacity-50'

  return (
    <article data-testid={`automation-rule-${r.id}`} data-on={on}
      className={`@container flex min-w-0 flex-col justify-between gap-3 rounded-2xl border border-border bg-surface p-4 ${on ? '' : 'opacity-70'}`}>
      {/* OPS-V2-RULE-HEAD-ONE-LINE-001 — the design's head on one line at every width, as the Owner chose it: the switch, the name
          (two lines at most, then «…», the whole of it in its title), the platforms, then the three modes. Four platforms or more show three
          and «+N»; the chosen mode keeps its word from 28rem, the other two are icons. */}
      <div className="flex min-w-0 items-center gap-2" data-testid={`automation-name-row-${r.id}`}>
        <Switch checked={on} onCheckedChange={onToggle} disabled={!canManage || busy} testId={`automation-toggle-${r.id}`} ariaLabel={ar ? `تشغيل ${r.name}` : `Turn ${r.name} on`} />
        <button type="button" onClick={onEdit} title={r.name} className="line-clamp-2 min-w-0 flex-1 break-words text-start text-base font-bold leading-snug text-text-primary hover:text-brand-700">{r.name}</button>
        <span className="flex shrink-0 items-center gap-1">
          {r.scope?.platforms?.length
            ? <>
                {r.scope.platforms.slice(0, r.scope.platforms.length > 3 ? 2 : 3).map((p) => <span key={p} title={platformLabel(p, ar)}><ProviderMark provider={p} size={18} /></span>)}
                {r.scope.platforms.length > 3 && <span title={r.scope.platforms.slice(2).map((p) => platformLabel(p, ar)).join('، ')} className="tnum inline-flex h-[18px] items-center rounded-md bg-surface-secondary px-1 text-[11px] font-bold text-text-secondary"><Num>{`+${r.scope.platforms.length - 2}`}</Num></span>}
              </>
            : <span className="rounded-full bg-surface-secondary px-2 py-0.5 text-xs font-semibold text-text-secondary">{ar ? 'كل المنصات' : 'All platforms'}</span>}
        </span>
        {r.origin === 'agent' && <span data-testid={`automation-agent-draft-${r.id}`} title={ar ? 'مسودة من وكيل' : 'Agent draft'} className="hidden shrink-0 rounded-full bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700 @xl:inline">{ar ? 'مسودة من وكيل' : 'Agent draft'}</span>}
        <div role="group" aria-label={ar ? 'الصلاحية' : 'Authority'} className="flex shrink-0 gap-0.5 rounded-lg bg-surface-secondary p-0.5" data-testid={`automation-modes-${r.id}`}>
          {MODES.map((m) => {
            const picked = r.mode === m.k
            const words = MODE_WORDS[m.k]
            return (
              <button key={m.k} type="button" aria-pressed={picked} disabled={!canManage || busy || picked} onClick={() => onMode(m.k)}
                title={`${ar ? words.ar : words.en} — ${ar ? words.hint_ar : words.hint_en}`} aria-label={ar ? words.ar : words.en}
                data-testid={`automation-mode-${r.id}-${m.k}`}
                className={`inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-xs font-bold disabled:cursor-default @md:px-2 ${picked ? `bg-surface ${m.tone}` : 'text-text-muted hover:text-text-primary'}`}>
                {m.icon}{picked && <span className="hidden @md:inline">{ar ? MODE_SHORT[m.k].ar : MODE_SHORT[m.k].en}</span>}
              </button>
            )
          })}
        </div>
      </div>

      {/* «إذا → إذن» side by side at every width, as the design reads it. The two icons need a card of 32rem: below it (every card
          of the two-column grid) they give their room to the words, so «خفض الميزانية اليومية» and the condition's name read whole. */}
      <div className="flex items-stretch gap-1.5 @lg:gap-2" data-testid={`automation-sentence-${r.id}`}>
        <div className="flex min-h-16 min-w-0 flex-[5] items-center gap-2.5 rounded-xl bg-surface-secondary px-2.5 py-2 @lg:px-3">
          <span className="hidden size-9 shrink-0 items-center justify-center rounded-xl bg-surface text-text-primary @lg:flex">{metricIcon(catalog, shownConditions[0]?.metric ?? '')}</span>
          <span className="flex min-w-0 flex-col gap-1">
            <span className="text-xs font-bold text-text-muted">{ar ? 'إذا' : 'If'}{period ? ` · ${period}` : ''}</span>
            {shownConditions.map((c, i) => (
              <span key={i} className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
                {i > 0 && <span className="shrink-0 rounded bg-surface px-1 text-xs font-bold text-text-muted">{join}</span>}
                <Num className="shrink-0 text-base font-bold leading-tight text-text-primary">{bound(catalog, c, ar)}</Num>
                <span className="line-clamp-2 min-w-0 text-xs font-semibold leading-snug text-text-secondary" title={metricWord(catalog, c.metric, ar)}>
                  {metricWord(catalog, c.metric, ar)}{period ? '' : ` · ${lastDays(c.window_days, ar)}`}
                </span>
              </span>
            ))}
            {more > 0 && <span className="text-xs font-semibold text-text-muted">{moreWords(more, ar)}</span>}
          </span>
          <span className="sr-only" data-testid={`automation-conditions-${r.id}`}>{conditionsSentence(catalog, r, ar)}</span>
        </div>
        <span className="flex shrink-0 items-center justify-center text-text-muted" aria-hidden>
          <Arrow size={18} strokeWidth={2.6} />
        </span>
        <div data-testid={`automation-then-${r.id}`} className={`flex min-h-16 min-w-0 flex-[4] items-center gap-2.5 rounded-xl px-2.5 py-2 text-white dark:text-slate-950 @lg:px-3 ${on ? actionTone(r.action.type) : 'bg-text-muted'}`}>
          <span className="hidden size-9 shrink-0 items-center justify-center rounded-xl bg-white/20 @lg:flex">{actionIcon(r.action.type)}</span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="line-clamp-2 text-xs font-bold leading-snug">{ar ? 'إذن' : 'Then'} · {level}</span>
            <span className="line-clamp-2 text-base font-bold leading-tight" title={pct ? undefined : actName}>{pct ? <Num>{pct}</Num> : actName}</span>
            {pct && <span className="line-clamp-2 text-xs font-semibold leading-snug" title={actName}>{budgetWord}</span>}
          </span>
        </div>
      </div>

      {/* Two groups that wrap as wholes: the record, then the buttons — a narrow card never leaves one button alone on a line. */}
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2">
        <span data-testid={`automation-result-${r.id}`} title={[last, when].filter(Boolean).join(' · ')} className="flex items-center gap-1">
          {runs.length === 0
            ? <span className="text-xs font-semibold text-text-muted">{ar ? 'لم تُشغَّل بعد' : "Rule hasn't run yet"}</span>
            : (
              <span className="flex gap-0.5" role="img" aria-label={ar ? `آخر ${runs.length} تشغيلات` : `Last ${runs.length} runs`} data-testid={`automation-runs-${r.id}`}>
                {Array.from({ length: 10 - runs.length }, (_, i) => <span key={`e${i}`} className="h-5 w-1.5 rounded-sm bg-surface-secondary" />)}
                {runs.map((o, i) => <span key={i} title={ar ? RUN_WORDS[o].ar : RUN_WORDS[o].en} className={`h-5 w-1.5 rounded-sm ${on ? RUN_TONE[o] : 'bg-border-strong'}`} />)}
              </span>
            )}
        </span>
        {executed > 0 && (
          <span data-testid={`automation-executed-${r.id}`} title={ar ? 'نُفّذت هذا الأسبوع' : 'Executed this week'} className="inline-flex h-6 items-center gap-1 rounded-full bg-success-soft px-2 text-xs font-bold text-success">
            <Zap size={11} aria-hidden /><Num>{executed}</Num>
          </span>
        )}
        {waiting > 0 && (
          <Link to={approvalsTo} data-testid={`automation-waiting-${r.id}`} title={ar ? 'تنتظر موافقتك' : 'Waiting for your approval'} className="inline-flex h-6 items-center gap-1 rounded-full bg-info/10 px-2 text-xs font-bold text-info hover:underline">
            <Hand size={11} aria-hidden /><Num>{waiting}</Num>
          </Link>
        )}
        </span>
        <span className="ms-auto flex shrink-0 items-center gap-1" data-testid={`automation-actions-${r.id}`}>
        <button type="button" onClick={onDry} data-testid={`automation-dry-${r.id}`} title={ar ? 'تجربة دون تنفيذ' : 'Dry run'}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-success/30 bg-success-soft px-3 text-xs font-bold text-success hover:opacity-90">
          <FlaskConical size={13} aria-hidden />{ar ? 'جرّبها' : 'Try it'}
        </button>
        {canManage && <button type="button" onClick={onRun} disabled={busy} className={icon} title={ar ? 'تشغيل الآن' : 'Run now'} aria-label={ar ? 'تشغيل الآن' : 'Run now'} data-testid={`automation-run-${r.id}`}><Play size={15} /></button>}
        <button type="button" onClick={onEdit} className={icon} title={ar ? 'تعديل' : 'Edit'} aria-label={ar ? 'تعديل' : 'Edit'} data-testid={`automation-edit-${r.id}`}><Pencil size={15} /></button>
        {canManage && <button type="button" onClick={onDelete} disabled={busy} className={icon} title={ar ? 'حذف' : 'Delete'} aria-label={ar ? 'حذف' : 'Delete'} data-testid={`automation-delete-${r.id}`}><Trash2 size={15} /></button>}
        </span>
      </div>
    </article>
  )
}
