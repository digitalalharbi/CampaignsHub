import { Badge } from '@/components/ui/Badge'
import { StoreGhost } from './StoreGhost'
import { QueryFailure } from '@/components/ui/QueryFailure'
import { KpiRowSkeleton } from '@/components/ui/Skeletons'
import { getData } from '@/lib/api/client'
import { useSwrQuery } from '@/lib/query/swr'
import type { StoreFunnelStep, StoreKpi } from './ga4/storeTypes'
import { merOf, salesBeforeDiscounts } from './StoreInsightsBoard'
import { StoreLatestJump } from './StoreLatestJump'
import { StoreOrdersBoard, type BoardDepth } from './StoreOrdersBoard'
import type { StoreDepthPayload, ThreeSourcesPayload } from './storeAnalyticsApi'

/**
 * STORE-MIRROR-001 (Owner 2026-11-25) — «اجعلها بنفس فكرة تحليلات الموقع … المصدر GA4، أحتاج المصدر المتجر. جزء المتجر يوازي جزء
 * الموقع». The store tab is the website tab with the store as its source: the same compact tiles (four with their trend, then
 * two grouped strips), the same orders-and-sales chart, the same channels / second-split / funnel panel, and «المنصة مقابل
 * المتجر» in place of «المنصة مقابل الموقع». Every figure is the store's own (STORE-ANALYTICS-DEPTH-001); nothing is added to a
 * platform's. The store-only readings (when people buy, best sellers, states, cities) follow, smaller.
 */
type L = { ar: string; en: string }

const LABELS: Record<string, L> = {
  sales_total: { ar: 'إجمالي المبيعات', en: 'Total sales' }, mer: { ar: 'MER', en: 'MER' }, net_sales: { ar: 'صافي المبيعات', en: 'Net sales' }, orders: { ar: 'الطلبات', en: 'Orders' }, aov: { ar: 'متوسط الطلب', en: 'Average order' },
  customers: { ar: 'العملاء', en: 'Customers' }, gross: { ar: 'المبيعات بعد التخفيضات', en: 'Sales after discounts' }, discounts: { ar: 'الخصومات', en: 'Discounts' },
  shipping: { ar: 'الشحن', en: 'Shipping' }, tax: { ar: 'الضريبة', en: 'Tax' }, cancel_rate: { ar: 'الإلغاء', en: 'Cancelled' },
  refund_rate: { ar: 'الاسترداد', en: 'Refunded' }, abandoned: { ar: 'سلات متروكة', en: 'Abandoned carts' }, coupon_share: { ar: 'بكوبون', en: 'With coupon' },
}



type Depth = StoreDepthPayload & Required<Pick<StoreDepthPayload, 'sales' | 'orders' | 'averages' | 'conversion' | 'products' | 'customers' | 'abandoned'>>

/** The store's figures in the website tiles' own shape. */
export function storeKpis(d: Depth, spend: number | null = null): StoreKpi[] {
  const cur = d.currency ?? null
  const trend = d.trend ?? []
  const k = (key: string, kind: StoreKpi['kind'], current: number | null | undefined, extra: Partial<StoreKpi> = {}): StoreKpi =>
    ({ key, kind, current: current ?? null, previous: null, change_pct: null, currency: kind === 'money' ? cur : null, ...extra })
  const ordersChange = d.orders.previous_live ? (d.orders.live - d.orders.previous_live) / d.orders.previous_live : null
  const i = d.insights

  const before = salesBeforeDiscounts(d.sales)
  const mer = merOf(d.sales, spend)

  return [
    k('sales_total', 'money', before.current, { previous: before.previous, change_pct: before.change, trend: trend.map((t) => ({ date: t.date, value: t.net })) }),
    k('gross', 'money', d.sales.gross.current, { change_pct: d.sales.gross.change_pct, trend: trend.map((t) => ({ date: t.date, value: t.net })) }),
    k('mer', 'ratio', mer),
    k('orders', 'count', d.orders.live, { previous: d.orders.previous_live, change_pct: ordersChange, trend: trend.map((t) => ({ date: t.date, value: t.orders })) }),
    k('aov', 'money', d.averages.aov, { trend: trend.filter((t) => t.orders > 0).map((t) => ({ date: t.date, value: t.net / t.orders })) }),
    k('customers', 'count', d.customers.new + d.customers.returning),
    k('discounts', 'money', d.sales.discounts.current),
    k('shipping', 'money', d.sales.shipping.current),
    k('tax', 'money', d.sales.tax.current),
    k('net_sales', 'money', d.sales.net.current, { previous: d.sales.net.previous, change_pct: d.sales.net.change_pct, trend: trend.map((t) => ({ date: t.date, value: t.net })) }),
    k('cancel_rate', 'rate', d.averages.cancellation_rate),
    k('refund_rate', 'rate', d.averages.refund_rate),
    k('abandoned', 'count', d.abandoned.carts),
    k('coupon_share', 'rate', i?.coupons.share ?? null),
  ].filter((x) => x.current !== null)
}

