import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowDown, ArrowLeft, ArrowRight, BarChart3, CalendarClock, Eye, Hand, Layers, LayoutGrid, Lock, Play, Plus, Send, SlidersHorizontal, Target, Trash2, Zap,
} from 'lucide-react'
import { getMetricSupport, getTargets, previewRule, saveRule, type AutomationRule, type Catalog, type DryRunResult, type RuleCondition, type RuleInput, type RuleLevel, type RuleMode, type RuleNotify } from './api'
import { FREQ_WORDS, LEVEL_WORDS, MODE_WORDS, OP, WEEKDAY_WORDS } from './ruleCopy'
import { actionIcon, actionTone, bound, lastDays, metricIcon } from './ruleIcons'
import { Button } from '@/components/ui/Button'
import { Num } from '@/components/ui/Num'
import { ProviderMark } from '@/components/ProviderMark'
import { toApiError } from '@/lib/api/client'
import { platformLabel, sortPlatforms } from '@/lib/platforms'
import { days } from '@/lib/counted'
import { ChoiceSelect } from '@/components/ui/Select'
import { useAuth } from '@/stores/auth'

const EMPTY: RuleInput = {
  name: '', enabled: true, mode: 'recommend', level: 'campaign', logic: 'all', scope: {},
  conditions: [{ metric: 'spend', operator: 'gt', value: 500, window_days: 3 }, { metric: 'roas', operator: 'lt', value: 3, window_days: 3 }],
  action: { type: 'pause' }, schedule: { frequency: 'hourly', at: '09:00', timezone: 'Asia/Riyadh' }, cooldown_hours: 24, min_spend: null,
}

const input = 'w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-text-primary focus-visible:outline-2 focus-visible:outline-brand-600'
/** A short number beside its choices. */
const field = 'h-9 w-24 rounded-lg border border-border bg-surface px-2.5 text-sm text-text-primary focus-visible:outline-2 focus-visible:outline-brand-600'

/** The comparison by name, for a screen reader: the chip itself shows the sign. */
const OP_WORDS: Record<RuleCondition['operator'], { ar: string; en: string }> = {
  gt: { ar: 'أكبر من', en: 'greater than' }, gte: { ar: 'أكبر من أو يساوي', en: 'at least' }, lt: { ar: 'أقل من', en: 'less than' },
  lte: { ar: 'أقل من أو يساوي', en: 'at most' }, eq: { ar: 'يساوي', en: 'equal to' },
}

const MODE_ICON: Record<RuleMode, ReactNode> = { monitor: <Eye size={16} aria-hidden />, recommend: <Hand size={16} aria-hidden />, auto: <Zap size={16} aria-hidden /> }
const MODE_TONE: Record<RuleMode, string> = { monitor: 'text-text-primary', recommend: 'text-info', auto: 'text-success' }

/**
 * AUTO-RULES-BUILDER-003, redrawn by OPS-V2-RULE-BUILDER-001 (approved design «قاعدة جديدة», Owner 2026-12-20): the rule is built
 * on one page, as the reader will read it.
 *
 *  - On top, «إذا» → «إذن» as two large blocks, drawn from what is being chosen: the first condition with its window, the change in
 *    its colour with the objects it reaches.
 *  - Under them, a row per choice, each a set of pressed choices: on which objects, which platforms, which objectives, the
 *    conditions (AND / OR), the change as tiles (a raise or a resume carries the lock: it always waits for a person), how often.
 *    Narrowing to accounts, campaigns or ad groups, the minimum spend and the cooldown sit behind «تضييق النطاق والضمانات».
 *  - At its foot, how much the rule may do — three pressed choices, the chosen one's meaning under them — and save.
 *  - Beside it, «لو شُغّلت الآن»: the rule as it stands judged against the project's objects like a dry run (OPS-V2-RULE-PREVIEW-001),
 *    a moment after the last change. Nothing is saved and nothing is asked of a platform until «احفظ».
 *
 * The project (and so the client) is the page's; a scope can only name that project's own objects, and the server re-checks it.
 */
