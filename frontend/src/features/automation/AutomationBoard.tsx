import { useNavigate } from 'react-router-dom'
import { Ban, Bot, CircleSlash, Hand, Plus, Zap } from 'lucide-react'
import { BoardRing, BoardTile } from '@/components/board/Board'
import { TILE_ROW } from '@/components/board/boardTone'
import { days } from '@/lib/counted'
import type { AutomationRule, Summary } from './api'
import type { ReadyAgent } from './readyAgents'
import { actionIcon } from './ruleIcons'
import { MODE_WORDS } from './ruleCopy'

/**
 * OPS-V2-AUTOMATION-BOARD-001 — the four tiles above the rules (approved design «الأتمتة», Owner 2026-12-20), each a count with its
 * chips, no sentence: the rules switched on (by how much each may do), every action of the window (by kind), what waits for a
 * person right now (the rules that filed it), and what failed (the rules whose last run failed). «قواعد تعمل» filters the cards to
 * the rules that are on; «تنتظر موافقتك» opens the approvals.
 *
 * Supersedes AUTOMATION-BOARD-VISUAL-001's ring and two bar charts: the action kinds are the second tile's chips, the outcome is
 * the tiles themselves. `automation-card-*` ids stay.
 */
export function AutomationTiles({ s, rules, ar, onlyOn, onOnlyOn, approvalsTo }: {
  s: Summary | undefined; rules: AutomationRule[]; ar: boolean; onlyOn: boolean; onOnlyOn: () => void; approvalsTo: string
}) {
  const navigate = useNavigate()
  const on = rules.filter((r) => r.enabled)
  const byMode = (['auto', 'recommend', 'monitor'] as const)
    .map((m) => ({ m, n: on.filter((r) => r.mode === m).length }))
    .filter((x) => x.n > 0)
    .map((x) => `${ar ? MODE_WORDS[x.m].ar : MODE_WORDS[x.m].en} ${x.n}`)
  const idle = s && s.rules_idle_30d > 0 ? [ar ? `بلا نشاط 30 يومًا ${s.rules_idle_30d}` : `Idle 30 days ${s.rules_idle_30d}`] : []
  const kinds = s ? ([
    [ar ? 'إيقاف' : 'Turn off', s.turn_off], [ar ? 'تشغيل' : 'Turn on', s.turn_on], [ar ? 'ميزانية' : 'Budget', s.budget],
    [ar ? 'مزايدة' : 'Bid', s.bid], [ar ? 'تنبيه' : 'Notify', s.notified],
  ] as const).filter(([, n]) => n > 0).map(([t, n]) => `${t} ${n}`) : []
  const waiting = rules.filter((r) => (r.activity?.waiting ?? 0) > 0)
  const waitingN = waiting.reduce((a, r) => a + (r.activity?.waiting ?? 0), 0)
  const failedRules = rules.filter((r) => r.last_result === 'failed').map((r) => r.name)

  return (
    <section aria-label={ar ? 'ملخص القواعد' : 'Rules summary'} className={TILE_ROW} data-testid="automation-summary">
      <BoardTile testId="automation-card-on" label={ar ? 'قواعد تعمل' : 'Rules on'} n={on.length} display={ar ? `${on.length} من ${rules.length}` : `${on.length} of ${rules.length}`}
        tone="success" icon={<Zap size={18} />} names={[...byMode, ...idle]} onClick={onOnlyOn} active={onlyOn} />
      <BoardTile testId="automation-card-all" label={ar ? `الإجراءات · آخر ${days(s?.days ?? 7, 'ar')}` : `Actions · last ${days(s?.days ?? 7, 'en')}`}
        n={s?.all ?? 0} display={s ? undefined : '—'} tone="info" icon={<Bot size={18} />} names={kinds} />
      <BoardTile testId="automation-card-awaiting" label={ar ? 'تنتظر موافقتك' : 'Waiting for you'} n={waitingN} tone="blue"
        icon={<Hand size={18} />} names={waiting.map((r) => r.name)} onClick={waitingN > 0 ? () => navigate(approvalsTo) : undefined} />
      <BoardTile testId="automation-card-failed" label={ar ? 'فشلت' : 'Failed'} n={s?.failed ?? 0} display={s ? undefined : '—'}
        tone={(s?.failed ?? 0) > 0 ? 'danger' : 'success'} icon={(s?.failed ?? 0) > 0 ? <Ban size={18} /> : <CircleSlash size={18} />} names={failedRules} />
    </section>
  )
}

