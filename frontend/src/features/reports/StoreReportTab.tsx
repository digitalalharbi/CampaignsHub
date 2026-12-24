import { Store as StoreIcon } from 'lucide-react'
import { canonicalPlatform } from '@/lib/platforms'
import { StoreOrdersBoard, type BoardDepth } from '@/features/analytics/StoreOrdersBoard'

import { StoreIntelligenceParts } from '@/features/analytics/StoreIntelligenceBoards'
import { partsOff } from './reportSections'
import { depthFromStoreBlock, type StoreBlockForBoard } from './storeReportDetail'

/**
 * STORE-REPORT-TAB-001 (Owner 2026-12-14) — «ابنِ تصنيف المتجر … بإحصائيات خاصة بالمتجر … لا تدمج بين الموقع والمتجر».
 *
 * The store's own tab of a report, on a live link and a saved report alike: the SAME board the analytics page draws (four large
 * cards with their trend, the small cards, the week as a heat map, the best sellers, the circles for how orders are made up, the
 * basket and the coupons), read from the report's store block. It carries no website figure and adds nothing to one.
 */
export function StoreReportTab({ store, label, ar, spend = null, parts, promo = null }: { store: StoreBlockForBoard | null; label?: string; ar: boolean; parts?: object; spend?: number | null; promo?: { clicks: number | null; platforms: Array<{ provider: string; spend: number | null; claimed: number | null }> } | null }) {
  /* STORE-SOURCE-BOARD-001 — each platform's spend in the report, so the source board reads the real cost per order and return. */
  const byPlatform: Record<string, number | null> = {}
  for (const p of promo?.platforms ?? []) {
    const k = canonicalPlatform(p.provider)
    if (typeof p.spend === 'number') byPlatform[k] = (byPlatform[k] ?? 0) + p.spend
  }
  const reportCurrency = (parts as { currency?: string | null } | undefined)?.currency ?? null
  const sourceSpend = promo ? { currency: reportCurrency, byPlatform } : null

  return (
    <section data-testid="store-report-tab" className="flex min-w-0 flex-col gap-4">
      {store && <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-success/10 px-2.5 py-1 text-xs font-bold text-success"><StoreIcon size={13} aria-hidden />{label}</span>}
      {/* STORE-BOARD-001 (Owner 2026-12-15) — «ثم تطوير نفس هذا الجزء في التقارير»: the same orders board as analytics, whole figures. */}
      {/* STORE-SOURCE-BOARD-001 — the real-sources board sits right under the sales, where the analytics store tab draws it. */}
      {store && <StoreOrdersBoard d={depthFromStoreBlock(store) as BoardDepth} ar={ar} spend={spend} hidden={partsOff(parts)} sources={parts ? <StoreIntelligenceParts payload={parts} ar={ar} only="trail" spend={sourceSpend} /> : null} />}
      {/* STORE-REPORT-SECTIONS-001 — the store's match, customers and order grades, each only where the server named its section AND sent its figures. */}
      {parts && <StoreIntelligenceParts payload={parts} ar={ar} skip={store ? ['trail'] : []} spend={sourceSpend} />}
    </section>
  )
}