export function RuleBuilder({ projectId, catalog, rule, draft = null, ar, onClose }: { projectId: string; catalog: Catalog; rule: AutomationRule | null; /** OPS-READY-AGENTS-001 — a ready agent's rule to start from. */ draft?: RuleInput | null; ar: boolean; onClose: () => void }) {
  const qc = useQueryClient()
  const [f, setF] = useState<RuleInput>(() => (rule ? { ...EMPTY, ...rule, scope: rule.scope ?? {} } : draft ?? EMPTY))
  const [narrow, setNarrow] = useState(() => Boolean(rule?.scope && (rule.scope.account_ids?.length || rule.scope.campaign_ids?.length || rule.scope.ad_set_ids?.length)))
  const targets = useQuery({ queryKey: ['automation-targets', projectId], queryFn: () => getTargets(projectId), retry: false })
  const support = useQuery({ queryKey: ['automation-metric-support', projectId], queryFn: () => getMetricSupport(projectId), retry: false })
  const save = useMutation({
    mutationFn: () => saveRule(projectId, f, rule?.id),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['automation'] }); onClose() },
  })
  const set = <K extends keyof RuleInput>(k: K, v: RuleInput[K]) => setF((x) => ({ ...x, [k]: v }))
  const me = useAuth((s) => s.user?.id ?? null)
  /** «أنت» when the reader set the rule (or is setting it now); otherwise the one who did. */
  const mine = !rule || rule.created_by == null || String(rule.created_by) === me
  const setScope = (k: keyof RuleInput['scope'], v: string[]) => setF((x) => ({ ...x, scope: { ...x.scope, [k]: v.length ? v : undefined } }))
  const setCond = (i: number, c: Partial<RuleCondition>) => setF((x) => ({ ...x, conditions: x.conditions.map((o, j) => (j === i ? { ...o, ...c } : o)) }))
  const toggleIn = (k: 'platforms' | 'objectives', v: string) => {
    const now = f.scope[k] ?? []
    setScope(k, now.includes(v) ? now.filter((x) => x !== v) : [...now, v])
  }

  /* OPS-V2-RULE-PREVIEW-001 — the rule is judged a moment after the last change, never on every key press. */
  const [probe, setProbe] = useState<RuleInput>(f)
  useEffect(() => {
    const id = window.setTimeout(() => setProbe(f), 600)
    return () => window.clearTimeout(id)
  }, [f])
  const judgeable = probe.conditions.length > 0 && probe.conditions.every((c) => c.value !== '' && c.value !== null)
  const preview = useQuery({
    queryKey: ['automation', 'preview', projectId, JSON.stringify(probe)],
    queryFn: () => previewRule(projectId, probe),
    enabled: judgeable,
    retry: false,
    staleTime: 60_000,
  })

  const t = targets.data
  const platforms = useMemo(() => sortPlatforms(Array.from(new Set((t?.accounts ?? []).map((a) => a.provider)))), [t])
  const accounts = (t?.accounts ?? []).filter((a) => !f.scope.platforms?.length || f.scope.platforms.includes(a.provider))
  const campaigns = (t?.campaigns ?? []).filter((c) => accounts.some((a) => a.id === c.account_id) && (!f.scope.account_ids?.length || f.scope.account_ids.includes(c.account_id)))
  const adSets = (t?.ad_sets ?? []).filter((s) => campaigns.some((c) => c.id === s.campaign_id) && (!f.scope.campaign_ids?.length || f.scope.campaign_ids.includes(s.campaign_id)))
  const isBudget = f.action.type === 'budget_increase' || f.action.type === 'budget_decrease'
  const statusMetric = (k: string) => catalog.metrics.find((m) => m.key === k)?.kind === 'status'
  /*
   * AUTO-RULES-CONDITIONS-004 — judge only what an account reported, and say what was observed.
   *
   * For a condition, the platforms in this rule's scope that HAVE reported data lately but sent no figure
   * the metric is computed from in the window. This is an observation about the connected accounts, never
   * a claim that the platform cannot supply the metric: the figure may be missing, delayed, behind an
   * access the connection lacks, or simply not there yet (one account with no revenue says nothing about
   * the platform). A platform with no data at all is not named. The rule still saves; the engine does
   * not judge an object it has no figure for, and its history says so.
   */
  const lacking = (metric: string): string[] => {
    const needs = catalog.metrics.find((m) => m.key === metric)?.needs ?? []
    if (needs.length === 0 || !support.data) return []
    const inScope = f.scope.platforms?.length ? f.scope.platforms : platforms

    return inScope.filter((p) => {
      const s = support.data.providers[p]

      return s !== undefined && s.has_data && needs.some((k) => !s.reported.includes(k))
    })
  }

  const first = f.conditions[0]
  const act = catalog.actions.find((a) => a.key === f.action.type)
  const actName = act ? (ar ? act.ar : act.en) : f.action.type
  const pct = isBudget && f.action.percent ? `${f.action.type === 'budget_decrease' ? '−' : '+'}${f.action.percent}%` : null
  const level = ar ? LEVEL_WORDS[f.level].ar : LEVEL_WORDS[f.level].en
  const waitsForPerson = (type: string) => type === 'budget_increase' || type === 'resume'
  const Arrow = ar ? ArrowLeft : ArrowRight

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-background" role="dialog" aria-modal="true" aria-label={ar ? 'قاعدة آلية' : 'Automated rule'} data-testid="rule-builder">
      <form className="mx-auto flex max-w-7xl flex-col gap-3 p-4 sm:p-6" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
        <header className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={onClose} aria-label={ar ? 'رجوع' : 'Back'} title={ar ? 'رجوع' : 'Back'} data-testid="rule-cancel"
            className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-surface text-text-secondary hover:bg-surface-hover">
            {ar ? <ArrowRight size={18} /> : <ArrowLeft size={18} />}
          </button>
          <h2 className="text-2xl font-bold text-text-primary">{rule ? (ar ? 'تعديل القاعدة' : 'Edit rule') : (ar ? 'قاعدة جديدة' : 'New rule')}</h2>
          <input className="h-10 min-w-0 flex-1 basis-56 rounded-xl border border-border bg-surface px-3 text-base font-semibold text-text-primary focus-visible:outline-2 focus-visible:outline-brand-600"
            value={f.name} onChange={(e) => set('name', e.target.value)} required maxLength={160} placeholder={ar ? 'اسم القاعدة' : 'Rule name'} aria-label={ar ? 'اسم القاعدة' : 'Rule name'} data-testid="rule-name" />
        </header>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          <section aria-label={ar ? 'القاعدة' : 'The rule'} className="flex min-w-0 flex-col gap-4 rounded-2xl border border-border bg-surface p-4 sm:p-5 lg:col-span-2">
            <div className="flex flex-col items-stretch gap-3 sm:flex-row">
              <div className="flex min-h-28 min-w-0 flex-1 flex-col justify-between gap-2 rounded-2xl border-2 border-text-primary bg-surface-secondary p-4" data-testid="rule-if">
                <span className="text-sm font-bold text-text-muted">{ar ? 'إذا' : 'If'}{f.conditions.length > 1 ? ` · ${f.logic === 'any' ? (ar ? 'أي شرط' : 'any condition') : (ar ? 'كل الشروط' : 'every condition')}` : ''}</span>
                {first && (
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-surface text-text-primary">{metricIcon(catalog, first.metric, 22)}</span>
                    <Num className="truncate text-3xl font-bold text-text-primary">{bound(catalog, first, ar)}</Num>
                  </span>
                )}
                {first && <span className="truncate text-sm font-bold text-text-secondary">{catalogWord(catalog, first.metric, ar)} · {lastDays(first.window_days, ar)}{f.conditions.length > 1 ? ` · ${ar ? (f.conditions.length === 2 ? 'وشرط آخر' : `و${f.conditions.length - 1} شروط أخرى`) : `+${f.conditions.length - 1}`}` : ''}</span>}
              </div>
              <span className="flex shrink-0 items-center justify-center text-text-muted" aria-hidden>
                <ArrowDown size={24} strokeWidth={2.6} className="sm:hidden" /><Arrow size={24} strokeWidth={2.6} className="hidden sm:block" />
              </span>
              <div className={`flex min-h-28 min-w-0 flex-1 flex-col justify-between gap-2 rounded-2xl p-4 text-white dark:text-slate-950 ${actionTone(f.action.type)}`} data-testid="rule-then">
                <span className="text-sm font-bold">{ar ? 'إذن' : 'Then'}</span>
                <span className="flex min-w-0 items-center gap-3">
                  <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-white/20">{actionIcon(f.action.type, 22)}</span>
                  <span className="truncate text-3xl font-bold">{pct ? <Num>{pct}</Num> : actName}</span>
                </span>
                <span className="truncate text-sm font-bold">{pct ? `${actName} · ${level}` : level}</span>
              </div>
            </div>

            <Row icon={<Layers size={16} />} label={ar ? 'على' : 'On'}>
              {(['campaign', 'ad_set', 'ad'] as RuleLevel[]).map((l) => (
                <Chip key={l} on={f.level === l} onClick={() => set('level', l)} testid={`rule-level-${l}`}>{ar ? LEVEL_WORDS[l].ar : LEVEL_WORDS[l].en}</Chip>
              ))}
            </Row>

            <Row icon={<LayoutGrid size={16} />} label={ar ? 'المنصات' : 'Platforms'} testid="rule-platforms">
              <Chip on={!f.scope.platforms?.length} onClick={() => setScope('platforms', [])}>{ar ? 'كل المنصات' : 'All platforms'}</Chip>
              {platforms.map((p) => (
                <Chip key={p} on={Boolean(f.scope.platforms?.includes(p))} onClick={() => toggleIn('platforms', p)} testid={`rule-platform-${p}`}>
                  <ProviderMark provider={p} size={16} bare /> {platformLabel(p, ar)}
                </Chip>
              ))}
            </Row>

            {(catalog.objectives ?? []).length > 0 && (
              <Row icon={<Target size={16} />} label={ar ? 'الأهداف' : 'Objectives'} testid="rule-objectives" title={ar ? 'لا تُحكم حملة بهدف آخر' : 'A campaign of another objective is never judged'}>
                <Chip on={!f.scope.objectives?.length} onClick={() => setScope('objectives', [])}>{ar ? 'كل الأهداف' : 'All objectives'}</Chip>
                {(catalog.objectives ?? []).map((o) => (
                  <Chip key={o} on={Boolean(f.scope.objectives?.includes(o))} onClick={() => toggleIn('objectives', o)}>{OBJECTIVE_WORDS[o] ? (ar ? OBJECTIVE_WORDS[o].ar : OBJECTIVE_WORDS[o].en) : o}</Chip>
                ))}
              </Row>
            )}

            <Row icon={<BarChart3 size={16} />} label={ar ? 'الشروط' : 'Conditions'} top>
              <div className="flex w-full min-w-0 flex-col gap-2">
                {f.conditions.length > 1 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Chip on={f.logic === 'all'} onClick={() => set('logic', 'all')} testid="rule-logic-all">{ar ? 'كل الشروط (و)' : 'all (AND)'}</Chip>
                    <Chip on={f.logic === 'any'} onClick={() => set('logic', 'any')} testid="rule-logic-any">{ar ? 'أي شرط (أو)' : 'any (OR)'}</Chip>
                  </div>
                )}
                <ul className="flex flex-col gap-2">
                  {f.conditions.map((c, i) => (
                    <li key={i} className="flex flex-col gap-2 rounded-xl border border-border bg-surface-secondary/40 p-2.5" data-testid={`rule-condition-${i}`}>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface text-text-secondary" aria-hidden>{metricIcon(catalog, c.metric)}</span>
                        <div className="min-w-0 flex-1 basis-40">
                          <ChoiceSelect className={input} value={c.metric} onChange={(e) => setCond(i, { metric: e.target.value, ...(statusMetric(e.target.value) ? { operator: 'eq', value: 'active' } : {}) })} aria-label={ar ? 'المقياس' : 'Metric'} data-testid={`rule-condition-${i}-metric`}>
                            {catalog.metrics.map((m) => <option key={m.key} value={m.key}>{ar ? m.ar : m.en}</option>)}
                          </ChoiceSelect>
                        </div>
                        {statusMetric(c.metric) ? (
                          <span className="flex gap-1">
                            <Chip on={String(c.value) === 'active'} onClick={() => setCond(i, { value: 'active' })}>{ar ? 'نشطة' : 'Active'}</Chip>
                            <Chip on={String(c.value) === 'paused'} onClick={() => setCond(i, { value: 'paused' })}>{ar ? 'متوقفة' : 'Paused'}</Chip>
                          </span>
                        ) : (
                          <span className="flex items-center gap-1">
                            <span className="flex gap-1" role="group" aria-label={ar ? 'المقارنة' : 'Comparison'}>
                              {catalog.operators.map((o) => <Chip key={o} small on={c.operator === o} onClick={() => setCond(i, { operator: o })} label={ar ? OP_WORDS[o].ar : OP_WORDS[o].en}><Num>{OP[o]}</Num></Chip>)}
                            </span>
                            <input className={field} type="number" step="any" dir="ltr" value={c.value} onChange={(e) => setCond(i, { value: e.target.value === '' ? '' : Number(e.target.value) })} aria-label={ar ? 'القيمة' : 'Value'} data-testid={`rule-condition-${i}-value`} />
                          </span>
                        )}
                        <span className="flex flex-wrap gap-1" role="group" aria-label={ar ? 'الفترة' : 'Window'}>
                          {catalog.windows.map((w) => <Chip key={w} small on={c.window_days === w} onClick={() => setCond(i, { window_days: w })}>{w === 1 ? (ar ? 'أمس' : 'Yesterday') : (ar ? days(w, 'ar') : days(w, 'en'))}</Chip>)}
                        </span>
                        <button type="button" disabled={f.conditions.length === 1} onClick={() => setF((x) => ({ ...x, conditions: x.conditions.filter((_, j) => j !== i) }))} aria-label={ar ? 'حذف الشرط' : 'Remove condition'} className="ms-auto rounded-lg p-1.5 text-text-muted hover:text-danger disabled:opacity-40"><Trash2 size={15} /></button>
                      </div>
                      {lacking(c.metric).length > 0 && (
                        <p data-testid={`rule-condition-support-${i}`} className="text-xs text-warning">
                          {ar ? `لم يصل رقم لهذا الشرط خلال آخر ${days(support.data?.days ?? 30, 'ar')} من حسابات: ` : `No figure for this condition arrived from these accounts in the last ${days(support.data?.days ?? 30, 'en')}: `}
                          {lacking(c.metric).map((p) => platformLabel(p, ar)).join(ar ? '، ' : ', ')}
                          {ar ? ' — قد تكون البيانات غير متوفرة أو متأخرة أو غير متاحة لصلاحيات الحساب. الكائنات بلا رقم لا تُقيَّم ولا تُعدّ غير مطابقة.' : ' — the data may be missing, delayed, or not accessible to the account access. Objects with no figure are not judged and are not counted as not matched.'}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
                <button type="button" disabled={f.conditions.length >= 10} onClick={() => setF((x) => ({ ...x, conditions: [...x.conditions, { metric: 'cpa', operator: 'gt', value: 50, window_days: 7 }] }))} className="inline-flex items-center gap-1 self-start text-sm font-semibold text-brand-700 hover:underline" data-testid="rule-add-condition">
                  <Plus size={14} /> {ar ? 'إضافة شرط' : 'Add condition'}
                </button>
              </div>
            </Row>

            <Row icon={<Zap size={16} />} label={ar ? 'الإجراء' : 'Action'} top>
              <div className="flex w-full min-w-0 flex-col gap-2">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5" role="radiogroup" aria-label={ar ? 'الإجراء' : 'Action'} data-testid="rule-action">
                  {catalog.actions.map((a) => {
                    const on = f.action.type === a.key
                    return (
                      <button key={a.key} type="button" role="radio" aria-checked={on} data-testid={`rule-action-${a.key}`}
                        onClick={() => set('action', { type: a.key, percent: a.key.startsWith('budget') ? (f.action.percent ?? 10) : null })}
                        title={a.executable ? undefined : (ar ? 'غير قابل للتنفيذ بعد' : 'Not executable yet')}
                        className={`relative flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-xl border px-2 text-center text-sm font-bold ${on ? `${actionTone(a.key)} border-transparent text-white dark:text-slate-950` : 'border-border bg-surface text-text-primary hover:border-brand-500'} ${a.executable ? '' : 'opacity-70'}`}>
                        {actionIcon(a.key, 20)}
                        <span className="line-clamp-2">{ar ? a.ar : a.en}</span>
                        {waitsForPerson(a.key) && (
                          <span title={ar ? 'بموافقتك دائمًا' : 'Always with your approval'} aria-label={ar ? 'بموافقتك دائمًا' : 'Always with your approval'}
                            className="absolute end-1.5 top-1.5 flex size-5 items-center justify-center rounded-full bg-info/15 text-info"><Lock size={11} aria-hidden /></span>
                        )}
                      </button>
                    )
                  })}
                </div>
                {isBudget && (
                  <label className="flex items-center gap-2 text-sm font-semibold text-text-secondary">
                    {ar ? 'النسبة' : 'Percent'}
                    <input className={field} type="number" min={1} max={50} dir="ltr" value={f.action.percent ?? 10} onChange={(e) => set('action', { ...f.action, percent: Number(e.target.value) })} aria-label={ar ? 'النسبة' : 'Percent'} data-testid="rule-action-percent" />%
                  </label>
                )}
              </div>
            </Row>

            <Row icon={<CalendarClock size={16} />} label={ar ? 'التكرار' : 'Frequency'} testid="rule-frequency">
              {catalog.frequencies.map((k) => (
                <Chip key={k} on={f.schedule.frequency === k} testid={`rule-frequency-${k}`}
                  onClick={() => set('schedule', { ...f.schedule, frequency: k, weekday: k === 'weekly' ? (f.schedule.weekday ?? 0) : null })}>
                  {FREQ_WORDS[k] ? (ar ? FREQ_WORDS[k].ar : FREQ_WORDS[k].en) : k}
                </Chip>
              ))}
            </Row>
            {f.schedule.frequency === 'weekly' && (
              <Row icon={<CalendarClock size={16} />} label={ar ? 'اليوم' : 'Day'} testid="rule-weekday">
                {WEEKDAY_WORDS.map((d, i) => <Chip key={d.en} on={(f.schedule.weekday ?? 0) === i} onClick={() => set('schedule', { ...f.schedule, weekday: i })}>{ar ? d.ar : d.en}</Chip>)}
              </Row>
            )}
            {(f.schedule.frequency === 'daily' || f.schedule.frequency === 'weekly') && (
              <Row icon={<CalendarClock size={16} />} label={ar ? 'الوقت' : 'Time'}>
                <input className={field} type="text" inputMode="numeric" pattern="\d{2}:\d{2}" dir="ltr" value={f.schedule.at ?? '09:00'} onChange={(e) => set('schedule', { ...f.schedule, at: e.target.value })} aria-label={ar ? 'الوقت' : 'Time'} />
              </Row>
            )}

            {/* OPS-V2-RULE-NOTIFY-001 — «يُبلَّغ» of the approved builder: who is told what the rule found and what it did. One stays on. */}
            <Row icon={<Send size={16} />} label={ar ? 'يُبلَّغ' : 'Who is told'} testid="rule-notify">
              {(['me', 'pm', 'finance'] as RuleNotify[]).map((k) => {
                const chosen: RuleNotify[] = f.action.notify?.length ? f.action.notify : ['me']
                const on = chosen.includes(k)
                const words = k === 'me'
                  ? (mine ? { ar: 'أنت', en: 'You' } : { ar: 'صاحب القاعدة', en: 'Who set it' })
                  : k === 'pm' ? { ar: 'مدير المشروع', en: 'Project manager' } : { ar: 'المالية', en: 'Finance' }

                return (
                  <button key={k} type="button" role="checkbox" aria-checked={on} data-testid={`rule-notify-${k}`}
                    disabled={on && chosen.length === 1}
                    onClick={() => set('action', { ...f.action, notify: on ? chosen.filter((x) => x !== k) : [...chosen, k] })}
                    className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold ${on ? 'border-brand-600 bg-brand-600 text-white' : 'border-border bg-surface text-text-primary hover:border-brand-400'} disabled:cursor-default`}>
                    {ar ? words.ar : words.en}
                  </button>
                )
              })}
            </Row>

            <div className="flex flex-col gap-3 border-t border-border pt-3">
              <button type="button" onClick={() => setNarrow((v) => !v)} aria-expanded={narrow} data-testid="rule-narrow"
                className="inline-flex items-center gap-2 self-start text-sm font-semibold text-text-secondary hover:text-text-primary">
                <SlidersHorizontal size={15} aria-hidden /> {ar ? 'تضييق النطاق والضمانات' : 'Narrow the scope and safeguards'}
              </button>
              {narrow && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Pick label={ar ? 'الحسابات الإعلانية' : 'Ad accounts'} all={ar ? 'كل الحسابات' : 'All accounts'} options={accounts.map((a) => ({ id: a.id, name: `${platformLabel(a.provider, ar)} · ${a.name}` }))} value={f.scope.account_ids ?? []} onChange={(v) => setScope('account_ids', v)} testid="rule-accounts" />
                  <Pick label={ar ? 'الحملات' : 'Campaigns'} all={ar ? 'كل الحملات' : 'All campaigns'} options={campaigns.map((c) => ({ id: c.id, name: `${platformLabel(c.provider, ar)} · ${c.name ?? c.id}` }))} value={f.scope.campaign_ids ?? []} onChange={(v) => setScope('campaign_ids', v)} testid="rule-campaigns" />
                  {f.level !== 'campaign' && (
                    <Pick label={ar ? 'المجموعات' : 'Ad groups'} all={ar ? 'كل المجموعات' : 'All ad groups'} options={adSets.map((s) => ({ id: s.id, name: s.name ?? s.id }))} value={f.scope.ad_set_ids ?? []} onChange={(v) => setScope('ad_set_ids', v)} testid="rule-adsets" />
                  )}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <Field label={ar ? 'لا يُحكم قبل إنفاق (كفاية البيانات)' : 'Judge only after spend of (data sufficiency)'}>
                      <input className={input} type="number" min={0} step="any" dir="ltr" value={f.min_spend ?? ''} onChange={(e) => set('min_spend', e.target.value === '' ? null : Number(e.target.value))} placeholder={ar ? 'اختياري' : 'Optional'} data-testid="rule-min-spend" />
                    </Field>
                    <Field label={ar ? 'المدة بين التنبيهات (ساعات)' : 'Cooldown (hours)'}>
                      <input className={input} type="number" min={1} max={720} dir="ltr" value={f.cooldown_hours} onChange={(e) => set('cooldown_hours', Number(e.target.value))} data-testid="rule-cooldown" />
                    </Field>
                    <Field label={ar ? 'المنطقة الزمنية' : 'Time zone'}>
                      <input className={input} dir="ltr" value={f.schedule.timezone ?? 'Asia/Riyadh'} onChange={(e) => set('schedule', { ...f.schedule, timezone: e.target.value })} />
                    </Field>
                  </div>
                </div>
              )}
            </div>

            {save.isError && <p role="alert" className="text-sm text-danger" data-testid="rule-save-error">{toApiError(save.error).message}</p>}
            <div className="flex flex-wrap items-center gap-3 border-t border-border pt-3">
              <div className="flex flex-col gap-1.5">
                <div role="radiogroup" aria-label={ar ? 'وضع التشغيل' : 'Operating mode'} className="flex gap-1 rounded-xl bg-surface-secondary p-1">
                  {(['monitor', 'recommend', 'auto'] as RuleMode[]).map((m) => (
                    <button key={m} type="button" role="radio" aria-checked={f.mode === m} onClick={() => set('mode', m)} data-testid={`rule-mode-${m}`}
                      className={`inline-flex h-10 items-center gap-2 rounded-lg px-3 text-sm font-bold ${f.mode === m ? `bg-surface ${MODE_TONE[m]}` : 'text-text-muted hover:text-text-primary'}`}>
                      {MODE_ICON[m]}{ar ? MODE_WORDS[m].ar : MODE_WORDS[m].en}
                    </button>
                  ))}
                </div>
                <span className="text-xs text-text-secondary" data-testid="rule-mode-hint">{ar ? MODE_WORDS[f.mode].hint_ar : MODE_WORDS[f.mode].hint_en}</span>
              </div>
              <span className="flex-1" />
              <Button type="button" variant="secondary" onClick={onClose}>{ar ? 'إلغاء' : 'Cancel'}</Button>
              <Button type="submit" disabled={save.isPending || f.name.trim() === ''} data-testid="rule-save"><Play size={14} aria-hidden /> {ar ? 'حفظ القاعدة' : 'Save rule'}</Button>
            </div>
          </section>

          <PreviewPanel ar={ar} state={preview} judgeable={judgeable} change={pct ? `${actName} ${pct}` : actName} />
        </div>
      </form>
    </div>
  )
}

/** «لو شُغّلت الآن» — what the rule as it stands would match: counts, then the objects it would change, each with its platform. */
function PreviewPanel({ ar, state, judgeable, change }: { ar: boolean; change: string; state: { data?: { results: DryRunResult[] }; isFetching: boolean; isError: boolean }; judgeable: boolean }) {
  const results = state.data?.results ?? []
  const matched = results.filter((r) => r.matched)
  const unjudged = results.filter((r) => !r.matched && r.status !== 'not_matched')
  const stats = [
    { n: matched.length, t: ar ? 'تطابق الآن' : 'Match now', c: 'text-emerald-300' },
    { n: results.length, t: ar ? 'فُحصت' : 'Judged', c: 'text-white' },
    { n: unjudged.length, t: ar ? 'بلا رقم كافٍ' : 'No figure', c: 'text-amber-300' },
  ]

  return (
    <aside aria-label={ar ? 'لو شُغّلت الآن' : 'If it ran now'} data-testid="rule-preview" aria-busy={state.isFetching}
      className="flex min-w-0 flex-col gap-3 rounded-2xl bg-slate-950 p-4 text-white lg:sticky lg:top-4 lg:self-start">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2 text-base font-bold">
          <span className="flex size-8 items-center justify-center rounded-lg bg-emerald-400 text-slate-950"><Play size={13} aria-hidden /></span>
          {ar ? 'لو شُغّلت الآن' : 'If it ran now'}
        </span>
        <span className="inline-flex h-6 items-center gap-1.5 rounded-full bg-white/10 px-2.5 text-xs font-semibold text-slate-300">
          <CalendarClock size={12} aria-hidden />{ar ? 'أيام مكتملة حتى أمس' : 'Complete days to yesterday'}
        </span>
      </div>
      {!judgeable ? (
        <p className="text-sm text-slate-300">{ar ? 'أكمل قيمة كل شرط ليُفحص.' : 'Fill each condition\u2019s value to judge it.'}</p>
      ) : state.isError ? (
        <p className="text-sm text-amber-300" data-testid="rule-preview-error">{ar ? 'تعذّر الفحص الآن.' : 'Could not judge it now.'}</p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2" data-testid="rule-preview-stats">
            {stats.map((x) => (
              <span key={x.t} className="flex flex-col gap-0.5 rounded-xl bg-white/5 px-3 py-2.5">
                <Num className={`text-2xl font-bold ${x.c}`}>{state.data ? x.n : '—'}</Num>
                <span className="text-xs font-semibold text-slate-400">{x.t}</span>
              </span>
            ))}
          </div>
          <ul className="flex min-h-0 flex-1 flex-col gap-1.5" data-testid="rule-preview-list">
            {matched.slice(0, 8).map((r) => (
              <li key={`${r.provider}-${r.external_id}`} className="flex min-w-0 items-center gap-2 rounded-xl bg-white/5 px-2.5 py-2">
                <ProviderMark provider={r.provider} size={18} />
                <span className="min-w-0 flex-1 truncate text-sm font-semibold" title={r.name ?? r.external_id}><bdi>{r.name ?? r.external_id}</bdi></span>
                <span className="shrink-0 rounded-full bg-white/10 px-2 py-0.5 text-xs font-bold text-emerald-300">{change}</span>
              </li>
            ))}
            {matched.length > 8 && <li className="px-1 text-xs font-semibold text-slate-400">{ar ? `و${matched.length - 8} أخرى` : `and ${matched.length - 8} more`}</li>}
            {state.data && matched.length === 0 && <li className="rounded-xl border border-dashed border-white/20 px-3 py-4 text-center text-sm text-slate-300">{ar ? 'لا شيء يطابق الآن — لن يتغير شيء' : 'Nothing matches now — nothing would change'}</li>}
          </ul>
        </>
      )}
    </aside>
  )
}

/** A choice row of the approved builder: its icon and name, then the choices pressed in place. */
function Row({ icon, label, children, testid, title, top = false }: { icon: ReactNode; label: string; children: ReactNode; testid?: string; title?: string; top?: boolean }) {
  return (
    <div className={`flex flex-col gap-2 sm:flex-row sm:gap-3 ${top ? 'sm:items-start' : 'sm:items-center'}`} data-testid={testid} title={title}>
      <span className="flex shrink-0 items-center gap-2 text-sm font-bold text-text-primary sm:w-28">
        <span className="flex size-8 items-center justify-center rounded-lg bg-surface-secondary text-text-secondary" aria-hidden>{icon}</span>{label}
      </span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">{children}</div>
    </div>
  )
}

function catalogWord(catalog: Catalog, key: string, ar: boolean): string {
  const m = catalog.metrics.find((x) => x.key === key)
  return m ? (ar ? m.ar : m.en) : key
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block min-w-0 space-y-1"><span className="text-xs font-semibold text-text-secondary">{label}</span>{children}</label>
}

/** RULES-OBJECTIVE-SCOPE-001 — the words for each objective family (the product's one vocabulary). */
const OBJECTIVE_WORDS: Record<string, { ar: string; en: string }> = {
  sales: { ar: 'مبيعات', en: 'Sales' }, leads: { ar: 'عملاء محتملون', en: 'Leads' }, traffic: { ar: 'زيارات', en: 'Traffic' },
  awareness: { ar: 'وعي', en: 'Awareness' }, engagement: { ar: 'تفاعل', en: 'Engagement' }, video: { ar: 'مشاهدات فيديو', en: 'Video views' },
  app: { ar: 'تثبيت تطبيق', en: 'App installs' }, unknown: { ar: 'غير مصنّف', en: 'Unclassified' },
}

function Chip({ on, onClick, children, testid, label, small = false }: { on: boolean; onClick: () => void; children: React.ReactNode; testid?: string; label?: string; small?: boolean }) {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onClick} data-testid={testid} aria-label={label}
      className={`inline-flex items-center gap-1.5 rounded-full border font-semibold ${small ? 'h-8 px-2.5 text-xs' : 'h-9 px-3.5 text-sm'} ${on ? 'border-brand-600 bg-brand-600 text-white' : 'border-border bg-surface text-text-primary hover:border-brand-400'}`}>
      {children}
    </button>
  )
}

/** A multi-select as a short checklist: nothing ticked means «all», which is said rather than implied. */
function Pick({ label, all, options, value, onChange, testid }: { label: string; all: string; options: Array<{ id: string; name: string }>; value: string[]; onChange: (v: string[]) => void; testid: string }) {
  const [q, setQ] = useState('')
  const shown = options.filter((o) => o.name.toLowerCase().includes(q.toLowerCase())).slice(0, 200)
  return (
    <div className="space-y-1" data-testid={testid}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-text-secondary">{label}</span>
        <span className="text-[11px] text-text-muted">{value.length === 0 ? all : `${value.length} / ${options.length}`}</span>
      </div>
      {options.length > 8 && <input className={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="…" aria-label={label} />}
      <ul className="max-h-36 space-y-0.5 overflow-y-auto rounded-lg border border-border p-1.5">
        {shown.length === 0 && <li className="px-1 text-xs text-text-muted">—</li>}
        {shown.map((o) => (
          <li key={o.id}>
            <label className="flex items-center gap-2 rounded px-1 py-0.5 text-sm hover:bg-surface-hover">
              <input type="checkbox" className="h-3.5 w-3.5 accent-brand-600" checked={value.includes(o.id)} onChange={(e) => onChange(e.target.checked ? [...value, o.id] : value.filter((x) => x !== o.id))} />
              <span className="min-w-0 truncate">{o.name}</span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  )
}
