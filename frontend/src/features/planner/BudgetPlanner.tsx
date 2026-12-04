import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import {
  ArrowLeft, ArrowRight, BarChart3, Building2, Check, Coffee, Copy, Download, Eye, GraduationCap, Heart, Home,
  MapPin, MessageCircle, MousePointerClick, PencilLine, Shirt, ShoppingBag, ShoppingCart, Smartphone, Sparkles, Ticket,
  Users, UtensilsCrossed, } from 'lucide-react'
import { PlatformMark } from '@/components/brand/PlatformMark'
import { ratio } from '@/features/analytics/format'
import { days } from '@/lib/counted'
import {
  INDUSTRIES, LEVELS, OBJECTIVES, PLATFORMS, MAX_SECOND_SHARE, MIN_SECOND_SHARE, compact, computeGoals, defaultSplit, fromCurrency, money, toCurrency,
  type Currency, type Industry, type Level, type LevelPlan, type Mode, type Objective, type Platform, type PlanInput,
} from './engine'
import { INDUSTRY_COPY, LEVEL_COPY, OBJECTIVE_COPY, PLATFORM_COPY, PLAN_NOTE, SEASON_COPY } from './copy'
import { PlanPrint, printPlan } from './PlanPrint'

/**
 * BUDGET-PLANNER-001 / BUDGET-PLANNER-STEPS-001 — «حاسبة الميزانية».
 *
 * Owner 2026-12-03: the guided questions were right, but he could not tell what was an input, what was required and
 * what was the answer. So: numbered steps, each one marked «مدخل · إلزامي» or «مدخل · اختياري» (a required step cannot
 * be passed empty); then one page marked «المخرجات» — the answer in a highlighted box, the figures as tiles, and the
 * «Total Paid Media Plan» table in the shape of his own sheet (platform, budget, CPA, CPM, impressions, clicks, result)
 * with the note under it. Above the outputs, the inputs he gave as chips that take him back to their step.
 */

export interface PlannerIdentity {
  /** The logo printed on the PDF (workspace logo inside the product, the visitor's own on the public page). */
  logoUrl?: string | null
  /** Who exports the file. */
  exporter?: string | null
  /** Agency or company name for the PDF header. */
  org?: string | null
}

const OBJECTIVE_ICON: Record<Objective, LucideIcon> = {
  awareness: Eye, traffic: MousePointerClick, leads: MessageCircle, sales: ShoppingCart, app_install: Smartphone, followers: Users, branches: MapPin,
}
const INDUSTRY_ICON: Record<Industry, LucideIcon> = {
  general: ShoppingBag, food: UtensilsCrossed, coffee: Coffee, fashion: Shirt, perfume: Sparkles, real_estate: Home,
  education: GraduationCap, events: Ticket, charity: Heart, apps: Smartphone, b2b: Building2,
}
const LEVEL_TONE: Record<Level, string> = {
  conservative: 'border-text-secondary text-text-primary',
  expected: 'border-brand-gold text-brand-gold',
  ambitious: 'border-warning text-warning',
}

type Step = 0 | 1 | 2 | 3 | 4
const RESULT: Step = 4

interface State {
  objective: Objective | null
  /** BUDGET-PLANNER-TWO-GOALS-001 — an optional second goal and the share of the money it takes. */
  second: Objective | null
  share: number
  industry: Industry | null
  currency: Currency
  mode: Mode
  amount: number
  target: number
  aov: number
  margin: number
  start: string
  end: string
  level: Level
  split: Partial<Record<Platform, number>>
  /** The user's own cost per result, in the chosen currency; empty = the default read from real campaigns. */
  cost: Partial<Record<Platform, number>>
}

const iso = (d: Date) => d.toISOString().slice(0, 10)
function nextMonth(): [string, string] {
  const now = new Date()
  return [
    iso(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1))),
    iso(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 2, 0))),
  ]
}

