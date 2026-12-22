import { Suspense, useMemo, useState, type ReactNode } from 'react'
import { ArrowDownRight, ArrowUpRight, Gauge, Megaphone, ShoppingBag, ChevronDown, Download, FileSpreadsheet, FileText, MapPin, MousePointerClick, Link2, Ticket, Share2, Hash, Package, RefreshCw, Search, Sparkles, Store, Tag } from 'lucide-react'
import { Num } from '@/components/ui/Num'
import { StatCard, StatGrid } from '@/components/ui/StatCard'
import { api, getData } from '@/lib/api/client'
import { useSwrQuery } from '@/lib/query/swr'
import { PLATFORM_ORDER, canonicalPlatform } from '@/lib/platforms'
import { platformColor } from '@/lib/colors'
import { formatNumber } from '@/lib/numerals'
import { withMark } from '@/lib/money/mark'
import { providerLabel } from '@/features/campaigns/labels'
import { HoverMenu } from '@/features/campaigns/HoverMenu'
import { num, percent, ratio } from './format'
import { KpiSparkline } from './charts'
import { StoreStrip } from './StoreStrips'
import { PlatformVsSite } from './StoreSourcesTriad'
import { Donut } from './StoreDonut'
import { StoreAttributionCenter, StoreCustomerBoard, StoreJourneyBoard, StoreMatchGradesBoard, StoreTrailBoard } from './StoreIntelligenceBoards'
import { attributedRevenue, clvToCac, discountRate, orderFrequency, roasOf } from './storeIntelligence'
import { ProviderMark } from '@/components/ProviderMark'
import { Heatmap, PAYMENT, STATUS, label, merOf, salesBeforeDiscounts, type Depth } from './StoreInsightsBoard'

/** Salla's own slugs that the shared maps do not name (seen on Production 2026-12-16: «closed», «external_epayment»). */
const STATUS_ALL = { ...STATUS, closed: { ar: 'مكتمل', en: 'Completed' }, archived: { ar: 'مؤرشف', en: 'Archived' } }
const PAYMENT_ALL = {
  ...PAYMENT,
  external_epayment: { ar: 'دفع إلكتروني', en: 'Online payment' }, epayment: { ar: 'دفع إلكتروني', en: 'Online payment' },
  bank_transfer: { ar: 'تحويل بنكي', en: 'Bank transfer' }, applepay: { ar: 'Apple Pay', en: 'Apple Pay' }, stcpay: { ar: 'STC Pay', en: 'STC Pay' },
}
import type { OrderRow, OrdersPage, SourceMethod, SourcesPage, StoreCustomersPayload, StoreJourneyPayload, StoreMatchPayload, StoreTrailPayload, ThreeSourcesPayload } from './storeAnalyticsApi'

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
const Title = ({ children, end }: { children: ReactNode; end?: ReactNode }) => (
  <div className="mb-3 flex min-w-0 items-center justify-between gap-2"><h3 className="truncate text-sm font-extrabold text-text-primary">{children}</h3>{end}</div>
)

/* ───────────────────────────── shared shapes ───────────────────────────── */

/** A ring of parts, drawn in their own colours, with an optional figure in its middle. */
function Ring({ parts, center, size = 'h-28 w-28' }: { parts: Array<{ value: number; color: string }>; center?: string; size?: string }) {
  const total = parts.reduce((a, p) => a + p.value, 0) || 1
  let offset = 0

  return (
    <svg viewBox="0 0 42 42" className={`${size} shrink-0`} aria-hidden>
      <circle cx="21" cy="21" r="15.9" fill="none" stroke="var(--surface-secondary)" strokeWidth="5.5" />
      {parts.filter((p) => p.value > 0).map((p, i) => {
        const len = (p.value / total) * 100
        const el = <circle key={i} cx="21" cy="21" r="15.9" fill="none" stroke={p.color} strokeWidth="5.5" strokeDasharray={`${Math.max(0, len - 0.8)} ${100 - Math.max(0, len - 0.8)}`} strokeDashoffset={-offset} transform="rotate(-90 21 21)" />
        offset += len
        return el
      })}
      {center && <text x="21" y="23.5" textAnchor="middle" className="fill-text-primary" fontSize="7.5" fontWeight="800">{center}</text>}
    </svg>
  )
}

const Dot = ({ color }: { color: string }) => <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: color }} aria-hidden />
const Bar = ({ pct, color }: { pct: number; color: string }) => (
  <span className="block h-1 w-16 overflow-hidden rounded-full bg-surface-secondary" dir="ltr"><span className="block h-full rounded-full" style={{ width: `${Math.max(4, Math.min(100, pct * 100))}%`, background: color }} /></span>
)
const sourceColor = (k: string) => (k === 'none' ? 'var(--text-muted)' : platformColor(k))
const sourceName = (k: string, ar: boolean) => (k === 'none' ? (ar ? 'بدون مصدر' : 'No source') : providerLabel(k, ar ? 'ar' : 'en'))

/* ───────────────────────────── the cards ───────────────────────────── */

/** A change chip like the website tab's: an arrow and the share, green up, red down; nothing when there is no earlier period. */
function Change({ pct, testId }: { pct: number | null | undefined; testId: string }) {
  if (pct === null || pct === undefined || !Number.isFinite(pct) || Math.abs(pct) < 0.0005) return undefined
  const up = pct > 0
  const Icon = up ? ArrowUpRight : ArrowDownRight

  return (
    <span data-testid={testId} className={`tnum inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-bold ${up ? 'bg-success/10 text-success' : 'bg-danger/10 text-danger'}`}>
      <Num>{percent(Math.abs(pct), 0)}</Num><Icon size={12} aria-hidden />
    </span>
  )
}

