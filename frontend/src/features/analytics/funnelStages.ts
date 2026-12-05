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
