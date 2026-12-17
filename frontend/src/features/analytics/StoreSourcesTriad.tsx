import { useState, type ReactNode } from 'react'
import { Clock, Copy, Eye, Globe, Hash, Megaphone, MonitorSmartphone, ShieldOff, Store, Unplug, XCircle } from 'lucide-react'
import { Num } from '@/components/ui/Num'
import { StatCard } from '@/components/ui/StatCard'
import { ProviderMark } from '@/components/ProviderMark'
import { Gauge, Rings } from './StoreDonut'
import { canonicalPlatform } from '@/lib/platforms'
import { platformColor } from '@/lib/colors'
import { formatNumber } from '@/lib/numerals'
import { providerLabel } from '@/features/campaigns/labels'
import { num } from './format'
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
const times = (a: number, b: number) => (b > 0 ? `×${formatNumber(a / b, { maximumFractionDigits: 1 })}` : '—')

function rowsOf(compare: ThreeSourcesPayload | undefined): Row[] {
  return (compare?.rows ?? [])
    .filter((r) => (r.platform_reported?.orders ?? 0) > 0 || (r.store_confirmed?.orders ?? 0) > 0 || (r.ga4_measured?.orders ?? 0) > 0 || (r.ga4_measured?.sessions ?? 0) > 0)
    .sort((a, b) => (b.platform_reported?.orders ?? 0) - (a.platform_reported?.orders ?? 0))
}

/* ───────────────────────── side by side ───────────────────────── */

function Stat({ icon: Icon, color, label, value, sub, off, testId, on, onHover }: { icon: typeof Store; color: string; label: string; value: string; sub?: string; off?: boolean; testId: string; on: boolean; onHover: (on: boolean) => void }) {
  return (
    <div onMouseEnter={() => onHover(true)} onMouseLeave={() => onHover(false)} className={`min-w-0 rounded-2xl transition-opacity ${off ? 'opacity-60' : ''}`}
      style={on && !off ? { outline: `1.5px solid ${color}`, outlineOffset: 2 } : undefined}>
      <StatCard testid={testId} label={label} value={<Num>{value}</Num>} hint={sub || undefined}
        trailing={<span className="grid h-6 w-6 place-items-center rounded-md" style={{ background: `color-mix(in srgb, ${color} 16%, transparent)`, color }}><Icon size={13} aria-hidden /></span>} />
    </div>
  )
}

/**
 * STORE-SOURCES-INTERACTIVE-001 — the three counts as rings inside one another (platform, website, store), for all platforms or
 * the one pressed in the strip above them; pointing at a ring or its figure lights both.
 */
