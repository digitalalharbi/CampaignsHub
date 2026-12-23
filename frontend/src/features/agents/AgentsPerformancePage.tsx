import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, CheckCircle2, CirclePause, Hand, TrendingDown } from 'lucide-react'
import { usePortalPath } from '@/app/portalPath'
import { FitPage } from '@/components/fit/FitPage'
import { BoardTile } from '@/components/board/Board'
import { TILE_ROW } from '@/components/board/boardTone'
import { ProjectChooser } from '@/features/projects/ProjectChooser'
import { fmtClock, fmtDate } from '@/lib/datetime'
import { withMark } from '@/lib/money/mark'
import { useProject } from '@/stores/project'
import { useUi } from '@/stores/ui'
import { STATUS_WORDS, decisionText } from './proposalCopy'
import { PERIODS, isDone, periodWindow, tallies, workIn, type AgentTally, type PeriodKey, type WorkItem, type WorkKind } from './agentActivity'
import { AgentAvatar } from './AgentAvatar'
import { num, useAgentsData } from './AgentsShared'
import { KIND_WORDS, effectOf } from './agentWords'
import { PERSONAS, personaName, personaTitle, type Persona } from './personas'
import type { SpecialistKey } from './api'
import { Num } from '@/components/ui/Num'

/**
 * OPS-V2-AGENTS-PERF-001 — «إنجاز الوكلاء» (Owner, 2026-12-20: «وش انجز كل موظف والدخول للمتابعة … عملية أكثر»).
 *
 * A period, one row per agent (what it finished, its effect where the records state one, what waits for you, its week), and
 * for the agent you pick: every request and conversation of the period, each with the button that follows it up. Read from
 * the requests and conversations the server keeps; an effect the records do not state reads «—».
 */
export function AgentsPerformancePage() {
  const ar = useUi((s) => s.locale) === 'ar'
  const { currentProjectId } = useProject()

  if (!currentProjectId) {
    return (
      <FitPage testid="agents-performance" title={ar ? 'إنجاز الوكلاء' : 'Agents performance'} fit={false}>
        <ProjectChooser purpose="recommendations" />
      </FitPage>
    )
  }

  return <Performance projectId={currentProjectId} ar={ar} />
}

const PERIOD_WORDS: Record<PeriodKey, { ar: string; en: string }> = {
  today: { ar: 'اليوم', en: 'Today' },
  yesterday: { ar: 'أمس', en: 'Yesterday' },
  week: { ar: 'هذا الأسبوع', en: 'This week' },
  month: { ar: 'هذا الشهر', en: 'This month' },
}

/**
 * The panel lists ALL of an agent's work in the period, done or not (a failed run is followed up there), so it is
 * named «عمله», not «ما أنجزه»; and it speaks of the agent in their own gender (لمى and ريم are women).
 */
function workWords(persona: Persona, period: { ar: string; en: string }, ar: boolean) {
  const her = persona.look.gender === 'f'

  return ar
    ? { list: `${her ? 'عملها' : 'عمله'} ${period.ar}`, follow: her ? 'تابع عملها' : 'تابع عمله', week: her ? 'أنجزته آخر 7 أيام' : 'أنجزه آخر 7 أيام' }
    : { list: `${her ? 'Her' : 'His'} work, ${period.en.toLowerCase()}`, follow: her ? 'Follow her work' : 'Follow his work', week: 'Done, last 7 days' }
}

