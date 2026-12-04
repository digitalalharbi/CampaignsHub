/**
 * BUDGET-PLANNER-001 — the one engine behind every budget estimate (in-app planner, the public /tools page, the PDF).
 *
 * Owner, 2026-12-03: «اقضي على فكرة عطنا تقدير». An estimate here is never one number: every result is a base and a range,
 * every unit cost names where it came from, and the plan carries a test phase after which the confirmed estimate is issued
 * from real results. Nothing in this file talks to a server; it is pure arithmetic so the public page runs in the browser.
 *
 * ## Where the default costs come from
 *
 * The figures marked `verified` were read on 2026-12-03 from CampaignsHub's own synced data (`analytics_platforms`, Smart
 * Code workspace, 4 Sep – 2 Dec 2026, 11 projects, ≈46,085 USD spent), spend-weighted, converted at 3.75, and with the rows
 * whose event mapping is visibly wrong left out (conversions equal to clicks, conversions without orders). The rest are
 * starting values that no data has confirmed yet; the confidence ring says so and the range is wider for them.
 *
 * Money is SAR inside the engine. The page converts once, for display, at the peg (USD = SAR ÷ 3.75).
 */

import { withMark } from '@/lib/money/mark'
import { PLATFORM_ORDER } from '@/lib/platforms'

export const SAR_PER_USD = 3.75

export type Currency = 'SAR' | 'USD'
export type Platform = 'snapchat' | 'tiktok' | 'meta' | 'google' | 'x' | 'linkedin' | 'openai_ads'
export type Objective = 'awareness' | 'traffic' | 'leads' | 'sales' | 'app_install' | 'followers' | 'branches'
export type Level = 'conservative' | 'expected' | 'ambitious'
export type Mode = 'budget' | 'target'
export type Industry =
  | 'general' | 'food' | 'coffee' | 'fashion' | 'perfume' | 'real_estate'
  | 'education' | 'events' | 'charity' | 'apps' | 'b2b'
type CostMetric = 'cpm' | 'cpc' | 'cpa' | 'cpl' | 'cpi' | 'cpf'

/** The canonical order (lib/platforms). PLANNER-CHATGPT-001 — ChatGPT Ads included (Owner 2026-12-03). */
export const PLATFORMS: readonly Platform[] = PLATFORM_ORDER as readonly Platform[]
export const OBJECTIVES: readonly Objective[] = ['awareness', 'traffic', 'leads', 'sales', 'app_install', 'followers', 'branches']
export const LEVELS: readonly Level[] = ['conservative', 'expected', 'ambitious']
export const INDUSTRIES: readonly Industry[] = [
  'general', 'food', 'coffee', 'fashion', 'perfume', 'real_estate', 'education', 'events', 'charity', 'apps', 'b2b',
]

interface Bench { value: number | null; verified: boolean }
type PlatformBench = Record<CostMetric, Bench> & { ctr: Bench }

const v = (value: number): Bench => ({ value, verified: true })
const d = (value: number | null): Bench => ({ value, verified: false })

/** SAR. `verified` = read from synced campaign data (see the header); otherwise a starting value. */
export const BENCHMARKS: Readonly<Record<Platform, PlatformBench>> = {
  snapchat: { cpm: v(7.8), cpc: v(0.6), ctr: v(0.01), cpa: v(31), cpl: d(25), cpi: d(8), cpf: d(1.2) },
  tiktok: { cpm: v(5.6), cpc: v(0.62), ctr: v(0.008), cpa: v(40), cpl: d(30), cpi: d(10), cpf: d(0.8) },
  meta: { cpm: v(12), cpc: v(0.45), ctr: v(0.02), cpa: v(37), cpl: d(60), cpi: d(14), cpf: d(1.5) },
  google: { cpm: d(85), cpc: d(0.58), ctr: d(0.05), cpa: d(11), cpl: d(45), cpi: d(12), cpf: d(null) },
  x: { cpm: v(1.7), cpc: v(0.38), ctr: v(0.0045), cpa: d(80), cpl: d(50), cpi: d(15), cpf: d(2) },
  linkedin: { cpm: v(78), cpc: v(9.5), ctr: d(0.004), cpa: d(250), cpl: d(150), cpi: d(null), cpf: d(6) },
  // PLANNER-CHATGPT-001 — cost per thousand, per click and the click rate read from the workspace's synced ChatGPT Ads
  // (4 Oct – 2 Dec 2026: 4.07 USD CPM, 0.20 USD CPC, 2.0 % CTR); results too few to confirm, so starting values.
  openai_ads: { cpm: v(15.3), cpc: v(0.75), ctr: v(0.02), cpa: d(120), cpl: d(70), cpi: d(null), cpf: d(null) },
}