/** The calculation lives in the address, so «نسخ الرابط» hands over exactly what is on screen. */
function fromQuery(initial?: { objective?: Objective; aov?: number; margin?: number }): { state: State; complete: boolean } {
  const [s, e] = nextMonth()
  const q = typeof window === 'undefined' ? new URLSearchParams() : new URLSearchParams(window.location.search)
  const pick = <T extends string>(key: string, allowed: readonly T[]): T | null => {
    const v = q.get(key) as T | null
    return v && allowed.includes(v) ? v : null
  }
  const num = (key: string, fallback: number) => {
    const n = Number(q.get(key))
    return q.has(key) && Number.isFinite(n) && n >= 0 ? n : fallback
  }
  const objective = pick('objective', OBJECTIVES) ?? initial?.objective ?? null
  const industry = pick('industry', INDUSTRIES)
  const second0 = pick('objective2', OBJECTIVES)
  const split: Partial<Record<Platform, number>> = {}
  const cost: Partial<Record<Platform, number>> = {}
  let anySplit = false
  for (const p of PLATFORMS) {
    if (q.has(`p_${p}`)) { split[p] = num(`p_${p}`, 0); anySplit = true }
    if (q.has(`c_${p}`)) cost[p] = num(`c_${p}`, 0)
  }
  const state: State = {
    objective,
    second: second0 && second0 !== objective ? second0 : null,
    share: Math.min(MAX_SECOND_SHARE, Math.max(MIN_SECOND_SHARE, num('share', 30))),
    industry,
    currency: q.get('currency') === 'USD' ? 'USD' : 'SAR',
    mode: pick('mode', ['budget', 'target'] as const) ?? 'budget',
    amount: num('amount', 30000),
    target: num('target', 500),
    aov: num('aov', initial?.aov ?? 250),
    margin: num('margin', initial?.margin ?? 30),
    start: q.get('start') ?? s,
    end: q.get('end') ?? e,
    level: pick('level', LEVELS) ?? 'expected',
    split: anySplit ? split : objective ? defaultSplit(objective) : {},
    cost,
  }
  return { state, complete: !!(objective && industry && (q.has('amount') || q.has('target'))) }
}

function toQuery(s: State): string {
  const q = new URLSearchParams({
    currency: s.currency, mode: s.mode, amount: String(s.amount), target: String(s.target),
    aov: String(s.aov), margin: String(s.margin), start: s.start, end: s.end, level: s.level,
  })
  if (s.objective) q.set('objective', s.objective)
  if (s.second && s.second !== s.objective) { q.set('objective2', s.second); q.set('share', String(s.share)) }
  if (s.industry) q.set('industry', s.industry)
  for (const p of PLATFORMS) {
    if ((s.split[p] ?? 0) > 0) q.set(`p_${p}`, String(s.split[p]))
    if ((s.cost[p] ?? 0) > 0) q.set(`c_${p}`, String(s.cost[p]))
  }
  return q.toString()
}