function Performance({ projectId, ar }: { projectId: string; ar: boolean }) {
  const portal = usePortalPath()
  const [period, setPeriod] = useState<PeriodKey>('today')
  const [selected, setSelected] = useState<SpecialistKey>('campaign')
  const data = useAgentsData(projectId)
  const w = useMemo(() => periodWindow(period), [period])
  const tally = useMemo(() => tallies(data.proposals, data.threads, w), [data.proposals, data.threads, w])
  const items = useMemo(() => workIn(data.proposals, data.threads, w), [data.proposals, data.threads, w])
  const cur = PERSONAS.find((p) => p.key === selected)!
  const curTally = tally.find((t) => t.persona === selected)!
  const curItems = items.filter((i) => i.persona === selected)
  const pending = data.proposals.filter((p) => p.status === 'pending')
  const cuts = tally.map((t) => t.dailyCut).filter((c): c is NonNullable<typeof c> => c !== null)
  const oneCurrency = new Set(cuts.map((c) => c.currency)).size === 1
  const cutDisplay = cuts.length === 0 || !oneCurrency ? '—' : withMark(num(Math.round(cuts.reduce((s, c) => s + c.amount, 0))), cuts[0].currency)
  const words = PERIOD_WORDS[period]
  const label = `${ar ? words.ar : words.en}: ${fmtDate(w.from.toISOString())}${period === 'today' || period === 'yesterday' ? '' : ` – ${fmtDate(w.to.toISOString())}`}`

  return (
    <FitPage
      testid="agents-performance"
      title={ar ? 'إنجاز الوكلاء' : 'Agents performance'}
      actions={(
        <Link to={portal('/agents/team')} className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-sm font-bold text-text-primary hover:border-brand-400" data-testid="performance-back">
          <ArrowRight size={15} aria-hidden className="ltr:rotate-180" />{ar ? 'الوكلاء' : 'Agents'}
        </Link>
      )}
      kpis={(
        <div className={TILE_ROW} data-testid="performance-tiles">
          <BoardTile testId="performance-tile-done" label={ar ? 'أنجز الوكلاء' : 'Agents finished'} n={tally.reduce((s, t) => s + t.done, 0)} display={data.failed ? '—' : undefined} tone="success" icon={<CheckCircle2 size={18} />}
            names={[...tally].filter((t) => t.done > 0).sort((a, b) => b.done - a.done).slice(0, 3).map((t) => `${personaName(PERSONAS.find((p) => p.key === t.persona)!, ar)} ${num(t.done)}`)} />
          <BoardTile testId="performance-tile-cut" label={ar ? 'خفض يومي نُفّذ' : 'Daily cuts carried out'} n={0} display={cutDisplay} tone="warning" icon={<TrendingDown size={18} />} names={[ar ? 'من الميزانيات اليومية' : 'From daily budgets']} />
          <BoardTile testId="performance-tile-stops" label={ar ? 'إيقاف نُفّذ' : 'Pauses carried out'} n={tally.reduce((s, t) => s + t.stops, 0)} display={data.failed ? '—' : undefined} tone="danger" icon={<CirclePause size={18} />} />
          <BoardTile testId="performance-tile-waiting" label={ar ? 'تنتظر توقيعك' : 'Awaiting your signature'} n={pending.length} display={data.failed ? '—' : undefined} tone={pending.length > 0 ? 'warning' : 'success'} icon={<Hand size={18} />} />
        </div>
      )}
      toolbar={(
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <div role="group" aria-label={ar ? 'الفترة' : 'Period'} className="inline-flex gap-1 rounded-full border border-border bg-surface p-1" data-testid="performance-periods">
              {PERIODS.map((k) => (
                <button key={k} type="button" aria-pressed={period === k} onClick={() => setPeriod(k)} data-testid={`performance-period-${k}`}
                  className={`h-8 rounded-full px-3.5 text-sm font-semibold ${period === k ? 'bg-brand-600 text-white' : 'text-text-secondary hover:text-text-primary'}`}>
                  {ar ? PERIOD_WORDS[k].ar : PERIOD_WORDS[k].en}
                </button>
              ))}
            </div>
            <span className="text-sm font-semibold text-text-secondary" data-testid="performance-period-label">{label}</span>
          </div>
        </div>
      )}
    >
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-2">
        <section aria-label={ar ? 'الوكلاء' : 'Agents'} className="flex min-h-0 min-w-0 flex-col gap-1 overflow-y-auto rounded-2xl border border-border bg-surface p-2.5" data-fit-scroll data-testid="performance-agents">
          <div className="grid grid-cols-[minmax(0,1fr)_4.5rem_6.5rem_3.5rem_5rem] items-center gap-2 px-2 py-1 text-xs font-bold text-text-muted">
            <span>{ar ? 'الوكيل' : 'Agent'}</span><span className="text-center">{ar ? 'أنجز' : 'Done'}</span><span className="text-center">{ar ? 'الأثر' : 'Effect'}</span><span className="text-center">{ar ? 'ينتظرك' : 'Waiting'}</span><span className="text-center">{ar ? 'آخر 7 أيام' : 'Last 7 days'}</span>
          </div>
          {PERSONAS.map((p) => {
            const t = tally.find((x) => x.persona === p.key)!
            const eff = effectOf(t, ar)
            const on = p.key === selected
            const max = Math.max(1, ...t.week)

            return (
              <button key={p.key} type="button" aria-pressed={on} onClick={() => setSelected(p.key)} data-testid={`performance-row-${p.key}`}
                className={`grid min-h-16 flex-1 grid-cols-[minmax(0,1fr)_4.5rem_6.5rem_3.5rem_5rem] items-center gap-2 rounded-xl border px-2 text-start transition-colors ${on ? 'border-brand-500 bg-brand-50' : 'border-transparent hover:bg-surface-secondary'}`}>
                <span className="flex min-w-0 items-center gap-2.5">
                  <AgentAvatar persona={p} size={42} label={personaName(p, ar)} />
                  <span className="flex min-w-0 flex-col"><span className="truncate text-base font-bold text-text-primary">{personaName(p, ar)}</span><span className="truncate text-xs text-text-muted" title={personaTitle(p, ar)}>{personaTitle(p, ar)}</span></span>
                </span>
                <span className="flex h-11 flex-col items-center justify-center rounded-lg bg-surface-secondary"><span className="text-lg font-bold tabular-nums text-text-primary">{num(t.done)}</span></span>
                <span className="flex h-11 flex-col items-center justify-center rounded-lg bg-surface-secondary px-1" title={eff.label}><Num className="truncate text-sm font-bold tabular-nums text-text-primary">{eff.value}</Num><span className="truncate text-xs text-text-muted">{eff.label}</span></span>
                <span className="flex justify-center"><span className={`inline-flex size-8 items-center justify-center rounded-full text-sm font-bold tabular-nums ${t.waiting > 0 ? 'bg-info text-white' : 'bg-surface-secondary text-text-muted'}`}>{num(t.waiting)}</span></span>
                <span aria-hidden className="flex h-8 items-end gap-0.5">
                  {t.week.map((v, i) => <span key={i} className={`flex-1 rounded-t-sm ${i === 6 ? p.disc : 'bg-border'}`} style={{ height: `${Math.max(8, Math.round((v / max) * 100))}%` }} />)}
                </span>
              </button>
            )
          })}
        </section>

        <AgentWork persona={cur} tally={curTally} items={curItems} w={w} ar={ar} period={words} />
      </div>
    </FitPage>
  )
}

