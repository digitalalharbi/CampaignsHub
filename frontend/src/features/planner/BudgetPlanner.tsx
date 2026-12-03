import { useMemo, useState, type ReactNode } from 'react'
import {
  AlertTriangle, ArrowLeft, ArrowRight, Building2, Calculator, Check, Coffee, Download, Eye, FlaskConical, GraduationCap,
  Heart, Home, Info, MessageCircle, MousePointerClick, Shirt, ShoppingBag, ShoppingCart, Smartphone, Sparkles, Ticket,
  Users, UtensilsCrossed, Wand2,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { PlatformMark } from '@/components/brand/PlatformMark'
import { days } from '@/lib/counted'
import { ratio } from '@/features/analytics/format'
import {
  INDUSTRIES, LEVELS, OBJECTIVES, PLATFORMS, compact, computePlan, defaultSplit, fromCurrency, money, toCurrency,
  type Currency, type Industry, type Level, type Mode, type Objective, type Plan, type Platform, type PlanInput,
} from './engine'
import {
  CONFIDENCE_COPY, FACTORS, INDUSTRY_COPY, LEVEL_COPY, OBJECTIVE_COPY, PLATFORM_COPY, PLAN_NOTE, SEASON_COPY, WARNING_COPY,
} from './copy'
import { PlanPrint, printPlan } from './PlanPrint'

/**
 * BUDGET-PLANNER-001 — «حاسبة الميزانية»: one visual tool, the same in every workspace and on the public /tools page.
 *
 * Built for somebody who is not a marketer: the guided mode asks four plain questions with pictures; the full view is
 * cards, rings and bars, never paragraphs. Every money figure carries its currency, the plan is in ONE currency, and the
 * three levels are always shown side by side so «high or low» is a choice of risk, not a promise.
 */

const OBJECTIVE_ICON: Record<Objective, LucideIcon> = {
  awareness: Eye, traffic: MousePointerClick, leads: MessageCircle, sales: ShoppingCart, app_install: Smartphone, followers: Users,
}
const INDUSTRY_ICON: Record<Industry, LucideIcon> = {
  general: ShoppingBag, food: UtensilsCrossed, coffee: Coffee, fashion: Shirt, perfume: Sparkles, real_estate: Home,
  education: GraduationCap, events: Ticket, charity: Heart, apps: Smartphone, b2b: Building2,
}
const LEVEL_TONE: Record<Level, { ring: string; text: string; soft: string }> = {
  conservative: { ring: 'border-success', text: 'text-success', soft: 'bg-success-soft' },
  expected: { ring: 'border-info', text: 'text-info', soft: 'bg-brand-primary-soft' },
  ambitious: { ring: 'border-warning', text: 'text-warning', soft: 'bg-warning-soft' },
}

const iso = (d: Date) => d.toISOString().slice(0, 10)
function monthRange(): [string, string] {
  const now = new Date()
  const a = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1))
  const b = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 2, 0))
  return [iso(a), iso(b)]
}

export interface PlannerIdentity {
  /** The logo printed on the PDF (workspace logo inside the product, the visitor's own on the public page). */
  logoUrl?: string | null
  /** Who exports the file. */
  exporter?: string | null
  /** Agency or company name for the PDF header. */
  org?: string | null
}

