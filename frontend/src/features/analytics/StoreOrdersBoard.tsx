import { Suspense, useMemo, useState, type ReactNode } from 'react'
import { ChevronDown, Clock, CreditCard, Download, FileSpreadsheet, FileText, ListChecks, MapPin, Package, Receipt, RefreshCw, Search, ShoppingBag, Store, Tag, TrendingUp } from 'lucide-react'
import { Num } from '@/components/ui/Num'
import { api, getData } from '@/lib/api/client'
import { useSwrQuery } from '@/lib/query/swr'
import { usePlatforms } from './api'
import { PLATFORM_ORDER, canonicalPlatform } from '@/lib/platforms'
import { platformColor } from '@/lib/colors'
import { formatNumber } from '@/lib/numerals'
import { withMark } from '@/lib/money/mark'
import { providerLabel } from '@/features/campaigns/labels'
import { HoverMenu } from '@/features/campaigns/HoverMenu'
import { num, percent, ratio } from './format'
import { Board, ChangePill, Part, Pill, RankRows, Tile, Tiles, type RankRow } from './StoreBoardKit'
import { Donut } from './StoreDonut'
import { StoreCustomerBoard, StoreTrailBoard } from './StoreIntelligenceBoards'
import { attributedRevenue, clvToCac, discountRate, orderFrequency, roasOf } from './storeIntelligence'
import { Heatmap, PAYMENT, STATUS, label, merOf, salesBeforeDiscounts, type Depth } from './StoreInsightsBoard'

/** Salla's own slugs that the shared maps do not name (seen on Production 2026-12-16: «closed», «external_epayment»). */
const STATUS_ALL = { ...STATUS, closed: { ar: 'مكتمل', en: 'Completed' }, archived: { ar: 'مؤرشف', en: 'Archived' } }
const PAYMENT_ALL = {
  ...PAYMENT,
  external_epayment: { ar: 'دفع إلكتروني', en: 'Online payment' }, epayment: { ar: 'دفع إلكتروني', en: 'Online payment' },
  bank_transfer: { ar: 'تحويل بنكي', en: 'Bank transfer' }, applepay: { ar: 'Apple Pay', en: 'Apple Pay' }, stcpay: { ar: 'STC Pay', en: 'STC Pay' },
}
import type { OrderRow, OrdersPage, StoreCustomersPayload, StoreTrailPayload, ThreeSourcesPayload } from './storeAnalyticsApi'

/**
 * STORE-BOARD-001 (Owner 2026-12-15) — «الحالي يبدو بدائي … ابعد عن كل شيء تقليدي … الأرقام مكتملة بدون تقريب … بالدولار ثم بالريال
 * … البطاقات بدون شرح … التركيز على الطلبات فقط».
 *
 * One board for the store, built on the orders alone (what the store apps grant today): the sales as one large figure with its daily
 * curve and the ladder of amounts beside it (the net last), four tiles without a line of explanation, where the orders came from and
 * what each platform claimed against them, how the orders split (state, payment, city, hour), the best sellers, and every order as a
 * card named by what was bought, then its number. Every amount is whole (two decimals, never «K») in dollars, then riyals, at the
 * dated rate the server read; without a rate only the reporting currency is drawn.
 */
type Rates = Partial<Record<'USD' | 'SAR', { rate: number; rate_date: string | null }>>
export type BoardDepth = Depth & { rates?: Rates }

const AD_PLATFORMS = new Set<string>(PLATFORM_ORDER)

/** A whole amount: grouped, two decimals, the currency's own mark. */
export function fullMoney(n: number | null | undefined, code: string | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—'
  return withMark(formatNumber(n, { minimumFractionDigits: 2, maximumFractionDigits: 2 }), code ?? null)
}

/** One amount in the reporting currency as [dollars, riyals]; a pair with no rate falls back to the reporting currency alone. */
export function dualOf(n: number | null | undefined, cur: string, rates: Rates | undefined): { main: string; second: string | null } {
  if (n === null || n === undefined) return { main: '—', second: null }
  const usd = rates?.USD ? n * rates.USD.rate : null
  const sar = rates?.SAR ? n * rates.SAR.rate : null
  if (usd !== null && sar !== null) return { main: fullMoney(usd, 'USD'), second: fullMoney(sar, 'SAR') }

  return { main: fullMoney(n, cur), second: null }
}

const Card = ({ children, className = '', testId }: { children: ReactNode; className?: string; testId?: string }) => (
  <section data-testid={testId} className={`h-full min-w-0 rounded-2xl border border-border bg-surface p-4 ${className}`}>{children}</section>
)
const Dot = ({ color }: { color: string }) => <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: color }} aria-hidden />
const sourceColor = (k: string) => (k === 'none' ? 'var(--text-muted)' : platformColor(k))