/**
 * STORE-BOARD-HERO-001 (Owner 2026-12-16, the website tab's top as the model: «بطاقة المتجر العلوية خلها بنفس هذي»). A main card is the
 * shared StatCard with its own curve filling the foot, the change chip beside its name, the riyals under the dollars.
 */
function Kpi({ testId, l, v, cur, rates, count, change, spark, color }: { testId: string; l: string; v?: number | null; cur?: string; rates?: Rates; count?: string; change?: number | null; spark?: number[]; color: string }) {
  const d = count === undefined ? dualOf(v, cur ?? '', rates) : { main: count, second: null }

  return (
    <StatCard testid={testId} label={l} value={<Num>{d.main}</Num>} hint={d.second ?? undefined}
      trailing={<Change pct={change} testId={`${testId}-change`} />}
      spark={spark && spark.length >= 2 ? <div className="h-9" aria-hidden><KpiSparkline points={spark} color={color} height={36} /></div> : undefined} />
  )
}

function KpiRows({ d, ar, spend, attributed = null }: { d: BoardDepth; ar: boolean; spend: number | null; attributed?: number | null }) {
  const cur = d.currency ?? ''
  const before = salesBeforeDiscounts(d.sales)
  const o = d.orders
  const trend = d.trend ?? []
  const ordersChange = o.previous_live ? (o.live - o.previous_live) / o.previous_live : null
  const mer = merOf(d.sales, spend)
  const cpo = spend !== null && spend > 0 && o.live > 0 ? spend / o.live : null
  const coupon = d.insights?.coupons.share ?? null
  const cac = spend !== null && spend > 0 && d.customers.new > 0 ? spend / d.customers.new : null
  const dual = (n: number | null | undefined) => dualOf(n, cur, d.rates)
  const cell = (testId: string, label: string, n: number | null | undefined, delta?: ReactNode) => {
    const x = dual(n)
    return { testId, label, value: x.main, foot: x.second ?? undefined, delta }
  }
  const known = d.customers.new + d.customers.returning
  // STORE-INTELLIGENCE-001 — the ratios the strip below states, each from its own stated inputs.
  const roas = roasOf(attributed, spend)
  const freq = orderFrequency(o.live, d.customers.new, d.customers.returning)
  const ltv = d.customers.lifetime_value
  const ltvCac = clvToCac(ltv, cac)
  const dRate = d.averages.discount_share ?? discountRate(d.sales.discounts.current, before.current)
  const dash = (v: string | null) => v ?? '—'

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <StatGrid columns="grid-cols-1 @md:grid-cols-2 @3xl:grid-cols-4" sparks>
        <Kpi testId="store-board-total" l={ar ? 'إجمالي المبيعات' : 'Total sales'} v={before.current} cur={cur} rates={d.rates} change={before.change} spark={trend.map((t) => t.net)} color="var(--brand-500)" />
        <Kpi testId="store-board-orders" l={ar ? 'الطلبات' : 'Orders'} count={num(o.live)} change={ordersChange} spark={trend.map((t) => t.orders)} color="var(--success)" />
        <Kpi testId="store-board-aov" l={ar ? 'متوسط قيمة الطلب' : 'Average order'} v={d.averages.aov} cur={cur} rates={d.rates} spark={trend.filter((t) => t.orders > 0).map((t) => t.net / t.orders)} color="var(--info)" />
        {mer !== null
          ? <Kpi testId="store-board-mer" l="MER" count={ratio(mer)} spark={trend.map((t) => t.net)} color="var(--warning)" />
          : <Kpi testId="store-board-after" l={ar ? 'بعد الخصومات' : 'After discounts'} v={d.sales.gross.current} cur={cur} rates={d.rates} change={d.sales.gross.change_pct} spark={trend.map((t) => t.net)} color="var(--warning)" />}
      </StatGrid>
      <div data-testid="store-board-subs" className="flex min-w-0 flex-col gap-3">
        <StoreStrip testId="store-board-strip-sales" icon={<ShoppingBag size={18} aria-hidden />} cells={[
          ...(mer !== null ? [cell('store-board-after', ar ? 'بعد الخصومات' : 'After discounts', d.sales.gross.current, <Change pct={d.sales.gross.change_pct} testId="store-board-after-change" />)] : []),
          cell('store-board-discounts', ar ? 'الخصومات والكوبونات' : 'Discounts & coupons', d.sales.discounts.current),
          { testId: 'store-board-customers', label: ar ? 'العملاء' : 'Customers', value: num(known), foot: ar ? `${num(d.customers.new)} جديد · ${num(d.customers.returning)} عائد` : `${num(d.customers.new)} new · ${num(d.customers.returning)} returning` },
          { testId: 'store-board-cancel', label: ar ? 'نسبة الإلغاء' : 'Cancelled', value: percent(d.averages.cancellation_rate, 2) },
          ...(mer === null && coupon !== null ? [{ testId: 'store-board-coupon', label: ar ? 'طلبات بكوبون' : 'With coupon', value: percent(coupon, 1) }] : []),
        ]} />
        {spend !== null && spend > 0 ? (
          <StoreStrip testId="store-board-strip-marketing" icon={<Megaphone size={18} aria-hidden />} cells={[
            cell('store-board-spend', ar ? 'الإنفاق الإعلاني' : 'Ad spend', spend),
            cell('store-board-cpo', ar ? 'تكلفة الطلب' : 'Cost per order', cpo),
            cell('store-board-cac', ar ? 'تكلفة العميل الجديد' : 'New customer cost', cac),
            { testId: 'store-board-coupon', label: ar ? 'طلبات بكوبون' : 'With coupon', value: coupon === null ? '—' : percent(coupon, 1) },
          ]} />
        ) : (
          <StoreStrip testId="store-board-strip-orders" icon={<Package size={18} aria-hidden />} cells={[
            { testId: 'store-board-confirmed', label: ar ? 'طلبات مؤكدة' : 'Confirmed', value: num(o.confirmed) },
            { testId: 'store-board-pending', label: ar ? 'قيد التنفيذ' : 'In progress', value: num(o.pending) },
            { testId: 'store-board-items', label: ar ? 'قطع لكل طلب' : 'Items per order', value: d.averages.items_per_order === null ? '—' : formatNumber(d.averages.items_per_order, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) },
            { testId: 'store-board-new', label: ar ? 'عملاء جدد' : 'New customers', value: num(d.customers.new) },
          ]} />
        )}
        <StoreStrip testId="store-board-strip-intelligence" icon={<Gauge size={18} aria-hidden />} cells={[
          ...(spend !== null && spend > 0 ? [{ testId: 'store-board-roas', label: 'ROAS', value: dash(roas === null ? null : ratio(roas)), foot: ar ? 'إيراد مؤكد للمنصات ÷ الإنفاق' : 'Platform-confirmed revenue ÷ spend' }] : []),
          { testId: 'store-board-ltv', label: ar ? 'قيمة العميل التاريخية' : 'Customer lifetime value', value: ltv === null ? '—' : dual(ltv).main, foot: ltv === null ? undefined : ar ? 'تاريخية، لا توقعية' : 'Historical, not predicted' },
          ...(spend !== null && spend > 0 ? [{ testId: 'store-board-ltv-cac', label: 'CLV / CAC', value: dash(ltvCac === null ? null : ratio(ltvCac)) }] : []),
          { testId: 'store-board-repeat', label: ar ? 'معدل تكرار الشراء' : 'Repeat purchase rate', value: d.customers.repeat_rate === null ? '—' : percent(d.customers.repeat_rate, 1) },
          { testId: 'store-board-frequency', label: ar ? 'تكرار الطلب' : 'Orders per customer', value: freq === null ? '—' : formatNumber(freq, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) },
          { testId: 'store-board-refund', label: ar ? 'معدل الاسترداد' : 'Refund rate', value: d.averages.refund_rate === null ? '—' : percent(d.averages.refund_rate, 2) },
          { testId: 'store-board-discount-rate', label: ar ? 'معدل الخصومات' : 'Discount rate', value: dRate === null ? '—' : percent(dRate, 1) },
        ]} />
      </div>
    </div>
  )
}