export function BudgetPlanner({ ar, identity, identityEditor, initial, testid = 'budget-planner' }: {
  ar: boolean
  /** Kept for callers of the first version; the calculator always walks the steps now. */
  guidedDefault?: boolean
  identity?: PlannerIdentity
  /** Public page only: the visitor's own logo and name for the PDF. */
  identityEditor?: ReactNode
  /** Values handed over by a quick tool (`?objective=sales&aov=250&margin=30`). */
  initial?: { objective?: Objective; aov?: number; margin?: number }
  testid?: string
}) {
  const [{ state: start0, complete }] = useState(() => fromQuery(initial))
  const [s, setS] = useState<State>(start0)
  const [step, setStep] = useState<Step>(complete ? RESULT : 0)
  const [copied, setCopied] = useState(false)
  /** The address shown to select by hand when the browser refuses the clipboard. */
  const [manual, setManual] = useState<string | null>(null)
  const set = <K extends keyof State>(k: K, v: State[K]) => setS((x) => ({ ...x, [k]: v }))
  const t = (a: string, e: string) => (ar ? a : e)

  useEffect(() => {
    if (typeof window === 'undefined') return
    window.history.replaceState(window.history.state, '', `${window.location.pathname}?${toQuery(s)}`)
  }, [s])

  const objective: Objective = s.objective ?? 'sales'
  const industry: Industry = s.industry ?? 'general'
  const fixed: Partial<Record<Platform, number>> = {}
  for (const p of PLATFORMS) if ((s.cost[p] ?? 0) > 0) fixed[p] = fromCurrency(s.cost[p] as number, s.currency)
  const input: PlanInput = {
    objective, industry, mode: s.mode, budget: fromCurrency(s.amount, s.currency), target: s.target, split: s.split,
    start: s.start, end: s.end, aov: fromCurrency(s.aov, s.currency), margin: s.margin / 100, fixed,
  }
  const second = s.second && s.second !== objective ? { objective: s.second, share: s.share } : null
  const goals = useMemo(() => computeGoals(input, second, s.level), [JSON.stringify(input), JSON.stringify(second), s.level]) // eslint-disable-line react-hooks/exhaustive-deps
  const plan = goals.first
  const plan2 = goals.second
  const p = plan.levels[s.level]
  const obj = OBJECTIVE_COPY[objective]
  const unit = ar ? obj.unitAr : obj.unitEn
  const costLabel = ar ? obj.costAr : obj.costEn
  const mark = s.currency === 'SAR' ? t('بالريال', 'in SAR') : t('بالدولار', 'in USD')
  const splitTotal = PLATFORMS.reduce((x, k) => x + (s.split[k] ?? 0), 0)
  /** Cost per result; awareness is priced per thousand impressions. */
  const perResult = (budget: number, results: number) => (results > 0 ? (objective === 'awareness' ? (budget / results) * 1000 : budget / results) : null)
  const cpr = perResult(p.budget, p.results.base)

  const steps: { title: string; required: boolean; ok: boolean }[] = [
    { title: t('نشاطك', 'Your business'), required: true, ok: !!s.industry },
    { title: t('هدف الحملة', 'Campaign goal'), required: true, ok: !!s.objective },
    { title: t('الميزانية والفترة', 'Budget and dates'), required: true, ok: (s.mode === 'budget' ? s.amount : s.target) > 0 && s.end >= s.start },
    { title: t('المنصات والتكلفة', 'Platforms and cost'), required: false, ok: splitTotal > 0 },
  ]
  const canGo = (to: Step) => steps.slice(0, Math.min(to, steps.length)).every((x) => x.ok)

  const switchCurrency = (c: Currency) => {
    if (c === s.currency) return
    // The same money read in the other currency — never a different budget.
    const conv = (v: number) => Math.round(toCurrency(fromCurrency(v, s.currency), c) * 100) / 100
    setS((x) => ({
      ...x, currency: c, amount: Math.round(conv(x.amount)), aov: Math.round(conv(x.aov)),
      cost: Object.fromEntries(Object.entries(x.cost).map(([k, v]) => [k, conv(v as number)])),
    }))
  }
  const pickObjective = (o: Objective) => setS((x) => ({ ...x, objective: o, second: x.second === o ? null : x.second, split: defaultSplit(o), cost: {} }))
  const pickSecond = (o: Objective) => setS((x) => ({ ...x, second: x.second === o ? null : o }))

  const copyLink = async () => {
    const url = `${window.location.origin}${window.location.pathname}?${toQuery(s)}`
    try { await navigator.clipboard.writeText(url) } catch { setManual(url); return }
    setManual(null)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 2000)
  }

  const stepper = [...steps.map((x) => x.title), t('المخرجات', 'Outputs')]

  return (
    <div className="space-y-4" data-testid={testid} data-currency={s.currency}>
      {/* ── the steps, then the outputs ─────────────────────────────────────────── */}
      <div data-testid={`${testid}-steps`}>
        {/* A thin progress line, the step names under it — the form's place, not a row of cards. */}
        <div className="h-0.5 w-full overflow-hidden rounded-full bg-border">
          <div className={`h-full rounded-full transition-all bg-brand-gold`}
            style={{ width: `${((step + 1) / stepper.length) * 100}%` }} />
        </div>
        <ol className="mt-1.5 flex justify-between gap-1">
          {stepper.map((title, i) => {
            const here = i === step
            const done = i < step
            return (
              <li key={title} className="min-w-0">
                <button type="button" disabled={!canGo(i as Step)} onClick={() => setStep(i as Step)} data-testid={`${testid}-step-${i}`}
                  aria-current={here ? 'step' : undefined}
                  className={`truncate text-xs transition disabled:opacity-40 ${here ? 'font-bold text-brand-gold' : done ? 'text-text-primary' : 'text-text-secondary'}`}>
                  {done && <Check className="me-0.5 inline h-3 w-3" aria-hidden />}{title}
                </button>
              </li>
            )
          })}
        </ol>
      </div>

      {step < RESULT ? (
        <section className="rounded-2xl border border-border bg-surface p-5" data-testid={`${testid}-inputs`}>
          <header className="mb-4 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-secondary px-2.5 py-1 text-xs font-bold text-text-secondary">
              <PencilLine className="h-3.5 w-3.5" aria-hidden />{t('مدخل', 'Input')}
            </span>
            <span data-testid={`${testid}-required`}
              className={`rounded-full px-2.5 py-1 text-xs font-bold ${steps[step].required ? 'bg-danger-soft text-danger' : 'bg-surface-secondary text-text-secondary'}`}>
              {steps[step].required ? t('إلزامي', 'Required') : t('اختياري', 'Optional')}
            </span>
            <h2 className="text-base font-bold">{steps[step].title}</h2>
          </header>

          {step === 0 && (
            <Choices>
              {INDUSTRIES.map((i) => (
                <ChoiceCard key={i} icon={INDUSTRY_ICON[i]} label={ar ? INDUSTRY_COPY[i].ar : INDUSTRY_COPY[i].en} selected={s.industry === i}
                  testid={`${testid}-industry-${i}`} onClick={() => set('industry', i)} />
              ))}
            </Choices>
          )}

          {step === 1 && (
            <Choices>
              {OBJECTIVES.map((o) => (
                <ChoiceCard key={o} icon={OBJECTIVE_ICON[o]} label={ar ? OBJECTIVE_COPY[o].ar : OBJECTIVE_COPY[o].en}
                  hint={ar ? OBJECTIVE_COPY[o].plainAr : OBJECTIVE_COPY[o].plainEn} selected={s.objective === o}
                  testid={`${testid}-objective-${o}`} onClick={() => pickObjective(o)} />
              ))}
            </Choices>
          )}

          {step === 1 && s.objective && (
            <div className="mt-5 space-y-3 border-t border-border pt-4" data-testid={`${testid}-second`}>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold">{t('هدف ثانٍ', 'A second goal')}</h3>
                <span className="rounded-full bg-surface-secondary px-2.5 py-1 text-xs font-bold text-text-secondary">{t('اختياري', 'Optional')}</span>
              </div>
              <Choices>
                {OBJECTIVES.filter((o) => o !== s.objective).map((o) => (
                  <ChoiceCard key={o} icon={OBJECTIVE_ICON[o]} label={ar ? OBJECTIVE_COPY[o].ar : OBJECTIVE_COPY[o].en}
                    hint={ar ? OBJECTIVE_COPY[o].plainAr : OBJECTIVE_COPY[o].plainEn} selected={s.second === o}
                    testid={`${testid}-second-${o}`} onClick={() => pickSecond(o)} />
                ))}
              </Choices>
              {s.second && (
                <Field label={t(`نسبة «${OBJECTIVE_COPY[s.second].ar}» من الميزانية %`, `Share of the budget for “${OBJECTIVE_COPY[s.second].en}” %`)}>
                  <input type="number" min={MIN_SECOND_SHARE} max={MAX_SECOND_SHARE} step={5} value={s.share} data-testid={`${testid}-share`}
                    onChange={(e) => set('share', Math.min(MAX_SECOND_SHARE, Math.max(MIN_SECOND_SHARE, Number(e.target.value) || MIN_SECOND_SHARE)))}
                    className={`${CONTROL} tabular-nums`} />
                </Field>
              )}
            </div>
          )}

          {step === 2 && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label={t('العملة', 'Currency')} required>
                <Segmented testid={`${testid}-currency`} value={s.currency} onChange={(c) => switchCurrency(c as Currency)}
                  items={[{ key: 'SAR', label: t('ريال سعودي', 'Saudi riyal') }, { key: 'USD', label: t('دولار أمريكي', 'US dollar') }]} />
              </Field>
              <Field label={t('ماذا تعرف؟', 'What do you know?')} required>
                <Segmented testid={`${testid}-mode`} value={s.mode} onChange={(m) => set('mode', m as Mode)}
                  items={[{ key: 'budget', label: t('ميزانيتي', 'My budget') }, { key: 'target', label: t('النتيجة التي أريدها', 'The result I want') }]} />
              </Field>
              {s.mode === 'budget' ? (
                <Field label={t('الميزانية', 'Budget') + ' · ' + mark} required>
                  <NumberInput value={s.amount} onChange={(n) => set('amount', n)} testid={`${testid}-amount`} big />
                </Field>
              ) : (
                <Field label={t('عدد النتائج المطلوبة', 'Results wanted') + ' · ' + unit} required>
                  <NumberInput value={s.target} onChange={(n) => set('target', n)} testid={`${testid}-amount`} big />
                </Field>
              )}
              <div className="grid grid-cols-2 gap-3">
                <Field label={t('من', 'From')} required>
                  <input type="date" value={s.start} onChange={(e) => set('start', e.target.value)} data-testid={`${testid}-start`} className={CONTROL} />
                </Field>
                <Field label={t('إلى', 'To')} required>
                  <input type="date" value={s.end} min={s.start} onChange={(e) => set('end', e.target.value)} data-testid={`${testid}-end`} className={CONTROL} />
                </Field>
              </div>
              {objective === 'sales' && (
                <>
                  <Field label={t('متوسط قيمة الطلب', 'Average order value') + ' · ' + mark}>
                    <NumberInput value={s.aov} onChange={(n) => set('aov', n)} testid={`${testid}-aov`} />
                  </Field>
                  <Field label={t('هامش الربح', 'Profit margin') + ' %'}>
                    <NumberInput value={s.margin} onChange={(n) => set('margin', Math.min(100, n))} testid={`${testid}-margin`} />
                  </Field>
                </>
              )}
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="space-y-1.5" data-testid={`${testid}-split`}>
                <div className="grid grid-cols-[minmax(0,1fr)_5rem_7rem] gap-2 text-xs font-semibold text-text-secondary">
                  <span>{t('المنصة', 'Platform')}</span><span>{t('النسبة', 'Share')} %</span><span className="truncate">{costLabel}</span>
                </div>
                {PLATFORMS.map((k) => {
                  const on = (s.split[k] ?? 0) > 0
                  const row = p.platforms.find((r) => r.platform === k)
                  const def = row ? perResult(row.budget, row.results.base) : null
                  return (
                    <div key={k} className={`grid grid-cols-[minmax(0,1fr)_5rem_7rem] items-center gap-2 ${on ? '' : 'opacity-60'}`}>
                      <span className="flex min-w-0 items-center gap-2 text-sm font-semibold"><PlatformMark platform={k} size={18} /><span className="truncate">{ar ? PLATFORM_COPY[k].ar : PLATFORM_COPY[k].en}</span></span>
                      <input type="number" min={0} max={100} step={5} value={s.split[k] ?? 0} aria-label={`${PLATFORM_COPY[k].en} %`}
                        data-testid={`${testid}-split-${k}`}
                        onChange={(e) => set('split', { ...s.split, [k]: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })}
                        className={`${SMALL} tabular-nums`} />
                      <input type="number" min={0} step="any" value={s.cost[k] ?? ''} disabled={!on}
                        placeholder={def ? String(Math.round(toCurrency(def, s.currency) * 100) / 100) : '—'}
                        aria-label={`${PLATFORM_COPY[k].en} cost`} data-testid={`${testid}-cost-${k}`}
                        onChange={(e) => {
                          const n = Number(e.target.value)
                          const next = { ...s.cost }
                          if (e.target.value === '' || !(n > 0)) delete next[k]; else next[k] = n
                          set('cost', next)
                        }}
                        className={`${SMALL} tabular-nums`} />
                    </div>
                  )
                })}
                {splitTotal !== 100 && splitTotal > 0 && (
                  <div className="text-xs text-warning" data-testid={`${testid}-split-total`}>
                    {t('مجموع النسب', 'Shares total')} <bdi dir="ltr">{splitTotal}%</bdi> — {t('تُوزَّع بالتناسب', 'split proportionally')}
                  </div>
                )}
              </div>
              <Field label={t('مستوى التقدير', 'Estimate level')}>
                <div className="grid grid-cols-3 gap-2" data-testid={`${testid}-level`}>
                  {LEVELS.map((l) => (
                    <button key={l} type="button" onClick={() => set('level', l)} aria-pressed={s.level === l} data-testid={`${testid}-level-${l}`}
                      className={`rounded-2xl border-2 px-2 py-2 text-center transition ${s.level === l ? LEVEL_TONE[l] : 'border-border text-text-secondary'}`}>
                      <div className="text-sm font-bold">{ar ? LEVEL_COPY[l].ar : LEVEL_COPY[l].en}</div>
                      <div className="text-xs">{ar ? LEVEL_COPY[l].riskAr : LEVEL_COPY[l].riskEn}</div>
                    </button>
                  ))}
                </div>
              </Field>
            </div>
          )}

          <footer className="mt-5 flex items-center justify-between gap-2">
            <button type="button" disabled={step === 0} onClick={() => setStep((step - 1) as Step)} data-testid={`${testid}-back`}
              className="inline-flex items-center gap-1.5 rounded-[10px] border border-border px-4 py-2 text-sm font-semibold disabled:opacity-40">
              {ar ? <ArrowRight className="h-4 w-4" aria-hidden /> : <ArrowLeft className="h-4 w-4" aria-hidden />}{t('السابق', 'Back')}
            </button>
            <button type="button" disabled={!steps[step].ok && steps[step].required} onClick={() => setStep((step + 1) as Step)} data-testid={`${testid}-next`}
              className={`inline-flex items-center gap-1.5 rounded-[10px] px-4 py-2 text-sm font-semibold text-background disabled:opacity-40 bg-brand-gold`}>
              {step === 3 ? t('احسب المخرجات', 'Show the outputs') : t('التالي', 'Next')}
              {step === 3 ? <BarChart3 className="h-4 w-4" aria-hidden /> : ar ? <ArrowLeft className="h-4 w-4" aria-hidden /> : <ArrowRight className="h-4 w-4" aria-hidden />}
            </button>
          </footer>
        </section>
      ) : (
        <section className="space-y-4 rounded-2xl border border-border bg-surface p-5" data-testid={`${testid}-result`}>
          {/* Read like the PDF: one line saying what was asked, four even figures, then the table. */}
          <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-border pb-3">
            <h2 className="text-base font-bold">{t('خطة الإعلانات المدفوعة', 'Paid media plan')}</h2>
            <button type="button" onClick={() => setStep(0)} data-testid={`${testid}-given`}
              className="text-xs text-text-secondary hover:text-brand-gold">
              {ar ? INDUSTRY_COPY[industry].ar : INDUSTRY_COPY[industry].en} · {ar ? obj.ar : obj.en}{s.second && plan2 ? ` + ${ar ? OBJECTIVE_COPY[s.second].ar : OBJECTIVE_COPY[s.second].en}` : ''} · {days(plan.days, ar ? 'ar' : 'en')} · {ar ? LEVEL_COPY[s.level].ar : LEVEL_COPY[s.level].en}
            </button>
          </header>

          <div className="grid grid-cols-2 gap-2 md:grid-cols-4" data-testid={`${testid}-tiles`}>
            <Tile dark label={t('إجمالي الميزانية', 'Total budget')} value={money(goals.total, s.currency)} />
            <Tile label={`${t('المتوقع', 'Expected')} · ${unit}`} value={compact(p.results.base)} testid={`${testid}-headline`}
              sub={`${compact(p.results.low)} – ${compact(p.results.high)}`} />
            <Tile label={costLabel} value={cpr === null ? '—' : money(cpr, s.currency)} />
            {p.roas !== null
              ? <Tile label={t('معدل العائد', 'ROAS')} value={ratio(p.roas)} />
              : <Tile label={t('الميزانية اليومية', 'Daily budget')} value={money(p.budget / plan.days, s.currency)} />}
          </div>

          {plan.season.seasons.length > 0 && (
            <div className="rounded-[10px] bg-warning-soft px-3 py-2 text-xs font-semibold text-warning" data-testid={`${testid}-seasons`}>
              {t('الفترة تشمل', 'The period includes')} {plan.season.seasons.map((x) => (ar ? SEASON_COPY[x].ar : SEASON_COPY[x].en)).join(t('، ', ', '))}
              {' · '}<bdi dir="ltr">{plan.season.factor >= 1 ? '+' : ''}{Math.round((plan.season.factor - 1) * 100)}%</bdi> {t('على التكلفة', 'on cost')}
            </div>
          )}

          {plan2 && s.second && (
            <h3 className="text-sm font-bold" data-testid={`${testid}-first-title`}>
              {t('الهدف الأول', 'First goal')} · {ar ? obj.ar : obj.en} · <bdi dir="ltr">{money(p.budget, s.currency)}</bdi>
            </h3>
          )}
          <PlanTable ar={ar} p={p} objective={objective} currency={s.currency} testid={testid} />

          {plan2 && s.second && (
            <>
              <h3 className="text-sm font-bold" data-testid={`${testid}-second-title`}>
                {t('الهدف الثاني', 'Second goal')} · {ar ? OBJECTIVE_COPY[s.second].ar : OBJECTIVE_COPY[s.second].en} · <bdi dir="ltr">{money(plan2.levels[s.level].budget, s.currency)}</bdi>
                {' · '}{t('المتوقع', 'Expected')} {ar ? OBJECTIVE_COPY[s.second].unitAr : OBJECTIVE_COPY[s.second].unitEn} <bdi dir="ltr">{compact(plan2.levels[s.level].results.base)}</bdi>
              </h3>
              <PlanTable ar={ar} p={plan2.levels[s.level]} objective={s.second} currency={s.currency} testid={`${testid}-b`} />
            </>
          )}

          {identityEditor}

          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={printPlan} data-testid={`${testid}-pdf`}
              className="inline-flex items-center gap-2 rounded-[10px] bg-brand-gold px-4 py-2 text-sm font-semibold text-background">
              <Download className="h-4 w-4" aria-hidden />{t('حفظ PDF', 'Save PDF')}
            </button>
            <button type="button" onClick={copyLink} data-testid={`${testid}-copy`}
              className="inline-flex items-center gap-2 rounded-[10px] border border-border px-4 py-2 text-sm font-semibold">
              {copied ? <Check className="h-4 w-4 text-brand-gold" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
              {copied ? t('تم النسخ', 'Copied') : t('نسخ الرابط', 'Copy link')}
            </button>
            <button type="button" onClick={() => setStep(2)} data-testid={`${testid}-edit`}
              className="inline-flex items-center gap-2 rounded-[10px] border border-border px-4 py-2 text-sm font-semibold">
              <PencilLine className="h-4 w-4" aria-hidden />{t('تعديل المدخلات', 'Edit the inputs')}
            </button>
          </div>
          {manual && (
            <input readOnly value={manual} onFocus={(e) => e.currentTarget.select()} aria-label={t('الرابط', 'The link')}
              data-testid={`${testid}-link`} className={CONTROL} />
          )}
        </section>
      )}

      <PlanPrint ar={ar} plan={plan} second={plan2 && s.second ? { plan: plan2, objective: s.second } : null} total={goals.total} level={s.level} currency={s.currency} objective={objective} industry={industry}
        mode={s.mode} start={s.start} end={s.end} identity={identity} />
    </div>
  )
}


