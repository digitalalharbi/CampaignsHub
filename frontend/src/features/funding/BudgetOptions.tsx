import { Plus, X } from 'lucide-react'
import { DateField } from '@/components/ui/DateField'
import { providerLabel } from '@/features/campaigns/labels'
import { PLATFORM_ORDER } from '@/lib/platforms'
import type { PaymentMode, PlanInput } from './fundingApi'
import { L, MODE, MODE_HINT } from './labels'
import { moneyNumber } from './money'
import { ChoiceSelect } from '@/components/ui/Select'

type Lang = { ar: string; en: string }

// ---------------------------------------------------------------------------------------------------------------- mode

/**
 * FIN-ADD-SIMPLE-001 — two questions, never mixed in one row:
 * 1. How does the client pay? «دفع مقدّم» (a prepaid balance) or «بالأجل» (on credit) — one of the two.
 * 2. Is the budget split across platforms? An optional switch, off by default, working with either mode.
 */
export function ModeChips({ mode, planned, onMode, onPlanned, ar }: {
  mode: PaymentMode
  planned: boolean
  onMode: (m: PaymentMode) => void
  onPlanned: (p: boolean) => void
  ar: boolean
}) {
  const chip = (label: Lang, hint: Lang, on: boolean, click: () => void, testid: string) => (
    <button
      key={testid}
      type="button"
      role="radio"
      aria-checked={on}
      onClick={click}
      data-testid={testid}
      className={`flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center rounded-[10px] border px-3 py-1.5 text-center transition ${on ? 'border-brand-600 bg-brand-600/10 text-brand-700' : 'border-border text-text-secondary hover:border-border-strong'}`}
    >
      <span className="text-sm font-extrabold">{ar ? label.ar : label.en}</span>
      <span className="text-[11px] font-semibold opacity-80">{ar ? hint.ar : hint.en}</span>
    </button>
  )

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <span className="text-sm font-bold text-text-primary">{ar ? L.payMode.ar : L.payMode.en}</span>
      <div className="flex gap-2" role="radiogroup" aria-label={ar ? L.payMode.ar : L.payMode.en} data-testid="budget-mode">
        {chip(MODE.direct, MODE_HINT.direct, mode === 'direct', () => onMode('direct'), 'mode-direct')}
        {chip(MODE.credit, MODE_HINT.credit, mode === 'credit', () => onMode('credit'), 'mode-credit')}
        {chip(MODE.performance, MODE_HINT.performance, mode === 'performance', () => { onMode('performance'); if (planned) onPlanned(false) }, 'mode-performance')}
      </div>
      {/* BUDGET-PERFORMANCE-OPEN-001 — an open budget has no amount to split across platforms. */}
      {mode !== 'performance' && <div className="flex items-center justify-between gap-3 rounded-[10px] border border-border px-3 py-2">
        <span className="flex min-w-0 flex-col">
          <span id="budget-split-title" className="text-sm font-bold text-text-primary">{ar ? L.splitTitle.ar : L.splitTitle.en}</span>
          <span className="text-[11px] font-semibold text-text-muted">{ar ? L.splitHint.ar : L.splitHint.en}</span>
        </span>
        <button
          type="button"
          aria-labelledby="budget-split-title"
          role="switch"
          aria-checked={planned}
          aria-pressed={planned}
          onClick={() => onPlanned(!planned)}
          data-testid="mode-planned"
          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors touch-exempt ${planned ? 'bg-brand-600' : 'bg-border-strong'}`}
        >
          <span aria-hidden className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${planned ? 'start-[22px]' : 'start-0.5'}`} />
        </button>
      </div>}
    </div>
  )
}

// -------------------------------------------------------------------------------------------------------------- period

export type PeriodPreset = 'open' | 'this_month' | 'next_month' | 'from_today' | 'custom'

const ymd = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/**
 * BUDGET-MONTH-FOLLOWS-DATE-001 — a `YYYY-MM-DD` the form holds, read as that local calendar day (never through UTC, which
 * moves the 1st of a month to the last day of the one before east of Greenwich). Anything else answers today.
 */
