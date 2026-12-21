import type { AlertEvent } from './api'
import { numbersFor, requiredFor } from './alertWords'

/**
 * ALERTS-CARDS-001 (Owner, 2026-12-21) — what an alert card draws in its «ماذا حدث» box, read from what the server sent and never
 * invented: a change (before → now, with how much it moved), a budget (how much of it is spent), or the facts the server said
 * (each its own chip). An alert that carries none of these draws its sentence instead.
 */
export type AlertFigure =
  | { kind: 'change'; metric: string | null; before: number; now: number; delta: number | null; windowDays: number | null; threshold: string | null }
  | { kind: 'budget'; ratio: number; spend: number; budget: number; currency: string | null; said: string | null }
  | { kind: 'facts'; facts: string[] }
  | { kind: 'none' }

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

export function alertFigure(e: AlertEvent, locale: 'ar' | 'en'): AlertFigure {
  const ev = e.evidence
  const before = num(ev?.before)
  const now = num(ev?.now)
  if (ev && before !== null && now !== null) {
    return {
      kind: 'change',
      metric: ev.metric,
      before,
      now,
      // A change from zero has no percentage; it is drawn as the two figures alone.
      delta: before !== 0 ? Math.round((100 * (now - before)) / Math.abs(before)) : null,
      windowDays: ev.window_days,
      threshold: ev.threshold !== null && ev.threshold_unit === '%' ? `${ev.threshold}%` : null,
    }
  }

  const ctx = e.context ?? {}
  const spend = num(ctx.spend)
  const budget = num(ctx.budget)
  if (spend !== null && budget !== null && budget > 0 && ctx.basis_class !== 'unmeasurable') {
    // The server's own words for the two amounts (with the currency it knows), minus the percentage the box draws big.
    const said = numbersFor(e, locale).replace(/\s*\([^()]*%[^()]*\)\s*$/u, '').trim()
    const currency = typeof ctx.budget_currency === 'string' ? ctx.budget_currency : typeof ctx.currency === 'string' ? ctx.currency : null

    return { kind: 'budget', ratio: num(ctx.ratio) ?? spend / budget, spend, budget, currency, said: said === '' ? null : said }
  }

  const facts = numbersFor(e, locale).split(' · ').map((f) => f.trim()).filter((f) => f !== '')

  return facts.length > 0 ? { kind: 'facts', facts } : { kind: 'none' }
}

/** A figure as the card prints it: two decimals at most, a return with its «×». */
export function figureText(v: number, metric: string | null): string {
  const shown = Number.isInteger(v) ? String(v) : v.toFixed(2)

  return metric === 'roas' ? `${shown}×` : shown
}

/**
 * The one thing required, as the card's coloured box says it: the first step big, the rest small. The server writes the steps
 * joined by «←» («جدّد الميزانية ← أو اتركها تنتهي.»); the box draws its own arrow, so the joiner and the closing stop are dropped.
 */
export function requiredSteps(e: AlertEvent, locale: 'ar' | 'en'): { first: string; rest: string } | null {
  const said = requiredFor(e, locale)
  if (said === null || said.trim() === '') return null
  const steps = said.split('←').map((s) => s.trim().replace(/[.。]$/u, '')).filter((s) => s !== '')
  if (steps.length === 0) return null

  return { first: steps[0] ?? '', rest: steps.slice(1).join(' · ') }
}

/** The figure the change box names, in the reader's words. Unknown metrics fall back to the alert's kind. */
export const METRIC_WORD: Record<string, { ar: string; en: string }> = {
  cpa: { ar: 'تكلفة النتيجة', en: 'Cost per result' },
  cpl: { ar: 'تكلفة العميل', en: 'Cost per lead' },
  roas: { ar: 'العائد', en: 'ROAS' },
  ctr: { ar: 'معدل النقر', en: 'CTR' },
  cpc: { ar: 'تكلفة النقرة', en: 'CPC' },
  cpm: { ar: 'تكلفة الألف ظهور', en: 'CPM' },
  spend: { ar: 'الصرف', en: 'Spend' },
  budget_used: { ar: 'الصرف من الميزانية', en: 'Budget spent' },
  conversions: { ar: 'النتائج', en: 'Results' },
}