/** Minimum daily budget of one ad group, SAR (TikTok 20 USD, LinkedIn 10 USD, the rest platform floors). */
export const MIN_DAILY: Readonly<Record<Platform, number>> = {
  snapchat: 20, tiktok: 75, meta: 5, google: 10, x: 10, linkedin: 40, openai_ads: 20,
}

const OBJECTIVE_METRIC: Readonly<Record<Objective, CostMetric>> = {
  awareness: 'cpm', traffic: 'cpc', leads: 'cpl', sales: 'cpa', app_install: 'cpi', followers: 'cpf', branches: 'cpc',
}

/** Industry multipliers on unit costs (1 when unnamed). The spread across real projects was up to 30× on cost per order. */
export const INDUSTRY_FACTORS: Readonly<Record<Industry, Partial<Record<CostMetric, number>>>> = {
  general: {},
  food: { cpa: 0.6 },
  coffee: { cpa: 1.6 },
  fashion: { cpa: 2.5, cpc: 1.2 },
  perfume: { cpa: 1.3 },
  real_estate: { cpl: 2.5, cpm: 1.2, cpc: 1.3 },
  education: { cpm: 0.6, cpc: 0.7, cpl: 0.8 },
  events: { cpa: 0.5 },
  charity: { cpa: 1.0 },
  apps: { cpi: 1.0 },
  b2b: { cpl: 2.0, cpc: 1.5, cpm: 1.3 },
}

/** Lead → qualified → deal, per industry (leads objective only). */
export const LEAD_FUNNEL: Readonly<Record<Industry, { qualified: number; close: number }>> = {
  general: { qualified: 0.4, close: 0.1 },
  food: { qualified: 0.5, close: 0.2 },
  coffee: { qualified: 0.5, close: 0.2 },
  fashion: { qualified: 0.4, close: 0.15 },
  perfume: { qualified: 0.4, close: 0.15 },
  real_estate: { qualified: 0.35, close: 0.03 },
  education: { qualified: 0.45, close: 0.2 },
  events: { qualified: 0.5, close: 0.3 },
  charity: { qualified: 0.5, close: 0.3 },
  apps: { qualified: 0.4, close: 0.1 },
  b2b: { qualified: 0.3, close: 0.1 },
}

export const DEFAULT_SPLIT: Readonly<Record<Objective, Partial<Record<Platform, number>>>> = {
  awareness: { snapchat: 40, tiktok: 35, meta: 15, x: 10 },
  traffic: { snapchat: 30, tiktok: 25, meta: 20, google: 15, openai_ads: 10 },
  leads: { snapchat: 30, meta: 25, tiktok: 20, google: 15, openai_ads: 10 },
  sales: { snapchat: 30, tiktok: 25, meta: 20, google: 15, openai_ads: 10 },
  app_install: { tiktok: 35, snapchat: 30, meta: 20, google: 15 },
  followers: { tiktok: 40, snapchat: 30, meta: 30 },
  // BUDGET-PLANNER-TWO-GOALS-001 — an offline branch path is measured by impressions and landing-page visits only.
  branches: { snapchat: 35, tiktok: 25, meta: 25, google: 15 },
}