/** The side of the cards: the rules that are on, by how much each may do, and the ready rules one press away. */
export function AutomationSide({ rules, agents, ar, canManage, onAgent }: {
  rules: AutomationRule[]; agents: ReadyAgent[]; ar: boolean; canManage: boolean; onAgent: (a: ReadyAgent) => void
}) {
  const on = rules.filter((r) => r.enabled)
  const listed = canManage && agents.length > 0
  // Beside the rules (xl) the panel is a narrow column; under them it is a band: the ring beside the ready rules,
  // the rules in two columns, so no part stretches across the page with empty space around it.
  const both = on.length > 0 && listed

  return (
    <div className="@container min-w-0">
      <div className={`grid gap-3 ${both ? '@3xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]' : ''}`} data-testid="automation-side">
        <BoardRing testId="automation-ring" title={ar ? 'حسب الصلاحية' : 'By authority'} centerLabel={ar ? MODE_WORDS.auto.ar : MODE_WORDS.auto.en} parts={[
          { key: 'auto', label: ar ? MODE_WORDS.auto.ar : MODE_WORDS.auto.en, n: on.filter((r) => r.mode === 'auto').length, tone: 'success' },
          { key: 'recommend', label: ar ? MODE_WORDS.recommend.ar : MODE_WORDS.recommend.en, n: on.filter((r) => r.mode === 'recommend').length, tone: 'blue' },
          { key: 'monitor', label: ar ? MODE_WORDS.monitor.ar : MODE_WORDS.monitor.en, n: on.filter((r) => r.mode === 'monitor').length, tone: 'muted' },
        ]} />
        {/* OPS-READY-AGENTS-001 — a filled-in rule, one press away, in «توصية» mode until a person saves it. */}
        {listed && (
          <section data-testid="automation-agents" className="flex min-w-0 flex-col rounded-2xl border border-border bg-surface p-3">
            <h3 className="mb-1.5 px-1 text-sm font-bold text-text-primary">{ar ? 'قوالب جاهزة' : 'Ready rules'}</h3>
            <div className="grid gap-0.5 @md:grid-cols-2 @md:[&>*:last-child:nth-child(odd)]:col-span-2" data-testid="automation-agents-list">
              {agents.map((a) => (
                <button key={a.key} type="button" onClick={() => onAgent(a)} data-testid={`automation-agent-${a.key}`} title={ar ? a.descAr : a.descEn}
                  className="flex min-h-10 w-full min-w-0 items-center gap-2.5 rounded-xl px-1.5 text-start hover:bg-surface-hover">
                  <span className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${agentTone(a)}`} aria-hidden>{actionIcon(a.rule.action.type, 15)}</span>
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold text-text-primary">{ar ? a.ar : a.en}</span>
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full border border-border text-brand-600" aria-hidden><Plus size={13} strokeWidth={2.6} /></span>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  )
}

/** A ready rule wears the colour of the change it asks for. */
function agentTone(a: ReadyAgent): string {
  const t = a.rule.action.type
  if (t === 'pause') return 'bg-danger-soft text-danger'
  if (t === 'budget_decrease') return 'bg-warning-soft text-warning'
  if (t === 'budget_increase' || t === 'resume') return 'bg-success-soft text-success'

  return 'bg-info/10 text-info'
}