/* ───────────────────────────── the sales ───────────────────────────── */

function Curve({ points, color }: { points: number[]; color: string }) {
  if (points.length < 2) return null
  const W = 600, H = 150
  const max = Math.max(...points, 1)
  const pts = points.map((v, i) => [(i / (points.length - 1)) * W, H - 10 - (v / max) * (H - 24)] as const)
  const line = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ')

  return (
    <svg data-testid="store-board-curve" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-full min-h-36 w-full" aria-hidden style={{ direction: 'ltr' }}>
      <defs><linearGradient id="store-board-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={color} stopOpacity="0.28" /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient></defs>
      {[0.25, 0.5, 0.75].map((g) => <line key={g} x1="0" x2={W} y1={H * g} y2={H * g} stroke="var(--border)" strokeDasharray="3 5" vectorEffect="non-scaling-stroke" />)}
      <path d={`${line} L${W} ${H} L0 ${H}Z`} fill="url(#store-board-fill)" />
      <path d={line} fill="none" stroke={color} strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

/**
 * STORE-PAGE-BOARDS-001 — the sales as one board: six tiles with their change, the daily curve (sales or orders, one press), Salla's own
 * sales card beside it with the net last (STORE-SALES-BREAKDOWN-001), and the store's ratios as one line of small figures whose
 * definitions are tooltips. It replaces the four large cards, the three strips and the separate sales card.
 */
function SalesBoard({ d, ar, spend, attributed = null }: { d: BoardDepth; ar: boolean; spend: number | null; attributed?: number | null }) {
  const [metric, setMetric] = useState<'net' | 'orders'>('net')
  const t = (a: string, e: string) => (ar ? a : e)
  const cur = d.currency ?? ''
  const dual = (n: number | null | undefined) => dualOf(n, cur, d.rates)
  const before = salesBeforeDiscounts(d.sales)
  const s = d.sales
  const o = d.orders
  const trend = d.trend ?? []
  const ordersChange = o.previous_live ? (o.live - o.previous_live) / o.previous_live : null
  const paid = spend !== null && spend > 0
  const mer = merOf(d.sales, spend)
  const cpo = paid && o.live > 0 ? spend / o.live : null
  const cac = paid && d.customers.new > 0 ? spend / d.customers.new : null
  const coupon = d.insights?.coupons.share ?? null
  const known = d.customers.new + d.customers.returning
  const roas = roasOf(attributed, spend)
  const freq = orderFrequency(o.live, d.customers.new, d.customers.returning)
  const ltv = d.customers.lifetime_value
  const ltvCac = clvToCac(ltv, cac)
  const dRate = d.averages.discount_share ?? discountRate(d.sales.discounts.current, before.current)

  const ladder: Array<{ k: string; l: string; v: number | null; tone?: string; minus?: boolean; last?: boolean }> = [
    { k: 'before', l: t('قبل الخصومات', 'Before discounts'), v: before.current },
    { k: 'discounts', l: t('الخصومات والكوبونات', 'Discounts & coupons'), v: s.discounts.current, tone: 'text-warning', minus: true },
    { k: 'after', l: t('بعد الخصومات', 'After discounts'), v: s.gross.current },
    { k: 'shipping', l: t('الشحن', 'Shipping'), v: s.shipping.current },
    { k: 'tax', l: t('الضريبة', 'Tax'), v: s.tax.current },
    { k: 'refunded', l: t('المسترد', 'Refunded'), v: s.refunded.current, tone: 'text-danger', minus: true },
    { k: 'net', l: t('صافي المبيعات', 'Net sales'), v: s.net.current, last: true },
  ].filter((r) => r.v !== null && (['before', 'after', 'net'].includes(r.k) || (r.v ?? 0) !== 0))

  const pills: Array<{ testId: string; label: string; value: string | null; title?: string }> = [
    { testId: 'store-board-discounts', label: t('الخصومات', 'Discounts'), value: s.discounts.current ? dual(s.discounts.current).main : null },
    { testId: 'store-board-coupon', label: t('طلبات بكوبون', 'With coupon'), value: coupon === null ? null : percent(coupon, 1) },
    { testId: 'store-board-cancel', label: t('الإلغاء', 'Cancelled'), value: o.live + (o.cancelled ?? 0) > 0 ? percent(d.averages.cancellation_rate, 1) : null },
    { testId: 'store-board-refund', label: t('الاسترداد', 'Refunds'), value: d.averages.refund_rate === null ? null : percent(d.averages.refund_rate, 1) },
    { testId: 'store-board-discount-rate', label: t('معدل الخصم', 'Discount rate'), value: dRate === null ? null : percent(dRate, 1) },
    { testId: 'store-board-roas', label: 'ROAS', value: paid && roas !== null ? ratio(roas) : null, title: t('إيراد أكّدته المنصات ÷ الإنفاق', 'Platform-confirmed revenue ÷ spend') },
    { testId: 'store-board-cac', label: t('تكلفة العميل الجديد', 'New customer cost'), value: cac === null ? null : dual(cac).main, title: t('الإنفاق ÷ العملاء الجدد', 'Spend ÷ new customers') },
    { testId: 'store-board-ltv', label: t('قيمة العميل', 'Customer value'), value: ltv === null ? null : dual(ltv).main, title: t('تاريخية، لا توقعية', 'Historical, not predicted') },
    { testId: 'store-board-ltv-cac', label: 'CLV / CAC', value: ltvCac === null ? null : ratio(ltvCac) },
    { testId: 'store-board-repeat', label: t('تكرار الشراء', 'Repeat rate'), value: d.customers.repeat_rate === null ? null : percent(d.customers.repeat_rate, 1) },
    { testId: 'store-board-frequency', label: t('طلب لكل عميل', 'Orders per customer'), value: freq === null ? null : formatNumber(freq, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) },
  ]
  const shown = pills.filter((p): p is typeof p & { value: string } => p.value !== null)
  const points = metric === 'net' ? trend.map((x) => x.net) : trend.map((x) => x.orders)
  const color = metric === 'net' ? 'var(--brand-500)' : 'var(--success)'

  return (
    <Board testId="store-board-sales" icon={<ShoppingBag size={15} />} title={t('المبيعات', 'Sales')}>
      <Tiles testId="store-board-tiles">
        <Tile testId="store-board-total" label={t('إجمالي المبيعات', 'Total sales')} value={dual(before.current).main} sub={dual(before.current).second ?? undefined} change={<ChangePill pct={before.change} testId="store-board-total-change" />} />
        <Tile testId="store-board-orders" label={t('الطلبات', 'Orders')} value={num(o.live)} sub={t(`${num(o.confirmed)} مؤكد · ${num(o.pending)} قيد التنفيذ`, `${num(o.confirmed)} confirmed · ${num(o.pending)} in progress`)} change={<ChangePill pct={ordersChange} testId="store-board-orders-change" />} />
        <Tile testId="store-board-aov" label={t('متوسط قيمة الطلب', 'Average order')} value={dual(d.averages.aov).main} sub={dual(d.averages.aov).second ?? undefined} />
        <Tile testId="store-board-customers" label={t('العملاء', 'Customers')} value={num(known)} sub={t(`${num(d.customers.new)} جديد · ${num(d.customers.returning)} عائد`, `${num(d.customers.new)} new · ${num(d.customers.returning)} returning`)} />
        {paid ? (
          <>
            <Tile testId="store-board-mer" label="MER" value={mer === null ? '—' : ratio(mer)} sub={t(`الإنفاق ${dual(spend).main}`, `Spend ${dual(spend).main}`)} title={t('إجمالي المبيعات ÷ الإنفاق الإعلاني', 'Total sales ÷ ad spend')} />
            <Tile testId="store-board-cpo" label={t('تكلفة الطلب', 'Cost per order')} value={dual(cpo).main} sub={dual(cpo).second ?? undefined} title={t('الإنفاق ÷ طلبات المتجر', 'Spend ÷ store orders')} />
          </>
        ) : (
          <>
            <Tile testId="store-board-after" label={t('بعد الخصومات', 'After discounts')} value={dual(s.gross.current).main} sub={dual(s.gross.current).second ?? undefined} change={<ChangePill pct={s.gross.change_pct} testId="store-board-after-change" />} />
            <Tile testId="store-board-items" label={t('قطع لكل طلب', 'Items per order')} value={d.averages.items_per_order === null ? '—' : formatNumber(d.averages.items_per_order, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} />
          </>
        )}
      </Tiles>

      <div className="grid min-w-0 items-stretch gap-3 @4xl:grid-cols-3">
        {trend.length >= 2 && (
          <Part testId="store-board-hero" className="@4xl:col-span-2" icon={<TrendingUp size={13} />} title={t('خلال الفترة', 'Over the period')}
            end={(
              <span className="flex gap-1" role="group">
                {(['net', 'orders'] as const).map((k) => (
                  <button key={k} type="button" aria-pressed={metric === k} data-testid={`store-board-curve-${k}`} onClick={() => setMetric(k)}
                    className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${metric === k ? 'bg-brand-600 text-white' : 'bg-surface-secondary text-text-secondary'}`}>
                    {k === 'net' ? t('المبيعات', 'Sales') : t('الطلبات', 'Orders')}
                  </button>
                ))}
              </span>
            )}>
            <div className="flex min-h-36 flex-1"><Curve points={points} color={color} /></div>
            <div className="flex justify-between text-[11px] text-text-muted" style={{ direction: 'ltr' }}>
              <span className="tnum"><Num>{trend[0].date}</Num></span><span className="tnum"><Num>{trend[trend.length - 1].date}</Num></span>
            </div>
          </Part>
        )}
        <Part testId="store-board-ladder" className={trend.length >= 2 ? '' : '@4xl:col-span-3'} icon={<Receipt size={13} />} title={t('تفاصيل المبيعات', 'Sales detail')}>
          <ol className="flex flex-col">
            {ladder.map((r) => {
              const v = dualOf(r.minus && r.v ? -Math.abs(r.v) : r.v, cur, d.rates)
              return (
                <li key={r.k} data-testid={`store-board-ladder-${r.k}`} className={`flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-1.5 text-xs ${r.last ? 'mt-1 border-t border-dashed border-border' : 'border-b border-border/60 last:border-0'}`}>
                  <span className="shrink-0 text-text-secondary">{r.l}</span>
                  <span className="flex items-baseline gap-2 whitespace-nowrap">
                    <span className={`tnum font-extrabold ${r.last ? 'text-text-secondary' : r.tone ?? 'text-text-primary'}`}><Num>{v.main}</Num></span>
                    {v.second && <span className="tnum text-[11px] text-text-muted"><Num>{v.second}</Num></span>}
                  </span>
                </li>
              )
            })}
          </ol>
        </Part>
      </div>

      {shown.length > 0 && (
        <div data-testid="store-board-strip-intelligence" className="flex min-w-0 flex-wrap gap-1.5">
          {shown.map((p) => <Pill key={p.testId} testId={p.testId} label={p.label} value={p.value} title={p.title} />)}
        </div>
      )}
    </Board>
  )
}

/* ───────────────────────────── sources ───────────────────────────── */

// STORE-ATTRIBUTION-CENTER-001 / STORE-REPORT-SECTIONS-001 — the three boards are imported statically here and are NOT their own chunks: the
// shared report's byte budget counts every chunk file the loader has to name, and this module already loads lazily.

/**
 * STORE-SOURCE-BOARD-001 — the one board of real order sources: the trail, the platforms' claims and the website beside it (the three
 * sources), and each platform's spend so the real cost per order and return can be read. One read each, drawn by the shared board.
 */
function TrailPart({ projectId, range, ar, compare }: { projectId: string; range: { from: string; to: string }; ar: boolean; compare?: ThreeSourcesPayload }) {
  const q = useSwrQuery({ name: 'store-trail', scope: [projectId], window: [range.from, range.to], queryFn: () => getData<StoreTrailPayload>(`/projects/${projectId}/commerce/trail?from=${range.from}&to=${range.to}`) })
  const platforms = usePlatforms(projectId, range)
  if (!q.data) return null
  const byPlatform: Record<string, number | null> = {}
  for (const p of Array.isArray(platforms.data) ? platforms.data : []) {
    const k = canonicalPlatform(p.provider)
    byPlatform[k] = (byPlatform[k] ?? 0) + (typeof p.spend === 'number' ? p.spend : 0)
  }

  return <Suspense fallback={null}><StoreTrailBoard data={q.data} ar={ar} compare={compare ?? null} spend={Array.isArray(platforms.data) ? { currency: null, byPlatform } : null} /></Suspense>
}

/** STORE-JOURNEY-001 — the shopper's steps by source, from the store's own script; one read, drawn by the shared board. */
/** STORE-CUSTOMER-INTELLIGENCE-001 — the customers the store's ledger describes: one read, drawn by the lazy board (analytics only). */
function CustomersPart({ projectId, range, ar, currency }: { projectId: string; range: { from: string; to: string }; ar: boolean; currency: string | null }) {
  const q = useSwrQuery({ name: 'store-customers', scope: [projectId], window: [range.from, range.to], queryFn: () => getData<StoreCustomersPayload>(`/projects/${projectId}/commerce/customers?from=${range.from}&to=${range.to}`) })
  if (!q.data) return null

  return <Suspense fallback={null}><StoreCustomerBoard data={q.data} ar={ar} currency={currency} /></Suspense>
}



/* ───────────────────────────── how orders split ───────────────────────────── */

const STATUS_COLOR: Record<string, string> = {
  completed: 'var(--success)', closed: 'var(--success)', delivered: 'var(--success)', paid: 'var(--success)', shipped: 'var(--info)', delivering: 'var(--info)', in_progress: 'var(--warning)', processing: 'var(--warning)',
  under_review: 'var(--warning)', payment_pending: 'var(--warning)', pending: 'var(--warning)', cancelled: 'var(--danger)', canceled: 'var(--danger)', restored: 'var(--danger)', restoring: 'var(--danger)',
}
const statusColor = (k: string) => STATUS_COLOR[k.toLowerCase()] ?? 'var(--brand-500)'

/**
 * STORE-PAGE-BOARDS-001 — how the orders split, as one board: the states as a ring beside their ranked list, then payment methods,
 * cities, coupons and best sellers, each a ranked list of bars with its count and share of the whole.
 */
function OrdersDetailBoard({ d, ar }: { d: BoardDepth; ar: boolean }) {
  const [active, setActive] = useState<string | null>(null)
  const t = (a: string, e: string) => (ar ? a : e)
  const cur = d.currency ?? ''
  const i = d.insights
  const total = Math.max(1, d.orders.total)
  const ordersWord = (n: number) => num(n)
  const status = i?.status_mix ?? []
  const pay = i?.payment_mix
  const payRows: RankRow[] = pay ? [
    ...pay.rows.map((r) => ({ key: r.key, name: label(PAYMENT_ALL, r.key, ar), count: ordersWord(r.orders), share: r.share, color: 'var(--info)' })),
    ...(pay.other ? [{ key: 'other', name: t('أخرى', 'Other'), count: ordersWord(pay.other.orders), share: pay.other.share, color: 'var(--text-muted)' }] : []),
  ] : []
  const cities = (i?.city_mix.rows ?? []).slice(0, 6)
  const coupons = (i?.coupons.rows ?? []).slice(0, 6)
  const products = d.products.best_by_revenue.slice(0, 6)
  const pTotal = Math.max(1, products.reduce((a, p) => a + p.revenue, 0))
  const amount = (n: number | null | undefined) => dualOf(n, cur, d.rates).main

  const parts: Array<[string, ReactNode]> = []
  if (payRows.length) parts.push(['payment', <Part testId="store-board-payment" icon={<CreditCard size={13} />} title={t('طرق الدفع', 'Payment methods')}><RankRows testId="store-board-payment-rows" rows={payRows} /></Part>])
  if (cities.length) parts.push(['cities', <Part testId="store-board-cities" icon={<MapPin size={13} />} title={t('المدن', 'Cities')}>
    <RankRows rows={cities.map((c) => ({ key: c.key, name: c.key, count: ordersWord(c.orders), share: c.orders / total, amount: amount(c.net) }))} /></Part>])
  if (coupons.length) parts.push(['coupons', <Part testId="store-board-coupons" icon={<Tag size={13} />} title={t('الكوبونات', 'Coupons')}>
    <RankRows rows={coupons.map((c) => ({ key: c.code, name: c.code, count: ordersWord(c.orders), share: c.orders / total, amount: amount(c.net), color: 'var(--warning)', mono: true }))} /></Part>])
  if (products.length) parts.push(['products', <Part testId="store-board-products" icon={<Package size={13} />} title={t('الأكثر مبيعًا', 'Best sellers')}>
    <RankRows rows={products.map((p) => ({ key: p.name, name: p.name, count: ar ? `${num(p.quantity)} قطعة` : `${num(p.quantity)} units`, share: p.revenue / pTotal, amount: amount(p.revenue) }))} /></Part>])

  const heat = i && i.heatmap.max > 0 ? i.heatmap : null
  if (status.length === 0 && parts.length === 0 && !heat) return null

  return (
    <Board testId="store-board-grid" icon={<Package size={15} />} title={t('تفاصيل الطلبات', 'Order detail')}>
      <div className="grid min-w-0 items-stretch gap-3 @xl:grid-cols-2 @4xl:grid-cols-3">
        {status.length > 0 && (
          <Part testId="store-board-status" icon={<ListChecks size={13} />} title={t('حالات الطلبات', 'Order states')}>
            <div className="flex min-w-0 flex-col items-center gap-3 @md:flex-row">
              <Donut testId="store-board-status-ring" active={active} onActive={setActive} size="h-32 w-32" total={num(d.orders.total)} totalLabel={t('طلب', 'orders')}
                parts={status.map((p) => ({ key: p.key, label: label(STATUS_ALL, p.key, ar), value: p.orders, color: statusColor(p.key) }))} />
              <div className="w-full min-w-0 flex-1">
                <RankRows rows={status.map((p) => ({ key: p.key, name: label(STATUS_ALL, p.key, ar), count: num(p.orders), share: p.orders / total, color: statusColor(p.key) }))} active={active} onActive={setActive} />
              </div>
            </div>
          </Part>
        )}
        {parts.map(([k, node], n) => (
          <div key={k} className={`min-w-0 [&>*]:h-full ${n === parts.length - 1 ? lastSpan(parts.length + (status.length > 0 ? 1 : 0)) : ''}`}>{node}</div>
        ))}
      </div>
      {heat && <Heatmap h={heat} ar={ar} frame={(peak, grid) => <Part testId="store-board-heat" icon={<Clock size={13} />} title={t('متى يشتري عملاؤك', 'When customers buy')} end={peak}>{grid}</Part>} />}
    </Board>
  )
}

/* ───────────────────────────── every order ───────────────────────────── */

const SOURCE_FILTERS = ['all', ...PLATFORM_ORDER.slice(0, 4), 'unattributed'] as const

function orderPlatform(r: OrderRow): string | null {
  const k = canonicalPlatform(r.click_id_platform ?? r.source ?? '')
  return AD_PLATFORMS.has(k) ? k : null
}

async function download(path: string, params: URLSearchParams, name: string): Promise<void> {
  const res = await api.get(`${path}?${params.toString()}`, { responseType: 'blob' })
  const url = URL.createObjectURL(res.data as Blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}

export function OrdersFeed({ projectId, range, ar, rates }: { projectId: string; range: { from: string; to: string }; ar: boolean; rates?: Rates }) {
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<(typeof SOURCE_FILTERS)[number]>('all')
  const [sort, setSort] = useState<'placed_at' | 'net'>('placed_at')
  const [size, setSize] = useState(10)
  const [open, setOpen] = useState<string | null>(null)
  const base = `/projects/${projectId}/commerce/orders`
  const byPlatform = filter !== 'all' && filter !== 'unattributed'
  const params = useMemo(() => {
    const p = new URLSearchParams({ from: range.from, to: range.to, page: '1', per_page: String(byPlatform ? 200 : size), sort, dir: 'desc' })
    if (q.trim()) p.set('q', q.trim())
    if (filter === 'unattributed') p.set('method', 'unattributed')
    return p
  }, [range.from, range.to, size, sort, q, filter, byPlatform])
  const page = useSwrQuery({ name: 'store-orders-feed', scope: [projectId], window: [range.from, range.to, params.toString()], queryFn: () => getData<OrdersPage>(`${base}?${params.toString()}`) })
  const all = page.data?.rows ?? []
  const matched = byPlatform ? all.filter((r) => orderPlatform(r) === filter) : all
  const rows = matched.slice(0, size)
  const cur = page.data?.currency ?? ''
  const r8 = page.data?.rates ?? rates
  const total = byPlatform ? matched.length : page.data?.total ?? 0
  const exportAs = (format: 'csv' | 'xlsx') => { const p = new URLSearchParams(params); p.delete('page'); p.delete('per_page'); p.set('format', format); void download(`${base}/export`, p, `store-orders.${format}`) }
  const chip = (on: boolean) => `inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-bold ${on ? 'border-brand-600 bg-brand-600/15 text-brand-600' : 'border-border text-text-secondary hover:bg-surface-hover'}`

  return (
    <Card testId="store-orders-feed">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h3 className="flex items-center gap-2 text-sm font-extrabold text-text-primary">{ar ? 'الطلبات' : 'Orders'}<span className="tnum rounded-full bg-surface-secondary px-2 text-xs"><Num>{num(page.data?.total ?? 0)}</Num></span></h3>
        <span className="flex-1" />
        <label className="relative flex h-8 w-full items-center @md:w-56">
          <Search size={14} className="pointer-events-none absolute start-2.5 text-text-muted" aria-hidden />
          <input data-testid="store-orders-search" value={q} onChange={(e) => { setQ(e.target.value); setSize(10) }} placeholder={ar ? 'المنتج أو رقم الطلب' : 'Product or order number'}
            className="h-8 w-full rounded-full border border-border bg-surface-secondary/60 ps-8 pe-3 text-xs outline-none focus:border-brand-600" />
        </label>
        <div role="group" className="flex flex-wrap gap-1.5">
          {SOURCE_FILTERS.map((f) => (
            <button key={f} type="button" data-testid={`store-orders-filter-${f}`} aria-pressed={filter === f} onClick={() => { setFilter(f); setSize(10) }} className={chip(filter === f)}>
              {f !== 'all' && <Dot color={f === 'unattributed' ? 'var(--text-muted)' : platformColor(f)} />}
              {f === 'all' ? (ar ? 'الكل' : 'All') : f === 'unattributed' ? (ar ? 'بدون مصدر' : 'No source') : providerLabel(f, ar ? 'ar' : 'en')}
            </button>
          ))}
        </div>
        <div role="group" className="flex gap-1.5">
          <button type="button" aria-pressed={sort === 'placed_at'} onClick={() => setSort('placed_at')} className={chip(sort === 'placed_at')}>{ar ? 'الأحدث' : 'Latest'}</button>
          <button type="button" aria-pressed={sort === 'net'} onClick={() => setSort('net')} className={chip(sort === 'net')}>{ar ? 'الأعلى قيمة' : 'Highest'}</button>
        </div>
        <HoverMenu testid="store-orders-export" summaryTestid="store-orders-export-open" label={ar ? 'تصدير الطلبات' : 'Export orders'} width={220} chevron={false}
          summaryClassName="inline-flex h-8 w-8 cursor-pointer list-none items-center justify-center rounded-full border border-border text-text-secondary hover:bg-surface-hover"
          summary={<Download size={15} aria-label={ar ? 'تصدير' : 'Export'} />}>
          {(close) => (
            <div className="flex flex-col gap-1 p-1.5">
              {([['xlsx', FileSpreadsheet, ar ? 'ملف Excel' : 'Excel file', 'text-success'], ['csv', FileText, ar ? 'ملف CSV' : 'CSV file', 'text-info']] as const).map(([f, Icon, l, tone]) => (
                <button key={f} type="button" data-testid={`store-orders-export-${f}`} onClick={() => { exportAs(f); close() }}
                  className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-start text-sm font-semibold text-text-primary hover:bg-surface-hover">
                  <span className={`grid h-8 w-8 place-items-center rounded-lg bg-surface-secondary ${tone}`}><Icon size={16} aria-hidden /></span>{l}
                </button>
              ))}
            </div>
          )}
        </HoverMenu>
      </div>

      {page.isLoading ? (
        <div className="flex flex-col gap-2">{Array.from({ length: 4 }, (_, i) => <div key={i} className="h-12 animate-pulse rounded-xl bg-surface-secondary" />)}</div>
      ) : rows.length === 0 ? (
        <div data-testid="store-orders-none" className="grid h-20 place-items-center rounded-2xl border border-dashed border-border text-text-muted"><Package size={22} aria-hidden /></div>
      ) : (
        <div data-testid="store-orders-cards" className="grid min-w-0 grid-cols-1 text-sm @3xl:grid-cols-[minmax(0,2.2fr)_minmax(0,1.4fr)_auto_auto_auto_auto] @3xl:gap-x-5">
          {rows.map((r) => {
            const platform = orderPlatform(r)
            const isOpen = open === r.id
            const when = r.placed_at ? new Date(r.placed_at).toLocaleString(ar ? 'ar-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : null
            const st = (r.status || 'unknown').toLowerCase()
            const v = dualOf(r.net, cur, r8)
            const srcKey = platform ?? 'none'
            const srcName = platform ? providerLabel(platform, ar ? 'ar' : 'en') : r.method === 'unattributed' ? (ar ? 'بدون مصدر' : 'No source') : (r.source ?? (ar ? r.method_label.ar : r.method_label.en))

            return (
              <div key={r.id} data-testid={`store-order-${r.reference ?? r.id}`} className={`col-span-full grid min-w-0 grid-cols-subgrid items-center gap-y-1.5 py-3 ${r === rows[0] ? '' : 'border-t border-border/60'}`}>
                <button type="button" onClick={() => setOpen(isOpen ? null : r.id)} aria-expanded={isOpen} className="flex min-w-0 items-center gap-2.5 text-start">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-surface-secondary text-brand-600"><Package size={17} aria-hidden /></span>
                  <span className="flex min-w-0 flex-col">
                    <b data-testid="store-order-title" className="truncate text-text-primary" dir="auto" title={r.title ?? undefined}>{r.title ?? (ar ? 'طلب' : 'Order')}</b>
                    <span className="tnum flex flex-wrap gap-x-1.5 text-xs text-text-muted"><span dir="ltr"><Num>{`#${r.reference ?? '—'}`}</Num></span>{when && <span className="whitespace-nowrap"><Num>{when}</Num></span>}</span>
                  </span>
                  {(r.items?.length ?? 0) > 0 && <ChevronDown size={14} className={`shrink-0 text-text-muted transition-transform ${isOpen ? 'rotate-180' : ''}`} aria-hidden />}
                </button>
                <span className="flex min-w-0 items-center gap-2"><Dot color={sourceColor(srcKey)} /><span className="truncate" dir="auto">{srcName}{r.campaign ? <span className="text-text-muted"> · {r.campaign}</span> : null}</span></span>
                <span className="flex items-center gap-1.5 text-xs font-bold" style={{ color: statusColor(st) }}><Dot color={statusColor(st)} />{label(STATUS_ALL, st, ar)}</span>
                <span className="truncate text-text-secondary" dir="auto">{r.payment ? label(PAYMENT_ALL, r.payment, ar) : '—'}</span>
                <span className="flex min-w-0 items-center gap-1 text-text-secondary">{r.city ? <><MapPin size={12} aria-hidden /><span className="truncate">{r.city}</span></> : '—'}{r.coupon && <span className="ms-1 inline-flex items-center gap-0.5 rounded-full bg-warning/10 px-1.5 text-xs text-warning" dir="ltr"><Tag size={10} aria-hidden />{r.coupon}</span>}</span>
                <span className="flex min-w-0 flex-col @3xl:items-end">
                  <b className="tnum truncate text-text-primary"><Num>{v.main}</Num></b>
                  {v.second && <span className="tnum truncate text-xs text-text-muted"><Num>{v.second}</Num></span>}
                </span>
                {isOpen && (r.items?.length ?? 0) > 0 && (
                  <ul data-testid="store-order-items" className="col-span-full flex flex-wrap gap-1.5 pt-1 text-xs">
                    {r.items!.map((it, i) => <li key={i} className="flex items-center gap-1.5 rounded-full bg-surface-secondary px-2.5 py-1"><span className="truncate" dir="auto">{it.name}</span><b className="tnum"><Num>{`× ${formatNumber(it.quantity, { maximumFractionDigits: 2 })}`}</Num></b></li>)}
                  </ul>
                )}
              </div>
            )
          })}
        </div>
      )}
      {rows.length < total && (
        <div className="mt-3 flex justify-center">
          <button type="button" data-testid="store-orders-more" onClick={() => setSize((s) => s + 10)} className={chip(false)}><Num>{`${ar ? 'عرض المزيد' : 'Show more'} · ${num(rows.length)} / ${num(total)}`}</Num></button>
        </div>
      )}
    </Card>
  )
}

/* ───────────────────────────── the board ───────────────────────────── */

/** The footer strip of the report: what was read and when, small, beside the figures it dates. */
export function StoreStatusStrip({ ar, stores, orders, syncedAt }: { ar: boolean; stores: number; orders: number; syncedAt: string | null }) {
  return (
    <div data-testid="store-status-strip" className="flex flex-wrap items-center justify-center gap-x-6 gap-y-1 rounded-2xl border border-border bg-surface px-4 py-2.5 text-xs text-text-secondary">
      <span className="inline-flex items-center gap-1.5"><Store size={14} className="text-brand-600" aria-hidden /><Num>{ar ? `${num(stores)} متجر · ${num(orders)} طلبًا` : `${num(stores)} store(s) · ${num(orders)} orders`}</Num></span>
      {syncedAt && (
        <span data-testid="store-synced" className="inline-flex items-center gap-1.5"><RefreshCw size={13} className="text-text-muted" aria-hidden />
          <span className="tnum" style={{ direction: 'ltr' }}><Num>{new Date(syncedAt).toLocaleString(ar ? 'ar-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</Num></span>
        </span>
      )}
    </div>
  )
}

const SPAN: Record<number, string> = { 1: '@4xl:col-span-1', 2: '@4xl:col-span-2', 3: '@4xl:col-span-3' }
/** The last card fills what its row leaves: two columns at medium width, three when wide. */
const lastSpan = (count: number) => `${count % 2 === 1 ? '@xl:col-span-2' : ''} ${SPAN[count % 3 === 0 ? 1 : 4 - (count % 3)]}`

export function StoreOrdersBoard({ d, ar, spend = null, compare, projectId = null, range = null, sources = null }: { d: BoardDepth; ar: boolean; spend?: number | null; compare?: ThreeSourcesPayload; projectId?: string | null; range?: { from: string; to: string } | null; sources?: ReactNode }) {

  /*
   * STORE-PAGE-BOARDS-001 (Owner 2026-12-22 19:05) — the whole tab in the order-source board's logic: the sales, where the orders came
   * from and why the platforms differ, how the orders split, when customers buy, the customers, and (in analytics) every order.
   */
  return (
    <div data-testid="store-orders-board" className="@container flex min-w-0 flex-col gap-4">
      <SalesBoard d={d} ar={ar} spend={spend} attributed={attributedRevenue(compare, d.currency)} />
      {/* STORE-SOURCE-BOARD-001 — the attribution centre, the sources ring, the source tracking and the match grades are one board now. */}
      {projectId && range ? <TrailPart projectId={projectId} range={range} ar={ar} compare={compare} /> : sources}
      <OrdersDetailBoard d={d} ar={ar} />
      {projectId && range && <CustomersPart projectId={projectId} range={range} ar={ar} currency={d.currency ?? null} />}
      {projectId && range && <OrdersFeed projectId={projectId} range={range} ar={ar} rates={d.rates} />}
    </div>
  )
}