export function BudgetPlanner({ ar, guidedDefault = false, identity, identityEditor, initial, testid = 'budget-planner' }: {
  ar: boolean
  /** Values handed over by a quick tool (`?objective=sales&aov=250&margin=30`). */
  initial?: { objective?: Objective; aov?: number; margin?: number }
  /** The public page opens on the four questions; inside the product the full view opens. */
  guidedDefault?: boolean
  identity?: PlannerIdentity
  /** Public page only: the visitor's own logo and name for the PDF. */
  identityEditor?: ReactNode
  testid?: string
}) {
  const [range0, range1] = monthRange()
  const [guided, setGuided] = useState(guidedDefault)
  const [step, setStep] = useState(0)
  const [objective, setObjective] = useState<Objective>(initial?.objective ?? 'sales')
  const [industry, setIndustry] = useState<Industry>('general')
  const [currency, setCurrency] = useState<Currency>('SAR')
  const [mode, setMode] = useState<Mode>('budget')
  const [amount, setAmount] = useState(30000)
  const [target, setTarget] = useState(500)
  const [aov, setAov] = useState(initial?.aov ?? 250)
  const [margin, setMargin] = useState(initial?.margin ?? 30)
  const [start, setStart] = useState(range0)
  const [end, setEnd] = useState(range1)
  const [split, setSplit] = useState(defaultSplit(initial?.objective ?? 'sales'))
  const [level, setLevel] = useState<Level>('expected')
  const [open, setOpen] = useState<Platform | null>(null)

  const input: PlanInput = {
    objective, industry, mode, budget: fromCurrency(amount, currency), target, split, start, end,
    aov: fromCurrency(aov, currency), margin: margin / 100,
  }
  const plan = useMemo(() => computePlan(input), [JSON.stringify(input)]) // eslint-disable-line react-hooks/exhaustive-deps
  const chosen = plan.levels[level]
  const t = (a: string, e: string) => (ar ? a : e)
  const unit = ar ? OBJECTIVE_COPY[objective].unitAr : OBJECTIVE_COPY[objective].unitEn

  const pickObjective = (o: Objective) => { setObjective(o); setSplit(defaultSplit(o)) }
  const switchCurrency = (c: Currency) => {
    if (c === currency) return
    // The same money, read in the other currency — never a different budget.
    setAmount(Math.round(toCurrency(fromCurrency(amount, currency), c)))
    setAov(Math.round(toCurrency(fromCurrency(aov, currency), c)))
    setCurrency(c)
  }

  const header = (
    <div className="flex flex-wrap items-center gap-2" data-testid={`${testid}-controls`}>
      <Pills
        testid={`${testid}-currency`}
        value={currency}
        onChange={(c) => switchCurrency(c as Currency)}
        items={[{ key: 'SAR', label: t('ر.س ريال', 'SAR'), icon: null }, { key: 'USD', label: t('$ دولار', 'USD $'), icon: null }]}
      />
      <Pills
        testid={`${testid}-mode`}
        value={mode}
        onChange={(m) => setMode(m as Mode)}
        items={[
          { key: 'budget', label: t('من الميزانية', 'From budget'), icon: Calculator },
          { key: 'target', label: t('من الهدف', 'From target'), icon: Check },
        ]}
      />
      <button
        type="button"
        data-testid={`${testid}-guided`}
        onClick={() => { setGuided(true); setStep(0) }}
        className="ms-auto inline-flex items-center gap-1.5 rounded-[10px] border border-border px-3 py-1.5 text-sm font-semibold text-text-secondary hover:text-text-primary"
      >
        <Wand2 className="h-4 w-4" aria-hidden />{t('خطوة بخطوة', 'Step by step')}
      </button>
    </div>
  )

  if (guided) {
    return (
      <div className="space-y-4" data-testid={`${testid}-wizard`}>
        <div className="flex items-center gap-2">
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className={`h-1.5 flex-1 rounded-full ${i <= step ? 'bg-brand-600' : 'bg-surface-secondary'}`} />
          ))}
        </div>
        <h2 className="text-lg font-bold text-text-primary">
          {[t('وش نشاطك؟', 'What is your business?'), t('وش تبي يصير؟', 'What do you want to happen?'),
            mode === 'budget' ? t('كم ميزانيتك؟', 'What is your budget?') : t('كم تبي تحقق؟', 'How many do you want?'),
            t('متى؟', 'When?')][step]}
        </h2>
        {step === 0 && (
          <Grid>
            {INDUSTRIES.map((i) => (
              <ChoiceCard key={i} icon={INDUSTRY_ICON[i]} label={ar ? INDUSTRY_COPY[i].ar : INDUSTRY_COPY[i].en}
                selected={industry === i} onClick={() => { setIndustry(i); setStep(1) }} testid={`${testid}-industry-${i}`} />
            ))}
          </Grid>
        )}
        {step === 1 && (
          <Grid>
            {OBJECTIVES.map((o) => (
              <ChoiceCard key={o} icon={OBJECTIVE_ICON[o]} label={ar ? OBJECTIVE_COPY[o].plainAr : OBJECTIVE_COPY[o].plainEn}
                selected={objective === o} onClick={() => { pickObjective(o); setStep(2) }} testid={`${testid}-objective-${o}`} />
            ))}
          </Grid>
        )}
        {step === 2 && (
          <div className="space-y-3">
            {header}
            <AmountField ar={ar} mode={mode} currency={currency} amount={amount} target={target} unit={unit}
              onAmount={setAmount} onTarget={setTarget} testid={testid} />
          </div>
        )}
        {step === 3 && <Dates ar={ar} start={start} end={end} onStart={setStart} onEnd={setEnd} testid={testid} />}
        <div className="flex items-center justify-between">
          <button type="button" disabled={step === 0} onClick={() => setStep(step - 1)}
            className="inline-flex items-center gap-1 text-sm font-semibold text-text-secondary disabled:opacity-40">
            {ar ? <ArrowRight className="h-4 w-4" aria-hidden /> : <ArrowLeft className="h-4 w-4" aria-hidden />}{t('رجوع', 'Back')}
          </button>
          {step >= 2 && (
            <button type="button" data-testid={`${testid}-next`}
              onClick={() => (step === 3 ? setGuided(false) : setStep(step + 1))}
              className="rounded-[10px] bg-brand-600 px-4 py-2 text-sm font-semibold text-white">
              {step === 3 ? t('اعرض النتيجة', 'Show the result') : t('التالي', 'Next')}
            </button>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-4" data-testid={testid} data-currency={currency}>
      {header}
      <Pills
        testid={`${testid}-objective`}
        value={objective}
        onChange={(o) => pickObjective(o as Objective)}
        items={OBJECTIVES.map((o) => ({ key: o, label: ar ? OBJECTIVE_COPY[o].ar : OBJECTIVE_COPY[o].en, icon: OBJECTIVE_ICON[o] }))}
      />

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1fr_1fr_1.2fr] [&>*]:min-w-0">
        <Panel>
          <Label>{t('النشاط', 'Business')}</Label>
          <select data-testid={`${testid}-industry`} value={industry} onChange={(e) => setIndustry(e.target.value as Industry)}
            className="h-10 w-full rounded-[10px] border border-border bg-surface px-3 text-sm">
            {INDUSTRIES.map((i) => <option key={i} value={i}>{ar ? INDUSTRY_COPY[i].ar : INDUSTRY_COPY[i].en}</option>)}
          </select>
          <AmountField ar={ar} mode={mode} currency={currency} amount={amount} target={target} unit={unit}
            onAmount={setAmount} onTarget={setTarget} testid={testid} />
        </Panel>
        <Panel>
          <Dates ar={ar} start={start} end={end} onStart={setStart} onEnd={setEnd} testid={testid} />
          {objective === 'sales' && (
            <div className="grid grid-cols-2 gap-2">
              <NumberBox label={`${t('متوسط السلة', 'Average order')} (${currency === 'SAR' ? t('ر.س', 'SAR') : '$'})`}
                value={aov} onChange={setAov} testid={`${testid}-aov`} />
              <NumberBox label={t('هامش الربح %', 'Margin %')} value={margin} onChange={setMargin} testid={`${testid}-margin`} />
            </div>
          )}
          {plan.season.seasons.length > 0 && (
            <div className="flex flex-wrap gap-1.5" data-testid={`${testid}-seasons`}>
              {plan.season.seasons.map((s) => (
                <span key={s} className="rounded-full bg-warning-soft px-2.5 py-1 text-xs font-semibold text-warning">
                  {ar ? SEASON_COPY[s].ar : SEASON_COPY[s].en}
                </span>
              ))}
              <span className="rounded-full bg-surface-secondary px-2.5 py-1 text-xs font-semibold text-text-secondary" dir="ltr">
                {plan.season.factor >= 1 ? '+' : ''}{Math.round((plan.season.factor - 1) * 100)}%
              </span>
            </div>
          )}
        </Panel>
        <ConfidencePanel ar={ar} plan={plan} testid={testid} />
      </div>

      {/* The three levels, side by side — the choice of risk. */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3" data-testid={`${testid}-levels`}>
        {LEVELS.map((l) => {
          const p = plan.levels[l]
          const on = l === level
          return (
            <button type="button" key={l} onClick={() => setLevel(l)} data-testid={`${testid}-level-${l}`} aria-pressed={on}
              className={`min-w-0 rounded-2xl border-2 bg-surface p-4 text-start transition ${on ? LEVEL_TONE[l].ring : 'border-border'}`}>
              <div className="flex items-center justify-between">
                <span className={`text-sm font-bold ${LEVEL_TONE[l].text}`}>{ar ? LEVEL_COPY[l].ar : LEVEL_COPY[l].en}</span>
                <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${LEVEL_TONE[l].soft} ${LEVEL_TONE[l].text}`}>
                  {ar ? LEVEL_COPY[l].riskAr : LEVEL_COPY[l].riskEn}
                </span>
              </div>
              <div className="mt-2 text-2xl font-extrabold tabular-nums text-text-primary">
                <bdi dir="ltr">{mode === 'budget' ? compact(p.results.base) : money(p.budget, currency, ar)}</bdi>
              </div>
              <div className="text-xs text-text-secondary">
                {mode === 'budget' ? unit : t('الميزانية المطلوبة', 'Budget needed')}
              </div>
              <RangeBar range={p.results} tone={LEVEL_TONE[l].text} />
            </button>
          )
        })}
      </div>

      {/* The platforms: one even card each. */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6" data-testid={`${testid}-platforms`}>
        {PLATFORMS.map((p) => {
          const row = chosen.platforms.find((x) => x.platform === p)
          const pct = split[p] ?? 0
          return (
            <div key={p} className={`min-w-0 rounded-2xl border bg-surface p-3 ${pct > 0 ? 'border-border' : 'border-dashed border-border opacity-60'}`}
              data-testid={`${testid}-platform-${p}`}>
              <div className="flex items-center gap-2">
                <PlatformMark platform={p} size={18} />
                <span className="truncate text-sm font-semibold">{ar ? PLATFORM_COPY[p].ar : PLATFORM_COPY[p].en}</span>
                {row?.source === 'data' && <Sparkles className="ms-auto h-3.5 w-3.5 text-brand-600" aria-label={t('من بيانات فعلية', 'From real data')} />}
              </div>
              <input type="range" dir="ltr" min={0} max={100} step={5} value={pct} aria-label={`${PLATFORM_COPY[p].en} %`}
                onChange={(e) => setSplit({ ...split, [p]: Number(e.target.value) })} className="mt-2 w-full accent-[var(--color-brand-600)]" />
              <div className="flex items-baseline justify-between gap-1 text-xs text-text-secondary">
                <span dir="ltr" className="tabular-nums">{row ? Math.round(row.percent) : 0}%</span>
                <span className="truncate" title={t('الميزانية اليومية', 'Daily budget')}>
                  {row ? <><span dir="ltr" className="tabular-nums">{money(row.daily, currency, ar)}</span> {t('يومياً', 'per day')}</> : '—'}
                </span>
              </div>
              <button type="button" disabled={!row} onClick={() => setOpen(p)}
                className="mt-1 w-full text-start disabled:cursor-default">
                <div className="text-lg font-extrabold tabular-nums"><bdi dir="ltr">{row ? compact(row.results.base) : '—'}</bdi></div>
                <div className="truncate text-xs text-text-secondary"><bdi dir="ltr">{row ? money(row.budget, currency, ar) : ''}</bdi></div>
              </button>
              {row && row.warnings.length > 0 && (
                <div className="mt-1 flex items-center gap-1 text-xs font-semibold text-warning" title={row.warnings.map((w) => (ar ? WARNING_COPY[w].ar : WARNING_COPY[w].en)).join(' · ')}>
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  <span className="truncate">{ar ? WARNING_COPY[row.warnings[0]].ar : WARNING_COPY[row.warnings[0]].en}</span>
                </div>
              )}
            </div>
          )
        })}
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3 [&>*]:min-w-0">
        <ResultPanel ar={ar} plan={plan} level={level} currency={currency} unit={unit} objective={objective} mode={mode} testid={testid} />
        <TestPhase ar={ar} plan={plan} currency={currency} testid={testid} />
        <FactorsPanel ar={ar} objective={objective} testid={testid} />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        {identityEditor}
        <button type="button" data-testid={`${testid}-pdf`} onClick={printPlan}
          className="ms-auto inline-flex items-center gap-2 rounded-[10px] bg-brand-600 px-4 py-2 text-sm font-semibold text-white">
          <Download className="h-4 w-4" aria-hidden />{t('تصدير PDF', 'Export PDF')}
        </button>
      </div>
      <p className="text-xs leading-5 text-text-muted" dir="ltr" data-testid={`${testid}-note`}>
        <span className="font-bold text-danger">Note:</span> {PLAN_NOTE}
      </p>

      {open && (() => {
        const row = chosen.platforms.find((x) => x.platform === open)
        if (!row) return null
        return (
          <div role="dialog" aria-modal className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setOpen(null)}>
            <div className="w-full max-w-sm rounded-2xl border border-border bg-surface p-5" onClick={(e) => e.stopPropagation()} data-testid={`${testid}-how`}>
              <div className="mb-3 flex items-center gap-2 font-bold"><PlatformMark platform={open} size={18} />{ar ? PLATFORM_COPY[open].ar : PLATFORM_COPY[open].en}</div>
              <Chain items={[
                { k: t('الميزانية', 'Budget'), v: money(row.budget, currency, ar) },
                { k: ar ? OBJECTIVE_COPY[objective].costAr : OBJECTIVE_COPY[objective].costEn, v: row.unitCost ? money(row.unitCost, currency, ar) : '—' },
                { k: unit, v: compact(row.results.base) },
              ]} />
              <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
                <Mini k={t('ظهور', 'Impressions')} v={compact(row.impressions)} />
                <Mini k={t('نقرات', 'Clicks')} v={compact(row.clicks)} />
                <Mini k={t('محتويات', 'Creatives')} v={String(row.creatives)} />
              </div>
              <div className="mt-3 text-xs text-text-secondary">
                {row.source === 'history' ? t('من نتائج المشروع', 'From the project results')
                  : row.source === 'data' ? t('من حملات فعلية في السعودية', 'From real campaigns in Saudi Arabia')
                    : t('قيمة مبدئية', 'Starting value')}
              </div>
            </div>
          </div>
        )
      })()}

      <PlanPrint ar={ar} plan={plan} level={level} currency={currency} objective={objective} industry={industry}
        mode={mode} start={start} end={end} identity={identity} />
    </div>
  )
}

/* ── parts ───────────────────────────────────────────────────────────────────────────────── */

function Pills({ items, value, onChange, testid }: {
  items: { key: string; label: string; icon: LucideIcon | null }[]
  value: string
  onChange: (k: string) => void
  testid: string
}) {
  return (
    <div role="radiogroup" data-testid={testid} className="flex max-w-full gap-1 overflow-x-auto rounded-[13px] border border-border bg-surface-secondary p-1">
      {items.map(({ key, label, icon: Icon }) => {
        const on = key === value
        return (
          <button key={key} type="button" role="radio" aria-checked={on} onClick={() => onChange(key)} data-testid={`${testid}-${key}`}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 py-1.5 text-sm font-semibold transition-colors ${
              on ? 'bg-brand-600 text-white' : 'text-text-secondary hover:text-text-primary'}`}>
            {Icon && <Icon className="h-4 w-4" aria-hidden />}{label}
          </button>
        )
      })}
    </div>
  )
}

