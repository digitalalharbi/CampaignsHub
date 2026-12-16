import type { ReactNode } from 'react'
import { ArrowLeft, ArrowRight, Clock, Copy, Eye, Globe, Hash, Megaphone, MonitorSmartphone, ShieldOff, Store, Unplug, XCircle } from 'lucide-react'
import { Num } from '@/components/ui/Num'
import { canonicalPlatform } from '@/lib/platforms'
import { platformColor } from '@/lib/colors'
import { formatNumber } from '@/lib/numerals'
import { providerLabel } from '@/features/campaigns/labels'
import { num, percent } from './format'
import type { ThreeSourcesPayload } from './storeAnalyticsApi'

/**
 * STORE-SOURCES-TRIAD-001 (Owner 2026-12-16) — «المنصات والمتجر والموقع جنبًا إلى جنب … المنصة مقابل الموقع ولماذا يختلف الرقم؟ بطريقة
 * إبداعية ومختلفة عن جانب تحليل الموقع GA4».
 *
 * Two parts under the order-source tracking, drawn from the one three-sources answer the board already reads (never summed across
 * sources): the three counts side by side as a relay (what the platforms claimed → what the website measured → what the store
 * recorded) with a trio of bars per platform; then the platform against the website, and why the figures part, as reason chips —
 * each shown only when the period's own figures make it true, its sentence in the tooltip, never as a paragraph.
 */
type Row = ThreeSourcesPayload['rows'][number]

const SITE = 'var(--info)'
const STORE = 'var(--success)'

const Card = ({ children, testId }: { children: ReactNode; testId: string }) => (
  <section data-testid={testId} className="h-full min-w-0 rounded-2xl border border-border bg-surface p-4">{children}</section>
)
const Title = ({ children, end }: { children: ReactNode; end?: ReactNode }) => (
  <div className="mb-3 flex min-w-0 flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-extrabold text-text-primary">{children}</h3>{end}</div>
)
/** Columns that leave no empty cell: four sit 2 × 2 then in one row, three in one row, two side by side. */
export const evenCols = (n: number) => (n >= 4 && n % 2 === 0 ? '@xl:grid-cols-2 @5xl:grid-cols-4' : n === 3 || n > 4 ? '@3xl:grid-cols-3' : n === 2 ? '@md:grid-cols-2' : '')
const times = (a: number, b: number) => (b > 0 ? `×${formatNumber(a / b, { maximumFractionDigits: 1 })}` : '—')

function rowsOf(compare: ThreeSourcesPayload | undefined): Row[] {
  return (compare?.rows ?? [])
    .filter((r) => (r.platform_reported?.orders ?? 0) > 0 || (r.store_confirmed?.orders ?? 0) > 0 || (r.ga4_measured?.orders ?? 0) > 0 || (r.ga4_measured?.sessions ?? 0) > 0)
    .sort((a, b) => (b.platform_reported?.orders ?? 0) - (a.platform_reported?.orders ?? 0))
}

/* ───────────────────────── side by side ───────────────────────── */

function Station({ icon: Icon, color, label, value, sub, off, testId }: { icon: typeof Store; color: string; label: string; value: string; sub?: string; off?: boolean; testId: string }) {
  return (
    <div data-testid={testId} className={`flex min-w-0 flex-1 items-center gap-3 rounded-2xl border px-3.5 py-3 ${off ? 'border-dashed border-border' : 'border-border bg-surface-secondary/50'}`}>
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl" style={{ background: `color-mix(in srgb, ${color} 16%, transparent)`, color }}><Icon size={19} aria-hidden /></span>
      <span className="flex min-w-0 flex-col">
        <span className="text-xs font-semibold text-text-muted">{label}</span>
        <span className={`tnum text-xl font-extrabold ${off ? 'text-text-muted' : 'text-text-primary'}`}><Num>{value}</Num></span>
        <span className="tnum min-h-4 text-xs text-text-muted"><Num>{sub ?? ''}</Num></span>
      </span>
    </div>
  )
}