function AgentWork({ persona, tally, items, w, ar, period }: { persona: Persona; tally: AgentTally; items: WorkItem[]; w: ReturnType<typeof periodWindow>; ar: boolean; period: { ar: string; en: string } }) {
  const portal = usePortalPath()
  const said = workWords(persona, period, ar)
  const kinds = (Object.keys(KIND_WORDS) as WorkKind[]).map((k) => ({ k, n: items.filter((i) => i.kind === k && isDone(i, w)).length })).filter((x) => x.n > 0)
  const max = Math.max(1, ...tally.week)
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(); d.setDate(d.getDate() - 6 + i)

    return d.toLocaleDateString(ar ? 'ar-SA-u-nu-latn' : 'en-GB', { weekday: 'short' })
  })

  return (
    <section aria-label={personaName(persona, ar)} className="flex min-h-0 min-w-0 flex-col gap-2.5 rounded-2xl border border-border bg-surface p-3" data-testid="performance-detail">
      <header className="flex flex-wrap items-center gap-2.5">
        <AgentAvatar persona={persona} size={48} label={personaName(persona, ar)} />
        <span className="flex min-w-0 flex-1 flex-col"><span className="truncate text-lg font-bold text-text-primary">{personaName(persona, ar)} · {said.list}</span><span className="truncate text-xs text-text-muted">{personaTitle(persona, ar)}</span></span>
        <Link to={portal(`/agents/team/${persona.key}`)} data-testid="performance-follow" className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 text-sm font-bold text-white hover:bg-brand-700">{said.follow}</Link>
      </header>
      {kinds.length > 0 && (
        <div className="flex flex-wrap gap-1.5" data-testid="performance-kinds">
          {kinds.map(({ k, n }) => <span key={k} className={`inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-bold ${KIND_WORDS[k].tone}`}>{KIND_WORDS[k].icon}{ar ? KIND_WORDS[k].ar : KIND_WORDS[k].en} <span className="tabular-nums">{num(n)}</span></span>)}
        </div>
      )}
      <ul className="flex min-h-0 flex-1 flex-col overflow-y-auto" data-fit-scroll data-testid="performance-items">
        {items.length === 0 && <li className="py-6 text-center text-sm text-text-muted">{ar ? 'لا عمل مسجّل في هذه الفترة.' : 'No recorded work in this period.'}</li>}
        {items.map((i) => <WorkRow key={i.id} item={i} ar={ar} portal={portal} />)}
      </ul>
      <div className="rounded-xl bg-surface-secondary p-2.5" data-testid="performance-week">
        <p className="mb-1 flex justify-between text-xs font-bold text-text-primary"><span>{said.week}</span><span className={`tabular-nums ${persona.text}`}>{num(tally.week.reduce((s, n) => s + n, 0))}</span></p>
        <div aria-hidden className="flex h-20 items-end gap-2">
          {tally.week.map((v, idx) => (
            <span key={idx} className="flex h-full flex-1 flex-col items-center justify-end gap-0.5">
              <span className="text-xs font-bold tabular-nums text-text-secondary">{num(v)}</span>
              <span className={`w-full rounded-t-md ${idx === 6 ? persona.disc : 'bg-border'}`} style={{ height: `${Math.max(6, Math.round((v / max) * 60))}%` }} />
              <span className="truncate text-xs text-text-muted">{days[idx]}</span>
            </span>
          ))}
        </div>
      </div>
    </section>
  )
}