const Panel = ({ children }: { children: ReactNode }) => (
  <div className="space-y-3 rounded-2xl border border-border bg-surface p-4">{children}</div>
)
const Label = ({ children }: { children: ReactNode }) => <div className="text-xs font-semibold text-text-secondary">{children}</div>
const Grid = ({ children }: { children: ReactNode }) => <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{children}</div>

function ChoiceCard({ icon: Icon, label, selected, onClick, testid }: { icon: LucideIcon; label: string; selected: boolean; onClick: () => void; testid: string }) {
  return (
    <button type="button" onClick={onClick} data-testid={testid} aria-pressed={selected}
      className={`flex min-w-0 flex-col items-center gap-2 rounded-2xl border-2 bg-surface p-4 text-center transition ${selected ? 'border-brand-600' : 'border-border hover:border-border-strong'}`}>
      <Icon className="h-7 w-7 text-brand-600" aria-hidden />
      <span className="text-sm font-semibold">{label}</span>
    </button>
  )
}

function NumberBox({ label, value, onChange, testid }: { label: string; value: number; onChange: (n: number) => void; testid: string }) {
  return (
    <label className="block min-w-0">
      <span className="text-xs font-semibold text-text-secondary">{label}</span>
      <input type="number" inputMode="decimal" min={0} value={Number.isFinite(value) ? value : 0} dir="ltr" data-testid={testid}
        onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))}
        className="mt-1 h-10 w-full rounded-[10px] border border-border bg-surface px-3 text-sm tabular-nums" />
    </label>
  )
}