function Trio({ row, max, ar, site }: { row: Row; max: number; ar: boolean; site: boolean }) {
  const key = canonicalPlatform(row.platform)
  const bars = [
    { k: 'platform', v: row.platform_reported?.orders ?? 0, color: platformColor(key), icon: Megaphone, l: ar ? 'المنصة' : 'Platform' },
    { k: 'site', v: site ? row.ga4_measured?.orders ?? null : null, color: SITE, icon: Globe, l: ar ? 'الموقع' : 'Website' },
    { k: 'store', v: row.store_confirmed?.orders ?? 0, color: STORE, icon: Store, l: ar ? 'المتجر' : 'Store' },
  ]

  return (
    <li data-testid={`store-trio-${key}`} className="flex h-full min-w-0 flex-col gap-3 rounded-2xl border border-border bg-surface-secondary/40 p-3.5">
      <span className="flex items-center gap-2 text-sm font-bold"><span className="h-2.5 w-2.5 rounded-full" style={{ background: platformColor(key) }} />{providerLabel(key, ar ? 'ar' : 'en')}</span>
      <div className="grid h-28 grid-cols-3 items-end gap-3">
        {bars.map((b) => (
          <div key={b.k} className="flex h-full flex-col items-center justify-end gap-1">
            <span className="tnum text-xs font-extrabold"><Num>{b.v === null ? '—' : num(b.v)}</Num></span>
            {b.v === null
              ? <span className="w-full flex-1 rounded-lg border border-dashed border-border" style={{ maxHeight: '35%' }} />
              : <span className="w-full rounded-lg" style={{ height: `${Math.max(b.v > 0 ? 6 : 2, (b.v / max) * 82)}%`, background: b.color }} />}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-3 text-center text-xs text-text-muted">
        {bars.map((b) => <span key={b.k} className="inline-flex items-center justify-center gap-1"><b.icon size={12} aria-hidden />{b.l}</span>)}
      </div>
    </li>
  )
}

export function SourcesSideBySide({ compare, ar, storeOrders }: { compare: ThreeSourcesPayload | undefined; ar: boolean; storeOrders: number }) {
  const rows = rowsOf(compare)
  if (rows.length === 0) return null
  const site = compare?.available.ga4_measured ?? false
  const claimed = rows.reduce((a, r) => a + (r.platform_reported?.orders ?? 0), 0)
  const siteOrders = rows.reduce((a, r) => a + (r.ga4_measured?.orders ?? 0), 0)
  const visits = rows.reduce((a, r) => a + (r.ga4_measured?.sessions ?? 0), 0)
  const confirmed = rows.reduce((a, r) => a + (r.store_confirmed?.orders ?? 0), 0)
  const max = Math.max(1, ...rows.flatMap((r) => [r.platform_reported?.orders ?? 0, r.ga4_measured?.orders ?? 0, r.store_confirmed?.orders ?? 0]))
  const Arrow = ar ? ArrowLeft : ArrowRight

  return (
    <Card testId="store-side-by-side">
      <Title>{ar ? 'المنصات والمتجر والموقع جنبًا إلى جنب' : 'Platforms, store and website side by side'}</Title>
      <div className="mb-4 flex flex-col items-stretch gap-2 @3xl:flex-row @3xl:items-center">
        <Station testId="store-station-platforms" icon={Megaphone} color="var(--warning)" label={ar ? 'ادّعت المنصات' : 'Platforms claimed'} value={num(claimed)} sub={ar ? 'طلب' : 'orders'} />
        <Arrow size={18} className="hidden shrink-0 text-text-muted @3xl:block" aria-hidden />
        <Station testId="store-station-site" icon={Globe} color={SITE} off={!site} label={ar ? 'قاسها الموقع' : 'Website measured'}
          value={site ? num(siteOrders) : ar ? 'غير مربوط' : 'Not linked'} sub={site ? `${num(visits)} ${ar ? 'زيارة' : 'visits'}` : ''} />
        <Arrow size={18} className="hidden shrink-0 text-text-muted @3xl:block" aria-hidden />
        <Station testId="store-station-store" icon={Store} color={STORE} label={ar ? 'سجّلها المتجر' : 'Store recorded'} value={num(storeOrders)}
          sub={`${num(confirmed)} ${ar ? 'بدليل منصة' : 'with platform proof'}`} />
      </div>
      <ul className={`grid grid-cols-1 items-stretch gap-3 ${evenCols(rows.length)}`}>
        {rows.map((r) => <Trio key={r.platform} row={r} max={max} ar={ar} site={site} />)}
      </ul>
    </Card>
  )
}

/* ───────────────────────── platform against website ───────────────────────── */

type Reason = { key: string; icon: typeof Clock; ar: string; en: string; tipAr: string; tipEn: string; figure?: string }

/** Why the figures part — only what this period's own numbers make true. */
export function reasonsOf(compare: ThreeSourcesPayload | undefined, storeOrders: number, cancelled: number): Reason[] {
  const rows = rowsOf(compare)
  const site = compare?.available.ga4_measured ?? false
  const claimed = rows.reduce((a, r) => a + (r.platform_reported?.orders ?? 0), 0)
  const siteOrders = rows.reduce((a, r) => a + (r.ga4_measured?.orders ?? 0), 0)
  const none = compare?.store_unattributed?.orders ?? 0
  const above = site ? claimed > siteOrders : claimed > storeOrders
  const out: Reason[] = []
  if (above) {
    out.push({ key: 'window', icon: Clock, ar: 'نافذة الإسناد', en: 'Attribution window', tipAr: 'المنصة تنسب الطلب لنفسها حتى 7 أيام بعد النقرة، والموقع يحسبه لآخر زيارة قبل الشراء.', tipEn: 'A platform credits itself up to 7 days after a click; the website credits the last visit before the purchase.' })
    out.push({ key: 'view', icon: Eye, ar: 'مشاهدة بلا نقرة', en: 'View without a click', tipAr: 'المنصة تحسب من شاهد الإعلان ثم اشترى لاحقًا دون أن ينقر، والموقع لا يرى هذه المشاهدة.', tipEn: 'A platform counts a buyer who saw the ad without clicking; the website never sees that view.' })
    out.push({ key: 'devices', icon: MonitorSmartphone, ar: 'أكثر من جهاز', en: 'Several devices', tipAr: 'من رأى الإعلان على الجوال واشترى من جهاز آخر تربطه المنصة بحسابه، والموقع يراه زائرًا جديدًا.', tipEn: 'A buyer who saw the ad on a phone and bought on another device is joined by the platform; the website sees a new visitor.' })
  }
  if (claimed > storeOrders && rows.filter((r) => (r.platform_reported?.orders ?? 0) > 0).length > 1)
    out.push({ key: 'overlap', icon: Copy, ar: 'الطلب نفسه عند أكثر من منصة', en: 'One order, several platforms', tipAr: 'كل منصة تحسب الطلب الذي لمسته، فيُحسب الطلب الواحد عند أكثر من منصة، ومجموعها يفوق طلبات المتجر.', tipEn: 'Each platform counts the orders it touched, so one order is counted by several; their sum passes the store.', figure: `${num(claimed)} / ${num(storeOrders)}` })
  if (none > 0)
    out.push({ key: 'no-source', icon: Hash, ar: 'طلبات بلا رابط تتبع', en: 'Orders with no tracking', tipAr: 'طلبات وصلت المتجر بلا رمز نقرة ولا UTM ولا كوبون، فلا يُعرف مصدرها.', tipEn: 'Orders that reached the store with no click id, UTM or coupon, so their source is unknown.', figure: num(none) })
  if (site && siteOrders < storeOrders)
    out.push({ key: 'blocked', icon: ShieldOff, ar: 'حجب التتبع في المتصفح', en: 'Tracking blocked in the browser', tipAr: 'رفض ملفات الارتباط وحاجبات الإعلانات تُخفي بعض الطلبات عن الموقع، والمتجر يسجّلها كلها.', tipEn: 'Declined cookies and ad blockers hide some orders from the website; the store records them all.', figure: `${num(storeOrders - siteOrders)}` })
  if (cancelled > 0)
    out.push({ key: 'cancelled', icon: XCircle, ar: 'طلبات ملغاة', en: 'Cancelled orders', tipAr: 'المنصة والموقع يحسبان الطلب لحظة الشراء ولو أُلغي لاحقًا، والمتجر يعرف أنه أُلغي.', tipEn: 'The platform and the website count an order at purchase even if it is cancelled later; the store knows it was.', figure: num(cancelled) })
  if (!site)
    out.push({ key: 'no-site', icon: Unplug, ar: 'الموقع غير مربوط', en: 'Website not linked', tipAr: 'بدون ربط تحليلات الموقع لا يُرى عدد الزيارات ولا ما قاسه الموقع، فتبقى المقارنة بين المنصة والمتجر فقط.', tipEn: 'Without the website analytics linked there are no visits or website orders to compare; only platform against store.' })
  return out
}

export function PlatformVsSite({ compare, ar, storeOrders, cancelled }: { compare: ThreeSourcesPayload | undefined; ar: boolean; storeOrders: number; cancelled: number }) {
  const rows = rowsOf(compare).filter((r) => (r.platform_reported?.orders ?? 0) > 0)
  if (rows.length === 0) return null
  const site = compare?.available.ga4_measured ?? false
  const reasons = reasonsOf(compare, storeOrders, cancelled)
  /* Without the website, the platform is held against the store: the closest truth the period has. */
  const other = (r: Row) => (site ? r.ga4_measured?.orders ?? 0 : r.store_confirmed?.orders ?? 0)
  const otherColor = site ? SITE : STORE
  const otherLabel = site ? (ar ? 'الموقع' : 'Website') : (ar ? 'المتجر' : 'Store')

  return (
    <Card testId="store-platform-vs-site">
      <Title end={<span className="flex items-center gap-3 text-xs font-semibold text-text-muted"><span className="inline-flex items-center gap-1.5"><Megaphone size={12} aria-hidden />{ar ? 'المنصة' : 'Platform'}</span><span className="inline-flex items-center gap-1.5" style={{ color: otherColor }}>{site ? <Globe size={12} aria-hidden /> : <Store size={12} aria-hidden />}{otherLabel}</span></span>}>
        {ar ? 'المنصة مقابل الموقع: لماذا يختلف الرقم؟' : 'Platform against website: why the figures differ'}
      </Title>
      <div className="flex min-w-0 flex-col gap-4">
        <ul data-testid="store-pvs-rows" className="grid grid-cols-1 gap-x-6 gap-y-3.5 @3xl:grid-cols-2">
          {rows.map((r) => {
            const key = canonicalPlatform(r.platform)
            const p = r.platform_reported?.orders ?? 0
            const o = other(r)
            const share = p > 0 ? Math.min(1, o / p) : 0
            return (
              <li key={r.platform} data-testid={`store-pvs-${key}`} className="flex min-w-0 flex-col gap-1.5">
                <span className="flex min-w-0 items-center justify-between gap-2 text-sm">
                  <span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: platformColor(key) }} /><b>{providerLabel(key, ar ? 'ar' : 'en')}</b></span>
                  <span className="tnum flex items-center gap-2 text-xs">
                    <span className="text-text-secondary"><Num>{`${num(p)} : ${num(o)}`}</Num></span>
                    <span className="rounded-full bg-warning/10 px-2 py-0.5 font-bold text-warning"><Num>{times(p, o)}</Num></span>
                  </span>
                </span>
                {/* One bar: the platform's claim, the part the other source saw filled in its colour. */}
                <span className="relative block h-3 overflow-hidden rounded-full" style={{ background: `color-mix(in srgb, ${platformColor(key)} 30%, transparent)` }}>
                  <span className="absolute inset-y-0 start-0 block rounded-full" style={{ width: `${Math.max(o > 0 ? 3 : 0, share * 100)}%`, background: otherColor }} />
                </span>
                <span className="tnum text-xs text-text-muted"><Num>{p > 0 ? `${percent(share, 0)} ${ar ? `منه رآه ${otherLabel}` : `of it seen by the ${otherLabel.toLowerCase()}`}` : ''}</Num></span>
              </li>
            )
          })}
        </ul>
        <ul data-testid="store-pvs-reasons" className="flex flex-wrap gap-2 [&>li]:min-w-0 [&>li]:flex-1 [&>li]:basis-56">
          {reasons.map((x) => (
            <li key={x.key} data-testid={`store-reason-${x.key}`} title={ar ? x.tipAr : x.tipEn} className="flex min-w-0 cursor-help items-center gap-2.5 rounded-xl border border-border bg-surface-secondary/50 px-3 py-2">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-surface text-text-secondary"><x.icon size={16} aria-hidden /></span>
              <span className="min-w-0 flex-1 text-sm font-semibold">{ar ? x.ar : x.en}</span>
              {x.figure && <b className="tnum shrink-0 rounded-full bg-surface px-2 py-0.5 text-xs"><Num>{x.figure}</Num></b>}
              <span className="sr-only">{ar ? x.tipAr : x.tipEn}</span>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  )
}