/** The «Total Paid Media Plan» table of one goal. */
function PlanTable({ ar, p, objective, currency, testid }: { ar: boolean; p: LevelPlan; objective: Objective; currency: Currency; testid: string }) {
  const t = (a: string, e: string) => (ar ? a : e)
  const obj = OBJECTIVE_COPY[objective]
  const unit = ar ? obj.unitAr : obj.unitEn
  const costLabel = ar ? obj.costAr : obj.costEn
  const impressions = p.platforms.reduce((x, r) => x + r.impressions, 0)
  const clicks = p.platforms.reduce((x, r) => x + r.clicks, 0)
  const perResult = (budget: number, results: number) => (results > 0 ? (objective === 'awareness' ? (budget / results) * 1000 : budget / results) : null)
  const cpm = (budget: number, imp: number) => (imp > 0 ? (budget / imp) * 1000 : null)
  const cpr = perResult(p.budget, p.results.base)
  const allCpm = cpm(p.budget, impressions)
  return (
          <div className="overflow-hidden rounded-2xl border border-border" data-testid={`${testid}-plan`}>
            <div className="border-b border-border bg-surface-secondary px-4 py-2 text-center text-sm font-bold tracking-wide text-brand-gold">Total Paid Media Plan</div>
            <div className="overflow-x-auto">
              <table className="w-full whitespace-nowrap text-sm tabular-nums">
                <thead className="bg-surface-secondary text-xs font-bold text-text-secondary">
                  <tr>
                    <th className="px-3 py-2 text-start">{t('المنصة', 'Platform')}</th>
                    <th className="px-3 py-2 text-end">{t('الميزانية التقديرية', 'Est. Budget')}</th>
                    <th className="px-3 py-2 text-end">{costLabel}</th>
                    <th className="px-3 py-2 text-end">{t('لكل ألف ظهور', 'CPM')}</th>
                    <th className="px-3 py-2 text-end">{t('الظهور التقديري', 'Est. Impressions')}</th>
                    <th className="px-3 py-2 text-end">{t('النقرات التقديرية', 'Est. Clicks')}</th>
                    <th className="px-3 py-2 text-end">{unit}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {p.platforms.map((r) => {
                    const c = perResult(r.budget, r.results.base)
                    const m = cpm(r.budget, r.impressions)
                    return (
                      <tr key={r.platform}>
                        <td className="px-3 py-2"><span className="flex items-center gap-2"><PlatformMark platform={r.platform} size={16} />{ar ? PLATFORM_COPY[r.platform].ar : PLATFORM_COPY[r.platform].en}</span></td>
                        <td className="px-3 py-2 text-end"><bdi dir="ltr">{money(r.budget, currency)}</bdi></td>
                        <td className="px-3 py-2 text-end"><bdi dir="ltr">{c === null ? '—' : money(c, currency)}</bdi></td>
                        <td className="px-3 py-2 text-end"><bdi dir="ltr">{m === null ? '—' : money(m, currency)}</bdi></td>
                        <td className="px-3 py-2 text-end"><bdi dir="ltr">{compact(r.impressions)}</bdi></td>
                        <td className="px-3 py-2 text-end"><bdi dir="ltr">{compact(r.clicks)}</bdi></td>
                        <td className="px-3 py-2 text-end font-bold"><bdi dir="ltr">{compact(r.results.base)}</bdi></td>
                      </tr>
                    )
                  })}
                </tbody>
                <tfoot className="bg-surface-secondary font-bold" data-testid={`${testid}-plan-total`}>
                  <tr>
                    <td className="px-3 py-2">{t('الإجمالي', 'Total Platform')}</td>
                    <td className="px-3 py-2 text-end"><bdi dir="ltr">{money(p.budget, currency)}</bdi></td>
                    <td className="px-3 py-2 text-end"><bdi dir="ltr">{cpr === null ? '—' : money(cpr, currency)}</bdi></td>
                    <td className="px-3 py-2 text-end"><bdi dir="ltr">{allCpm === null ? '—' : money(allCpm, currency)}</bdi></td>
                    <td className="px-3 py-2 text-end"><bdi dir="ltr">{compact(impressions)}</bdi></td>
                    <td className="px-3 py-2 text-end"><bdi dir="ltr">{compact(clicks)}</bdi></td>
                    <td className="px-3 py-2 text-end"><bdi dir="ltr">{compact(p.results.base)}</bdi></td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <p className="border-t border-border px-4 py-2 text-xs leading-5 text-text-muted" dir="ltr" data-testid={`${testid}-note`}>
              <span className="font-bold text-danger">Note:</span> {PLAN_NOTE}
            </p>
          </div>
  )
}