function AmountField({ ar, mode, currency, amount, target, unit, onAmount, onTarget, testid }: {
  ar: boolean; mode: Mode; currency: Currency; amount: number; target: number; unit: string
  onAmount: (n: number) => void; onTarget: (n: number) => void; testid: string
}) {
  const isBudget = mode === 'budget'
  const value = isBudget ? amount : target
  const max = isBudget ? (currency === 'SAR' ? 500_000 : 135_000) : 20_000
  return (
    <div className="space-y-2">
      <div className="flex items-baseline gap-2" dir="ltr">
        <span className="text-sm font-bold text-text-secondary">{isBudget ? (currency === 'SAR' ? 'SAR' : '$') : ''}</span>
        <input type="number" min={0} value={value} data-testid={`${testid}-amount`} aria-label={isBudget ? 'budget' : 'target'}
          onChange={(e) => (isBudget ? onAmount : onTarget)(Math.max(0, Number(e.target.value) || 0))}
          className="w-full min-w-0 bg-transparent text-3xl font-extrabold tabular-nums text-text-primary outline-none" />
        {!isBudget && <span className="text-sm font-semibold text-text-secondary">{unit}</span>}
      </div>
      <input type="range" dir="ltr" min={0} max={max} step={isBudget ? 500 : 10} value={Math.min(value, max)}
        aria-label={ar ? 'المبلغ' : 'Amount'} onChange={(e) => (isBudget ? onAmount : onTarget)(Number(e.target.value))}
        className="w-full accent-[var(--color-brand-600)]" />
    </div>
  )
}

