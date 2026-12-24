import type { ReactNode } from 'react'
import { ArrowDownRight, ArrowUpRight, Banknote, CalendarClock, Clock, CreditCard, MapPin, Package, Percent, Receipt, RotateCcw,  ShoppingCart,  Tag, Truck, Users, Megaphone } from 'lucide-react'
import { Num } from '@/components/ui/Num'
import { StatCard, StatGrid } from '@/components/ui/StatCard'
import { localStill } from '@/features/content/providerMedia'
import { mediaFitClass } from '@/features/content/adPreview'
import { ChartCard, KpiSparkline, MetricLineChart, PlatformDonutChart } from './charts'
import { money, num, percent, ratio } from './format'
import { StoreChain, type StoreChainInput } from './StoreChain'
import { StoreSalesBreakdown } from './StoreSalesBreakdown'
import { StoreStrip } from './StoreStrips'
import { formatFixed } from '@/lib/numerals'
import type { ProductRow, StoreDepthPayload, StoreInsightsPayload, StoreMix } from './storeAnalyticsApi'
import { zoneWords } from '@/lib/zoneWords'

/**
 * STORE-INSIGHTS-001 (Owner 2026-11-25) — «جانب إبداعي وتحليلي عميق جدًا لتقارير المتجر … بطاقات كبيرة وصغيرة … دائرية».
 *
 * The store page read the way a Salla or Zid merchant reads their own dashboard, but deeper: four large cards with their
 * trend, a strip of small cards, donuts for how orders are made up (state, payment, city, new vs returning, what the money
 * is), the week as a heat map of when people buy, the basket sizes, the best sellers with their pictures and the coupons
 * that carried sales. Every figure is the store's own (STORE-ANALYTICS-DEPTH-001); a part with nothing to show is not drawn.
 */
type L = { ar: string; en: string }
export type Depth = Required<Pick<StoreDepthPayload, 'sales' | 'orders' | 'averages' | 'conversion' | 'products' | 'customers' | 'abandoned'>> & StoreDepthPayload

export const STATUS: Record<string, L> = {
  completed: { ar: 'مكتمل', en: 'Completed' }, delivered: { ar: 'تم التوصيل', en: 'Delivered' }, delivering: { ar: 'جاري التوصيل', en: 'Delivering' },
  shipped: { ar: 'تم الشحن', en: 'Shipped' }, in_progress: { ar: 'قيد التنفيذ', en: 'In progress' }, processing: { ar: 'قيد التجهيز', en: 'Processing' },
  under_review: { ar: 'بانتظار المراجعة', en: 'Under review' }, payment_pending: { ar: 'بانتظار الدفع', en: 'Awaiting payment' }, pending: { ar: 'معلّق', en: 'Pending' },
  restored: { ar: 'مسترجع', en: 'Returned' }, restoring: { ar: 'قيد الاسترجاع', en: 'Being returned' }, cancelled: { ar: 'ملغي', en: 'Cancelled' }, canceled: { ar: 'ملغي', en: 'Cancelled' },
  indelivery: { ar: 'قيد التوصيل', en: 'In delivery' }, in_delivery: { ar: 'قيد التوصيل', en: 'In delivery' }, preparing: { ar: 'قيد التجهيز', en: 'Preparing' },
  paid: { ar: 'مدفوع', en: 'Paid' }, ready: { ar: 'جاهز', en: 'Ready' }, new: { ar: 'جديد', en: 'New' }, unknown: { ar: 'غير محدد', en: 'Not stated' },
}
export const PAYMENT: Record<string, L> = {
  mada: { ar: 'مدى', en: 'mada' }, credit_card: { ar: 'بطاقة ائتمانية', en: 'Credit card' }, creditcard: { ar: 'بطاقة ائتمانية', en: 'Credit card' },
  apple_pay: { ar: 'Apple Pay', en: 'Apple Pay' }, stc_pay: { ar: 'STC Pay', en: 'STC Pay' }, cod: { ar: 'الدفع عند الاستلام', en: 'Cash on delivery' },
  bank: { ar: 'تحويل بنكي', en: 'Bank transfer' }, tabby: { ar: 'تابي', en: 'Tabby' }, tamara: { ar: 'تمارا', en: 'Tamara' }, paypal: { ar: 'PayPal', en: 'PayPal' },
  // SALLA-PAYMENT-LABELS-001 — Salla names the instalment services by plan (Karam Alnakhil's store, 2026-12-22).
  tabby_installment: { ar: 'تابي', en: 'Tabby' }, tamara_installment: { ar: 'تمارا', en: 'Tamara' },
  wallet: { ar: 'رصيد العميل', en: 'Store credit' }, free: { ar: 'مجاني', en: 'Free' },
}
const DAYS: L[] = [
  { ar: 'الأحد', en: 'Sun' }, { ar: 'الاثنين', en: 'Mon' }, { ar: 'الثلاثاء', en: 'Tue' }, { ar: 'الأربعاء', en: 'Wed' },
  { ar: 'الخميس', en: 'Thu' }, { ar: 'الجمعة', en: 'Fri' }, { ar: 'السبت', en: 'Sat' },
]
const tx = (l: L, ar: boolean) => (ar ? l.ar : l.en)
export const label = (map: Record<string, L>, key: string, ar: boolean) => (map[key.toLowerCase()] ? tx(map[key.toLowerCase()], ar) : key)
const hourText = (h: number, ar: boolean) => (ar ? `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'ص' : 'م'}` : `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? 'am' : 'pm'}`)

/* ───────────────────────────── cards ───────────────────────────── */

function Delta({ pct, testId }: { pct: number | null | undefined; testId: string }) {
  if (pct === null || pct === undefined || Math.abs(pct) < 0.0005) return null
  const up = pct > 0
  const Icon = up ? ArrowUpRight : ArrowDownRight

  return (
    <span data-testid={testId} className={`tnum inline-flex items-center gap-0.5 rounded-full px-1.5 text-xs font-bold ${up ? 'bg-success/10 text-success' : 'bg-danger/10 text-danger'}`}>
      <Icon size={11} aria-hidden /><Num>{percent(Math.abs(pct), 0)}</Num>
    </span>
  )
}

