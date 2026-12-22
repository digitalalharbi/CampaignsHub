import StoreAttributionCenter from './StoreAttributionCenter'
import StoreCustomerBoard from './StoreCustomerBoard'
import StoreMatchGradesBoard from './StoreMatchGradesBoard'
import StoreTrailBoard, { type TrailSpend } from './StoreTrailBoard'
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
export function StoreIntelligencePart({ which, data, ar, currency, compare = null, spend = null }: { which: StorePartKind; data: unknown; ar: boolean; currency: string | null; compare?: ThreeSourcesPayload | null; spend?: TrailSpend | null }) {
  if (which === 'attribution') {
    const t = data as ThreeSourcesPayload

    return Array.isArray(t.rows) ? <div data-testid="report-store-attribution" className="min-w-0"><StoreAttributionCenter compare={t} ar={ar} storeOrders={storeOrdersOf(t)} /></div> : null
  }
  if (which === 'customers') return <div data-testid="report-store-customers" className="min-w-0"><StoreCustomerBoard data={data as StoreCustomersPayload} ar={ar} currency={currency} /></div>

  if (which === 'journey') return <div data-testid="report-store-journey" className="min-w-0"><StoreJourneyBoard data={data as StoreJourneyPayload} ar={ar} /></div>

  if (which === 'trail') return <div data-testid="report-store-trail" className="min-w-0"><StoreTrailBoard data={data as StoreTrailPayload} ar={ar} compare={compare} spend={spend} /></div>

  return <div data-testid="report-store-match" className="min-w-0"><StoreMatchGradesBoard data={data as StoreMatchPayload} ar={ar} /></div>
}

type Carrier = { currency?: string | null; report_sections?: unknown; store_attribution?: unknown; store_customers?: unknown; store_match?: unknown; store_trail?: unknown; store_journey?: unknown }

/**
 * The parts a report's payload carries — the server sends a part only where its section is shown (hidden means absent), so presence is the
 * whole test: the live link's store tab and a saved report's page draw the same parts, in the tab's order.
 *
 * STORE-SOURCE-BOARD-001 — where the order-source part is shown, it is the ONE board of real sources, and it carries the attribution match
 * (the platforms' claims and the website) and the match grades inside it: those two are not drawn again beside it. Shown alone, without
 * the order-source part, each keeps its own board.
 */
export function StoreIntelligenceParts({ payload, ar, only, skip = [], spend = null }: { payload: object; ar: boolean; only?: StorePartKind; skip?: StorePartKind[]; spend?: TrailSpend | null }) {
  const p = payload as Carrier
  const unified = !!p.store_trail
  const compare = Array.isArray((p.store_attribution as ThreeSourcesPayload | undefined)?.rows) ? p.store_attribution as ThreeSourcesPayload : null

  return (
    <>
      {(['trail', 'attribution', 'journey', 'match', 'customers'] as const).map((k) => {
        const data = p[`store_${k}`]
        if ((unified && (k === 'attribution' || k === 'match')) || skip.includes(k)) return null

        return (!only || only === k) && data
          ? <StoreIntelligencePart key={k} which={k} data={data} ar={ar} currency={p.currency ?? null} compare={compare} spend={spend} />
          : null
      })}
    </>
  )
}
