import StoreAttributionCenter from './StoreAttributionCenter'
import StoreCustomerBoard from './StoreCustomerBoard'
import StoreMatchGradesBoard from './StoreMatchGradesBoard'
import StoreTrailBoard, { type TrailSpend } from './StoreTrailBoard'
import type { AdsTotals, StoreCustomersPayload, StoreMatchPayload, StoreTrailPayload, ThreeSourcesPayload, TrailPlatformsPart, TrailProducts, TrailVersusPart } from './storeAnalyticsApi'

/**
 * STORE-INTELLIGENCE-001 / STORE-REPORT-SECTIONS-001 (Owner 2026-12-19) — the store's attribution match, customers and order match
 * grades, as ONE chunk. The analytics store tab and the live and saved reports all load it (each by a dynamic import of this module), so
 * the three boards cost one lazy chunk, not one apiece — the shared report's byte budget counts every chunk the loader has to name.
 */
export { StoreAttributionCenter, StoreCustomerBoard, StoreMatchGradesBoard, StoreTrailBoard }

export type StorePartKind = 'attribution' | 'customers' | 'match' | 'trail'

/** The store's own order count under a three-sources reading: what carries evidence of a platform plus what carries none. */
export function storeOrdersOf(t: ThreeSourcesPayload): number {
  return t.rows.reduce((a, r) => a + (r.store_confirmed?.orders ?? 0), 0) + (t.store_unattributed?.orders ?? 0)
}

/** One of the three parts, from a report's own section. */
/**
 * STORE-TRAIL-PARTS-001 — the trail as a report sends it: its two parts that name platforms are sections of their own, each absent when
 * hidden. A part sent puts its rows back on the trail; a part absent leaves the board without it. An older saved report that carries
 * them inside the trail itself is read the same way (the server splits it before the switches apply, so this never shows a hidden part).
 */
type TrailParts = { platforms?: TrailPlatformsPart | null; versus?: TrailVersusPart | null; totals?: AdsTotals | null; products?: TrailProducts | null }

export function withParts(trail: StoreTrailPayload, parts: TrailParts = {}): { trail: StoreTrailPayload; show: { platforms: boolean; versus: boolean; totals: boolean; products: boolean } } {
  const inline = Array.isArray(trail.platforms) && trail.platforms.length > 0
  const platforms = parts.platforms?.platforms ?? (inline ? trail.platforms : [])
  const differences = parts.versus?.differences ?? (Array.isArray(trail.differences) ? trail.differences : [])
  const previous = trail.previous ? { ...trail.previous, platforms: parts.platforms?.previous ?? trail.previous.platforms } : trail.previous

  return {
    trail: { ...trail, platforms, differences, windows: parts.versus?.windows ?? trail.windows, previous, ads: parts.totals ?? trail.ads ?? null, products: parts.products ?? trail.products ?? null },
    // STORE-ADS-TOTALS-001 — the totals are drawn where the report sent them (an operator can hide them like any part).
    show: {
      platforms: !!parts.platforms || inline, versus: !!parts.versus || (Array.isArray(trail.differences) && trail.differences.length > 0), totals: !!(parts.totals ?? trail.ads),
      // STORE-ADS-PRODUCTS-001 — the products the orders from ads bought, where the report sent them.
      products: !!(parts.products ?? trail.products),
    },
  }
}

export function StoreIntelligencePart({ which, data, ar, currency, compare = null, spend = null, parts = {}, hidden = [] }: { hidden?: readonly string[]; which: StorePartKind; data: unknown; ar: boolean; currency: string | null; compare?: ThreeSourcesPayload | null; spend?: TrailSpend | null; parts?: TrailParts }) {
  if (which === 'attribution') {
    const t = data as ThreeSourcesPayload

    return Array.isArray(t.rows) ? <div data-testid="report-store-attribution" className="min-w-0"><StoreAttributionCenter compare={t} ar={ar} storeOrders={storeOrdersOf(t)} /></div> : null
  }
  if (which === 'customers') return <div data-testid="report-store-customers" className="min-w-0"><StoreCustomerBoard data={data as StoreCustomersPayload} ar={ar} currency={currency} /></div>


  if (which === 'trail') {
    const { trail, show } = withParts(data as StoreTrailPayload, parts)

    return <div data-testid="report-store-trail" className="min-w-0"><StoreTrailBoard data={trail} ar={ar} compare={compare} spend={spend} show={{ ...show, sources: !hidden.includes('store_trail_sources'), why: !hidden.includes('store_trail_why') }} /></div>
  }

  return <div data-testid="report-store-match" className="min-w-0"><StoreMatchGradesBoard data={data as StoreMatchPayload} ar={ar} /></div>
}

type Carrier = { currency?: string | null; report_sections?: unknown; store_attribution?: unknown; store_customers?: unknown; store_match?: unknown; store_trail?: unknown; store_trail_platforms?: TrailPlatformsPart | null; store_trail_versus?: TrailVersusPart | null; store_trail_totals?: AdsTotals | null; store_trail_products?: TrailProducts | null; store_journey?: unknown }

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
  const listed = (payload as { report_parts_off?: unknown }).report_parts_off
  const off = Array.isArray(listed) ? listed as string[] : []
  const compare = Array.isArray((p.store_attribution as ThreeSourcesPayload | undefined)?.rows) ? p.store_attribution as ThreeSourcesPayload : null

  return (
    <>
      {(['trail', 'attribution', 'match', 'customers'] as const).map((k) => {
        const data = p[`store_${k}`]
        if ((unified && (k === 'attribution' || k === 'match')) || skip.includes(k)) return null

        return (!only || only === k) && data
          ? <StoreIntelligencePart key={k} which={k} data={data} ar={ar} currency={p.currency ?? null} compare={compare} spend={spend} hidden={off} parts={{ platforms: p.store_trail_platforms ?? null, versus: p.store_trail_versus ?? null, totals: p.store_trail_totals ?? null, products: p.store_trail_products ?? null }} />
          : null
      })}
    </>
  )
}
