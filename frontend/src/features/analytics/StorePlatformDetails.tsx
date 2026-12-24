import { useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, CalendarClock, ChevronDown, CreditCard, Crown, Fingerprint, Layers, Link2, MapPin, Package, ScanLine, ShieldAlert, ShieldCheck, ShoppingBag, Sigma, Ticket, UserPlus } from 'lucide-react'
import { StoreIcon } from '@/components/brand/StoreMark'
import { Num } from '@/components/ui/Num'
import { ProviderMark } from '@/components/ProviderMark'
import { mediaFitClass } from '@/features/content/adPreview'
import { localStill } from '@/features/content/providerMedia'
import { attributionWindow } from '@/features/reports/attributionWindow'
import { canonicalPlatform } from '@/lib/platforms'
import { platformColor } from '@/lib/colors'
import { providerLabel } from '@/features/campaigns/labels'
import { num, percent, wholeMoney } from './format'
import { PAYMENT, label } from './StoreInsightsBoard'
import type { StoreTrailPayload, TrailProduct, TrailProducts, TrailProfile } from './storeAnalyticsApi'

/**
 * STORE-PLATFORM-DETAILS-001 (Owner 2026-12-23 11:24, «احتاج تفاصيل التفاصيل لكن اعزل مصادر الطلبات من بين المنصات بجزء فرعي اي غير ظاهر
 * بشكل مباشر … كذلك تكون بالتقارير لكن يكون هناك خيار اظهار او اخفاء») — every figure that names one platform, folded into one sub-part
 * under the board: closed until opened, in the analytics store tab and in live and saved reports alike. A report draws only the parts its
 * own sections sent (each section is its own switch), so a hidden part never reaches the page.
 *
 * Opened, it holds two views: the platforms — each a row of the same grid that opens downwards to its details (the store's orders, sales and
 * average order, what the platform counts in its three states, how strongly the store links it, from which record, its orders by day, its
 * attribution window, why the counts differ and what its orders bought) — and the products the orders from ads bought (STORE-ADS-PRODUCTS-001,
 * «وش المنتجات آلي تم طلبها من الاعلانات … مطابق لرقم اكيد 100%»): counted from the store's own order lines, never estimated.
 */

/** A platform's count against the store, as the board splits it (`splitClaims`). */
export interface DetailRow { key: string; store: number; claimed: number | null; revenue: number | null; before?: number | null; confirmed: number; indirect: number; unconfirmed: number; more: number }

const T = (ar: boolean) => (a: string, e: string) => (ar ? a : e)
const money = (v: number | null | undefined, c: string | null) => (v === null || v === undefined || !c ? '—' : wholeMoney(v, c))
const HATCH = (c: string) => `repeating-linear-gradient(135deg, color-mix(in srgb, ${c} 70%, transparent) 0 3px, transparent 3px 6px)`
const LIGHT = (c: string) => `color-mix(in srgb, ${c} 32%, transparent)`

function Delta({ now, before, testId }: { now: number; before: number | null | undefined; testId?: string }) {
  if (before === null || before === undefined || before <= 0) return null
  const c = (now - before) / before
  if (!Number.isFinite(c)) return null
  const up = c >= 0

  return (
    <span data-testid={testId} className={`tnum inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 text-2xs font-extrabold ${up ? 'bg-success/10 text-success' : 'bg-danger/10 text-danger'}`}>
      {up ? <ArrowUp size={10} aria-hidden /> : <ArrowDown size={10} aria-hidden />}<Num>{percent(Math.abs(c), 0)}</Num>
    </span>
  )
}

/** One measure of a platform's details: a label over its figure, every tile the same size. */
function Tile({ label, value, testId, delta, tone }: { label: string; value: string; testId?: string; delta?: ReactNode; tone?: string }) {
  return (
    <span data-testid={testId} className="flex min-w-0 flex-col gap-0.5 rounded-xl bg-surface px-3 py-2">
      <span className="flex items-center justify-between gap-1.5"><span className="min-w-0 break-words text-2xs font-semibold text-text-muted">{label}</span>{delta}</span>
      {/* REPORT-PHONE-FIT-001 — a figure wider than a phone's half card («117,849.16 USD» at 360 px) takes a second line rather than losing digits. */}
      <b className="tnum break-words text-base font-extrabold leading-tight" style={{ color: tone ?? 'var(--text-primary)' }}><Num>{value}</Num></b>
    </span>
  )
}

/** A bar split in parts, each a share of the whole, with its legend chips under it. */
function Split({ testId, title, icon, parts }: { testId: string; title: string; icon: ReactNode; parts: Array<{ key: string; label: string; value: number; style: CSSProperties; hint?: string }> }) {
  const whole = parts.reduce((a, p) => a + Math.max(0, p.value), 0)
  if (whole <= 0) return null

  return (
    <div data-testid={testId} className="flex min-w-0 flex-col gap-1.5">
      <span className="flex items-center gap-1.5 text-2xs font-semibold text-text-secondary">{icon}{title}</span>
      <span className="flex h-2.5 min-w-0 overflow-hidden rounded-full bg-surface" dir="ltr">
        {parts.filter((p) => p.value > 0).map((p) => <span key={p.key} title={p.hint ?? `${p.label} ${num(p.value)}`} className="block h-full" style={{ width: `${(p.value / whole) * 100}%`, ...p.style }} />)}
      </span>
      <span className="flex min-w-0 flex-wrap gap-1">
        {parts.filter((p) => p.value > 0).map((p) => (
          <span key={p.key} data-testid={`${testId}-${p.key}`} title={p.hint} className="inline-flex items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-2xs font-semibold text-text-secondary">
            <span aria-hidden className="h-2 w-3 rounded-sm" style={p.style} />{p.label}<b className="tnum text-text-primary"><Num>{num(p.value)}</Num></b>
            <span className="tnum text-text-muted"><Num>{percent(p.value / whole, 0)}</Num></span>
          </span>
        ))}
      </span>
    </div>
  )
}

