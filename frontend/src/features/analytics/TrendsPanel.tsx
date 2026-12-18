import { useSummary, type MetricFilters } from './api'
import { TrendsBoard, trendRowsFromSummary } from './TrendsBoard'

type Range = Parameters<typeof useSummary>[1]

/** Analytics: reads the project's summary and hands the figures to the shared trends board (the live and saved reports hand it theirs). */
export function TrendsPanel({ projectId, range, filters, ar }: { projectId: string | null; range: Range; filters?: MetricFilters; ar: boolean }) {
  const summary = useSummary(projectId, range, filters)
  const data = summary.data
  if (!data?.current || !data.previous) return null
  if (data.previous_rows_in_scope === false) return null
  const rows = trendRowsFromSummary(data, ['spend', 'impressions', 'clicks', 'conversions', 'revenue', 'roas', 'cpa'], ar, data.currency ?? null)

  return <TrendsBoard rows={rows} ar={ar} />
}
