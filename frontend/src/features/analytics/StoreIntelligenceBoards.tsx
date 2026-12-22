import StoreAttributionCenter from './StoreAttributionCenter'
import StoreCustomerBoard from './StoreCustomerBoard'
import StoreMatchGradesBoard from './StoreMatchGradesBoard'
import StoreTrailBoard from './StoreTrailBoard'
import StoreJourneyBoard from './StoreJourneyBoard'
import type { StoreCustomersPayload, StoreJourneyPayload, StoreMatchPayload, StoreTrailPayload, ThreeSourcesPayload } from './storeAnalyticsApi'

/**
 * STORE-INTELLIGENCE-001 / STORE-REPORT-SECTIONS-001 (Owner 2026-12-19) — the store's attribution match, customers and order match
 * grades, as ONE chunk. The analytics store tab and the live and saved reports all load it (each by a dynamic import of this module), so
 * the three boards cost one lazy chunk, not one apiece — the shared report's byte budget counts every chunk the loader has to name.
 */
export { StoreAttributionCenter, StoreCustomerBoard, StoreJourneyBoard, StoreMatchGradesBoard, StoreTrailBoard }

export type StorePartKind = 'attribution' | 'customers' | 'match' | 'trail' | 'journey'

/** The store's own order count under a three-sources reading: what carries evidence of a platform plus what carries none. */
export function storeOrdersOf(t: ThreeSourcesPayload): number {
  return t.rows.reduce((a, r) => a + (r.store_confirmed?.orders ?? 0), 0) + (t.store_unattributed?.orders ?? 0)
}

/** One of the three parts, from a report's own section. */
export function StoreIntelligencePart({ which, data, ar, currency }: { which: StorePartKind; data: unknown; ar: boolean; currency: string | null }) {
  if (which === 'attribution') {
    const t = data as ThreeSourcesPayload

    return Array.isArray(t.rows) ? <div data-testid="report-store-attribution" className="min-w-0"><StoreAttributionCenter compare={t} ar={ar} storeOrders={storeOrdersOf(t)} /></div> : null
  }
  if (which === 'customers') return <div data-testid="report-store-customers" className="min-w-0"><StoreCustomerBoard data={data as StoreCustomersPayload} ar={ar} currency={currency} /></div>

  if (which === 'journey') return <div data-testid="report-store-journey" className="min-w-0"><StoreJourneyBoard data={data as StoreJourneyPayload} ar={ar} /></div>

  if (which === 'trail') return <div data-testid="report-store-trail" className="min-w-0"><StoreTrailBoard data={data as StoreTrailPayload} ar={ar} /></div>

  return <div data-testid="report-store-match" className="min-w-0"><StoreMatchGradesBoard data={data as StoreMatchPayload} ar={ar} /></div>
}

type Carrier = { currency?: string | null; report_sections?: unknown; store_attribution?: unknown; store_customers?: unknown; store_match?: unknown; store_trail?: unknown; store_journey?: unknown }

/**
 * The parts a report's payload carries — the server sends a part only where its section is shown (hidden means absent), so presence is the
 * whole test: the live link's store tab and a saved report's page draw the same three, in the tab's order.
 */
export function StoreIntelligenceParts({ payload, ar, only }: { payload: object; ar: boolean; only?: StorePartKind }) {
  return (
    <>
      {(['attribution', 'trail', 'journey', 'match', 'customers'] as const).map((k) => {
        const data = (payload as Carrier)[`store_${k}`]

        return (!only || only === k) && data
          ? <StoreIntelligencePart key={k} which={k} data={data} ar={ar} currency={(payload as Carrier).currency ?? null} />
          : null
      })}
    </>
  )
}
