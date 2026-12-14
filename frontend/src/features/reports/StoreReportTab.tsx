import { Store as StoreIcon } from 'lucide-react'
import { StoreInsightsBoard } from '@/features/analytics/StoreInsightsBoard'
import { depthFromStoreBlock, type StoreBlockForBoard } from './storeReportDetail'

/**
 * STORE-REPORT-TAB-001 (Owner 2026-12-14) — «ابنِ تصنيف المتجر … بإحصائيات خاصة بالمتجر … لا تدمج بين الموقع والمتجر».
 *
 * The store's own tab of a report, on a live link and a saved report alike: the SAME board the analytics page draws (four large
 * cards with their trend, the small cards, the week as a heat map, the best sellers, the circles for how orders are made up, the
 * basket and the coupons), read from the report's store block. It carries no website figure and adds nothing to one.
 */
export function StoreReportTab({ store, label, ar, spend = null, promo = null }: { store: StoreBlockForBoard; label: string; ar: boolean; spend?: number | null; promo?: { clicks: number | null; platforms: Array<{ provider: string; spend: number | null; claimed: number | null }> } | null }) {
  return (
    <section data-testid="store-report-tab" className="flex min-w-0 flex-col gap-4">
      <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-success/10 px-2.5 py-1 text-xs font-bold text-success"><StoreIcon size={13} aria-hidden />{label}</span>
      <StoreInsightsBoard d={depthFromStoreBlock(store)} ar={ar} spend={spend} promo={promo} />
    </section>
  )
}