/* ── parts ───────────────────────────────────────────────────────────────────────────────── */

const CONTROL = 'h-11 w-full rounded-[10px] border-2 border-border bg-surface px-3 text-sm focus:border-brand-gold focus:outline-none'
const SMALL = 'h-9 w-full rounded-[8px] border-2 border-border bg-surface px-2 text-sm focus:border-brand-gold focus:outline-none disabled:opacity-50'

function Field({ label, required = false, children }: { label: string; required?: boolean; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="mb-1 flex items-center gap-1 text-xs font-semibold text-text-secondary">
        {label}{required && <span className="text-danger" aria-hidden>*</span>}
      </div>
      {children}
    </div>
  )
}

function NumberInput({ value, onChange, testid, big = false }: { value: number; onChange: (n: number) => void; testid: string; big?: boolean }) {
  return (
    <input type="number" inputMode="decimal" min={0} value={value} data-testid={testid}
      onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))}
      className={`${CONTROL} tabular-nums ${big ? 'text-lg font-bold' : ''}`} />
  )
}

function Segmented({ items, value, onChange, testid }: {
  items: { key: string; label: string }[]
  value: string
  onChange: (k: string) => void
  testid: string
}) {
  return (
    <div role="radiogroup" data-testid={testid} className="flex h-11 gap-1 rounded-[10px] border-2 border-border bg-surface-secondary p-1">
      {items.map(({ key, label }) => {
        const on = key === value
        return (
          <button key={key} type="button" role="radio" aria-checked={on} onClick={() => onChange(key)} data-testid={`${testid}-${key}`}
            className={`min-w-0 flex-1 truncate rounded-[8px] px-2 text-sm font-semibold transition-colors ${
              on ? 'bg-brand-gold text-background' : 'text-text-secondary hover:text-text-primary'}`}>
            {label}
          </button>
        )
      })}
    </div>
  )
}