function Dates({ ar, start, end, onStart, onEnd, testid }: { ar: boolean; start: string; end: string; onStart: (s: string) => void; onEnd: (s: string) => void; testid: string }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      <label className="block min-w-0"><span className="text-xs font-semibold text-text-secondary">{ar ? 'من' : 'From'}</span>
        <input type="date" value={start} onChange={(e) => onStart(e.target.value)} data-testid={`${testid}-start`} dir="ltr"
          className="mt-1 h-10 w-full rounded-[10px] border border-border bg-surface px-1.5 text-xs" /></label>
      <label className="block min-w-0"><span className="text-xs font-semibold text-text-secondary">{ar ? 'إلى' : 'To'}</span>
        <input type="date" value={end} min={start} onChange={(e) => onEnd(e.target.value)} data-testid={`${testid}-end`} dir="ltr"
          className="mt-1 h-10 w-full rounded-[10px] border border-border bg-surface px-1.5 text-xs" /></label>
    </div>
  )
}

function RangeBar({ range, tone }: { range: { low: number; base: number; high: number }; tone: string }) {
  const span = range.high - range.low || 1
  const pos = ((range.base - range.low) / span) * 100
  return (
    <div className="mt-3" dir="ltr">
      <div className="relative h-1.5 rounded-full bg-surface-secondary">
        <div className={`absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 bg-surface ${tone.replace('text-', 'border-')}`} style={{ left: `${pos}%` }} />
      </div>
      <div className="mt-1 flex justify-between text-xs tabular-nums text-text-secondary">
        <span>{compact(range.low)}</span><span>{compact(range.high)}</span>
      </div>
    </div>
  )
}