export function SourcesSideBySide({ compare, ar, storeOrders }: { compare: ThreeSourcesPayload | undefined; ar: boolean; storeOrders: number }) {
  const [pick, setPick] = useState<string>('all')
  const [active, setActive] = useState<string | null>(null)
  const rows = rowsOf(compare)
  if (rows.length === 0) return null
  const site = compare?.available.ga4_measured ?? false
  const chosen = pick === 'all' ? rows : rows.filter((r) => canonicalPlatform(r.platform) === pick)
  const claimed = chosen.reduce((a, r) => a + (r.platform_reported?.orders ?? 0), 0)
  const siteOrders = chosen.reduce((a, r) => a + (r.ga4_measured?.orders ?? 0), 0)
  const visits = chosen.reduce((a, r) => a + (r.ga4_measured?.sessions ?? 0), 0)
  const confirmed = chosen.reduce((a, r) => a + (r.store_confirmed?.orders ?? 0), 0)
  const store = pick === 'all' ? storeOrders : confirmed
  const lead = pick === 'all' ? 'var(--warning)' : platformColor(pick)
  const rings = [
    { key: 'platform', label: ar ? 'ادّعت المنصة' : 'Platform claimed', value: claimed, color: lead },
    { key: 'site', label: ar ? 'قاسها الموقع' : 'Website measured', value: site ? siteOrders : null, color: SITE },
    { key: 'store', label: ar ? 'سجّلها المتجر' : 'Store recorded', value: store, color: STORE },
  ]
  const chip = (k: string, body: ReactNode, testId: string) => (
    <button key={k} type="button" data-testid={testId} aria-pressed={pick === k} onClick={() => setPick(k)}
      className={`inline-flex min-w-0 items-center gap-2 rounded-xl border px-3 py-1.5 text-sm font-bold transition-colors ${pick === k ? 'border-brand-500 bg-brand-500/10 text-text-primary' : 'border-border text-text-secondary hover:bg-surface-secondary'}`}>{body}</button>
  )

  return (
    <Card testId="store-side-by-side">
      <Title end={<span className="tnum rounded-full bg-warning/10 px-2.5 py-1 text-xs font-bold text-warning"><Num>{`${ar ? 'المنصة / المتجر' : 'Platform / store'} ${times(claimed, store)}`}</Num></span>}>
        {ar ? 'المنصات والمتجر والموقع جنبًا إلى جنب' : 'Platforms, store and website side by side'}
      </Title>
      <div className="mb-4 flex flex-wrap gap-2">
        {chip('all', ar ? 'كل المنصات' : 'All platforms', 'store-trio-all')}
        {rows.map((r) => {
          const key = canonicalPlatform(r.platform)
          return chip(key, <><ProviderMark provider={key} size={16} bare /><span>{providerLabel(key, ar ? 'ar' : 'en')}</span><span className="tnum text-xs font-semibold text-text-muted"><Num>{num(r.platform_reported?.orders ?? 0)}</Num></span></>, `store-trio-${key}`)
        })}
      </div>
      <div className="flex flex-col items-center gap-5 @3xl:flex-row">
        <Rings testId="store-side-rings" rings={rings} active={active} onActive={setActive}
          center={<span className="flex flex-col items-center"><span className="tnum text-lg font-extrabold leading-none"><Num>{times(claimed, store)}</Num></span><span className="mt-1 text-[10px] font-semibold text-text-muted">{ar ? 'فرق الادّعاء' : 'claim gap'}</span></span>} />
        <div className="grid w-full min-w-0 flex-1 grid-cols-1 gap-3 @md:grid-cols-3">
          <Stat testId="store-station-platforms" icon={Megaphone} color={lead} label={rings[0].label} value={num(claimed)} sub={ar ? 'طلب' : 'orders'} on={active === 'platform'} onHover={(h) => setActive(h ? 'platform' : null)} />
          <Stat testId="store-station-site" icon={Globe} color={SITE} off={!site} label={rings[1].label} value={site ? num(siteOrders) : ar ? 'غير مربوط' : 'Not linked'}
            sub={site ? `${num(visits)} ${ar ? 'زيارة' : 'visits'}` : ''} on={active === 'site'} onHover={(h) => setActive(h ? 'site' : null)} />
          <Stat testId="store-station-store" icon={Store} color={STORE} label={rings[2].label} value={num(store)}
            sub={`${num(confirmed)} ${ar ? 'بدليل منصة' : 'with platform proof'}`} on={active === 'store'} onHover={(h) => setActive(h ? 'store' : null)} />
        </div>
      </div>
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
  const reasons = reasonsOf(compare, storeOrders, cancelled)
  const [open, setOpen] = useState<string | null>(null)
  const rows = rowsOf(compare).filter((r) => (r.platform_reported?.orders ?? 0) > 0)
  if (rows.length === 0) return null
  const site = compare?.available.ga4_measured ?? false
  /* Without the website, the platform is held against the store: the closest truth the period has. */
  const other = (r: Row) => (site ? r.ga4_measured?.orders ?? 0 : r.store_confirmed?.orders ?? 0)
  const otherColor = site ? SITE : STORE
  const otherLabel = site ? (ar ? 'الموقع' : 'Website') : (ar ? 'المتجر' : 'Store')
  const max = Math.max(1, ...rows.map((r) => r.platform_reported?.orders ?? 0))
  const sel = reasons.find((x) => x.key === (open ?? reasons[0]?.key))

  return (
    <Card testId="store-platform-vs-site">
      <Title end={<span className="flex items-center gap-3 text-xs font-semibold text-text-muted"><span className="inline-flex items-center gap-1.5"><Megaphone size={12} aria-hidden />{ar ? 'المنصة' : 'Platform'}</span><span className="inline-flex items-center gap-1.5" style={{ color: otherColor }}>{site ? <Globe size={12} aria-hidden /> : <Store size={12} aria-hidden />}{otherLabel}</span></span>}>
        {ar ? 'المنصة مقابل الموقع: لماذا يختلف الرقم؟' : 'Platform against website: why the figures differ'}
      </Title>
      <div className="grid grid-cols-1 items-start gap-4 @4xl:grid-cols-[3fr_2fr]">
        <ul data-testid="store-pvs-rows" className="flex min-w-0 flex-col">
          {rows.map((r) => {
            const key = canonicalPlatform(r.platform)
            const p = r.platform_reported?.orders ?? 0
            const o = other(r)
            const share = p > 0 ? Math.min(1, o / p) : 0
            return (
              <li key={r.platform} data-testid={`store-pvs-${key}`} className="flex min-w-0 items-center gap-3 border-b border-border/60 py-2.5 last:border-0">
                <ProviderMark provider={key} size={30} />
                <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <span className="flex min-w-0 items-center justify-between gap-2 text-sm"><b className="truncate">{providerLabel(key, ar ? 'ar' : 'en')}</b><span className="tnum text-xs text-text-secondary"><Num>{`${num(p)} : ${num(o)}`}</Num></span></span>
                  <span className="relative block h-2.5 overflow-hidden rounded-full bg-surface-secondary">
                    <span className="absolute inset-y-0 start-0 block rounded-full" style={{ width: `${(p / max) * 100}%`, background: platformColor(key) }} />
                    <span className="absolute inset-y-0 start-0 block rounded-full" style={{ width: `${Math.max(o > 0 ? 2 : 0, (o / max) * 100)}%`, background: otherColor }} />
                  </span>
                </span>
                <Gauge share={share} color={otherColor} size={40} testId={`store-pvs-${key}-seen`} />
                <span className="tnum w-14 shrink-0 text-end text-lg font-extrabold text-warning"><Num>{times(p, o)}</Num></span>
              </li>
            )
          })}
        </ul>
        <div className="flex min-w-0 flex-col gap-3">
          <ul data-testid="store-pvs-reasons" className="grid grid-cols-1 gap-2 @md:grid-cols-2">
            {reasons.map((x) => {
              const on = sel?.key === x.key
              return (
                <li key={x.key}>
                  <button type="button" data-testid={`store-reason-${x.key}`} title={ar ? x.tipAr : x.tipEn} aria-pressed={on}
                    onMouseEnter={() => setOpen(x.key)} onFocus={() => setOpen(x.key)} onClick={() => setOpen(x.key)}
                    className={`flex h-full w-full min-w-0 items-center gap-2.5 rounded-xl border px-3 py-2 text-start transition-colors ${on ? 'border-warning bg-warning/10' : 'border-border bg-surface-secondary/40 hover:bg-surface-secondary'}`}>
                    <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${on ? 'bg-warning/20 text-warning' : 'bg-surface text-text-secondary'}`}><x.icon size={16} aria-hidden /></span>
                    <span className="min-w-0 flex-1 text-sm font-semibold">{ar ? x.ar : x.en}</span>
                    {x.figure && <b className="tnum shrink-0 rounded-full bg-surface px-2 py-0.5 text-xs"><Num>{x.figure}</Num></b>}
                    <span className="sr-only">{ar ? x.tipAr : x.tipEn}</span>
                  </button>
                </li>
              )
            })}
          </ul>
          {sel && (
            <div data-testid="store-reason-detail" className="flex items-start gap-3 rounded-2xl border border-warning/40 bg-warning/5 p-3.5" aria-live="polite">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-warning/15 text-warning"><sel.icon size={18} aria-hidden /></span>
              <span className="flex min-w-0 flex-col gap-0.5"><b className="text-sm">{ar ? sel.ar : sel.en}</b><span className="text-xs leading-relaxed text-text-secondary">{ar ? sel.tipAr : sel.tipEn}</span></span>
            </div>
          )}
        </div>
      </div>
    </Card>
  )
}