function WorkRow({ item, ar, portal }: { item: WorkItem; ar: boolean; portal: (s: string) => string }) {
  const k = KIND_WORDS[item.kind]
  const p = item.proposal
  const title = p ? decisionText(p, ar) : (item.thread?.title ?? (ar ? k.ar : k.en))
  const where = p ? [p.client, p.target?.campaign ?? p.target?.name].filter(Boolean).join(' · ') : (ar ? k.ar : k.en)
  const status = p ? STATUS_WORDS[p.status] : null
  const to = p ? (p.status === 'pending' ? '/agents/approvals' : '/agents/approvals?view=history') : `/agents?thread=${encodeURIComponent(item.thread!.id)}`
  const verb = p ? (p.status === 'pending' ? (ar ? 'وقّع' : 'Sign') : (ar ? 'السجل' : 'History')) : (ar ? 'افتح' : 'Open')

  return (
    <li data-testid="performance-item" className="grid min-h-13 grid-cols-[2rem_minmax(0,1fr)_auto_3rem_4.5rem] items-center gap-2 border-b border-border/60 px-1 py-1.5 last:border-b-0">
      <span className={`inline-flex size-8 items-center justify-center rounded-lg ${k.tone}`} aria-hidden>{k.icon}</span>
      <span className="flex min-w-0 flex-col"><span className="truncate text-sm font-bold text-text-primary" title={title}>{title}</span><span className="truncate text-xs text-text-muted" title={where}>{where}</span></span>
      {status ? <span className="inline-flex h-6 items-center whitespace-nowrap rounded-full bg-surface-secondary px-2 text-xs font-bold text-text-secondary">{ar ? status.ar : status.en}</span> : <span />}
      <span className="text-center text-xs font-semibold tabular-nums text-text-muted">{fmtClock(item.at)}</span>
      <Link to={portal(to)} data-testid="performance-item-open"
        className={`inline-flex h-8 items-center justify-center gap-1 rounded-lg text-xs font-bold ${p?.status === 'pending' ? 'bg-info text-white' : 'border border-border text-text-primary hover:border-brand-400'}`}>
        {verb}
      </Link>
    </li>
  )
}