function ConfidencePanel({ ar, plan, testid }: { ar: boolean; plan: Plan; testid: string }) {
  const c = plan.confidence
  const pct = c === 'high' ? 90 : c === 'medium' ? 60 : 30
  const tone = c === 'high' ? 'var(--color-success)' : c === 'medium' ? 'var(--color-info)' : 'var(--color-warning)'
  return (
    <Panel>
      <div className="flex items-center gap-3" data-testid={`${testid}-confidence`} data-confidence={c}>
        <div className="relative h-16 w-16 shrink-0 rounded-full" style={{ background: `conic-gradient(${tone} ${pct}%, var(--color-surface-secondary) 0)` }}>
          <div className="absolute inset-1.5 flex items-center justify-center rounded-full bg-surface text-sm font-bold tabular-nums"><bdi dir="ltr">{pct}%</bdi></div>
        </div>
        <div className="min-w-0">
          <div className="font-bold">{ar ? CONFIDENCE_COPY[c].ar : CONFIDENCE_COPY[c].en}</div>
          <div className="text-xs text-text-secondary">{ar ? CONFIDENCE_COPY[c].whyAr : CONFIDENCE_COPY[c].whyEn}</div>
        </div>
      </div>
      <div className="flex items-center gap-1.5 text-xs text-text-secondary">
        <Info className="h-3.5 w-3.5 shrink-0" aria-hidden />
        <span>{ar ? 'مبنية على 11 مشروعاً و90 يوماً من الحملات الفعلية' : 'Built on 11 projects and 90 days of real campaigns'}</span>
      </div>
    </Panel>
  )
}

