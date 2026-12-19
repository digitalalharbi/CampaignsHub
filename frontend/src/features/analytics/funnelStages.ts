/**
 * SHOW-AVAILABLE-002 — Owner 2026-11-20: «أي جزء بدل صفر أو لا توجد بيانات لا يظهر بالأساس». A funnel stage is drawn only
 * when it holds a figure above zero; a stage the platform never sent, or one at zero, is left out (a «زيارات صفحة الهبوط»
 * row on a campaign whose goal is not visits, «0 · تسرّب 100%» under it). Fewer than two stages left is not a funnel.
 *
 * Kept apart from the charts so the report's page list can ask the same question without loading a chart.
 */
export const shownFunnelStages = <T extends { count: number | null | undefined }>(stages: T[]): T[] =>
  stages.filter((s) => s.count !== null && s.count !== undefined && s.count > 0)
export const hasFunnel = (stages: Array<{ count: number | null | undefined }>): boolean => shownFunnelStages(stages).length >= 2

/**
 * FUNNEL-TREND-001 (Owner 2026-12-19) — the end-to-end rate over time, from the report's OWN daily rows.
 *
 * `series` is the days the report already carries (`payload.timeseries`), `previous` the previous window's totals. Nothing is
 * assumed: a day is drawn only where both stages state a figure, and the whole line is withheld unless those days ADD UP to the
 * funnel's own headline counts (within 2%) — a series that does not sum to the figure beside it is a different definition,
 * and a sparkline of it would contradict the number it sits under.
 */
export type FunnelDailyRow = Record<string, unknown>
export type FunnelPreviousTotals = Record<string, number | null | undefined>

const figure = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const agrees = (sum: number, total: number): boolean => total > 0 && Math.abs(sum - total) <= total * 0.02

export function funnelRateSeries(series: ReadonlyArray<FunnelDailyRow> | null | undefined, firstKey: string | undefined, lastKey: string | undefined, firstTotal: number, lastTotal: number): number[] {
  if (!series || !firstKey || !lastKey || firstKey === lastKey || series.length < 2) return []
  let sumFirst = 0
  let sumLast = 0
  const rates: number[] = []
  for (const row of series) {
    const a = figure(row[firstKey])
    const b = figure(row[lastKey])
    if (a !== null) sumFirst += a
    if (b !== null) sumLast += b
    if (a !== null && a > 0 && b !== null) rates.push(b / a)
  }
  // A line that does not add up to the figure beside it is withheld, never approximated.
  if (!agrees(sumFirst, firstTotal) || !agrees(sumLast, lastTotal)) return []

  return rates.length >= 2 ? rates : []
}

/** The previous window's end-to-end rate between the same two stages — null unless both are stated there. */
export function funnelPreviousRate(previous: FunnelPreviousTotals | null | undefined, firstKey: string | undefined, lastKey: string | undefined): number | null {
  if (!previous || !firstKey || !lastKey || firstKey === lastKey) return null
  const a = figure(previous[firstKey])
  const b = figure(previous[lastKey])

  return a !== null && a > 0 && b !== null ? b / a : null
}