export function anchorDay(value?: string | null): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? '')
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date()
}

/**
 * The range a preset stands for. `open` is the smart default and what a budget gets when nothing is chosen: from the first
 * day of real spend (the launch), no end — both empty. A period may start in the future («next month»).
 */
export function presetRange(preset: PeriodPreset, now: Date = new Date()): { start: string; end: string } | null {
  const y = now.getFullYear()
  const m = now.getMonth()
  switch (preset) {
    case 'open': return { start: '', end: '' }
    case 'this_month': return { start: ymd(new Date(y, m, 1)), end: ymd(new Date(y, m + 1, 0)) }
    case 'next_month': return { start: ymd(new Date(y, m + 1, 1)), end: ymd(new Date(y, m + 2, 0)) }
    case 'from_today': return { start: ymd(now), end: '' }
    case 'custom': return null
  }
}

/*
 * BUDGET-PERIOD-SIMPLE-001 — Owner 2026-11-29: the period choice is shown, not hidden behind a click, and it is simple:
 * «مفتوحة» (the default: from the first spend, no end — what is left simply carries on), «حتى نهاية الشهر» (this month), or
 * «تاريخ نهاية» with one date. An older budget whose stored start was set keeps it and shows it.
 */
const PRESETS: { key: PeriodPreset; label: Lang }[] = [
  { key: 'open', label: { ar: 'مفتوحة', en: 'Open' } },
  { key: 'this_month', label: { ar: 'حتى نهاية الشهر', en: 'To month end' } },
  { key: 'custom', label: { ar: 'تاريخ نهاية', en: 'End date' } },
]

/** The preset a stored period looks like, so the edit dialog opens on the chip that matches it. */
export function presetOf(start: string, end: string, now: Date = new Date()): PeriodPreset {
  if (start === '' && end === '') return 'open'
  const month = presetRange('this_month', now)
  if (month && end === month.end && (start === '' || start === month.start)) return 'this_month'

  return 'custom'
}

/** «الفترة»: three always-visible choices; «تاريخ نهاية» shows one date (and the start only when one is already stored). */
export function PeriodChoice({ preset, start, end, onPreset, onStart, onEnd, ar, idPrefix, anchor }: {
  preset: PeriodPreset
  start: string
  end: string
  onPreset: (p: PeriodPreset, range: { start: string; end: string } | null) => void
  onStart: (v: string) => void
  onEnd: (v: string) => void
  ar: boolean
  idPrefix: string
  /**
   * BUDGET-MONTH-FOLLOWS-DATE-001 — the day «حتى نهاية الشهر» is counted from: the budget's own date when the form has one, so a
   * budget dated 1 November and added on 1 December covers 1–30 November, not December. Without it, today.
   */
  anchor?: string
}) {
  const orderOk = !(start && end && end < start)
  const pick = (k: PeriodPreset) => {
    if (k === 'open') return onPreset(k, { start: '', end: '' })
    if (k === 'this_month') return onPreset(k, presetRange('this_month', anchorDay(anchor)))
    return onPreset(k, null)
  }

  return (
    <div className="flex min-w-0 flex-col gap-1.5" data-testid="period-choice">
      <span className="text-xs font-bold text-text-primary">{ar ? L.periodChip.ar : L.periodChip.en}</span>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={ar ? L.periodChip.ar : L.periodChip.en}>
        {PRESETS.map((p) => (
          <button
            key={p.key}
            type="button"
            role="radio"
            aria-checked={preset === p.key}
            data-testid={`period-${p.key}`}
            onClick={() => pick(p.key)}
            className={`rounded-[8px] border px-2.5 py-1.5 text-xs font-bold ${preset === p.key ? 'border-brand-600 bg-brand-600/10 text-brand-700' : 'border-border text-text-secondary hover:border-border-strong'}`}
          >
            {ar ? p.label.ar : p.label.en}
          </button>
        ))}
      </div>
      {preset === 'custom' && (
        <div className={`grid grid-cols-1 gap-2 ${start ? 'sm:grid-cols-2' : ''}`}>
          {start && (
            <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-text-secondary" htmlFor={`${idPrefix}-start`}>
              {ar ? L.from.ar : L.from.en}
              <DateField id={`${idPrefix}-start`} value={start} onChange={onStart} placeholder={ar ? 'من أول إنفاق' : 'From first spend'} />
            </label>
          )}
          <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-text-secondary" htmlFor={`${idPrefix}-end`}>
            {ar ? 'تنتهي في' : 'Ends on'}
            <DateField id={`${idPrefix}-end`} value={end} onChange={onEnd} placeholder={ar ? 'اختر التاريخ' : 'Pick a date'} />
          </label>
          {!orderOk && <p role="alert" className="text-xs font-semibold text-danger sm:col-span-2">{ar ? 'النهاية قبل البداية' : 'End is before start'}</p>}
        </div>
      )}
    </div>
  )
}