function ResultPanel({ ar, plan, level, currency, unit, objective, mode, testid }: {
  ar: boolean; plan: Plan; level: Level; currency: Currency; unit: string; objective: Objective; mode: Mode; testid: string
}) {
  const p = plan.levels[level]
  const tiles: { k: string; v: string }[] = [
    { k: ar ? 'الميزانية' : 'Budget', v: money(p.budget, currency, ar) },
    { k: unit, v: `${compact(p.results.low)} – ${compact(p.results.high)}` },
  ]
  if (p.revenue) tiles.push({ k: ar ? 'المبيعات' : 'Revenue', v: money(p.revenue.base, currency, ar) })
  if (p.roas !== null) tiles.push({ k: ar ? 'معدل العائد' : 'ROAS', v: ratio(p.roas) })
  if (plan.breakevenRoas !== null) tiles.push({ k: ar ? 'عائد التعادل' : 'Break-even ROAS', v: ratio(plan.breakevenRoas) })
  if (p.profit !== null) tiles.push({ k: ar ? 'الربح المتوقع' : 'Expected profit', v: money(p.profit, currency, ar) })
  if (plan.funnel) {
    tiles.push({ k: ar ? 'مؤهلون' : 'Qualified', v: compact(plan.funnel.qualified) })
    tiles.push({ k: ar ? 'صفقات' : 'Deals', v: compact(plan.funnel.deals) })
  }
  return (
    <Panel>
      <div data-testid={`${testid}-result`}>
        <div className="text-xs font-semibold text-text-secondary">
          {ar ? `${OBJECTIVE_COPY[objective].ar} · ${LEVEL_COPY[level].ar}` : `${OBJECTIVE_COPY[objective].en} · ${LEVEL_COPY[level].en}`}
        </div>
        <div className="mt-1 text-3xl font-extrabold tabular-nums" data-testid={`${testid}-headline`}>
          <bdi dir="ltr">{mode === 'budget' ? compact(p.results.base) : money(p.budget, currency, ar)}</bdi>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {tiles.map((x) => <Mini key={x.k} k={x.k} v={x.v} />)}
        </div>
      </div>
    </Panel>
  )
}