/** The store funnel: carts started (orders + abandoned) → orders → confirmed → not refunded. */
export function storeFunnel(d: Depth): StoreFunnelStep[] {
  const carts = d.orders.live + d.abandoned.carts
  const kept = d.orders.live - d.orders.refunded
  const steps: Array<[string, number]> = [['carts', carts], ['orders', d.orders.live], ['confirmed', d.orders.confirmed], ['kept', kept]]

  return steps.map(([stage, count], idx) => {
    const before = idx === 0 ? null : steps[idx - 1][1]
    return { stage, count, step_rate: before ? count / before : null, exceeds_previous: before !== null && count > before }
  })
}


export function StoreMirror({ projectId, range, ar, spend }: { projectId: string; range: { from: string; to: string }; ar: boolean; spend: number | null }) {
  const depth = useSwrQuery({
    name: 'store-depth', scope: [projectId], window: [range.from, range.to],
    queryFn: () => getData<StoreDepthPayload>(`/projects/${projectId}/commerce/depth?from=${range.from}&to=${range.to}`),
  })
  const compare = useSwrQuery({
    name: 'three-sources', scope: [projectId], window: [range.from, range.to],
    queryFn: () => getData<ThreeSourcesPayload>(`/projects/${projectId}/measurement/compare?from=${range.from}&to=${range.to}`),
  })

  if (depth.isLoading) return <KpiRowSkeleton idPrefix="store-tile" columns="grid-cols-2 lg:grid-cols-4" labels={[LABELS.sales_total, LABELS.gross, LABELS.orders, LABELS.mer].map((l) => (ar ? l.ar : l.en))} />
  if (depth.isError || !depth.data) {
    return <QueryFailure error={depth.error} ar={ar} testId="store-mirror-failure" onRetry={() => void depth.refetch()} fallbackTitle={ar ? 'تعذّرت قراءة المتجر' : 'The store could not be read'} />
  }
  const d = depth.data
  // STORE-GHOST-001 — an empty period keeps the whole creative layout (outlines only) under the jump to the latest order.
  if (d.state === 'empty') return (
    <div className="flex flex-col gap-4">
      <StoreLatestJump latest={d.latest_order} ar={ar} testId="store-mirror-empty" />
      <StoreGhost ar={ar} chip={ar ? 'بانتظار الطلبات' : 'Waiting for orders'} />
    </div>
  )
  if (d.state !== 'ready' || !d.sales || !d.orders || !d.averages || !d.conversion || !d.products || !d.customers || !d.abandoned) {
    return (
      <div className="flex flex-col gap-4">
        <Badge tone="info" data-testid={`store-mirror-${d.state}`}>{ar ? 'لا طلبات في هذه الفترة' : 'No orders in this period'}</Badge>
        <StoreGhost ar={ar} chip={ar ? 'بانتظار الطلبات' : 'Waiting for orders'} />
      </div>
    )
  }
  // STORE-BOARD-001 (Owner 2026-12-15) — the store tab is one orders board: figures whole, in dollars then riyals, no lines of
  // explanation, every order named by what was bought. The parts the board replaced are kept below for their other readers.
  return <StoreOrdersBoard d={d as BoardDepth} ar={ar} spend={spend} compare={compare.data} projectId={projectId} range={range} />
}