/* ───────────────────────────── the sales ───────────────────────────── */

function Curve({ trend }: { trend: Array<{ date: string; orders: number; net: number }> }) {
  if (trend.length < 2) return null
  const W = 600, H = 150
  const max = Math.max(...trend.map((t) => t.net), 1)
  const pts = trend.map((t, i) => [(i / (trend.length - 1)) * W, H - 10 - (t.net / max) * (H - 24)] as const)
  const line = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ')

  return (
    <svg data-testid="store-board-curve" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-40 w-full" aria-hidden style={{ direction: 'ltr' }}>
      <defs><linearGradient id="store-board-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--brand-500)" stopOpacity="0.28" /><stop offset="1" stopColor="var(--brand-500)" stopOpacity="0" /></linearGradient></defs>
      {[0.25, 0.5, 0.75].map((g) => <line key={g} x1="0" x2={W} y1={H * g} y2={H * g} stroke="var(--border)" strokeDasharray="3 5" vectorEffect="non-scaling-stroke" />)}
      <path d={`${line} L${W} ${H} L0 ${H}Z`} fill="url(#store-board-fill)" />
      <path d={line} fill="none" stroke="var(--brand-500)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

function SalesCard({ d, ar }: { d: BoardDepth; ar: boolean }) {
  const cur = d.currency ?? ''
  const before = salesBeforeDiscounts(d.sales)
  const s = d.sales
  const ladder: Array<{ k: string; l: string; v: number | null; tone?: string; minus?: boolean; last?: boolean }> = [
    { k: 'before', l: ar ? 'قبل الخصومات' : 'Before discounts', v: before.current },
    { k: 'discounts', l: ar ? 'الخصومات والكوبونات' : 'Discounts & coupons', v: s.discounts.current, tone: 'text-warning', minus: true },
    { k: 'after', l: ar ? 'بعد الخصومات' : 'After discounts', v: s.gross.current },
    { k: 'shipping', l: ar ? 'الشحن' : 'Shipping', v: s.shipping.current },
    { k: 'tax', l: ar ? 'الضريبة' : 'Tax', v: s.tax.current },
    { k: 'refunded', l: ar ? 'المسترد' : 'Refunded', v: s.refunded.current, tone: 'text-danger', minus: true },
    { k: 'net', l: ar ? 'صافي المبيعات' : 'Net sales', v: s.net.current, last: true },
  ].filter((r) => r.v !== null && (['before', 'after', 'net'].includes(r.k) || (r.v ?? 0) !== 0))

  return (
    <div className="grid items-stretch gap-4 @4xl:grid-cols-3">
      {/* A single day draws no curve: the card is left out and the detail takes the row (Owner 2026-12-16, no empty space). */}
      {(d.trend?.length ?? 0) >= 2 && <Card testId="store-board-hero" className="@4xl:col-span-2">
        <Title>{ar ? 'المبيعات خلال الفترة' : 'Sales over the period'}</Title>
        <Curve trend={d.trend ?? []} />
        {(d.trend?.length ?? 0) >= 2 && (
          <div className="mt-1 flex justify-between text-xs text-text-muted" style={{ direction: 'ltr' }}>
            <span className="tnum"><Num>{d.trend![0].date}</Num></span><span className="tnum"><Num>{d.trend![d.trend!.length - 1].date}</Num></span>
          </div>
        )}
      </Card>}
      <Card testId="store-board-ladder" className={(d.trend?.length ?? 0) >= 2 ? '' : '@4xl:col-span-3'}>
        <Title>{ar ? 'تفاصيل المبيعات' : 'Sales detail'}</Title>
        <ol className="flex flex-col">
          {ladder.map((r) => {
            const v = dualOf(r.minus && r.v ? -Math.abs(r.v) : r.v, cur, d.rates)
            return (
              <li key={r.k} data-testid={`store-board-ladder-${r.k}`} className={`flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-2.5 ${r.last ? 'mt-1 border-t border-dashed border-border' : 'border-b border-border/60 last:border-0'}`}>
                <span className="shrink-0 text-sm text-text-secondary">{r.l}</span>
                <span className="flex items-baseline gap-2 whitespace-nowrap">
                  <span className={`tnum text-sm font-extrabold ${r.last ? 'text-text-secondary' : r.tone ?? 'text-text-primary'}`}><Num>{v.main}</Num></span>
                  {v.second && <span className="tnum text-xs text-text-muted"><Num>{v.second}</Num></span>}
                </span>
              </li>
            )
          })}
        </ol>
      </Card>
    </div>
  )
}

/* ───────────────────────────── sources ───────────────────────────── */

// STORE-ATTRIBUTION-CENTER-001 / STORE-REPORT-SECTIONS-001 — the three boards are imported statically here and are NOT their own chunks: the
// shared report's byte budget counts every chunk file the loader has to name, and this module already loads lazily.

/** STORE-MATCH-GRADES-001 — each order graded by its own evidence; one read, drawn by the lazy board (analytics only). */
function MatchPart({ projectId, range, ar }: { projectId: string; range: { from: string; to: string }; ar: boolean }) {
  const q = useSwrQuery({ name: 'store-match', scope: [projectId], window: [range.from, range.to], queryFn: () => getData<StoreMatchPayload>(`/projects/${projectId}/commerce/match?from=${range.from}&to=${range.to}`) })
  if (!q.data) return null

  return <Suspense fallback={null}><StoreMatchGradesBoard data={q.data} ar={ar} /></Suspense>
}

/** STORE-TRAIL-001 — each order's platform → campaign → ad group → ad and why a platform's claim differs from the store; one read, drawn by the shared board. */
function TrailPart({ projectId, range, ar }: { projectId: string; range: { from: string; to: string }; ar: boolean }) {
  const q = useSwrQuery({ name: 'store-trail', scope: [projectId], window: [range.from, range.to], queryFn: () => getData<StoreTrailPayload>(`/projects/${projectId}/commerce/trail?from=${range.from}&to=${range.to}`) })
  if (!q.data) return null

  return <Suspense fallback={null}><StoreTrailBoard data={q.data} ar={ar} /></Suspense>
}

/** STORE-JOURNEY-001 — the shopper's steps by source, from the store's own script; one read, drawn by the shared board. */
function JourneyPart({ projectId, range, ar }: { projectId: string; range: { from: string; to: string }; ar: boolean }) {
  const q = useSwrQuery({ name: 'store-journey', scope: [projectId], window: [range.from, range.to], queryFn: () => getData<StoreJourneyPayload>(`/projects/${projectId}/commerce/journey?from=${range.from}&to=${range.to}`) })
  if (!q.data) return null

  return <Suspense fallback={null}><StoreJourneyBoard data={q.data} ar={ar} /></Suspense>
}

/** STORE-CUSTOMER-INTELLIGENCE-001 — the customers the store's ledger describes: one read, drawn by the lazy board (analytics only). */
function CustomersPart({ projectId, range, ar, currency }: { projectId: string; range: { from: string; to: string }; ar: boolean; currency: string | null }) {
  const q = useSwrQuery({ name: 'store-customers', scope: [projectId], window: [range.from, range.to], queryFn: () => getData<StoreCustomersPayload>(`/projects/${projectId}/commerce/customers?from=${range.from}&to=${range.to}`) })
  if (!q.data) return null

  return <Suspense fallback={null}><StoreCustomerBoard data={q.data} ar={ar} currency={currency} /></Suspense>
}

function Sources({ compare, ar }: { compare: ThreeSourcesPayload | undefined; ar: boolean }) {
  const rows = [
    ...(compare?.rows ?? []).filter((r) => (r.store_confirmed?.orders ?? 0) > 0).map((r) => ({ key: canonicalPlatform(r.platform), orders: r.store_confirmed?.orders ?? 0 })),
    ...(compare?.store_unattributed && compare.store_unattributed.orders > 0 ? [{ key: 'none', orders: compare.store_unattributed.orders }] : []),
  ].sort((a, b) => b.orders - a.orders)
  const total = rows.reduce((a, r) => a + r.orders, 0)
  if (total === 0) return null

  return (
    <Card testId="store-board-sources">
      <Title>{ar ? 'توزيع الطلبات حسب المصدر' : 'Orders by source'}</Title>
      <div className="flex items-center justify-between gap-4">
        <ul className="flex min-w-0 flex-1 flex-col gap-2.5">
          {rows.map((r) => (
            <li key={r.key} data-testid={`store-board-source-${r.key}`} className="flex min-w-0 items-center justify-between gap-2 text-sm">
              <span className="flex min-w-0 items-center gap-2"><Dot color={sourceColor(r.key)} /><span className="whitespace-nowrap">{sourceName(r.key, ar)}</span></span>
              <span className="tnum shrink-0 font-bold"><Num>{percent(r.orders / total, 0)}</Num></span>
            </li>
          ))}
        </ul>
        <Ring parts={rows.map((r) => ({ value: r.orders, color: sourceColor(r.key) }))} />
      </div>
    </Card>
  )
}

/* ───────────────────────────── how orders split ───────────────────────────── */

const STATUS_COLOR: Record<string, string> = {
  completed: 'var(--success)', closed: 'var(--success)', delivered: 'var(--success)', paid: 'var(--success)', shipped: 'var(--info)', delivering: 'var(--info)', in_progress: 'var(--warning)', processing: 'var(--warning)',
  under_review: 'var(--warning)', payment_pending: 'var(--warning)', pending: 'var(--warning)', cancelled: 'var(--danger)', canceled: 'var(--danger)', restored: 'var(--danger)', restoring: 'var(--danger)',
}
const statusColor = (k: string) => STATUS_COLOR[k.toLowerCase()] ?? 'var(--brand-500)'

function StatusCard({ d, ar }: { d: BoardDepth; ar: boolean }) {
  const mix = d.insights?.status_mix ?? []
  if (mix.length === 0) return null

  return (
    <Card testId="store-board-status">
      <Title>{ar ? 'حالات الطلبات' : 'Order states'}</Title>
      <div className="flex items-center justify-between gap-4">
        <ul className="flex min-w-0 max-w-64 flex-1 flex-col gap-2.5 text-sm">
          {mix.map((p) => (
            <li key={p.key} className="flex min-w-0 items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-2"><Dot color={statusColor(p.key)} /><span className="whitespace-nowrap">{label(STATUS_ALL, p.key, ar)}</span></span>
              <b className="tnum"><Num>{num(p.orders)}</Num></b>
            </li>
          ))}
        </ul>
        <Ring center={num(d.orders.total)} parts={mix.map((p) => ({ value: p.orders, color: statusColor(p.key) }))} />
      </div>
    </Card>
  )
}

function PaymentCard({ d, ar }: { d: BoardDepth; ar: boolean }) {
  const mix = d.insights?.payment_mix
  if (!mix || mix.rows.length === 0) return null
  const rows = [...mix.rows.map((r) => ({ name: label(PAYMENT_ALL, r.key, ar), share: r.share, orders: r.orders })), ...(mix.other ? [{ name: ar ? 'أخرى' : 'Other', share: mix.other.share, orders: mix.other.orders }] : [])]

  return (
    <Card testId="store-board-payment">
      <Title>{ar ? 'طرق الدفع' : 'Payment methods'}</Title>
      <ul className="flex flex-col">
        {rows.map((r) => (
          <li key={r.name} className="flex min-w-0 items-center justify-between gap-3 border-b border-border/60 py-2.5 text-sm last:border-0">
            <span className="truncate" dir="auto">{r.name}</span>
            <span className="flex shrink-0 items-center gap-3"><span className="tnum text-text-muted"><Num>{num(r.orders)}</Num></span><Bar pct={r.share} color="var(--brand-500)" /><b className="tnum w-10 text-end"><Num>{percent(r.share, 0)}</Num></b></span>
          </li>
        ))}
      </ul>
    </Card>
  )
}

/** A ranked list in the report's table shape: a dot or rank, the name, the counts, a thin bar, the amount whole. */
function RankTable({ testId, title, rows, cur, rates }: { testId: string; title: string; rows: Array<{ key: string; name: string; count: string; share: number; amount: number | null; color?: string; mono?: boolean }>; cur: string; rates?: Rates }) {
  if (rows.length === 0) return null

  return (
    <Card testId={testId}>
      <Title>{title}</Title>
      <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-4 text-sm">
        {rows.map((r, i) => {
          const v = dualOf(r.amount, cur, rates)
          return (
            <div key={r.key} className={`col-span-3 grid grid-cols-subgrid items-center py-2.5 ${i > 0 ? 'border-t border-border/60' : ''}`}>
              <span className="flex min-w-0 items-center gap-2">
                {r.color ? <Dot color={r.color} /> : <span className="tnum grid h-5 w-5 shrink-0 place-items-center rounded-full bg-brand-600/15 text-xs font-bold text-brand-600"><Num>{num(i + 1)}</Num></span>}
                <span className={`truncate ${r.mono ? 'font-mono text-xs font-bold' : ''}`} dir="auto" title={r.name}>{r.name}</span>
              </span>
              <span className="flex items-center gap-2"><span className="tnum text-text-secondary"><Num>{r.count}</Num></span><Bar pct={r.share} color={r.color ?? 'var(--brand-500)'} /></span>
              <span className="flex min-w-0 flex-col items-end"><b className="tnum truncate"><Num>{v.main}</Num></b>{v.second && <span className="tnum truncate text-xs text-text-muted"><Num>{v.second}</Num></span>}</span>
            </div>
          )
        })}
      </div>
    </Card>
  )
}

/** The ranked tables, as separate cards for the board's one grid. */
function rankings(d: BoardDepth, ar: boolean): Array<[string, ReactNode]> {
  const cur = d.currency ?? ''
  const i = d.insights
  const products = d.products.best_by_revenue.slice(0, 5)
  const pTop = Math.max(1, ...products.map((p) => p.revenue))
  const cities = i?.city_mix.rows.slice(0, 5) ?? []
  const cTop = Math.max(1, ...cities.map((c) => c.orders))
  const coupons = i?.coupons.rows.slice(0, 5) ?? []
  const kTop = Math.max(1, ...coupons.map((c) => c.orders))
  const orders = (n: number) => (ar ? `${num(n)} طلب` : `${num(n)} orders`)
  const out: Array<[string, ReactNode]> = []
  if (cities.length) out.push(['cities', <RankTable testId="store-board-cities" title={ar ? 'المدن' : 'Cities'} cur={cur} rates={d.rates}
    rows={cities.map((c) => ({ key: c.key, name: c.key, count: orders(c.orders), share: c.orders / cTop, amount: c.net }))} />])
  if (coupons.length) out.push(['coupons', <RankTable testId="store-board-coupons" title={ar ? 'الكوبونات' : 'Coupons'} cur={cur} rates={d.rates}
    rows={coupons.map((c) => ({ key: c.code, name: c.code, count: orders(c.orders), share: c.orders / kTop, amount: c.net, color: 'var(--warning)', mono: true }))} />])
  if (products.length) out.push(['products', <RankTable testId="store-board-products" title={ar ? 'الأكثر مبيعًا' : 'Best sellers'} cur={cur} rates={d.rates}
    rows={products.map((p) => ({ key: p.name, name: p.name, count: ar ? `${num(p.quantity)} قطعة` : `${num(p.quantity)} units`, share: p.revenue / pTop, amount: p.revenue }))} />])

  return out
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

/* ───────────────────────────── tracking the sources ───────────────────────────── */

const EVIDENCE: Array<{ m: SourceMethod[]; ar: string; en: string; icon: typeof Hash; color: string }> = [
  { m: ['click_id'], ar: 'نقرة إعلان', en: 'Ad click', icon: MousePointerClick, color: 'var(--brand-500)' },
  { m: ['utm_campaign', 'utm_source'], ar: 'رابط UTM', en: 'UTM link', icon: Link2, color: 'var(--info)' },
  { m: ['coupon', 'influencer_coupon'], ar: 'كوبون', en: 'Coupon', icon: Ticket, color: 'var(--warning)' },
  { m: ['referral'], ar: 'موقع محيل', en: 'Referring site', icon: Share2, color: '#a78bfa' },
  { m: ['unattributed', 'conflict'], ar: 'بدون مصدر', en: 'No source', icon: Hash, color: 'var(--text-muted)' },
]

type Tracked = { key: string; name: string; color: string; orders: number; confirmed: number; net: number; sessions: number | null; methods: Partial<Record<SourceMethod, number>> }

/**
 * STORE-TRACKING-001 (Owner 2026-12-16) — «جانب تسويقي لتتبع الطلبات … مصادر الطلبات من أي منصة حقيقي ودقيق … معدل التحويل». Every live
 * order's source as the store proved it (an ad's click id, a UTM link, a coupon, a referring site), folded per platform, with the
 * share, the sales, and — where the website measured the visits — the rate from visit to order. Then how each order was proved.
 */
export function SourceTracking({ projectId, range, ar, rates }: { projectId: string; range: { from: string; to: string }; ar: boolean; rates?: Rates }) {
  const q = useSwrQuery({
    name: 'store-tracking', scope: [projectId], window: [range.from, range.to],
    queryFn: () => getData<SourcesPage>(`/projects/${projectId}/commerce/orders/sources?group=source_medium&from=${range.from}&to=${range.to}&per_page=100&sort=orders&dir=desc`),
  })
  const page = q.data
  if (!page || page.state !== 'ready' || page.rows.length === 0) return null
  const cur = page.currency ?? ''
  const by = new Map<string, Tracked>()
  for (const r of page.rows) {
    if (typeof r.orders !== 'number' || (r.orders === 0 && !r.ga4_sessions)) continue
    const plat = canonicalPlatform(r.dimension_1)
    const ad = AD_PLATFORMS.has(plat)
    const key = r.kind === 'unattributed' || r.kind === 'conflict' ? 'none' : ad ? plat : `${r.dimension_1}${r.dimension_2 ? ` / ${r.dimension_2}` : ''}`
    const name = key === 'none' ? (ar ? 'بدون مصدر' : 'No source') : ad ? providerLabel(plat, ar ? 'ar' : 'en') : key
    const t = by.get(key) ?? { key, name, color: key === 'none' ? 'var(--text-muted)' : ad ? platformColor(plat) : 'var(--info)', orders: 0, confirmed: 0, net: 0, sessions: null, methods: {} }
    t.orders += r.orders
    t.confirmed += r.confirmed
    t.net += r.net_revenue
    if (r.ga4_sessions != null) t.sessions = (t.sessions ?? 0) + r.ga4_sessions
    for (const [m, n] of Object.entries(r.methods ?? {})) t.methods[m as SourceMethod] = (t.methods[m as SourceMethod] ?? 0) + (n ?? 0)
    by.set(key, t)
  }
  const list = [...by.values()].filter((t) => t.orders > 0).sort((a, b) => (a.key === 'none' ? 1 : b.key === 'none' ? -1 : b.orders - a.orders))
  const total = list.reduce((a, t) => a + t.orders, 0)
  if (total === 0) return null
  const evidence = EVIDENCE.map((e) => ({ ...e, n: list.reduce((a, t) => a + e.m.reduce((x, m) => x + (t.methods[m] ?? 0), 0), 0) })).filter((e) => e.n > 0)
  const evTotal = evidence.reduce((a, e) => a + e.n, 0) || 1

  return <TrackingView list={list} total={total} evidence={evidence} evTotal={evTotal} cur={cur} rates={rates} ar={ar} />
}

/**
 * STORE-SOURCES-INTERACTIVE-001 (Owner 2026-12-16) — the tracking drawn round and answering the pointer: a donut of the sources
 * beside a gauge of how many orders carry proof, then a ranked list in the platforms' own marks. Pointing at a source in either
 * place lights it in both.
 */
function TrackingView({ list, total, evidence, evTotal, cur, rates, ar }: {
  list: Tracked[]; total: number; evidence: Array<(typeof EVIDENCE)[number] & { n: number }>; evTotal: number; cur: string; rates?: Rates; ar: boolean
}) {
  const [active, setActive] = useState<string | null>(null)
  const proven = list.filter((t) => t.key !== 'none').reduce((a, t) => a + t.orders, 0)
  const lead = list[0]
  const insight = lead.key === 'none'
    ? (ar ? `${percent(lead.orders / total, 0)} من الطلبات بلا مصدر · أضف UTM لروابط إعلاناتك` : `${percent(lead.orders / total, 0)} of orders have no source · add UTM to your ad links`)
    : (ar ? `${lead.name} يجلب ${percent(lead.orders / total, 0)} من الطلبات` : `${lead.name} brings ${percent(lead.orders / total, 0)} of orders`)

  return (
    <Card testId="store-tracking">
      <Title end={<span data-testid="store-tracking-insight" className="tnum inline-flex items-center gap-1.5 rounded-full bg-warning/10 px-2.5 py-1 text-xs font-bold text-warning"><Sparkles size={13} aria-hidden /><Num>{insight}</Num></span>}>
        {ar ? 'تتبع مصادر الطلبات' : 'Order source tracking'}
      </Title>
      <div className="grid grid-cols-1 items-stretch gap-4 @3xl:grid-cols-2">
        <div className="flex min-w-0 flex-col items-center gap-4 rounded-2xl border border-border bg-surface-secondary/40 p-4 @md:flex-row">
          <Donut testId="store-tracking-donut" parts={list.map((t) => ({ key: t.key, label: t.name, value: t.orders, color: t.color }))} active={active} onActive={setActive}
            total={num(total)} totalLabel={ar ? 'طلب' : 'orders'} />
          <ul className="flex w-full min-w-0 flex-1 flex-col gap-2.5">
            {list.map((t) => (
              <li key={t.key}>
                <button type="button" onMouseEnter={() => setActive(t.key)} onMouseLeave={() => setActive(null)} onFocus={() => setActive(t.key)} onBlur={() => setActive(null)}
                  className={`flex w-full min-w-0 flex-col gap-1 rounded-lg px-1.5 py-1 text-start transition-opacity ${active && active !== t.key ? 'opacity-40' : ''}`}>
                  <span className="flex w-full items-center justify-between gap-2 text-sm"><b className="truncate" dir="auto">{t.name}</b><span className="tnum text-xs font-bold" style={{ color: t.key === 'none' ? 'var(--text-secondary)' : t.color }}><Num>{percent(t.orders / total, 0)}</Num></span></span>
                  <span className="block h-2 w-full overflow-hidden rounded-full bg-surface-secondary" style={{ direction: 'ltr' }}><span className="block h-full rounded-full" style={{ width: `${Math.max(3, (t.orders / total) * 100)}%`, background: t.color }} /></span>
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div data-testid="store-tracking-evidence" className="flex min-w-0 flex-col items-center gap-4 rounded-2xl border border-border bg-surface-secondary/40 p-4 @md:flex-row">
          <Donut testId="store-tracking-proof" parts={evidence.map((e) => ({ key: e.en, label: ar ? e.ar : e.en, value: e.n, color: e.color }))} active={active} onActive={setActive}
            total={percent(proven / total, 0)} totalLabel={ar ? 'طلبات بدليل' : 'with proof'} />
          <ul className="flex w-full min-w-0 flex-1 flex-col gap-2">
            {evidence.map((e) => (
              <li key={e.en} onMouseEnter={() => setActive(e.en)} onMouseLeave={() => setActive(null)}
                className={`flex min-w-0 items-center gap-2.5 rounded-lg px-1.5 py-1 transition-opacity ${active && active !== e.en && evidence.some((x) => x.en === active) ? 'opacity-40' : ''}`}>
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg" style={{ background: `color-mix(in srgb, ${e.color} 16%, transparent)`, color: e.color }}><e.icon size={15} aria-hidden /></span>
                <span className="min-w-0 flex-1 truncate text-sm font-semibold">{ar ? e.ar : e.en}</span>
                <b className="tnum text-sm"><Num>{num(e.n)}</Num></b>
                <span className="tnum w-11 text-end text-xs font-bold text-text-muted"><Num>{percent(e.n / evTotal, 0)}</Num></span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <ul className={`mt-4 grid grid-cols-1 items-stretch gap-x-4 ${list.length > 1 && list.length % 2 === 0 ? '@3xl:grid-cols-2' : ''}`}>
        {list.map((t, n) => {
          const v = dualOf(t.net, cur, rates)
          const conv = t.sessions && t.sessions > 0 ? t.confirmed / t.sessions : null
          const ad = AD_PLATFORMS.has(t.key)
          return (
            <li key={t.key} data-testid={`store-tracking-${t.key}`} onMouseEnter={() => setActive(t.key)} onMouseLeave={() => setActive(null)}
              className={`flex min-w-0 items-center gap-3 border-b border-border/60 py-3 transition-opacity ${active && active !== t.key && list.some((x) => x.key === active) ? 'opacity-40' : ''}`}>
              <span className="tnum w-5 shrink-0 text-center text-xs font-bold text-text-muted"><Num>{num(n + 1)}</Num></span>
              {ad ? <ProviderMark provider={t.key} size={34} /> : <span className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-lg bg-surface-secondary" style={{ color: t.color }}>{t.key === 'none' ? <Hash size={16} aria-hidden /> : <Link2 size={16} aria-hidden />}</span>}
              <span className="flex min-w-0 flex-1 flex-col">
                <b className="truncate text-sm" dir="auto" title={t.name}>{t.name}</b>
                <span className="tnum truncate text-xs text-text-muted"><Num>{v.second ? `${v.main} · ${v.second}` : v.main}</Num></span>
              </span>
              {conv !== null
                ? <span data-testid={`store-tracking-${t.key}-conversion`} className="tnum shrink-0 rounded-full bg-success/10 px-2 py-0.5 text-xs font-bold text-success">{ar ? 'تحويل' : 'Conv.'} <Num>{percent(conv, 2)}</Num></span>
                : t.key === 'none' ? <span className="shrink-0 rounded-full bg-danger/10 px-2 py-0.5 text-xs font-bold text-danger">{ar ? 'بلا تتبع' : 'Untracked'}</span>
                : n === 0 ? <span className="shrink-0 rounded-full bg-success/10 px-2 py-0.5 text-xs font-bold text-success">{ar ? 'المصدر الأول' : 'Top source'}</span> : null}
              <span className="flex shrink-0 flex-col items-end">
                <span className="tnum text-xl font-extrabold leading-none" style={{ color: t.key === 'none' ? undefined : t.color }}><Num>{num(t.orders)}</Num></span>
                <span className="text-[11px] text-text-muted">{ar ? 'طلب' : 'orders'}</span>
              </span>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}

const SPAN: Record<number, string> = { 1: '@4xl:col-span-1', 2: '@4xl:col-span-2', 3: '@4xl:col-span-3' }
/** The last card fills what its row leaves: two columns at medium width, three when wide. */
const lastSpan = (count: number) => `${count % 2 === 1 ? '@xl:col-span-2' : ''} ${SPAN[count % 3 === 0 ? 1 : 4 - (count % 3)]}`

export function StoreOrdersBoard({ d, ar, spend = null, compare, projectId = null, range = null }: { d: BoardDepth; ar: boolean; spend?: number | null; compare?: ThreeSourcesPayload; projectId?: string | null; range?: { from: string; to: string } | null }) {
  const i = d.insights
  const hasSources = (compare?.rows ?? []).some((r) => (r.store_confirmed?.orders ?? 0) > 0) || (compare?.store_unattributed?.orders ?? 0) > 0
  const hasVs = (compare?.rows ?? []).some((r) => (r.platform_reported?.orders ?? 0) > 0 || (r.store_confirmed?.orders ?? 0) > 0)
  /*
   * STORE-BOARD-EVEN-001 (Owner 2026-12-16) — «الأبعاد متساوية لجميع أجزاء الصفحة». One three-column grid for every part: each card
   * is one column, each row's cards share one height, and a row left short widens its last card so no gap is left.
   */
  const cards: Array<[string, ReactNode]> = [
    ...(hasSources ? [['sources', <Sources compare={compare} ar={ar} />] as [string, ReactNode]] : []),
    ...((i?.status_mix.length ?? 0) > 0 ? [['status', <StatusCard d={d} ar={ar} />] as [string, ReactNode]] : []),
    ...((i?.payment_mix.rows.length ?? 0) > 0 ? [['payment', <PaymentCard d={d} ar={ar} />] as [string, ReactNode]] : []),
    ...rankings(d, ar),
  ]

  return (
    <div data-testid="store-orders-board" className="@container flex min-w-0 flex-col gap-4">
      <KpiRows d={d} ar={ar} spend={spend} attributed={attributedRevenue(compare, d.currency)} />
      <SalesCard d={d} ar={ar} />
      {hasVs && <Suspense fallback={null}><StoreAttributionCenter compare={compare} ar={ar} storeOrders={d.orders.live} /></Suspense>}
      <div data-testid="store-board-grid" className="grid grid-cols-1 items-stretch gap-4 @xl:grid-cols-2 @4xl:grid-cols-3">
        {cards.map(([k, node], n) => (
          <div key={k} className={`min-w-0 ${n === cards.length - 1 ? lastSpan(cards.length) : ''}`}>{node}</div>
        ))}
      </div>
      {i && i.heatmap.max > 0 && <Heatmap h={i.heatmap} ar={ar} />}
      {projectId && range && <OrdersFeed projectId={projectId} range={range} ar={ar} rates={d.rates} />}
      {projectId && range && <SourceTracking projectId={projectId} range={range} ar={ar} rates={d.rates} />}
      {projectId && range && <TrailPart projectId={projectId} range={range} ar={ar} />}
      {projectId && range && <JourneyPart projectId={projectId} range={range} ar={ar} />}
      {projectId && range && <MatchPart projectId={projectId} range={range} ar={ar} />}
      {projectId && range && <CustomersPart projectId={projectId} range={range} ar={ar} currency={d.currency ?? null} />}
      {/* The three counts side by side are the attribution match center's three cards now (STORE-ATTRIBUTION-CENTER-001): one place, not two. */}
      {hasVs && <PlatformVsSite compare={compare} ar={ar} storeOrders={d.orders.live} cancelled={d.orders.cancelled} />}
    </div>
  )
}
