import { useMemo } from 'react'
import { getData } from '@/lib/api/client'
import { useSwrQuery } from '@/lib/query/swr'
import { useTimeseries } from '../api'
import type { DailyPoint } from '../AttributionBoard'
import type { StoreDepthPayload, ThreeSourcesPayload } from '../storeAnalyticsApi'
import type { StorePayload } from './storeTypes'

/**
 * ATTRIBUTION-BOARD-001 — what the analytics tab adds to the match payload: the three sources' comparison and the daily orders of
 * each source (platforms from the timeseries, the website's purchases from its own series, the store's orders from its trend).
 * Every read is the product's existing one (same cache keys), scoped to the project and the chosen period.
 */
export function useAttributionBoardData(projectId: string, range: { from: string; to: string }, site: StorePayload | undefined) {
  const three = useSwrQuery({
    name: 'three-sources', scope: [projectId], window: [range.from, range.to],
    queryFn: () => getData<ThreeSourcesPayload>(`/projects/${projectId}/measurement/compare?from=${range.from}&to=${range.to}`),
  })
  const depth = useSwrQuery({
    name: 'store-depth', scope: [projectId], window: [range.from, range.to],
    queryFn: () => getData<StoreDepthPayload>(`/projects/${projectId}/commerce/depth?from=${range.from}&to=${range.to}`),
  })
  const ts = useTimeseries(projectId, range)

  const daily = useMemo<DailyPoint[]>(() => {
    const by = new Map<string, DailyPoint>()
    const at = (date: string) => { let d = by.get(date); if (!d) { d = { date, platform: null, site: null, store: null }; by.set(date, d) } return d }
    for (const p of Array.isArray(ts.data) ? ts.data : []) at(p.date).platform = typeof p.conversions === 'number' ? p.conversions : null
    for (const p of Array.isArray(site?.series) ? site!.series! : []) at(p.date).site = p.purchases
    for (const p of depth.data?.state === 'ready' && Array.isArray(depth.data.trend) ? depth.data.trend : []) at(p.date).store = p.orders

    return [...by.values()].sort((a, b) => a.date.localeCompare(b.date))
  }, [ts.data, site?.series, depth.data])

  return { three: three.data && Array.isArray(three.data.rows) ? three.data : null, daily, loading: three.isLoading }
}