function HeroCard({ testId, icon, label: l, value, delta, spark, color, foot }: { testId: string; icon: ReactNode; label: string; value: string; delta?: ReactNode; spark?: number[]; color?: string; foot?: string }) {
  // The shared card (KPI consolidation): this surface brings the icon, the trend and the chip, never its own type scale.
  return (
    <StatCard testid={testId} label={<span className="inline-flex items-center gap-1.5">{icon}{l}</span>} value={<Num>{value}</Num>} hint={foot} trailing={delta}
      spark={spark && spark.length >= 2 ? <div className="h-9" aria-hidden><KpiSparkline points={spark} color={color} height={36} /></div> : undefined} />
  )
}

export function MiniCard({ testId, icon, label: l, value, sub, tone = 'neutral' }: { testId: string; icon: ReactNode; label: string; value: string; sub?: string; tone?: 'neutral' | 'warning' | 'success' }) {
  const ring = tone === 'warning' ? 'text-warning' : tone === 'success' ? 'text-success' : 'text-brand-600'

  return (
    <div data-testid={testId} className="flex min-w-0 items-center gap-2.5 rounded-xl border border-border bg-surface px-3 py-2.5">
      <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full bg-surface-secondary ${ring}`}>{icon}</span>
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-xs font-semibold text-text-muted">{l}</span>
        <span className="tnum truncate text-sm font-extrabold text-text-primary"><Num>{value}</Num></span>
        {sub && <span className="truncate text-xs text-text-muted"><Num>{sub}</Num></span>}
      </span>
    </div>
  )
}

/* ───────────────────────────── donuts ───────────────────────────── */

function Donut({ testId, title, icon, rows, center, centerLabel, foot, kind = 'num', cur = '', height = 230 }: { testId: string; title: string; icon: ReactNode; rows: Array<{ name: string; value: number }>; center?: string; centerLabel?: string; foot?: string; kind?: 'num' | 'money'; cur?: string; height?: number }) {
  const data = rows.filter((r) => r.value > 0)
  if (data.length === 0) return null

  return (
    <ChartCard title={title}>
      <div data-testid={testId} className="min-w-0">
        <span className="mb-1 inline-flex text-text-muted" aria-hidden>{icon}</span>
        <PlatformDonutChart colorBy="series" height={height} data={data} valueKind={kind} currency={cur} centerValue={center} centerLabel={centerLabel} />
        {foot && <p className="mt-1 text-center text-xs text-text-muted"><Num>{foot}</Num></p>}
      </div>
    </ChartCard>
  )
}

function mixRows(mix: StoreMix, map: Record<string, L> | null, ar: boolean) {
  const rows = mix.rows.map((r) => ({ name: map ? label(map, r.key, ar) : r.key, value: r.orders }))
  if (mix.other) rows.push({ name: ar ? `أخرى (${num(mix.other.keys)})` : `Other (${num(mix.other.keys)})`, value: mix.other.orders })

  return rows
}

function unstatedFoot(mix: StoreMix, ar: boolean): string | undefined {
  return mix.unstated > 0 ? (ar ? `${num(mix.unstated)} طلبًا لم يذكر هذا الحقل` : `${num(mix.unstated)} order(s) did not state this`) : undefined
}

/* ───────────────────────────── heat map ───────────────────────────── */

export function Heatmap({ h, ar, top }: { h: StoreInsightsPayload['heatmap']; ar: boolean; top?: ReactNode }) {
  if (h.max === 0) return null
  const bestDay = h.by_day.indexOf(Math.max(...h.by_day))
  const bestHour = h.by_hour.indexOf(Math.max(...h.by_hour))

  return (
    <ChartCard title={ar ? 'متى يشتري عملاؤك' : 'When your customers buy'}
      action={h.peak && <span data-testid="store-heatmap-peak" className="whitespace-nowrap rounded-full bg-brand-600/10 px-2.5 py-1 text-2xs font-bold text-brand-700">{ar ? 'الذروة:' : 'Peak:'} {tx(DAYS[h.peak.day], ar)} {ar ? hourText(h.peak.hour, ar) : <Num>{hourText(h.peak.hour, ar)}</Num>} · <Num>{num(h.peak.orders)}</Num> {ar ? 'طلب' : 'orders'}</span>}>
      {top}
      {/* STORE-WHEN-BUY-001 — the week by the hour fits its card at every width (no sideways scroll on a phone): narrow cells, a label every six hours. */}
      <div data-testid="store-heatmap" className="min-w-0">
        <div className="grid min-w-0 gap-[2px] sm:gap-[3px]" style={{ gridTemplateColumns: 'minmax(2.5rem, 4rem) repeat(24, minmax(0, 1fr))' }} dir="ltr">
          <span />
          {Array.from({ length: 24 }, (_, i) => <span key={i} dir={ar ? 'rtl' : 'ltr'} className="overflow-visible whitespace-nowrap text-center text-2xs text-text-muted">{i % 6 === 0 ? hourText(i, ar) : ''}</span>)}
          {h.cells.map((hours, d) => (
            <div key={d} className="contents">
              <span className={`truncate pe-1 text-end text-2xs font-semibold ${d === bestDay ? 'text-brand-700' : 'text-text-secondary'}`} dir="auto">{tx(DAYS[d], ar)}</span>
              {hours.map((n, hr) => (
                <span key={hr} data-testid={`store-heat-${d}-${hr}`} title={`${tx(DAYS[d], ar)} ${hourText(hr, ar)} · ${num(n)}`}
                  className="h-3.5 min-w-0 rounded-sm" style={{ background: n === 0 ? 'var(--surface-secondary)' : `color-mix(in srgb, var(--brand-600) ${Math.round(18 + (n / h.max) * 82)}%, transparent)` }} />
              ))}
            </div>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          {!top && <span className="inline-flex items-center gap-1 rounded-full bg-surface-secondary px-2.5 py-1 font-semibold text-text-secondary"><CalendarClock size={12} aria-hidden />{ar ? 'أقوى يوم' : 'Best day'}: {tx(DAYS[bestDay], ar)}</span>}
          {!top && <span className="inline-flex items-center gap-1 rounded-full bg-surface-secondary px-2.5 py-1 font-semibold text-text-secondary"><Clock size={12} aria-hidden />{ar ? 'أقوى ساعة' : 'Best hour'}: {hourText(bestHour, ar)}</span>}
          <span title={h.timezone} className="rounded-full bg-surface-secondary px-2.5 py-1 text-text-muted">{zoneWords(h.timezone, ar)}</span>
        </div>
      </div>
    </ChartCard>
  )
}

/* ───────────────────────────── bars ───────────────────────────── */

function Basket({ b, ar, cur }: { b: StoreInsightsPayload['basket']; ar: boolean; cur: string }) {
  if (b.bands.length === 0) return null
  const max = Math.max(1, ...b.bands.map((x) => x.orders))

  return (
    <ChartCard title={ar ? 'حجم السلة' : 'Basket size'}
      action={b.median !== null && <span className="rounded-full bg-surface-secondary px-2.5 py-1 text-xs font-bold text-text-secondary" title={ar ? 'نصف الطلبات سلتها أقل من هذا الرقم ونصفها أعلى' : 'Half the orders’ baskets are below this and half above'}>{ar ? 'نصف السلال دون' : 'Half below'} <Num>{money(b.median, cur)}</Num> · <Num>{cur}</Num></span>}>
      <div data-testid="store-basket" className="flex h-36 items-end gap-2" dir="ltr">
        {b.bands.map((band) => (
          <div key={band.from} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
            <span className="tnum text-xs font-bold text-text-primary"><Num>{num(band.orders)}</Num></span>
            <div className="w-full rounded-t-lg bg-brand-600/80" style={{ height: `${Math.max(3, (band.orders / max) * 100)}%` }} />
            <Num className="tnum truncate text-xs text-text-muted">{band.to === null ? `${num(band.from)}+` : `${num(band.from)}–${num(band.to)}`}</Num>
          </div>
        ))}
      </div>
    </ChartCard>
  )
}

function Coupons({ c, ar, cur }: { c: StoreInsightsPayload['coupons']; ar: boolean; cur: string }) {
  if (c.rows.length === 0) return null
  const max = Math.max(1, ...c.rows.map((r) => r.orders))

  return (
    <ChartCard title={ar ? 'الكوبونات' : 'Coupons'}
      action={c.share !== null && <span className="rounded-full bg-surface-secondary px-2.5 py-1 text-xs font-bold text-text-secondary"><Num>{percent(c.share, 0)}</Num> {ar ? 'من الطلبات' : 'of orders'}</span>}>
      <ul data-testid="store-coupons" className="space-y-2.5">
        {c.rows.map((r) => (
          <li key={r.code}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <Num className="truncate font-mono text-xs font-bold text-text-primary">{r.code}</Num>
              <span className="flex shrink-0 items-center gap-1.5 text-xs text-text-secondary">
                <span className="tnum rounded-full bg-surface-secondary px-1.5"><Num>{num(r.orders)}</Num> {ar ? 'طلب' : 'orders'}</span>
                {r.net !== null && <span className="tnum font-bold text-text-primary"><Num>{money(r.net, cur)}</Num></span>}
                {r.discount ? <span className="tnum text-warning"><Num>{`−${money(r.discount, cur)}`}</Num></span> : null}
              </span>
            </div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-surface-secondary"><div className="h-full rounded-full bg-warning" style={{ width: `${(r.orders / max) * 100}%` }} /></div>
          </li>
        ))}
      </ul>
    </ChartCard>
  )
}

function ProductGallery({ rows, ar, cur, compact = false }: { rows: ProductRow[]; ar: boolean; cur: string; compact?: boolean }) {
  if (rows.length === 0) return null
  const total = rows.reduce((a, r) => a + r.revenue, 0) || 1

  return (
    <ChartCard title={ar ? 'الأكثر مبيعًا' : 'Best sellers'}>
      <ol data-testid="store-gallery" className={`flex flex-wrap gap-2.5 [&>*]:min-w-0 [&>*]:flex-1 ${compact ? '[&>*]:basis-28' : '[&>*]:basis-36'}`}>
        {rows.slice(0, compact ? 6 : 10).map((r, i) => (
          <li key={`${r.name}-${i}`} data-testid={`store-gallery-${i}`} className="group relative flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-surface">
            <div className={`relative bg-surface-secondary ${compact ? 'aspect-[4/3]' : 'aspect-square'}`}>
              {localStill(r.image_url)
                ? <img src={localStill(r.image_url) ?? undefined} alt="" loading="lazy" className={`h-full w-full ${mediaFitClass(null, null, 'thumb')}`} />
                : <span className="grid h-full w-full place-items-center text-text-muted"><Package size={28} aria-hidden /></span>}
              <span className="absolute start-2 top-2 grid h-6 min-w-6 place-items-center rounded-full bg-brand-600 px-1.5 text-xs font-extrabold text-white"><Num>{num(i + 1)}</Num></span>
            </div>
            <div className="flex min-w-0 flex-col gap-1 p-2.5">
              <span className="line-clamp-2 break-words text-xs font-bold text-text-primary" dir="auto" title={r.name}>{r.name}</span>
              <span className="tnum text-sm font-extrabold text-text-primary"><Num>{money(r.revenue, cur)}</Num></span>
              <span className="tnum text-xs text-text-muted">{ar ? 'الكمية' : 'Qty'} <Num>{num(r.quantity)}</Num> · <Num>{num(r.orders)}</Num> {ar ? 'طلب' : 'orders'}</span>
              <div className="h-1.5 overflow-hidden rounded-full bg-surface-secondary"><div className="h-full rounded-full bg-success" style={{ width: `${(r.revenue / total) * 100}%` }} /></div>
            </div>
          </li>
        ))}
      </ol>
    </ChartCard>
  )
}

/* ───────────────────────────── the board ───────────────────────────── */

/**
 * STORE-SALES-LOGIC-001 (Owner 2026-12-14) — «بالعادة العملاء يحسبون إجمالي المبيعات بدون تخفيض … أضف المنطق في كل شيء».
 * The sales a merchant states are the sales BEFORE coupons and discounts: what the orders came to with the discount put back.
 * Net sales stay as the store reports them. A figure the store did not send is absent, never zero.
 */
export function salesBeforeDiscounts(sales: Depth['sales']): { current: number | null; previous: number | null; change: number | null } {
  const add = (a: number | null | undefined, b: number | null | undefined) => (a == null ? null : a + Math.abs(b ?? 0))
  const current = add(sales.gross.current, sales.discounts.current)
  const previous = add(sales.gross.previous, sales.discounts.previous)

  return { current, previous, change: current !== null && previous ? (current - previous) / previous : null }
}

/** MER — the store's own sales over all the advertising spend: the one return that does not depend on a platform's attribution. */
export function merOf(sales: Depth['sales'], spend: number | null | undefined): number | null {
  const total = salesBeforeDiscounts(sales).current

  return total !== null && spend != null && spend > 0 ? total / spend : null
}

/**
 * The six large cards, even and parallel in two rows of three: sales before discounts, sales after them, orders, MER, the basket, the
 * people. The net is not one of them: it is an internal figure and closes the sales card instead (STORE-SALES-BREAKDOWN-001).
 */
export function StoreHeroGrid({ d, ar, spend = null }: { d: Depth; ar: boolean; spend?: number | null }) {
  const cur = d.currency ?? ''
  const m = (n: number | null | undefined) => (n == null ? '—' : money(n, cur))
  const { sales, orders, averages, customers, abandoned } = d
  const trend = d.trend ?? []
  const ordersDelta = orders.previous_live ? (orders.live - orders.previous_live) / orders.previous_live : null
  const known = customers.new + customers.returning
  const before = salesBeforeDiscounts(sales)
  const mer = merOf(sales, spend)
  const cac = spend != null && spend > 0 && customers.new > 0 ? spend / customers.new : null

  const couponShare = d.insights?.coupons.share ?? null

  /* STORE-SUMMARY-LAYOUT-001 (Owner 2026-12-14) — «ابني بنفس فكرة وبيئة النظام»: the summary's two rows. Four large cards with their
     curve (sales before discounts, orders, MER, average order), then four plain tiles under them. Same shared StatCard, no new scale. */
  return (
    <div data-testid="store-hero-grid" className="flex min-w-0 flex-col gap-3">
      <StatGrid columns="grid-cols-2 lg:grid-cols-4" sparks>
        <HeroCard testId="store-hero-total" icon={<Banknote size={14} aria-hidden />} label={ar ? 'إجمالي المبيعات' : 'Total sales'} value={m(before.current)} delta={<Delta pct={before.change} testId="store-delta-total" />} spark={trend.map((t) => t.net)} color="var(--brand-600)" foot={ar ? 'قبل الخصومات والكوبونات' : 'Before discounts and coupons'} />
        <HeroCard testId="store-hero-orders" icon={<Receipt size={14} aria-hidden />} label={ar ? 'الطلبات' : 'Orders'} value={num(orders.live)} delta={<Delta pct={ordersDelta} testId="store-delta-orders" />} spark={trend.map((t) => t.orders)} foot={ar ? `${num(orders.confirmed)} مؤكد · ${num(orders.pending)} قيد التنفيذ` : `${num(orders.confirmed)} confirmed · ${num(orders.pending)} pending`} />
        <HeroCard testId="store-hero-mer" icon={<Percent size={14} aria-hidden />} label="MER" value={ratio(mer)} color="var(--success)"
          foot={mer === null ? (ar ? 'لا إنفاق إعلاني في الفترة' : 'No ad spend in the period') : (ar ? `الإنفاق الإعلاني ${m(spend)}${cac !== null ? ` · العميل الجديد ${m(cac)}` : ''}` : `Ad spend ${m(spend)}${cac !== null ? ` · new customer ${m(cac)}` : ''}`)} />
        <HeroCard testId="store-hero-aov" icon={<ShoppingCart size={14} aria-hidden />} label={ar ? 'متوسط السلة' : 'Average order'} value={m(averages.aov)} color="var(--info)" spark={trend.filter((t) => t.orders > 0).map((t) => t.net / t.orders)} foot={averages.items_per_order === null ? undefined : (ar ? `${formatFixed(averages.items_per_order, 2)} منتج للطلب` : `${formatFixed(averages.items_per_order, 2)} items per order`)} />
      </StatGrid>
      <StoreStrip testId="store-strip-sales" icon={<ShoppingCart size={18} aria-hidden />} cells={[
        { testId: 'store-hero-after', label: ar ? 'المبيعات بعد التخفيضات' : 'Sales after discounts', value: m(sales.gross.current), delta: <Delta pct={sales.gross.change_pct} testId="store-delta-after" /> },
        { testId: 'store-hero-discounts', label: ar ? 'الخصومات والكوبونات' : 'Discounts and coupons', value: m(sales.discounts.current), foot: couponShare === null ? undefined : (ar ? `${percent(couponShare, 0)} من الطلبات بكوبون` : `${percent(couponShare, 0)} of orders used a coupon`) },
        { testId: 'store-hero-customers', label: ar ? 'العملاء' : 'Customers', value: num(known), foot: ar ? `${num(customers.new)} جديد · ${num(customers.returning)} عائد` : `${num(customers.new)} new · ${num(customers.returning)} returning`,
          delta: customers.repeat_rate !== null ? <span className="tnum rounded-full bg-surface px-1.5 text-xs font-bold text-text-secondary">{ar ? 'تكرار' : 'Repeat'} <Num>{percent(customers.repeat_rate, 0)}</Num></span> : undefined },
        { testId: 'store-hero-conversion', label: ar ? 'من زيارة إلى شراء' : 'Visit to purchase', value: d.conversion.value === null ? '—' : percent(d.conversion.value, 2) },
      ]} />
      {spend != null && spend > 0 && (
        <StoreStrip testId="store-strip-marketing" icon={<Megaphone size={18} aria-hidden />} cells={[
          { testId: 'store-strip-spend', label: ar ? 'الإنفاق الإعلاني' : 'Ad spend', value: m(spend) },
          { testId: 'store-strip-cost-order', label: ar ? 'تكلفة الطلب' : 'Cost per order', value: orders.live > 0 ? m(spend / orders.live) : '—' },
          { testId: 'store-strip-cac', label: ar ? 'تكلفة العميل الجديد' : 'New customer cost', value: cac !== null ? m(cac) : '—' },
          { testId: 'store-strip-carts', label: ar ? 'سلات متروكة' : 'Abandoned carts', value: abandoned.carts == null ? '—' : num(abandoned.carts) },
        ]} />
      )}
    </div>
  )
}

export function StoreInsightsBoard({ d, ar, spend = null, promo = null }: { d: Depth; ar: boolean; spend?: number | null; promo?: Pick<StoreChainInput, 'clicks' | 'platforms'> | null }) {
  const cur = d.currency ?? ''
  const m = (n: number | null | undefined) => (n == null ? '—' : money(n, cur))
  const { sales, orders, averages, conversion, products, customers, abandoned } = d
  const i = d.insights
  const trend = d.trend ?? []
  const known = customers.new + customers.returning
  const comp = i?.composition
  const before = salesBeforeDiscounts(sales)

  return (
    <div data-testid="store-insights" className="flex min-w-0 flex-col gap-4">
      <StoreHeroGrid d={d} ar={ar} spend={spend} />

      {promo && <StoreChain ar={ar} c={{ spend, clicks: promo.clicks, storeOrders: orders.live, salesBefore: before.current, net: sales.net.current, cur, platforms: promo.platforms }} />}

      <div data-testid="store-sales-row" className="flex flex-wrap gap-4 [&>*]:min-w-0 [&>*]:flex-1 [&>*]:basis-80">
        <StoreSalesBreakdown d={d} ar={ar} />
        <ChartCard title={ar ? 'الطلبات' : 'Orders'}>
          <div data-testid="store-orders-trend" className="min-w-0">
            <MetricLineChart data={trend} height={230} series={[{ key: 'orders', name: ar ? 'الطلبات' : 'Orders', kind: 'num' }]} />
          </div>
        </ChartCard>
      </div>

      {/* The small cards: everything else a merchant checks at a glance. */}
      <div data-testid="store-mini-cards" className="flex flex-wrap gap-2 [&>*]:min-w-0 [&>*]:flex-1 [&>*]:basis-40">
        <MiniCard testId="store-mini-discounts" icon={<Percent size={14} aria-hidden />} label={ar ? 'الخصومات' : 'Discounts'} value={m(sales.discounts.current)} sub={averages.discount_share === null ? undefined : (ar ? `${percent(averages.discount_share, 1)} من المبيعات` : `${percent(averages.discount_share, 1)} of sales`)} />
        <MiniCard testId="store-mini-shipping" icon={<Truck size={14} aria-hidden />} label={ar ? 'الشحن' : 'Shipping'} value={m(sales.shipping.current)} />
        <MiniCard testId="store-mini-tax" icon={<Receipt size={14} aria-hidden />} label={ar ? 'الضريبة' : 'Tax'} value={m(sales.tax.current)} />
        <MiniCard testId="store-mini-cancel" tone={averages.cancellation_rate > 0.1 ? 'warning' : 'neutral'} icon={<RotateCcw size={14} aria-hidden />} label={ar ? 'الإلغاء' : 'Cancellation'} value={percent(averages.cancellation_rate, 1)} sub={ar ? `${num(orders.cancelled)} طلب` : `${num(orders.cancelled)} orders`} />
        <MiniCard testId="store-mini-refund" tone={(averages.refund_rate ?? 0) > 0.05 ? 'warning' : 'neutral'} icon={<RotateCcw size={14} aria-hidden />} label={ar ? 'الاسترداد' : 'Refunds'} value={averages.refund_rate === null ? '—' : percent(averages.refund_rate, 1)} sub={m(sales.refunded.current)} />
        <MiniCard testId="store-mini-conversion" tone="success" icon={<ArrowUpRight size={14} aria-hidden />} label={ar ? 'من زيارة إلى شراء' : 'Visit to purchase'} value={conversion.value === null ? '—' : percent(conversion.value, 2)} sub={conversion.value === null ? (ar ? 'لا مصدر يقيس الزيارات' : 'Nothing measures visits') : (conversion.visits_source === 'ga4' ? (ar ? 'زيارات الموقع' : 'Website visits') : (ar ? 'زيارات المنصات' : 'Platform visits'))} />
        <MiniCard testId="store-mini-abandoned" tone="warning" icon={<ShoppingCart size={14} aria-hidden />} label={ar ? 'سلات متروكة' : 'Abandoned carts'} value={num(abandoned.carts)} sub={m(abandoned.value)} />
        <MiniCard testId="store-mini-coupons" icon={<Tag size={14} aria-hidden />} label={ar ? 'طلبات بكوبون' : 'Orders with coupon'} value={i?.coupons.share == null ? '—' : percent(i.coupons.share, 0)} sub={i ? (ar ? `${num(i.coupons.orders_with_coupon)} طلب` : `${num(i.coupons.orders_with_coupon)} orders`) : undefined} />
        <MiniCard testId="store-mini-ltv" icon={<Users size={14} aria-hidden />} label={ar ? 'قيمة العميل' : 'Customer value'} value={m(customers.lifetime_value)} />
        <MiniCard testId="store-mini-unsold" tone={products.unsold_active.count > 0 ? 'warning' : 'neutral'} icon={<Package size={14} aria-hidden />} label={ar ? 'منتجات بلا مبيعات' : 'Products not sold'} value={num(products.unsold_active.count)} />
      </div>

      {i && <Heatmap h={i.heatmap} ar={ar} />}

      <ProductGallery rows={products.best_by_revenue} ar={ar} cur={cur} />

      {/* The circles: how the period's orders are made up. */}
      <div data-testid="store-donuts" className="flex flex-wrap gap-4 [&>*]:min-w-0 [&>*]:flex-1 [&>*]:basis-72">
        {i && <Donut testId="store-donut-status" title={ar ? 'حالات الطلبات' : 'Order states'} icon={<Receipt size={15} aria-hidden />} rows={i.status_mix.map((r) => ({ name: label(STATUS, r.key, ar), value: r.orders }))} center={num(orders.total)} centerLabel={ar ? 'طلب' : 'orders'} />}
        {i && <Donut testId="store-donut-payment" title={ar ? 'طرق الدفع' : 'Payment methods'} icon={<CreditCard size={15} aria-hidden />} rows={mixRows(i.payment_mix, PAYMENT, ar)} center={i.payment_mix.rows[0] ? label(PAYMENT, i.payment_mix.rows[0].key, ar) : undefined} centerLabel={ar ? 'الأكثر' : 'Top'} foot={unstatedFoot(i.payment_mix, ar)} />}
        {i && <Donut testId="store-donut-city" title={ar ? 'المدن' : 'Cities'} icon={<MapPin size={15} aria-hidden />} rows={mixRows(i.city_mix, null, ar)} center={i.city_mix.rows[0]?.key} centerLabel={ar ? 'الأكثر' : 'Top'} foot={unstatedFoot(i.city_mix, ar)} />}
        <Donut testId="store-donut-customers" title={ar ? 'جديد مقابل عائد' : 'New vs returning'} icon={<Users size={15} aria-hidden />} rows={[{ name: ar ? 'جديد' : 'New', value: customers.new }, { name: ar ? 'عائد' : 'Returning', value: customers.returning }]} center={known > 0 ? percent(customers.returning / known, 0) : undefined} centerLabel={ar ? 'عائدون' : 'returning'} />
        {comp && <Donut testId="store-donut-money" kind="money" cur={cur} title={ar ? 'مكوّنات المبالغ' : 'What the money is'} icon={<Banknote size={15} aria-hidden />}
          rows={[{ name: ar ? 'المنتجات' : 'Products', value: comp.products ?? 0 }, { name: ar ? 'الشحن' : 'Shipping', value: comp.shipping ?? 0 }, { name: ar ? 'الضريبة' : 'Tax', value: comp.tax ?? 0 }, { name: ar ? 'الخصومات' : 'Discounts', value: comp.discounts ?? 0 }, { name: ar ? 'المسترد' : 'Refunded', value: comp.refunded ?? 0 }]}
          center={m(sales.net.current)} centerLabel={ar ? 'الصافي' : 'Net'} />}
        {products.categories.length > 0 && <Donut testId="store-donut-categories" kind="money" cur={cur} title={ar ? 'التصنيفات' : 'Categories'} icon={<Package size={15} aria-hidden />} rows={products.categories.map((c) => ({ name: c.category, value: c.revenue }))} />}
      </div>

      {i && (i.basket.bands.length > 0 || i.coupons.rows.length > 0) && (
        <div className="flex flex-wrap gap-4 [&>*]:min-w-0 [&>*]:flex-1 [&>*]:basis-80">
          <Basket b={i.basket} ar={ar} cur={cur} />
          <Coupons c={i.coupons} ar={ar} cur={cur} />
        </div>
      )}
    </div>
  )
}

/**
 * STORE-MIRROR-001 — what only a store can tell, after the website-shaped part: when people buy, the best sellers with their
 * pictures, and how the orders are made up. Smaller than before (Owner: «قلّل الأبعاد»): one row of four circles, a six-wide gallery.
 */
/**
 * STORE-CITIES-CUSTOMERS-001 (Owner 2026-12-14, «احتاج بيانات تفصيلية للمتجر») — the cities as ranked bars with each city's orders and
 * sales, and the customers as one card: new against returning, how many come back, what a customer is worth. Only what the store sent.
 */
function CityBars({ mix, ar, cur }: { mix: StoreMix; ar: boolean; cur: string }) {
  const rows = mix.rows.slice(0, 6)
  if (rows.length === 0) return null
  const top = Math.max(...rows.map((r) => r.orders), 1)
  const foot = unstatedFoot(mix, ar)

  return (
    <ChartCard title={ar ? 'أعلى المدن' : 'Top cities'} action={<MapPin size={14} className="text-brand-600" aria-hidden />}>
      <ul data-testid="store-cities" className="flex flex-col gap-2.5">
        {rows.map((r) => (
          <li key={r.key} className="flex min-w-0 flex-col gap-1">
            <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 text-xs">
              <span className="min-w-0 break-words font-bold text-text-primary" dir="auto" title={r.key}>{r.key}</span>
              <span className="tnum ms-auto shrink-0 text-text-muted"><Num>{num(r.orders)}</Num> {ar ? 'طلب' : 'orders'}{r.net == null ? null : <> · <Num>{money(r.net, cur)}</Num></>}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-surface-secondary"><div className="h-full rounded-full bg-brand-600" style={{ width: `${(r.orders / top) * 100}%` }} /></div>
          </li>
        ))}
      </ul>
      {foot && <p className="mt-2 text-xs text-text-muted">{foot}</p>}
    </ChartCard>
  )
}

function CustomersCard({ d, ar, cur }: { d: Depth; ar: boolean; cur: string }) {
  const { customers } = d
  const known = customers.new + customers.returning
  if (known === 0) return null
  const share = (n: number) => percent(n / known, 0)
  const chips: Array<{ k: string; label: string; value: string }> = [
    { k: 'new', label: ar ? 'جدد' : 'New', value: `${num(customers.new)} · ${share(customers.new)}` },
    { k: 'returning', label: ar ? 'عائدون' : 'Returning', value: `${num(customers.returning)} · ${share(customers.returning)}` },
  ]
  if (customers.repeat_rate !== null) chips.push({ k: 'repeat', label: ar ? 'نسبة العودة' : 'Repeat rate', value: percent(customers.repeat_rate, 0) })
  if (customers.lifetime_value !== null && customers.lifetime_value !== undefined) chips.push({ k: 'ltv', label: ar ? 'قيمة العميل' : 'Customer value', value: money(customers.lifetime_value, cur) })

  return (
    <ChartCard title={ar ? 'العملاء' : 'Customers'} action={<Users size={14} className="text-brand-600" aria-hidden />}>
      <div data-testid="store-customers" className="flex flex-col gap-3">
        <div className="flex h-3 overflow-hidden rounded-full bg-surface-secondary" dir="ltr">
          <div className="h-full bg-brand-600" style={{ width: `${(customers.new / known) * 100}%` }} />
          <div className="h-full bg-[#6a4ce2]" style={{ width: `${(customers.returning / known) * 100}%` }} />
        </div>
        <div className="flex flex-wrap gap-2 [&>*]:min-w-0 [&>*]:flex-1 [&>*]:basis-24">
          {chips.map((c) => (
            <div key={c.k} data-testid={`store-customers-${c.k}`} className="flex flex-col rounded-xl bg-surface-secondary px-3 py-2">
              <span className="text-xs text-text-muted">{c.label}</span>
              <span className="tnum text-sm font-extrabold text-text-primary"><Num>{c.value}</Num></span>
            </div>
          ))}
        </div>
      </div>
    </ChartCard>
  )
}

export function StoreExtras({ d, ar }: { d: Depth; ar: boolean }) {
  const cur = d.currency ?? ''
  const i = d.insights

  return (
    <div data-testid="store-extras" className="flex min-w-0 flex-col gap-4">
      {i && <Heatmap h={i.heatmap} ar={ar} />}
      <ProductGallery rows={d.products.best_by_revenue} ar={ar} cur={cur} compact />
      <div data-testid="store-donuts" className="flex flex-wrap gap-3 [&>*]:min-w-0 [&>*]:flex-1 [&>*]:basis-56">
        {i && <Donut height={170} testId="store-donut-status" title={ar ? 'حالات الطلبات' : 'Order states'} icon={<Receipt size={14} aria-hidden />} rows={i.status_mix.map((r) => ({ name: label(STATUS, r.key, ar), value: r.orders }))} center={num(d.orders.total)} />}
        {i && <CityBars mix={i.city_mix} ar={ar} cur={cur} />}
        <CustomersCard d={d} ar={ar} cur={cur} />
        {d.products.categories.length > 0 && <Donut height={170} testId="store-donut-categories" kind="money" cur={cur} title={ar ? 'التصنيفات' : 'Categories'} icon={<Package size={14} aria-hidden />} rows={d.products.categories.map((c) => ({ name: c.category, value: c.revenue }))} />}
      </div>
      {i && (i.basket.bands.length > 0 || i.coupons.rows.length > 0) && (
        <div className="flex flex-wrap gap-4 [&>*]:min-w-0 [&>*]:flex-1 [&>*]:basis-80">
          <Basket b={i.basket} ar={ar} cur={cur} />
          <Coupons c={i.coupons} ar={ar} cur={cur} />
        </div>
      )}
      <StoreDeeper d={d} ar={ar} />
    </div>
  )
}

/**
 * STORE-ANALYTICS-PLUS-001 (Owner 2026-11-26: «اكثر تحليلات ممكنة من المتجر») — what the store's own orders can still tell after
 * the design's sections: how visits turn into orders, what a customer is worth and how often they come back, how full a basket
 * is, whether a coupon moves it, what the money is made of, which products are asked for most, which lag and which never sold.
 * Each card is drawn only when its figure exists («اعرض المتاح فقط»); with none of them the section is not drawn.
 */
function StoreDeeper({ d, ar }: { d: Depth; ar: boolean }) {
  const cur = d.currency ?? ''
  const m = (n: number | null | undefined) => (n == null ? null : money(n, cur))
  const i = d.insights
  const comp = i?.composition
  const { conversion, customers, averages, products } = d

  const cards: Array<{ key: string; icon: ReactNode; label: string; value: string | null; sub?: string; tone?: 'neutral' | 'warning' | 'success' }> = [
    { key: 'conversion', icon: <ArrowUpRight size={14} aria-hidden />, tone: 'success', label: ar ? 'من زيارة إلى شراء' : 'Visit to purchase',
      value: conversion.value === null ? null : percent(conversion.value, 2),
      sub: conversion.visits_source === 'ga4' ? (ar ? 'من زيارات الموقع' : 'of website visits') : (ar ? 'من زيارات المنصات' : 'of platform visits') },
    { key: 'ltv', icon: <Users size={14} aria-hidden />, label: ar ? 'قيمة العميل' : 'Customer value', value: m(customers.lifetime_value) },
    { key: 'repeat', icon: <RotateCcw size={14} aria-hidden />, label: ar ? 'نسبة العملاء العائدين' : 'Repeat customers', value: customers.repeat_rate === null ? null : percent(customers.repeat_rate, 0) },
    { key: 'items', icon: <ShoppingCart size={14} aria-hidden />, label: ar ? 'منتجات في الطلب' : 'Items per order', value: averages.items_per_order === null ? null : formatFixed(averages.items_per_order, 2) },
    { key: 'discount-share', icon: <Percent size={14} aria-hidden />, label: ar ? 'الخصم من المبيعات' : 'Discount of sales', value: averages.discount_share === null ? null : percent(averages.discount_share, 1) },
    { key: 'aov-coupon', icon: <Tag size={14} aria-hidden />, label: ar ? 'متوسط السلة بكوبون' : 'Average order, coupon', value: m(i?.coupons.aov_with),
      sub: i?.coupons.aov_without == null ? undefined : (ar ? `بدون كوبون ${money(i.coupons.aov_without, cur)}` : `without ${money(i.coupons.aov_without, cur)}`) },
    { key: 'unsold', icon: <Package size={14} aria-hidden />, tone: products.unsold_active.count > 0 ? 'warning' : 'neutral', label: ar ? 'منتجات بلا مبيعات' : 'Products not sold',
      value: products.unsold_active.count > 0 ? num(products.unsold_active.count) : null },
  ]
  const by = (keys: string[]) => cards.filter((c) => keys.includes(c.key) && c.value !== null)
  // Each group says what it is about, in the merchant's own words, and holds only what the store sent.
  const groups = [
    { key: 'journey', title: ar ? 'رحلة الشراء' : 'The purchase journey', rows: by(['conversion']) },
    { key: 'customers', title: ar ? 'العملاء' : 'Customers', rows: by(['ltv', 'repeat']) },
    { key: 'basket', title: ar ? 'السلة والخصم' : 'Basket and discount', rows: by(['items', 'discount-share', 'aov-coupon']) },
    { key: 'products', title: ar ? 'المنتجات' : 'Products', rows: by(['unsold']) },
  ].filter((g) => g.rows.length > 0)
  const shown = groups
  const money5 = comp ? [
    { name: ar ? 'المنتجات' : 'Products', value: comp.products ?? 0 }, { name: ar ? 'الشحن' : 'Shipping', value: comp.shipping ?? 0 },
    { name: ar ? 'الضريبة' : 'Tax', value: comp.tax ?? 0 }, { name: ar ? 'الخصومات' : 'Discounts', value: comp.discounts ?? 0 },
    { name: ar ? 'المسترد' : 'Refunded', value: comp.refunded ?? 0 },
  ] : []
  const hasMoney = money5.some((r) => r.value > 0)
  const asked = products.best_by_orders.slice(0, 5)
  const weak = products.weak.slice(0, 5)
  const unsold = products.unsold_active.sample.slice(0, 5)
  const hasLists = asked.length > 0 || weak.length > 0 || unsold.length > 0
  if (shown.length === 0 && !hasMoney && !hasLists) return null

  return (
    <section data-testid="store-deeper" className="flex min-w-0 flex-col gap-3">
      {shown.length > 0 && (
        <div className="flex flex-wrap gap-3 [&>*]:min-w-0 [&>*]:flex-1 [&>*]:basis-56">
          {shown.map((g) => (
            <ChartCard key={g.key} title={g.title}>
              <ul data-testid={`store-deeper-group-${g.key}`} className="flex flex-col">
                {g.rows.map((c) => (
                  <li key={c.key} data-testid={`store-deeper-${c.key}`} className="flex min-w-0 items-center gap-2.5 border-b border-border/60 py-2.5 last:border-b-0">
                    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-surface-secondary text-brand-600">{c.icon}</span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-sm font-semibold text-text-secondary">{c.label}</span>
                      {c.sub && <span className="truncate text-xs text-text-muted">{c.sub}</span>}
                    </span>
                    <span className="tnum shrink-0 text-sm font-extrabold text-text-primary"><Num>{c.value ?? '—'}</Num></span>
                  </li>
                ))}
              </ul>
            </ChartCard>
          ))}
        </div>
      )}
      {(hasMoney || hasLists) && (
        <div className="flex flex-wrap gap-3 [&>*]:min-w-0 [&>*]:flex-1 [&>*]:basis-56">
          {hasMoney && <Donut height={170} testId="store-deeper-money" kind="money" cur={cur} title={ar ? 'مكوّنات المبالغ' : 'What the money is'} icon={<Banknote size={14} aria-hidden />} rows={money5} center={m(d.sales.net.current) ?? undefined} centerLabel={ar ? 'الصافي' : 'Net'} />}
          <RankList testId="store-deeper-asked" title={ar ? 'الأكثر طلبًا' : 'Most ordered'} rows={asked.map((r) => ({ name: r.name, value: ar ? `${num(r.orders)} طلب` : `${num(r.orders)} orders` }))} />
          <RankList testId="store-deeper-weak" title={ar ? 'الأضعف مبيعًا' : 'Weakest sellers'} rows={weak.map((r) => ({ name: r.name, value: money(r.revenue, cur) }))} />
          <RankList testId="store-deeper-unsold-list" title={ar ? 'لم تُبع في الفترة' : 'Not sold this period'} rows={unsold.map((n) => ({ name: n, value: '' }))} />
        </div>
      )}
    </section>
  )
}

function RankList({ testId, title, rows }: { testId: string; title: string; rows: Array<{ name: string; value: string }> }) {
  if (rows.length === 0) return null

  return (
    <ChartCard title={title}>
      <ol data-testid={testId} className="flex flex-col gap-1.5">
        {rows.map((r, idx) => (
          <li key={`${r.name}-${idx}`} className="flex min-w-0 items-center gap-2 text-xs">
            <span className="tnum grid h-5 min-w-5 place-items-center rounded-full bg-surface-secondary px-1 font-bold text-text-secondary"><Num>{num(idx + 1)}</Num></span>
            <span className="min-w-0 flex-1 truncate font-semibold text-text-primary" dir="auto" title={r.name}>{r.name}</span>
            {r.value && <span className="tnum shrink-0 text-text-muted"><Num>{r.value}</Num></span>}
          </li>
        ))}
      </ol>
    </ChartCard>
  )
}
