import type { LivePayload } from '@/features/reports/api'

/** The funnel's stages — impressions down to the result — without their cost: how far people went, not what each step cost. Unreported stages are left out. */
export function funnelStages(payload: LivePayload) {
  return (payload.funnel ?? []).filter((s) => s.reported).map((s) => ({ ...s, cost_per: null }))
}

/** A funnel is drawn only when at least two stages were reported — one stage is a number, not a path. */
export const funnelHasShape = (payload: LivePayload): boolean => (payload.funnel ?? []).filter((s) => s.reported).length >= 2

/**
 * FUNNEL-TREND-001 — what a report hands the funnel board so it can draw the rate over time and against the last window:
 * its own daily rows, and the previous window's totals ONLY where the report says the two windows are comparable.
 */
export function funnelTrendInput(payload: LivePayload) {
  const comparable = payload.comparison?.comparable !== false
  const since = payload.period?.comparison_ar || payload.period?.comparison_en ? { ar: payload.period.comparison_ar, en: payload.period.comparison_en } : undefined

  return { series: payload.timeseries ?? [], previous: comparable ? (payload.previous_totals ?? null) : null, since }
}