const LEVEL_COST: Readonly<Record<Level, number>> = { conservative: 1.25, expected: 1, ambitious: 0.8 }
const LEVEL_SPREAD: Readonly<Record<Level, number>> = { conservative: 0.1, expected: 0.2, ambitious: 0.35 }
/** An unconfirmed unit cost widens every range by this much. */
const UNVERIFIED_SPREAD = 0.1

/* ── Seasons ─────────────────────────────────────────────────────────────────────────────── */

export type SeasonKey =
  | 'ramadan' | 'last_ten' | 'eid_fitr' | 'eid_adha' | 'white_friday' | 'national_day' | 'founding_day' | 'summer' | 'school'

export const SEASON_FACTOR: Readonly<Record<SeasonKey, number>> = {
  ramadan: 1.35, last_ten: 1.5, eid_fitr: 1.25, eid_adha: 1.2, white_friday: 1.5,
  national_day: 1.2, founding_day: 1.1, summer: 0.9, school: 1.1,
}

const hijri = (() => {
  try {
    return new Intl.DateTimeFormat('en', { calendar: 'islamic-umalqura', numberingSystem: 'latn', day: 'numeric', month: 'numeric', timeZone: 'UTC' })
  } catch {
    return null
  }
})()

/** The seasons a calendar day falls in (Riyadh dates; Hijri months from Umm al-Qura). */
export function seasonsOn(day: Date): SeasonKey[] {
  const out: SeasonKey[] = []
  const m = day.getUTCMonth() + 1
  const dd = day.getUTCDate()
  if (hijri) {
    const parts = hijri.formatToParts(day)
    const hm = Number(parts.find((p) => p.type === 'month')?.value)
    const hd = Number(parts.find((p) => p.type === 'day')?.value)
    if (hm === 9) out.push(hd >= 21 ? 'last_ten' : 'ramadan')
    if (hm === 10 && hd <= 4) out.push('eid_fitr')
    if (hm === 12 && hd >= 8 && hd <= 13) out.push('eid_adha')
  }
  if (m === 11 && dd >= 20) out.push('white_friday')
  if (m === 9 && dd >= 18 && dd <= 24) out.push('national_day')
  if (m === 2 && dd >= 20 && dd <= 23) out.push('founding_day')
  if ((m === 8 && dd >= 15) || (m === 9 && dd <= 5)) out.push('school')
  else if (m === 7 || m === 8) out.push('summer')
  return out
}

export interface SeasonRead { factor: number; seasons: SeasonKey[]; days: number }

/** The average cost factor over the period, and every season it touches. */
export function seasonFactor(start: string, end: string): SeasonRead {
  const a = new Date(`${start}T00:00:00Z`)
  const b = new Date(`${end}T00:00:00Z`)
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime()) || b < a) return { factor: 1, seasons: [], days: 0 }
  let sum = 0
  let days = 0
  const seen = new Set<SeasonKey>()
  for (let t = a.getTime(); t <= b.getTime() && days < 400; t += 86_400_000) {
    const s = seasonsOn(new Date(t))
    s.forEach((k) => seen.add(k))
    sum += s.length ? Math.max(...s.map((k) => SEASON_FACTOR[k])) : 1
    days += 1
  }
  return { factor: days ? sum / days : 1, seasons: [...seen], days }
}

/* ── The plan ────────────────────────────────────────────────────────────────────────────── */

export interface PlanInput {
  objective: Objective
  industry: Industry
  mode: Mode
  /** SAR, used when mode = 'budget'. */
  budget: number
  /** Results wanted, used when mode = 'target'. */
  target: number
  /** Percent per platform; platforms at 0 are left out. */
  split: Partial<Record<Platform, number>>
  start: string
  end: string
  /** Average order value, SAR (sales only). */
  aov?: number
  /** Margin 0–1 (sales only). */
  margin?: number
  /** Unit costs read from the project's own history, SAR, by platform. They outrank every default. */
  history?: Partial<Record<Platform, number>>
  /** Cost per result the user typed himself, SAR: taken exactly as given — no level, season or saturation on it. */
  fixed?: Partial<Record<Platform, number>>
}