/** Every day of the window, a day with no order read as zero only because the store's orders of the window were all read. */
function daySeries(period: { from: string; to: string }, days: Array<[string, number]>): Array<[string, number]> {
  const by = new Map(days)
  const out: Array<[string, number]> = []
  const d = new Date(`${period.from}T00:00:00Z`)
  const end = new Date(`${period.to}T00:00:00Z`)
  for (let i = 0; d <= end && i < 400; i++) {
    const k = d.toISOString().slice(0, 10)
    out.push([k, by.get(k) ?? 0])
    d.setUTCDate(d.getUTCDate() + 1)
  }

  return out
}

function DaysCurve({ testId, series, color, ar }: { testId: string; series: Array<[string, number]>; color: string; ar: boolean }) {
  const t = T(ar)
  if (series.length < 2) return null
  const peak = series.reduce((a, x) => (x[1] > a[1] ? x : a), series[0])
  const top = Math.max(1, peak[1])
  const w = series.length - 1
  const pts = series.map(([, n], i) => `${i},${(40 - (n / top) * 36).toFixed(2)}`)
  const id = `curve-${testId}`
  const day = new Date(`${peak[0]}T00:00:00Z`).toLocaleDateString(ar ? 'ar-SA-u-nu-latn-ca-gregory' : 'en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

  return (
    <div data-testid={testId} className="flex min-w-0 flex-col gap-1.5">
      <span className="flex items-center justify-between gap-2 text-2xs font-semibold text-text-secondary">
        <span className="flex items-center gap-1.5"><CalendarClock size={13} aria-hidden />{t('الطلبات يوميًا', 'Orders by day')}</span>
        {peak[1] > 0 && <span data-testid={`${testId}-peak`} className="tnum rounded-full bg-surface px-2 py-0.5 text-2xs text-text-muted">{t('أعلى يوم:', 'Peak:')} <span dir="auto">{day}</span> · <Num>{num(peak[1])}</Num></span>}
      </span>
      <svg viewBox={`0 0 ${w} 40`} preserveAspectRatio="none" className="h-14 w-full [direction:ltr]" aria-hidden>
        <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={color} stopOpacity="0.35" /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient></defs>
        <polygon points={`0,40 ${pts.join(' ')} ${w},40`} fill={`url(#${id})`} />
        <polyline points={pts.join(' ')} fill="none" stroke={color} strokeWidth="1.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      </svg>
    </div>
  )
}

function Thumb({ url, size = 'h-8 w-8' }: { url: string | null; size?: string }) {
  const src = localStill(url)

  return (
    <span className={`flex ${size} shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-surface`}>
      {src ? <img src={src} alt="" loading="lazy" className={`h-full w-full ${mediaFitClass(null, 'square', 'thumb')}`} /> : <Package size={15} aria-hidden className="text-text-muted" />}
    </span>
  )
}

function windowWords(raw: string | undefined, ar: boolean): string | null {
  if (!raw) return null
  if (raw === 'platform_setting') return ar ? 'حسب إعداد المنصة' : 'The platform’s own setting'
  if (raw === 'conversion_action') return ar ? 'حسب إجراء التحويل' : 'The conversion action’s own window'

  return attributionWindow(raw, ar).text
}

const REASON_ICON = { overlap: Layers, voided: ShieldAlert, untraced: ScanLine } as const

function PlatformPanel({ row, data, products, ar }: { row: DetailRow; data: StoreTrailPayload; products: TrailProducts | null; ar: boolean }) {
  const t = T(ar)
  const color = platformColor(row.key)
  const cur = data.currency
  const p = data.platforms.find((x) => canonicalPlatform(x.platform) === row.key)
  const d = data.differences.find((x) => canonicalPlatform(x.platform) === row.key)
  const win = (data.windows ?? []).find((x) => canonicalPlatform(x.provider) === row.key)
  const aov = row.revenue !== null && row.store > 0 ? row.revenue / row.store : null
  const fromAds = data.platforms.reduce((a, x) => a + x.orders, 0)
  const own = products?.platforms?.[row.key] ?? products?.platforms?.[Object.keys(products?.platforms ?? {}).find((k) => canonicalPlatform(k) === row.key) ?? ''] ?? []
  const prefix = `store-trail-detail-${row.key}`

  return (
    <div data-testid={prefix} className="relative ms-3 mt-1 flex min-w-0 flex-col gap-3 overflow-hidden rounded-xl bg-surface-secondary/60 p-3 ps-4">
      <span aria-hidden className="absolute inset-y-0 start-0 w-1" style={{ background: `linear-gradient(to bottom, ${color}, color-mix(in srgb, ${color} 10%, transparent))` }} />
      <div className="grid min-w-0 grid-cols-2 gap-2 @2xl:grid-cols-4">
        <Tile testId={`${prefix}-store`} label={t('طلبات المتجر', 'Store orders')} value={num(row.store)} tone={color} delta={<Delta now={row.store} before={row.before} testId={`${prefix}-change`} />} />
        <Tile testId={`${prefix}-sales`} label={t('المبيعات', 'Sales')} value={money(row.revenue, cur)} />
        <Tile testId={`${prefix}-aov`} label={t('متوسط السلة', 'Average order')} value={money(aov, cur)} />
        <Tile testId={`${prefix}-claimed`} label={t('تحسبه المنصة', 'The platform counts')} value={row.claimed === null ? '—' : num(row.claimed)} />
      </div>

      <div className="grid min-w-0 grid-cols-1 gap-3 @2xl:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-3 rounded-xl bg-surface/60 p-2.5">
          {row.claimed !== null && (
            <Split testId={`${prefix}-states`} title={t('ما تحسبه المنصة في المتجر', 'What the platform counts, in the store')} icon={<Sigma size={13} aria-hidden />} parts={[
              { key: 'confirmed', label: t('مؤكد', 'Confirmed'), value: row.confirmed, style: { background: color } },
              { key: 'indirect', label: t('غير مباشر', 'Indirect'), value: row.indirect, style: { background: LIGHT(color) } },
              { key: 'unconfirmed', label: t('غير مؤكد', 'Unconfirmed'), value: row.unconfirmed, style: { backgroundImage: HATCH(color) } },
              { key: 'more', label: t('المتجر يؤكد أكثر', 'The store confirms more'), value: row.more, style: { background: 'var(--success)' } },
            ]} />
          )}
          {p && (
            <Split testId={`${prefix}-link`} title={t('قوة الربط في المتجر', 'How firmly the store links it')} icon={<Link2 size={13} aria-hidden />} parts={[
              { key: 'full', label: t('حملة وإعلان', 'Campaign and ad'), value: p.confirmed, style: { background: color }, hint: t('الطلب يسمّي حملة المنصة وإعلانها', 'The order names the platform’s campaign and ad') },
              { key: 'platform', label: t('المنصة فقط', 'The platform only'), value: p.partial, style: { background: LIGHT(color) }, hint: t('الطلب يسمّي المنصة دون حملتها', 'The order names the platform, not its campaign') },
            ]} />
          )}
          {p?.known && (
            <Split testId={`${prefix}-known`} title={t('من أين عرفناه', 'How it was known')} icon={<Fingerprint size={13} aria-hidden />} parts={[
              { key: 'store', label: t('سجل الطلب', 'The order’s record'), value: p.known.store, style: { background: 'var(--brand-600)' } },
              { key: 'tracker', label: t('سكربت المتجر', 'The store’s script'), value: p.known.tracker, style: { background: 'var(--purple)' } },
              { key: 'both', label: t('الاثنان', 'Both'), value: p.known.both, style: { background: LIGHT('var(--brand-600)') } },
            ]} />
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-3 rounded-xl bg-surface/60 p-2.5">
          {p?.days && p.days.length > 0 && <DaysCurve testId={`${prefix}-days`} series={daySeries(data.period, p.days)} color={color} ar={ar} />}
          <span className="flex min-w-0 flex-wrap gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-2xs font-semibold text-text-secondary">
              <ShieldCheck size={12} aria-hidden className="text-success" />{t('من طلبات الإعلانات', 'Of the orders from ads')}<b className="tnum text-text-primary"><Num>{percent(fromAds > 0 ? row.store / fromAds : null, 1)}</Num></b>
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-2xs font-semibold text-text-secondary">
              <StoreIcon stores={data.stores} size={12} />{t('من كل طلبات المتجر', 'Of all store orders')}<b className="tnum text-text-primary"><Num>{percent(data.orders > 0 ? row.store / data.orders : null, 1)}</Num></b>
            </span>
            {win && windowWords(win.window, ar) && (
              <span data-testid={`${prefix}-window`} className="inline-flex items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-2xs font-semibold text-text-secondary">
                <CalendarClock size={12} aria-hidden />{t('نافذة الإسناد', 'Attribution window')}<b className="text-text-primary">{windowWords(win.window, ar)}</b>
              </span>
            )}
          </span>
          {d && (d.reasons.length > 0 || d.unexplained > 0) && (
            <div data-testid={`${prefix}-reasons`} className="flex min-w-0 flex-col gap-1">
              <span className="text-2xs font-semibold text-text-secondary">{t('من أين يجي الفرق', 'Where the difference comes from')}</span>
              <span className="flex min-w-0 flex-wrap gap-1">
                {d.reasons.map((r) => {
                  const I = REASON_ICON[r.key] ?? Layers
                  return (
                    <span key={r.key} title={ar ? r.ar : r.en} className="inline-flex items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-2xs font-semibold text-text-secondary">
                      <I size={12} aria-hidden />{r.key === 'overlap' ? t('منصتان', 'Two platforms') : r.key === 'voided' ? t('ملغي أو مرتجع', 'Cancelled or refunded') : t('بلا أثر تتبع', 'No tracking trace')}
                      <b className="tnum text-text-primary"><Num>{num(r.orders)}</Num></b>
                      <span className="text-text-muted">{r.kind === 'measured' ? t('مقاس', 'measured') : t('تقديري', 'estimated')}</span>
                    </span>
                  )
                })}
                {d.unexplained > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-2xs font-semibold text-text-secondary" title={t('رحلة مشتركة بين المنصات ونوافذ الإسناد: لا يُثبت ولا يُنفى', 'A journey shared across platforms and attribution windows: neither proven nor denied')}>
                    <Layers size={12} aria-hidden />{t('رحلة مشتركة', 'Shared journey')}<b className="tnum text-text-primary"><Num>{num(d.unexplained)}</Num></b>
                  </span>
                )}
              </span>
            </div>
          )}
        </div>
      </div>

      {p?.profile && <ProfileBlock prefix={prefix} profile={p.profile} color={color} ar={ar} />}

      {own.length > 0 && (
        <div data-testid={`${prefix}-products`} className="flex min-w-0 flex-col gap-1.5">
          <span className="flex items-center gap-1.5 text-2xs font-semibold text-text-secondary"><ShoppingBag size={13} aria-hidden />{t('أكثر ما طلبه عملاؤها', 'What its orders bought most')}</span>
          <ul className="grid min-w-0 grid-cols-1 gap-1.5 @xl:grid-cols-2 @4xl:grid-cols-3">
            {own.map((x) => (
              <li key={x.key} className="flex min-w-0 items-center gap-2 rounded-lg bg-surface px-2 py-1.5">
                <Thumb url={x.image_url} />
                <b dir="auto" className={`min-w-0 flex-1 truncate text-xs ${ar ? 'text-right' : 'text-left'}`} title={x.name}>{x.name}</b>
                <b className="tnum shrink-0 text-xs" style={{ color }}><Num>{num(x.orders)}</Num></b>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

/** STORE-PLATFORM-PROFILE-001 — who the platform's orders were: new or returning customers, a coupon, how they paid, where from. */
function ProfileBlock({ prefix, profile, color, ar }: { prefix: string; profile: TrailProfile; color: string; ar: boolean }) {
  const t = T(ar)
  const people = profile.new + profile.returning

  return (
    <div data-testid={`${prefix}-profile`} className="grid min-w-0 grid-cols-1 gap-3 rounded-xl bg-surface/60 p-2.5 @2xl:grid-cols-2">
      {people > 0 && (
        <Split testId={`${prefix}-customers`} title={t('من هم عملاؤها', 'Who its customers were')} icon={<UserPlus size={13} aria-hidden />} parts={[
          { key: 'new', label: t('جدد', 'New'), value: profile.new, style: { background: color }, hint: t('أول ما عرفهم المتجر داخل الفترة', 'The store first met them inside the period') },
          { key: 'returning', label: t('عائدون', 'Returning'), value: profile.returning, style: { background: LIGHT(color) }, hint: t('عرفهم المتجر قبل الفترة', 'The store knew them before the period') },
        ]} />
      )}
      <span className="flex min-w-0 flex-wrap content-start gap-1.5">
        <span data-testid={`${prefix}-coupon`} className="inline-flex items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-2xs font-semibold text-text-secondary">
          <Ticket size={12} aria-hidden className="text-warning" />{t('بكوبون', 'With a coupon')}
          <b className="tnum text-text-primary"><Num>{percent(profile.orders > 0 ? profile.coupon / profile.orders : null, 1)}</Num></b>
          <span className="tnum text-text-muted">(<Num>{num(profile.coupon)}</Num>)</span>
        </span>
        {profile.cities.map((c, i) => (
          <span key={c.key} data-testid={`${prefix}-city-${i}`} className="inline-flex items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-2xs font-semibold text-text-secondary">
            <MapPin size={12} aria-hidden style={{ color }} /><span dir="auto">{c.key}</span><b className="tnum text-text-primary"><Num>{num(c.orders)}</Num></b>
          </span>
        ))}
        {profile.payments.map((x, i) => (
          <span key={x.key} data-testid={`${prefix}-payment-${i}`} className="inline-flex items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-2xs font-semibold text-text-secondary">
            <CreditCard size={12} aria-hidden className="text-text-muted" /><span dir="auto">{label(PAYMENT, x.key, ar)}</span><b className="tnum text-text-primary"><Num>{num(x.orders)}</Num></b>
          </span>
        ))}
        {profile.orders > profile.with_customer && (
          <span className="inline-flex items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-2xs text-text-muted" title={t('طلبات لم يذكر المتجر عميلها', 'Orders whose customer the store did not state')}>
            {t('بلا عميل', 'No customer')} <Num>{num(profile.orders - profile.with_customer)}</Num>
          </span>
        )}
      </span>
    </div>
  )
}

/**
 * STORE-PLATFORM-COMPARE-001 — the platforms side by side on what the store itself recorded, inside the chosen period: the orders,
 * the sales, the average order, the share of new customers and of coupon orders, and the city most of them came from. The leader of
 * each column wears a crown. One grid on a wide card, a small card a platform on a phone.
 */
function CompareView({ rows, data, ar }: { rows: DetailRow[]; data: StoreTrailPayload; ar: boolean }) {
  const t = T(ar)
  const cur = data.currency
  const lines = rows.map((r) => {
    const p = data.platforms.find((x) => canonicalPlatform(x.platform) === r.key)?.profile ?? null
    const people = p ? p.new + p.returning : 0

    return {
      key: r.key,
      orders: r.store,
      sales: r.revenue,
      aov: r.revenue !== null && r.store > 0 ? r.revenue / r.store : null,
      fresh: p && people > 0 ? p.new / people : null,
      coupon: p && p.orders > 0 ? p.coupon / p.orders : null,
      city: p?.cities[0] ?? null,
    }
  })
  // The crown is the column's one leader. A rate or an average from fewer than 20 orders is shown but never crowned: one order is
  // not a 100% of anything. A tie crowns nobody.
  const best = (k: 'orders' | 'sales' | 'aov' | 'fresh' | 'coupon') => {
    const pool = lines.filter((l) => k === 'orders' || k === 'sales' || l.orders >= 20)
    const vals = pool.map((l) => l[k]).filter((v): v is number => v !== null)
    if (vals.length < 2) return null
    const max = Math.max(...vals)
    return vals.filter((v) => v === max).length === 1 ? max : null
  }
  const top = { orders: best('orders'), sales: best('sales'), aov: best('aov'), fresh: best('fresh'), coupon: best('coupon') }
  const crown = (on: boolean) => (on ? <Crown size={11} aria-hidden className="shrink-0 text-warning" /> : null)
  const cols = 'grid-cols-[minmax(0,1.4fr)_repeat(5,minmax(0,1fr))_minmax(0,1.2fr)]'
  const head = [t('المنصة', 'Platform'), t('الطلبات', 'Orders'), t('المبيعات', 'Sales'), t('متوسط السلة', 'Avg. order'), t('عملاء جدد', 'New customers'), t('بكوبون', 'Coupon'), t('أكثر مدينة', 'Top city')]

  return (
    <div data-testid="store-trail-compare" className="flex min-w-0 flex-col gap-1.5">
      <div className={`hidden min-w-0 items-center gap-2 px-2 text-2xs font-semibold text-text-muted @3xl:grid ${cols}`}>
        {head.map((h, i) => <span key={h} className={i === 0 ? '' : 'text-end'}>{h}</span>)}
      </div>
      {lines.map((l) => {
        const color = platformColor(l.key)
        const cells: Array<[string, string, boolean]> = [
          [head[1], num(l.orders), top.orders !== null && l.orders === top.orders],
          [head[2], wholeMoney(l.sales, cur ?? undefined), top.sales !== null && l.sales === top.sales],
          [head[3], wholeMoney(l.aov, cur ?? undefined), top.aov !== null && l.orders >= 20 && l.aov === top.aov],
          [head[4], percent(l.fresh, 0), top.fresh !== null && l.orders >= 20 && l.fresh === top.fresh],
          [head[5], percent(l.coupon, 0), top.coupon !== null && l.orders >= 20 && l.coupon === top.coupon],
        ]

        return (
          <div key={l.key} data-testid={`store-trail-compare-${l.key}`} className="relative grid min-w-0 grid-cols-2 items-center gap-2 overflow-hidden rounded-xl bg-surface-secondary/50 p-2 ps-3 @3xl:grid-cols-[minmax(0,1.4fr)_repeat(5,minmax(0,1fr))_minmax(0,1.2fr)]">
            <span aria-hidden className="absolute inset-y-0 start-0 w-1" style={{ background: `linear-gradient(to bottom, ${color}, color-mix(in srgb, ${color} 10%, transparent))` }} />
            <span className="col-span-2 flex min-w-0 items-center gap-2 @3xl:col-span-1">
              <ProviderMark provider={l.key} size={16} />
              <b className="truncate text-xs">{providerLabel(l.key, ar ? 'ar' : 'en')}</b>
            </span>
            {cells.map(([h, v, lead], i) => (
              <span key={h} data-testid={`store-trail-compare-${l.key}-${i}`} className="flex min-w-0 flex-col items-start gap-0.5 rounded-lg bg-surface/70 px-2 py-1 @3xl:items-end @3xl:bg-transparent @3xl:px-0 @3xl:py-0">
                <span className="text-2xs text-text-muted @3xl:hidden">{h}</span>
                <span className="inline-flex items-center gap-1">{crown(lead)}<b className="tnum truncate text-xs" style={lead ? { color } : undefined}><Num>{v}</Num></b></span>
              </span>
            ))}
            <span data-testid={`store-trail-compare-${l.key}-city`} className="flex min-w-0 flex-col items-start gap-0.5 rounded-lg bg-surface/70 px-2 py-1 @3xl:items-end @3xl:bg-transparent @3xl:px-0 @3xl:py-0">
              <span className="text-2xs text-text-muted @3xl:hidden">{head[6]}</span>
              <span className="inline-flex min-w-0 items-center gap-1 text-xs text-text-secondary">
                <MapPin size={12} aria-hidden className="shrink-0" style={{ color }} />{l.city ? <><span dir="auto" className="truncate">{l.city.key}</span><b className="tnum text-text-primary"><Num>{num(l.city.orders)}</Num></b></> : '—'}
              </span>
            </span>
          </div>
        )
      })}
    </div>
  )
}

/** The products the orders from ads bought: each row the same grid, opening downwards to its split by platform. */
function ProductsView({ products, currency, ar }: { products: TrailProducts; currency: string | null; ar: boolean }) {
  const t = T(ar)
  const [platform, setPlatform] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const keys = Object.keys(products.platforms ?? {})
  const rows: Array<TrailProduct & { shown: number }> = platform === null
    ? products.items.map((p) => ({ ...p, shown: p.orders }))
    : (products.platforms[platform] ?? []).map((x) => {
      const full = products.items.find((p) => p.key === x.key)
      return { ...(full ?? { key: x.key, name: x.name, image_url: x.image_url, orders: x.orders, quantity: 0, revenue: null, by: { [platform]: x.orders } }), shown: x.orders }
    })
  const top = Math.max(1, ...rows.map((r) => r.shown))

  return (
    <div data-testid="store-trail-products" className="flex min-w-0 flex-col gap-2.5">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <span className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span data-testid="store-trail-products-count" className="inline-flex items-center gap-1 rounded-full bg-surface-secondary/70 px-2.5 py-1 text-xs font-semibold text-text-secondary"><Package size={13} aria-hidden />{t('منتجات', 'Products')}<b className="tnum text-text-primary"><Num>{num(products.count)}</Num></b></span>
          <span data-testid="store-trail-products-orders" title={t('الطلبات التي يربطها المتجر بمنصة إعلان، ومنها ما أرسل المتجر منتجاته', 'The orders the store ties to an ad platform, and of them those whose lines the store sent')}
            className="inline-flex items-center gap-1 rounded-full bg-surface-secondary/70 px-2.5 py-1 text-xs font-semibold text-text-secondary">
            <ShieldCheck size={13} aria-hidden className="text-success" />{t('طلبات من الإعلانات', 'Orders from ads')}<b className="tnum text-text-primary"><Num>{num(products.orders)}</Num></b>
            {products.with_items < products.orders && <span className="tnum text-text-muted">(<Num>{num(products.with_items)}</Num> {t('بمنتجاتها', 'with their lines')})</span>}
          </span>
        </span>
        {keys.length > 1 && (
          <span role="group" aria-label={t('المنصة', 'Platform')} className="flex min-w-0 flex-wrap items-center gap-1">
            <button type="button" aria-pressed={platform === null} data-testid="store-trail-products-all" onClick={() => setPlatform(null)}
              className={`inline-flex min-h-8 items-center rounded-full border px-2.5 text-xs font-semibold ${platform === null ? 'border-brand-600 bg-brand-600/10 text-text-primary' : 'border-border text-text-muted'}`}>{t('الكل', 'All')}</button>
            {keys.map((k) => (
              <button key={k} type="button" aria-pressed={platform === k} data-testid={`store-trail-products-${canonicalPlatform(k)}`} onClick={() => setPlatform(k)} title={providerLabel(canonicalPlatform(k), ar ? 'ar' : 'en')}
                className={`inline-flex h-8 w-8 items-center justify-center rounded-full border ${platform === k ? 'border-brand-600 bg-brand-600/10' : 'border-border'}`}>
                <ProviderMark provider={canonicalPlatform(k)} size={15} bare />
              </button>
            ))}
          </span>
        )}
      </div>

      <div className="grid min-w-0 grid-cols-[2.25rem_minmax(0,1fr)_3.25rem_0.875rem] items-center gap-2 px-1 text-2xs font-semibold text-text-muted @2xl:grid-cols-[2.25rem_minmax(0,1fr)_3.25rem_3.25rem_5.5rem_0.875rem]">
        <span /><span>{t('المنتج', 'Product')}</span><span className="text-end">{t('طلبات', 'Orders')}</span>
        <span className="hidden text-end @2xl:block">{t('الكمية', 'Qty')}</span><span className="hidden text-end @2xl:block">{t('المبيعات', 'Sales')}</span><span />
      </div>
      <ul className="relative flex min-w-0 flex-col gap-0.5">
        <span aria-hidden className="absolute bottom-4 top-4 start-[1.0625rem] w-0.5 rounded-full" style={{ background: 'linear-gradient(to bottom, color-mix(in srgb, var(--brand-600) 55%, transparent), transparent)' }} />
        {rows.map((r) => {
          const by = Object.entries(r.by).map(([k, n]) => [canonicalPlatform(k), n] as const).sort((a, b) => b[1] - a[1])
          const isOpen = open === r.key

          return (
            <li key={r.key} data-testid={`store-trail-product-${r.key}`} className="relative list-none">
              <button type="button" aria-expanded={isOpen} data-testid={`store-trail-product-${r.key}-toggle`} onClick={() => setOpen((o) => (o === r.key ? null : r.key))}
                className={`grid w-full min-w-0 grid-cols-[2.25rem_minmax(0,1fr)_3.25rem_0.875rem] items-center gap-2 rounded-lg px-1 py-1 text-start transition-colors hover:bg-surface-secondary/50 @2xl:grid-cols-[2.25rem_minmax(0,1fr)_3.25rem_3.25rem_5.5rem_0.875rem] ${isOpen ? 'bg-surface-secondary/50' : ''}`}>
                <span className="relative z-[1]"><Thumb url={r.image_url} size="h-9 w-9" /></span>
                <span className="flex min-w-0 flex-col gap-1">
                  <b dir="auto" className={`block truncate text-xs ${ar ? 'text-right' : 'text-left'}`} title={r.name}>{r.name}</b>
                  <span className="flex h-1.5 overflow-hidden rounded-full bg-surface-secondary" dir="ltr" style={{ width: `${Math.max(4, (r.shown / top) * 100)}%` }}>
                    {(platform === null ? by : [[canonicalPlatform(platform), r.shown] as const]).map(([k, n]) => <span key={k} className="block h-full" style={{ width: `${(n / Math.max(1, platform === null ? r.orders : r.shown)) * 100}%`, background: platformColor(k) }} />)}
                  </span>
                </span>
                <b className="tnum text-end text-xs text-text-primary"><Num>{num(r.shown)}</Num></b>
                <span className="tnum hidden text-end text-xs text-text-secondary @2xl:block"><Num>{platform === null ? num(r.quantity) : '—'}</Num></span>
                <span className="tnum hidden text-end text-xs text-text-secondary @2xl:block"><Num>{platform === null ? money(r.revenue, currency) : '—'}</Num></span>
                <ChevronDown size={14} aria-hidden className={`text-text-muted transition-transform ${isOpen ? 'rotate-180' : ''}`} />
              </button>
              {isOpen && (
                <div data-testid={`store-trail-product-${r.key}-details`} className="ms-11 mt-1 flex min-w-0 flex-col gap-2 rounded-xl border-s-2 border-brand-600 bg-surface-secondary/60 p-2">
                  <span className="grid min-w-0 grid-cols-2 gap-1.5 @xl:grid-cols-4">
                    <Tile label={t('طلبات من الإعلانات', 'Orders from ads')} value={num(r.orders)} />
                    <Tile label={t('الكمية المباعة', 'Quantity sold')} value={num(r.quantity)} />
                    <Tile label={t('المبيعات', 'Sales')} value={money(r.revenue, currency)} />
                    <Tile label={t('قطع لكل طلب', 'Units per order')} value={r.orders > 0 && r.quantity > 0 ? (r.quantity / r.orders).toFixed(1) : '—'} />
                  </span>
                  <span className="flex min-w-0 flex-wrap gap-1.5">
                    {by.map(([k, n]) => (
                      <span key={k} data-testid={`store-trail-product-${r.key}-by-${k}`} className="inline-flex items-center gap-1.5 rounded-full bg-surface px-2 py-0.5 text-2xs font-semibold text-text-secondary">
                        <ProviderMark provider={k} size={13} bare />{providerLabel(k, ar ? 'ar' : 'en')}<b className="tnum text-text-primary"><Num>{num(n)}</Num></b>
                        <span className="tnum text-text-muted"><Num>{percent(r.orders > 0 ? n / r.orders : null, 0)}</Num></span>
                      </span>
                    ))}
                  </span>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

export function StorePlatformDetails({ data, ar, rows, products }: { data: StoreTrailPayload; ar: boolean; rows: DetailRow[]; products: TrailProducts | null }) {
  const t = T(ar)
  const [shown, setShown] = useState(false)
  const hasProducts = !!products && products.items.length > 0
  const [view, setView] = useState<'platforms' | 'compare' | 'products'>(rows.length > 0 ? 'platforms' : 'products')
  const [open, setOpen] = useState<string | null>(null)
  const peak = useMemo(() => Math.max(1, ...rows.map((r) => Math.max(r.store, r.claimed ?? 0))), [rows])
  if (rows.length === 0 && !hasProducts) return null
  const fromAds = rows.reduce((a, r) => a + r.store, 0)
  const hasProfiles = rows.length > 1 && data.platforms.some((x) => x.profile)
  const current = rows.length === 0 ? 'products' : view === 'products' && !hasProducts ? 'platforms' : view === 'compare' && !hasProfiles ? 'platforms' : view
  const tabs = ([['platforms', t('المنصات', 'Platforms'), rows.length > 0], ['compare', t('مقارنة المنصات', 'Compare platforms'), hasProfiles], ['products', t('المنتجات', 'Products'), hasProducts]] as const).filter(([, , on]) => on)

  return (
    <section data-testid="store-trail-details" className="@container flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-surface">
      <button type="button" aria-expanded={shown} data-testid="store-trail-details-toggle" onClick={() => setShown((v) => !v)}
        className="flex min-w-0 items-center justify-between gap-3 px-4 py-3 text-start transition-colors hover:bg-surface-secondary/40">
        <span className="flex min-w-0 items-center gap-2.5">
          <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-600/10 text-brand-700"><Layers size={17} /></span>
          <span className="flex min-w-0 flex-col leading-tight">
            <b className="truncate text-sm font-extrabold text-text-primary">{t('تفاصيل المنصات', 'Platform details')}</b>
            <span className="tnum truncate text-2xs text-text-muted">{rows.length > 0 && <><Num>{num(rows.length)}</Num> {t('منصات', 'platforms')} · <Num>{num(fromAds)}</Num> {t('طلب في المتجر', 'store orders')}</>}
              {rows.length > 0 && hasProducts && ' · '}
              {hasProducts && <><Num>{num(products!.count)}</Num> {t('منتج', 'products')}</>}</span>
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <span className="hidden items-center @md:flex">{rows.slice(0, 6).map((r, i) => <span key={r.key} className={`flex h-7 w-7 items-center justify-center rounded-full border border-border bg-surface ${i ? '-ms-2' : ''}`}><ProviderMark provider={r.key} size={14} bare /></span>)}</span>
          <span className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 text-xs font-semibold text-text-secondary">
            {shown ? t('إخفاء', 'Hide') : t('عرض التفاصيل', 'Show details')}<ChevronDown size={14} aria-hidden className={`transition-transform ${shown ? 'rotate-180' : ''}`} />
          </span>
        </span>
      </button>

      {shown && (
        <div data-testid="store-trail-details-body" className="flex min-w-0 flex-col gap-3 border-t border-border/60 p-4">
          {tabs.length > 1 && (
            <span role="tablist" className="inline-flex w-fit max-w-full flex-wrap gap-1 rounded-full bg-surface-secondary/70 p-1">
              {tabs.map(([k, label]) => (
                <button key={k} type="button" role="tab" aria-selected={current === k} data-testid={`store-trail-details-tab-${k}`} onClick={() => setView(k)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${current === k ? 'bg-surface text-text-primary' : 'text-text-muted'}`}>{label}</button>
              ))}
            </span>
          )}

          {current === 'platforms' && (
            <div data-testid="store-trail-platforms" className="flex min-w-0 flex-col gap-1">
              <div className="grid min-w-0 grid-cols-[1.75rem_minmax(0,1fr)_3.25rem_3.25rem_0.875rem] items-center gap-2 px-1 text-2xs font-semibold text-text-muted">
                <span /><span>{t('المنصة', 'Platform')}</span><span data-testid="store-trail-platforms-store-head" className="inline-flex items-center justify-end gap-1"><StoreIcon stores={data.stores} size={10} />{t('المتجر', 'Store')}</span><span className="text-end">{t('المنصة', 'Platform')}</span><span />
              </div>
              <ul className="relative flex min-w-0 flex-col gap-0.5">
                <span aria-hidden className="absolute bottom-4 top-4 start-[1.125rem] w-0.5 rounded-full bg-gradient-to-b from-border to-transparent" />
                {rows.map((r) => {
                  const color = platformColor(r.key)
                  const w = (n: number) => `${(n / peak) * 100}%`
                  const isOpen = open === r.key

                  return (
                    <li key={r.key} data-testid={`store-trail-platform-${r.key}`} className="relative list-none">
                      <button type="button" aria-expanded={isOpen} data-testid={`store-trail-platform-${r.key}-toggle`} onClick={() => setOpen((o) => (o === r.key ? null : r.key))}
                        className={`grid w-full min-w-0 grid-cols-[1.75rem_minmax(0,1fr)_3.25rem_3.25rem_0.875rem] items-center gap-2 rounded-lg px-1 py-1.5 text-start transition-colors hover:bg-surface-secondary/50 ${isOpen ? 'bg-surface-secondary/50' : ''}`}>
                        <span className="relative z-[1] flex h-7 w-7 items-center justify-center rounded-full border-2 bg-surface" style={{ borderColor: color }}><ProviderMark provider={r.key} size={14} bare /></span>
                        <span className="flex min-w-0 flex-col gap-1">
                          <b className="block truncate text-xs">{providerLabel(r.key, ar ? 'ar' : 'en')}</b>
                          <span className="flex h-2 min-w-0 overflow-hidden rounded-full bg-surface-secondary" dir="ltr">
                            <span className="block h-full" style={{ width: w(r.confirmed), background: color }} />
                            {r.indirect > 0 && <span data-testid={`store-trail-platform-${r.key}-indirect`} title={t(`غير مباشر ${num(r.indirect)}`, `Indirect ${num(r.indirect)}`)} className="block h-full" style={{ width: w(r.indirect), background: LIGHT(color) }} />}
                            {r.unconfirmed > 0 && <span data-testid={`store-trail-platform-${r.key}-unconfirmed`} title={t(`غير مؤكد ${num(r.unconfirmed)}`, `Unconfirmed ${num(r.unconfirmed)}`)} className="block h-full" style={{ width: w(r.unconfirmed), backgroundImage: HATCH(color) }} />}
                            {r.more > 0 && <span data-testid={`store-trail-platform-${r.key}-more`} title={t(`المتجر يؤكد ${num(r.more)} طلب أكثر مما حسبته المنصة`, `The store confirms ${num(r.more)} more orders than the platform counted`)} className="block h-full bg-success" style={{ width: w(r.more) }} />}
                          </span>
                        </span>
                        <b className="tnum text-end text-sm" style={{ color }}><Num>{num(r.store)}</Num></b>
                        <b className="tnum text-end text-sm text-text-primary"><Num>{r.claimed === null ? '—' : num(r.claimed)}</Num></b>
                        <ChevronDown size={14} aria-hidden className={`text-text-muted transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                      </button>
                      {isOpen && <PlatformPanel row={r} data={data} products={products} ar={ar} />}
                    </li>
                  )
                })}
              </ul>
            </div>
          )}

          {current === 'compare' && <CompareView rows={rows} data={data} ar={ar} />}
          {current === 'products' && hasProducts && <ProductsView products={products!} currency={data.currency} ar={ar} />}
        </div>
      )}
    </section>
  )
}