// ------------------------------------------------------------------------------------------------------- the platform split

// The canonical platform order; a plan row is keyed by the provider key the spend rows carry (Google's is `google_ads`).
export const PLAN_PROVIDERS: string[] = PLATFORM_ORDER.map((p) => (p === 'google' ? 'google_ads' : p))

export interface PlanDraftRow { provider: string; value: string }

export const emptyPlan = (): PlanDraftRow[] => [{ provider: 'snapchat', value: '' }, { provider: 'meta', value: '' }]

const round2 = (n: number): number => Math.round(n * 100) / 100

/** The typed shares as percentages: they must add up to exactly 100, each platform once, each above 0. */
export function planState(rows: PlanDraftRow[]): { sum: number; ok: boolean } {
  const sum = round2(rows.reduce((s, r) => s + (Number(r.value) || 0), 0))
  const filled = rows.length > 0 && rows.every((r) => r.provider !== '' && Number(r.value) > 0 && Number(r.value) <= 100)
  const distinct = new Set(rows.map((r) => r.provider)).size === rows.length

  return { sum, ok: filled && distinct && Math.abs(sum - 100) <= 0.01 }
}

export function planPayload(rows: PlanDraftRow[]): PlanInput[] {
  return rows.map((r) => ({ provider: r.provider, percent: Number(r.value) }))
}

/** Equal shares that add up to exactly 100 (the last row takes the rounding). */
export function evenSplit(rows: PlanDraftRow[]): PlanDraftRow[] {
  if (rows.length === 0) return rows
  const each = Math.floor((100 / rows.length) * 100) / 100
  return rows.map((r, i) => ({ ...r, value: String(i === rows.length - 1 ? round2(100 - each * (rows.length - 1)) : each) }))
}

/** A typed share kept between 0 and 100 with at most two decimals. */
export function cleanPercent(raw: string): string {
  const v = raw.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1')
  if (v === '' || v === '.') return v
  const n = Number(v)
  if (n > 100) return '100'
  const [i, d] = v.split('.')
  return d === undefined ? i : `${i}.${d.slice(0, 2)}`
}

/**
 * One row per platform: the platform, its share in %, and — when the amount is known — what that share is in riyals.
 * Under the rows: what is left to reach 100% (or how much it is over), «بالتساوي», and «أكمل الباقي» for the last row.
 */