export type Confidence = 'high' | 'medium' | 'low'
export type Warning = 'min_daily' | 'learning' | 'no_cost'

export interface Range { low: number; base: number; high: number }

export interface PlatformPlan {
  platform: Platform
  percent: number
  budget: number
  daily: number
  unitCost: number | null
  source: 'history' | 'data' | 'default'
  results: Range
  clicks: number
  impressions: number
  creatives: number
  warnings: Warning[]
}

export interface LevelPlan {
  level: Level
  budget: number
  results: Range
  platforms: PlatformPlan[]
  revenue: Range | null
  roas: number | null
  profit: number | null
}

export interface Plan {
  days: number
  season: SeasonRead
  confidence: Confidence
  levels: Record<Level, LevelPlan>
  test: { days: number; budget: number }
  funnel: { qualified: number; deals: number } | null
  breakevenRoas: number | null
}

function saturation(daily: number): number {
  if (daily <= 5000) return 1
  return Math.min(1.5, 1 + 0.1 * Math.ceil((daily - 5000) / 5000))
}

function baseCost(p: Platform, input: PlanInput): { cost: number | null; source: PlatformPlan['source']; verified: boolean } {
  const metric = OBJECTIVE_METRIC[input.objective]
  const hist = input.history?.[p]
  if (hist && hist > 0) return { cost: hist, source: 'history', verified: true }
  const b = BENCHMARKS[p][metric]
  if (b.value === null) return { cost: null, source: 'default', verified: false }
  const f = INDUSTRY_FACTORS[input.industry][metric] ?? 1
  return { cost: b.value * f, source: b.verified ? 'data' : 'default', verified: b.verified && f === 1 }
}

function activeSplit(split: PlanInput['split']): [Platform, number][] {
  const rows = PLATFORMS.map((p) => [p, Math.max(0, split[p] ?? 0)] as [Platform, number]).filter(([, n]) => n > 0)
  const total = rows.reduce((s, [, n]) => s + n, 0)
  return total > 0 ? rows.map(([p, n]) => [p, (n / total) * 100]) : []
}

/**
 * The most a click can turn into, by objective. A default cost per result may not promise more results than the
 * clicks it buys could give (Google's starting cost per order read 909 orders from 3,529 clicks). A cost the user
 * typed himself is his number and is left alone.
 */
export const MAX_CLICK_RATE: Readonly<Partial<Record<Objective, number>>> = { sales: 0.05, leads: 0.15, app_install: 0.3 }

function results(budget: number, cost: number, objective: Objective): number {
  return objective === 'awareness' ? (budget / cost) * 1000 : budget / cost
}