function TestPhase({ ar, plan, currency, testid }: { ar: boolean; plan: Plan; currency: Currency; testid: string }) {
  const share = Math.round((plan.test.days / plan.days) * 100)
  return (
    <Panel>
      <div className="flex items-center gap-2 font-bold"><FlaskConical className="h-4 w-4 text-brand-600" aria-hidden />{ar ? 'مرحلة الاختبار' : 'Test phase'}</div>
      <div className="flex h-8 overflow-hidden rounded-[10px] text-xs font-semibold" data-testid={`${testid}-test`}>
        <div className="flex items-center justify-center bg-brand-600 text-white" style={{ width: `${Math.max(share, 22)}%` }} dir="ltr">
          {days(plan.test.days, ar ? 'ar' : 'en')}
        </div>
        <div className="flex flex-1 items-center justify-center bg-surface-secondary text-text-secondary">{ar ? 'التوسع' : 'Scale'}</div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Mini k={ar ? 'ميزانية الاختبار' : 'Test budget'} v={money(plan.test.budget, currency, ar)} />
        <Mini k={ar ? 'التقدير المؤكد' : 'Confirmed estimate'} v={`${ar ? 'بعد' : 'after'} ${days(plan.test.days, ar ? 'ar' : 'en')}`} />
      </div>
    </Panel>
  )
}

function FactorsPanel({ ar, objective, testid }: { ar: boolean; objective: Objective; testid: string }) {
  return (
    <Panel>
      <div className="font-bold">{ar ? 'عوامل النجاح' : 'What success depends on'}</div>
      <div className="space-y-1.5" data-testid={`${testid}-factors`}>
        {FACTORS[objective].map((f) => (
          <div key={f.en} className="flex items-center justify-between gap-2 rounded-[10px] bg-surface-secondary px-3 py-1.5 text-sm">
            <span className="truncate">{ar ? f.ar : f.en}</span>
            <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${f.owner === 'client' ? 'bg-warning-soft text-warning' : 'bg-brand-primary-soft text-brand-600'}`}>
              {f.owner === 'client' ? (ar ? 'على العميل' : 'Client') : (ar ? 'على الوكالة' : 'Agency')}
            </span>
          </div>
        ))}
      </div>
    </Panel>
  )
}

function Chain({ items }: { items: { k: string; v: string }[] }) {
  return (
    <div className="flex items-stretch gap-1.5">
      {items.map((x, i) => (
        <div key={x.k} className="flex min-w-0 flex-1 items-center gap-1.5">
          {i > 0 && <span className="text-text-muted">{i === 1 ? '÷' : '='}</span>}
          <div className="min-w-0 flex-1 rounded-[10px] bg-surface-secondary p-2 text-center">
            <div className="truncate text-xs text-text-secondary">{x.k}</div>
            <div className="truncate text-sm font-bold tabular-nums"><bdi dir="ltr">{x.v}</bdi></div>
          </div>
        </div>
      ))}
    </div>
  )
}

const Mini = ({ k, v }: { k: string; v: string }) => (
  <div className="min-w-0 rounded-[10px] bg-surface-secondary p-2">
    <div className="truncate text-xs text-text-secondary">{k}</div>
    <div className="truncate text-sm font-bold tabular-nums"><bdi dir="ltr">{v}</bdi></div>
  </div>
)