export function PlanEditor({ rows, onRows, ar, total }: { rows: PlanDraftRow[]; onRows: (r: PlanDraftRow[]) => void; ar: boolean; total?: number }) {
  const state = planState(rows)
  const used = new Set(rows.map((r) => r.provider))
  const free = PLAN_PROVIDERS.filter((p) => !used.has(p))
  const set = (i: number, patch: Partial<PlanDraftRow>) => onRows(rows.map((r, n) => (n === i ? { ...r, ...patch } : r)))
  const loc = ar ? 'ar' : 'en'
  const left = round2(100 - state.sum)
  const amountOf = (v: string): string | null => (total && total > 0 && Number(v) > 0 ? moneyNumber(Math.round((total * Number(v)) / 100)) : null)
  const fillRest = () => {
    if (rows.length === 0 || left <= 0) return
    const last = rows.length - 1
    set(last, { value: String(round2((Number(rows[last].value) || 0) + left)) })
  }

  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-[10px] border border-border p-2.5" data-testid="plan-editor">
      <ul className="flex flex-col gap-2">
        {rows.map((r, i) => {
          const money = amountOf(r.value)
          return (
            <li key={i} className="grid min-w-0 grid-cols-[minmax(0,1fr)_5.5rem_auto] items-center gap-2" data-testid="plan-row">
              <ChoiceSelect
                aria-label={ar ? L.platform.ar : L.platform.en}
                value={r.provider}
                onChange={(e) => set(i, { provider: e.target.value })}
                className="h-11 w-full min-w-0 cursor-pointer rounded-[8px] border border-border bg-surface px-2 text-sm font-semibold text-text-primary"
              >
                {[r.provider, ...free].map((p) => <option key={p} value={p}>{providerLabel(p, loc)}</option>)}
              </ChoiceSelect>
              <div className="relative">
                <input
                  aria-label={`${providerLabel(r.provider, loc)} %`}
                  inputMode="decimal"
                  dir="ltr"
                  placeholder="0"
                  value={r.value}
                  onChange={(e) => set(i, { value: cleanPercent(e.target.value) })}
                  className="h-11 w-full rounded-[8px] border border-border bg-surface ps-2 pe-6 text-center text-sm font-bold tnum text-text-primary"
                />
                <span className="pointer-events-none absolute end-2 top-1/2 -translate-y-1/2 text-xs text-text-muted" aria-hidden>%</span>
              </div>
              <button type="button" onClick={() => onRows(rows.filter((_, n) => n !== i))} aria-label={ar ? 'احذف' : 'Remove'} className="shrink-0 rounded-md p-1 text-text-muted hover:bg-surface-hover">
                <X className="h-4 w-4" aria-hidden />
              </button>
              {money && <span className="col-span-3 -mt-1 text-[11px] font-semibold text-text-muted" data-testid="plan-row-amount">= <bdi dir="ltr" className="tnum">{money}</bdi> {ar ? 'ر.س' : 'SAR'}</span>}
            </li>
          )
        })}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={free.length === 0 || rows.length >= 12}
            onClick={() => onRows([...rows, { provider: free[0] ?? '', value: '' }])}
            data-testid="plan-add"
            className="flex items-center gap-1 font-bold text-brand-700 disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden /> {ar ? L.addPlatform.ar : L.addPlatform.en}
          </button>
          <button type="button" disabled={rows.length === 0} onClick={() => onRows(evenSplit(rows))} data-testid="plan-even" className="font-bold text-brand-700 disabled:opacity-40">
            {ar ? L.splitEven.ar : L.splitEven.en}
          </button>
          {left > 0 && rows.length > 0 && (
            <button type="button" onClick={fillRest} data-testid="plan-fill" className="font-bold text-brand-700">
              {ar ? L.splitFill.ar : L.splitFill.en}
            </button>
          )}
        </div>
        <span className={`tnum font-extrabold ${state.ok ? 'text-success' : left < 0 ? 'text-danger' : 'text-warning'}`} data-testid="plan-sum" data-ok={state.ok}>
          {state.ok
            ? <><bdi dir="ltr">100%</bdi> ✓</>
            : left > 0
              ? <>{ar ? 'باقي' : 'Left'} <bdi dir="ltr">{left}%</bdi></>
              : <>{ar ? 'زايد' : 'Over by'} <bdi dir="ltr">{Math.abs(left)}%</bdi></>}
          <span className="sr-only"> <bdi dir="ltr">{state.sum} / 100%</bdi></span>
        </span>
      </div>
    </div>
  )
}