function levelPlan(input: PlanInput, level: Level, days: number, season: number): LevelPlan {
  const rows = activeSplit(input.split)
  const costs = rows.map(([p]) => ({ p, ...baseCost(p, input) }))
  const unit = (p: Platform, daily: number) => {
    const own = input.fixed?.[p]
    if (own && own > 0) return own
    const c = costs.find((x) => x.p === p)
    return c?.cost ? c.cost * LEVEL_COST[level] * season * saturation(daily) : null
  }

  // How much money: given, or solved from the target (twice, so saturation settles).
  let budget = Math.max(0, input.mode === 'budget' ? input.budget : 0)
  if (input.mode === 'target') {
    for (let i = 0; i < 3; i += 1) {
      let perRiyal = 0
      rows.forEach(([p, pct]) => {
        const c = unit(p, (budget * pct) / 100 / days)
        if (!c) return
        const ceiling = MAX_CLICK_RATE[input.objective]
        const b = BENCHMARKS[p]
        const clicksPerRiyal = Math.min((1000 / ((b.cpm.value ?? 10) * season * LEVEL_COST[level])) * (b.ctr.value ?? 0.01), 1 / ((b.cpc.value ?? 1) * season * LEVEL_COST[level]))
        const own = (input.fixed?.[p] ?? 0) > 0
        const one = results(1, c, input.objective)
        perRiyal += (pct / 100) * (ceiling && !own ? Math.min(one, clicksPerRiyal * ceiling) : one)
      })
      budget = perRiyal > 0 ? Math.max(0, input.target) / perRiyal : 0
    }
  }

  const spread = LEVEL_SPREAD[level]
  const platforms: PlatformPlan[] = rows.map(([p, pct]) => {
    const pb = (budget * pct) / 100
    const daily = pb / days
    const c = unit(p, daily)
    const meta = costs.find((x) => x.p === p)
    const raw = c ? results(pb, c, input.objective) : 0
    const s = spread + (meta?.verified || (input.fixed?.[p] ?? 0) > 0 ? 0 : UNVERIFIED_SPREAD)
    const b = BENCHMARKS[p]
    const cpm = (b.cpm.value ?? 10) * season * LEVEL_COST[level]
    const cpc = (b.cpc.value ?? 1) * season * LEVEL_COST[level]
    const impressions = input.objective === 'awareness' ? raw : (pb / cpm) * 1000
    const clicks = (input.objective === 'traffic' || input.objective === 'branches') ? raw : Math.min(impressions * (b.ctr.value ?? 0.01), pb / cpc)
    const ceiling = MAX_CLICK_RATE[input.objective]
    const own = (input.fixed?.[p] ?? 0) > 0
    const base = ceiling && !own ? Math.min(raw, clicks * ceiling) : raw
    const warnings: Warning[] = []
    if (!c) warnings.push('no_cost')
    if (pb > 0 && daily < MIN_DAILY[p]) warnings.push('min_daily')
    if (c && ['sales', 'leads', 'app_install'].includes(input.objective) && (base / days) * 7 < 50) warnings.push('learning')
    return {
      platform: p,
      percent: pct,
      budget: pb,
      daily,
      unitCost: c,
      source: meta?.source ?? 'default',
      results: { low: base * (1 - s), base, high: base * (1 + s) },
      clicks,
      impressions,
      creatives: Math.min(12, 3 + Math.floor(pb / 5000)),
      warnings,
    }
  })

  const sum = (k: keyof Range) => platforms.reduce((t, x) => t + x.results[k], 0)
  const res: Range = { low: sum('low'), base: sum('base'), high: sum('high') }
  const aov = input.objective === 'sales' && input.aov && input.aov > 0 ? input.aov : null
  const revenue = aov ? { low: res.low * aov, base: res.base * aov, high: res.high * aov } : null
  const roas = revenue && budget > 0 ? revenue.base / budget : null
  const margin = input.margin && input.margin > 0 ? input.margin : null
  const profit = revenue && margin ? revenue.base * margin - budget : null
  return { level, budget, results: res, platforms, revenue, roas, profit }
}

export function planDays(start: string, end: string): number {
  const a = Date.parse(`${start}T00:00:00Z`)
  const b = Date.parse(`${end}T00:00:00Z`)
  if (Number.isNaN(a) || Number.isNaN(b) || b < a) return 30
  return Math.round((b - a) / 86_400_000) + 1
}