const Choices = ({ children }: { children: ReactNode }) => (
  <div role="radiogroup" className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">{children}</div>
)

/** A small selectable card: icon over its name, a ring and a tick when picked. */
function ChoiceCard({ icon: Icon, label, hint, selected, onClick, testid }: {
  icon: LucideIcon; label: string; hint?: string; selected: boolean; onClick: () => void; testid: string
}) {
  return (
    <button type="button" role="radio" aria-checked={selected} onClick={onClick} data-testid={testid} title={hint}
      className={`relative flex h-[76px] min-w-0 flex-col items-center justify-center gap-1.5 rounded-[12px] border px-2 text-center transition ${
        selected ? 'border-brand-gold bg-brand-gold/10 ring-1 ring-brand-gold' : 'border-border bg-surface hover:border-text-muted'}`}>
      {selected && <span className="absolute end-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-brand-gold"><Check className="h-3 w-3 text-background" aria-hidden /></span>}
      <Icon className={`h-5 w-5 ${selected ? 'text-brand-gold' : 'text-text-secondary'}`} aria-hidden />
      <span className={`w-full truncate text-xs font-semibold ${selected ? 'text-text-primary' : 'text-text-secondary'}`}>{label}</span>
    </button>
  )
}


function Tile({ label, value, sub, dark = false, testid }: { label: string; value: string; sub?: string; dark?: boolean; testid?: string }) {
  return (
    <div className={`flex min-w-0 flex-col justify-between rounded-[12px] border p-3 ${dark ? 'border-text-primary bg-text-primary text-background' : 'border-border'}`}>
      <div className={`truncate text-xs font-semibold ${dark ? 'opacity-70' : 'text-text-secondary'}`}>{label}</div>
      <div className="mt-1 truncate text-xl font-extrabold tabular-nums" data-testid={testid}><bdi dir="ltr">{value}</bdi></div>
      {sub && <div className="truncate text-xs text-text-muted"><bdi dir="ltr">{sub}</bdi></div>}
    </div>
  )
}