export function computePlan(input: PlanInput): Plan {
  const days = planDays(input.start, input.end)
  const season = seasonFactor(input.start, input.end)
  const levels = {
    conservative: levelPlan(input, 'conservative', days, season.factor),
    expected: levelPlan(input, 'expected', days, season.factor),
    ambitious: levelPlan(input, 'ambitious', days, season.factor),
  }
  const exp = levels.expected
  const sources = exp.platforms.map((p) => p.source)
  const confidence: Confidence = sources.length === 0
    ? 'low'
    : sources.every((s) => s === 'history')
      ? 'high'
      : sources.some((s) => s === 'default') ? 'low' : 'medium'
  const testDays = Math.min(14, Math.max(7, Math.round(days * 0.25)))
  const funnel = input.objective === 'leads'
    ? {
        qualified: exp.results.base * LEAD_FUNNEL[input.industry].qualified,
        deals: exp.results.base * LEAD_FUNNEL[input.industry].qualified * LEAD_FUNNEL[input.industry].close,
      }
    : null
  const breakevenRoas = input.objective === 'sales' && input.margin && input.margin > 0 ? 1 / input.margin : null
  return {
    days,
    season,
    confidence,
    levels,
    test: { days: Math.min(testDays, days), budget: exp.budget * 0.25 },
    funnel,
    breakevenRoas,
  }
}

/* ── Money and numbers, for display ──────────────────────────────────────────────────────── */

/** SAR → the plan's currency. The only conversion in the planner. */
export function toCurrency(sar: number, currency: Currency): number {
  return currency === 'USD' ? sar / SAR_PER_USD : sar
}

/** The plan's currency → SAR (what the user typed is in the plan's currency). */
export function fromCurrency(amount: number, currency: Currency): number {
  return currency === 'USD' ? amount * SAR_PER_USD : amount
}

const fmt = (n: number, digits = 0) =>
  new Intl.NumberFormat('en-US', { maximumFractionDigits: digits, minimumFractionDigits: 0 }).format(n)

/** Every money figure carries its mark — never a bare number. Latin digits everywhere. */
export function money(sar: number, currency: Currency, _ar?: boolean): string {
  const n = toCurrency(sar, currency)
  return withMark(fmt(n, Math.abs(n) < 10 ? 2 : 0), currency)
}

export function compact(n: number): string {
  const a = Math.abs(n)
  if (a >= 1_000_000) return `${fmt(n / 1_000_000, a >= 10_000_000 ? 0 : 1)}M`
  if (a >= 10_000) return `${fmt(n / 1000, 0)}K`
  return fmt(n, a < 10 ? 1 : 0)
}

export function defaultSplit(objective: Objective): Partial<Record<Platform, number>> {
  return { ...DEFAULT_SPLIT[objective] }
}

/* ── Two goals (BUDGET-PLANNER-TWO-GOALS-001) ─────────────────────────────────────────────
 * Owner 2026-12-04: a campaign may carry two paths (online sales and offline branches). The second goal takes a share of
 * the money and is planned on its own, with its own default split and costs; nothing is blended into one figure. */

export const MIN_SECOND_SHARE = 10
export const MAX_SECOND_SHARE = 90

export interface TwoGoalPlan { first: Plan; second: Plan | null; total: number }

export function computeGoals(
  input: PlanInput,
  second: { objective: Objective; share: number } | null,
  level: Level,
): TwoGoalPlan {
  if (!second || second.objective === input.objective) {
    const first = computePlan(input)
    return { first, second: null, total: first.levels[level].budget }
  }
  const share = Math.min(MAX_SECOND_SHARE, Math.max(MIN_SECOND_SHARE, second.share)) / 100
  const firstBudget = input.mode === 'budget' ? input.budget * (1 - share) : input.budget
  const first = computePlan({ ...input, budget: firstBudget })
  const firstSpend = first.levels[level].budget
  const secondBudget = input.mode === 'budget' ? input.budget * share : (firstSpend / (1 - share)) * share
  const two = computePlan({
    ...input,
    objective: second.objective,
    mode: 'budget',
    budget: secondBudget,
    split: defaultSplit(second.objective),
    fixed: undefined,
    history: undefined,
  })
  return { first, second: two, total: firstSpend + two.levels[level].budget }
}
