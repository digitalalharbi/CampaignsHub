import { useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, DatabaseZap, Eye, EyeOff, Globe, Layers, Link2, Route, Scale, ShieldAlert, ShieldCheck, Ticket } from 'lucide-react'
import { Num } from '@/components/ui/Num'
import { ProviderMark } from '@/components/ProviderMark'
import { canonicalPlatform } from '@/lib/platforms'
import { platformColor } from '@/lib/colors'
import { providerLabel } from '@/features/campaigns/labels'
import { num, percent, wholeMoney } from './format'
import { Donut } from './StoreDonut'
import { StoreStrip } from './StoreStrips'
import { sourceWord } from './storeSourceWords'
import { days as daysWord } from '@/lib/counted'
import type { StoreTrailPayload, ThreeSourcesPayload, TrailOther } from './storeAnalyticsApi'

/**
 * STORE-SOURCE-BOARD-001 (Owner 2026-12-22 16:53–17:04) — ONE board for the store's real order sources, drawn by the analytics store tab
 * and by the live and saved reports alike.
 *
 * STORE-BOARD-CLEAR-001 (Owner 2026-12-22 22:50, «غير مناسبة البيانات … تظهر المنصات ضعيفة … كثيرة ومشتتة», with the message the board
 * answers: «يوضح المصدر الحقيقي للطلب والمقارنة بين المنصات والمبيعات») — three parts and nothing else: the store's orders in four figures
 * (total, from ads, integrated marketing, indirect, adding up); who brought them (a ring and the same three groups, each with its
 * sources); and each platform against the store: the orders the store confirms for it, and what it counts beyond them drawn as its
 * indirect influence, never as a shortfall. No cost or return per platform, no attribution marks, no website figure.
 *
 * Outputs only (STORE-TRAIL-EXEC-001): no campaign, ad group, ad or order row is drawn, and a report does not even carry them. Money only
 * where the server sent it; a null reads «—», never a zero. A change against the window before appears only where the server sent it.
 */

/** Each platform's spend, where the surface knows it. Kept for the callers; the board no longer reads cost per platform. */
export interface TrailSpend { currency: string | null; byPlatform: Record<string, number | null> }

const T = (ar: boolean) => (a: string, e: string) => (ar ? a : e)
const money = (v: number | null | undefined, c: string | null) => (v === null || v === undefined || !c ? '—' : wholeMoney(v, c))

const OTHER_ICON = { coupon: Ticket, utm: Link2, referral: Globe, rest: Layers } as const

export { sourceWord } from './storeSourceWords'

function otherName(o: TrailOther, ar: boolean): string {
  if (o.key === 'coupon') return ar ? 'كوبونات' : 'Coupons'
  if (o.key === 'rest') return ar ? 'مصادر أخرى' : 'Other sources'

  return sourceWord(o.label, ar)
}

/** A relative change against the window before, as a green or red pill; absent where there is no earlier figure to compare with. */
function Change({ now, before, testId }: { now: number; before: number | null | undefined; testId?: string }) {
  if (before === null || before === undefined || before <= 0) return null
  const c = (now - before) / before
  if (!Number.isFinite(c)) return null
  const up = c >= 0

  return (
    <span data-testid={testId} className={`tnum inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${up ? 'bg-success/10 text-success' : 'bg-danger/10 text-danger'}`}>
      {up ? <ArrowUp size={10} aria-hidden /> : <ArrowDown size={10} aria-hidden />}
      <Num>{percent(Math.abs(c), 0)}</Num>
    </span>
  )
}


export interface Source { key: string; name: string; orders: number; revenue: number | null; color: string; icon: ReactNode; before?: number | null }

export interface SourceGroup { key: 'ads' | 'others' | 'unknown'; label: string; icon: ReactNode; color: string; total: number; revenue: number | null; before: number | null | undefined; rows: Source[] }

/**
 * STORE-SOURCES-GROUPS-001 (Owner 2026-12-22 22:28, «"من وين جت الطلبات" غير متناسق مع هذا الجزء … تحرى الدقة 100%») — the store's orders
 * in the same three groups, colours and words as the strip and the matching: «من الإعلانات», «تكامل تسويقي», «غير مباشر». Each group a
 * card with its total and its sources ranked under it; the three add up to the store's orders.
 */
export function SourceGroups({ groups, total, currency, active, onActive, donut, prefix = 'store-trail' }: { groups: SourceGroup[]; total: number; currency: string | null; active: string | null; onActive: (k: string | null) => void; donut: ReactNode; prefix?: string }) {
  const card = (g: SourceGroup, fill = false) => {
    const top = Math.max(1, ...g.rows.map((r) => r.orders))

    return (
      <li key={g.key} data-testid={`${prefix}-group-${g.key}`} onMouseEnter={() => onActive(g.key)} onMouseLeave={() => onActive(null)}
        className={`flex min-w-0 list-none flex-col gap-2 rounded-xl bg-surface-secondary/50 px-3 py-2.5 transition-opacity ${fill ? 'order-last flex-1 @3xl:order-none' : ''} ${active && active !== g.key ? 'opacity-50' : ''}`}>
        <span className="flex min-w-0 items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-text-secondary">{g.icon}<span className="truncate">{g.label}</span></span>
          <span className="tnum text-[11px] text-text-muted"><Num>{percent(total > 0 ? g.total / total : null, 0)}</Num></span>
        </span>
        <span className="flex min-w-0 items-end justify-between gap-2">
          <b className="tnum text-lg font-extrabold leading-tight" style={{ color: g.color }}><Num>{num(g.total)}</Num></b>
          <Change now={g.total} before={g.before} testId={`${prefix}-group-${g.key}-change`} />
        </span>
        {g.revenue !== null && <span className="tnum text-[11px] text-text-muted"><Num>{money(g.revenue, currency)}</Num></span>}
        {g.rows.length > 0 && (
          <ul className="flex min-w-0 flex-col gap-1.5 border-t border-border/60 pt-2">
            {g.rows.map((r) => (
              <li key={r.key} data-testid={`${prefix}-source-${r.key}`} className="grid min-w-0 grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center gap-2">
                {r.icon}
                <span className="flex min-w-0 flex-col gap-1">
                  <b className="truncate text-xs" dir="auto" title={r.name}>{r.name}</b>
                  <span className="block h-1.5 overflow-hidden rounded-full bg-surface" dir="ltr"><span className="block h-full rounded-full" style={{ width: `${Math.max(2, (r.orders / top) * 100)}%`, background: r.color }} /></span>
                </span>
                <span className="flex items-center gap-1.5">
                  <Change now={r.orders} before={r.before} testId={`${prefix}-source-${r.key}-change`} />
                  <b className="tnum text-xs text-text-primary"><Num>{num(r.orders)}</Num></b>
                </span>
              </li>
            ))}
          </ul>
        )}
      </li>
    )
  }
  const listed = groups.filter((g) => g.rows.length > 0)
  const bare = groups.filter((g) => g.rows.length === 0)

  // The ring and the groups with no sources under it share the first column, so no card is left half empty beside a long one.
  return (
    <div data-testid={`${prefix}-sources`} className="grid min-w-0 grid-cols-1 items-stretch gap-2 @3xl:grid-cols-[minmax(0,13rem)_minmax(0,1fr)]">
      {/* On a phone the ring comes first and a group with no sources last, after the groups that list theirs. */}
      <ul className="contents @3xl:flex @3xl:min-w-0 @3xl:flex-col @3xl:gap-2">
        <li className="order-first flex list-none justify-center rounded-xl bg-surface-secondary/50 py-3 @3xl:order-none">{donut}</li>
        {bare.map((g) => card(g, true))}
      </ul>
      <ul className={`grid min-w-0 grid-cols-1 items-stretch gap-2 ${listed.length > 1 ? '@xl:grid-cols-2' : ''}`}>{listed.map((g) => card(g))}</ul>
    </div>
  )
}

export interface Versus { key: string; store: number; claimed: number | null; revenue: number | null }

/** A platform's count read against the store: confirmed by the order, indirect within the store's unlinked orders, unconfirmed beyond them. */
export interface Split { key: string; confirmed: number; indirect: number; unconfirmed: number; more: number }

/**
 * STORE-THREE-STATES-001 (Owner 2026-12-22 23:20, «مؤكد او غير مباشر او غير مؤكد، اي لا تنفي ابدا ولا تثبت … ووضع جميع الاحتمالات والمنطق»)
 * — what each platform counts, split in three by what the store can say of it, never by a guess per order:
 * - مؤكد: orders whose own record carries the platform's ad link, up to what the platform counts;
 * - غير مباشر: what it counts beyond them, as long as the store holds that many orders with no ad link at all (coupons, merchant links,
 *   a later direct return) — the shopper may have seen the ad and finished another way;
 * - غير مؤكد: what the platforms count beyond every unlinked order the store holds — the same order counted by more than one platform, a
 *   view with no click, a window longer than the period. Neither proven nor denied. Shared out by each platform's own share of the excess.
 * Where the store confirms more than a platform counted, that is said too («المتجر يؤكد أكثر»).
 */
export function splitClaims(rows: Versus[], pool: number): Split[] {
  const excess = rows.map((r) => (r.claimed === null ? 0 : Math.max(0, r.claimed - r.store)))
  const total = excess.reduce((a, b) => a + b, 0)
  const room = Math.max(0, pool)
  const share = total > room && total > 0 ? room / total : 1

  return rows.map((r, i) => {
    const indirect = Math.round(excess[i] * share)

    return {
      key: r.key,
      confirmed: r.claimed === null ? r.store : Math.min(r.store, r.claimed),
      indirect,
      unconfirmed: excess[i] - indirect,
      more: r.claimed === null ? 0 : Math.max(0, r.store - r.claimed),
    }
  })
}

const HATCH = (c: string) => `repeating-linear-gradient(135deg, color-mix(in srgb, ${c} 70%, transparent) 0 3px, transparent 3px 6px)`
const LIGHT = (c: string) => `color-mix(in srgb, ${c} 32%, transparent)`

/**
 * STORE-BOARD-CLEAR-001 — each platform against the store, on one scale: confirmed (solid, its colour), indirect (the same colour, light),
 * unconfirmed (hatched) and where the store confirms more (green). The head adds the three states up to what the platforms count.
 */
/** What the versus part reads a platform against: the store's orders, or the website's own measured orders. */
export type VersusSide = 'store' | 'site'

const SIDE_WORDS = {
  store: {
    title: ['المنصات مقابل المتجر', 'Platforms against the store'], side: ['المتجر', 'Store'],
    confirmed: ['طلبات يحمل سجلها في المتجر رابط إعلان المنصة', 'Orders whose own record in the store carries the platform’s ad link'],
    indirect: (n: string) => [`طلبات في المتجر بلا رابط إعلان (كوبون، واتساب، رجوع مباشر): شاف أصحابها الإعلان وأكملوا من طريق ثاني — في المتجر ${n} طلبًا منها`, `Orders in the store with no ad link (a coupon, WhatsApp, a later direct return): the shopper saw the ad and finished another way — the store holds ${n} of them`] as const,
    unconfirmed: ['ما تحسبه المنصات فوق كل طلبات المتجر بلا رابط: الطلب نفسه محسوب لأكثر من منصة، أو مشاهدة بلا نقرة، أو نافذة أطول من الفترة — لا يُثبت ولا يُنفى', 'What the platforms count beyond every unlinked order the store holds: one order counted by several platforms, a view with no click, a window longer than the period — neither proven nor denied'],
    more: ['المتجر يؤكد أكثر', 'The store confirms more'],
    moreHint: ['طلبات يؤكد المتجر أنها من إعلان المنصة ولم تحسبها المنصة', 'Orders the store shows came from the platform’s ad and the platform did not count'],
    moreRow: (n: string) => [`المتجر يؤكد ${n} طلب أكثر مما حسبته المنصة`, `The store confirms ${n} more orders than the platform counted`] as const,
  },
  site: {
    title: ['المنصات مقابل الموقع', 'Platforms against the website'], side: ['الموقع', 'Website'],
    confirmed: ['طلبات سجّلها الموقع من زيارات جاءت من إعلان المنصة', 'Orders the website recorded from visits that came from the platform’s ad'],
    indirect: (n: string) => [`طلبات في الموقع بلا مصدر (دخول مباشر أو غير محدد): شاف أصحابها الإعلان ورجعوا للموقع مباشرة — في الموقع ${n} طلبًا منها`, `Orders on the website with no source (a direct visit, or not set): the shopper saw the ad and came back directly — the website holds ${n} of them`] as const,
    unconfirmed: ['ما تحسبه المنصات فوق كل طلبات الموقع بلا مصدر: الطلب نفسه محسوب لأكثر من منصة، أو مشاهدة بلا نقرة، أو نافذة أطول من الفترة، أو زيارة لم يسجّلها الموقع — لا يُثبت ولا يُنفى', 'What the platforms count beyond every source-less order the website holds: one order counted by several platforms, a view with no click, a window longer than the period, or a visit the website did not record — neither proven nor denied'],
    more: ['الموقع يسجّل أكثر', 'The website records more'],
    moreHint: ['طلبات سجّلها الموقع من إعلان المنصة ولم تحسبها المنصة', 'Orders the website recorded from the platform’s ad that the platform did not count'],
    moreRow: (n: string) => [`الموقع يسجّل ${n} طلب أكثر مما حسبته المنصة`, `The website records ${n} more orders than the platform counted`] as const,
  },
} as const

/**
 * STORE-BOARD-CLEAR-001 — each platform against the store (or, SITE-SOURCES-BOARD-001, the website), on one scale: confirmed (solid, its
 * colour), indirect (the same colour, light), unconfirmed (hatched) and where the side records more (green). The head adds the three
 * states up to what the platforms count.
 */
export function PlatformsVersus({ rows, pool, currency, ar, side = 'store', prefix = 'store-trail' }: { rows: Versus[]; pool: number; currency: string | null; ar: boolean; side?: VersusSide; prefix?: string }) {
  const t = T(ar)
  const words = SIDE_WORDS[side]
  const pick = (pair: readonly [string, string]) => (ar ? pair[0] : pair[1])
  if (rows.length === 0) return null
  const splits = splitClaims(rows, pool)
  const sum = (k: keyof Omit<Split, 'key'>) => splits.reduce((a, x) => a + x[k], 0)
  const confirmed = sum('confirmed')
  const indirect = sum('indirect')
  const unconfirmed = sum('unconfirmed')
  const more = sum('more')
  const claimed = rows.some((r) => r.claimed !== null) ? rows.reduce((a, r) => a + (r.claimed ?? 0), 0) : null
  const peak = Math.max(1, ...rows.map((r) => Math.max(r.store, r.claimed ?? 0)))
  const whole = Math.max(1, confirmed + indirect + unconfirmed)
  const states = [
    { key: 'confirmed', label: t('مؤكد', 'Confirmed'), value: confirmed, swatch: { background: 'var(--success)' }, hint: pick(words.confirmed) },
    { key: 'indirect', label: t('غير مباشر', 'Indirect'), value: indirect, swatch: { background: LIGHT('var(--success)') }, hint: pick(words.indirect(num(pool))) },
    { key: 'unconfirmed', label: t('غير مؤكد', 'Unconfirmed'), value: unconfirmed, swatch: { backgroundImage: HATCH('var(--warning)') }, hint: pick(words.unconfirmed) },
  ]

  return (
    <section data-testid={`${prefix}-versus`} className="flex min-w-0 flex-col gap-3 rounded-2xl border border-border bg-surface p-4">
      <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-text-primary"><Scale size={15} aria-hidden className="text-brand-600" />{pick(words.title)}</h3>

      <div className="grid min-w-0 grid-cols-1 items-center gap-3 @3xl:grid-cols-[minmax(0,1fr)_auto]">
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="flex h-3.5 min-w-0 overflow-hidden rounded-full bg-surface-secondary" data-testid={`${prefix}-versus-bar`}>
            {states.filter((x) => x.value > 0).map((x) => <span key={x.key} title={x.hint} className="block h-full" style={{ width: `${(x.value / whole) * 100}%`, ...x.swatch }} />)}
          </span>
          <ul className="flex min-w-0 flex-wrap items-center gap-1.5">
            {states.map((x) => (
              <li key={x.key} data-testid={`${prefix}-versus-${x.key}`} title={x.hint} className="inline-flex items-center gap-1.5 rounded-full bg-surface-secondary/60 px-2.5 py-1 text-xs font-semibold text-text-secondary">
                <span aria-hidden className="h-2.5 w-4 rounded-sm" style={x.swatch} />{x.label}<b className="tnum text-text-primary"><Num>{num(x.value)}</Num></b>
              </li>
            ))}
            {more > 0 && (
              <li data-testid={`${prefix}-versus-more`} title={pick(words.moreHint)} className="inline-flex items-center gap-1.5 rounded-full bg-success/10 px-2.5 py-1 text-xs font-semibold text-success">
                <ShieldCheck size={14} aria-hidden />{pick(words.more)}<b className="tnum"><Num>{num(more)}</Num></b>
              </li>
            )}
          </ul>
        </div>
        {claimed !== null && (
          <span data-testid={`${prefix}-versus-claimed`} className="flex items-baseline gap-1.5 self-start justify-self-start text-xs text-text-muted @3xl:justify-self-end">
            {t('تحسبه المنصات', 'Platforms count')}<b className="tnum text-lg font-extrabold text-text-primary"><Num>{num(claimed)}</Num></b>
          </span>
        )}
      </div>

      <ul className="flex min-w-0 flex-col gap-2.5 border-t border-border/60 pt-3">
        {rows.map((r, i) => {
          const color = platformColor(r.key)
          const x = splits[i]
          const w = (n: number) => `${(n / peak) * 100}%`

          return (
            <li key={r.key} data-testid={`${prefix}-platform-${r.key}`} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 @xl:grid-cols-[minmax(0,8.5rem)_minmax(0,1fr)_auto]">
              <span className="flex min-w-0 items-center gap-2">
                <ProviderMark provider={r.key} size={18} bare />
                <span className="flex min-w-0 flex-col leading-tight">
                  <b className="truncate text-xs">{providerLabel(r.key, ar ? 'ar' : 'en')}</b>
                  {r.revenue !== null && <span className="tnum truncate text-[11px] text-text-muted"><Num>{money(r.revenue, currency)}</Num></span>}
                </span>
              </span>
              <span className="order-last col-span-2 flex h-3 min-w-0 overflow-hidden rounded-full bg-surface-secondary @xl:order-none @xl:col-span-1">
                <span title={t(`مؤكد ${num(x.confirmed)}`, `Confirmed ${num(x.confirmed)}`)} className="block h-full" style={{ width: w(x.confirmed), background: color }} />
                {x.indirect > 0 && <span data-testid={`${prefix}-platform-${r.key}-indirect`} title={t(`غير مباشر ${num(x.indirect)}`, `Indirect ${num(x.indirect)}`)} className="block h-full" style={{ width: w(x.indirect), background: LIGHT(color) }} />}
                {x.unconfirmed > 0 && <span data-testid={`${prefix}-platform-${r.key}-unconfirmed`} title={t(`غير مؤكد ${num(x.unconfirmed)}`, `Unconfirmed ${num(x.unconfirmed)}`)} className="block h-full" style={{ width: w(x.unconfirmed), backgroundImage: HATCH(color) }} />}
                {x.more > 0 && <span data-testid={`${prefix}-platform-${r.key}-more`} title={pick(words.moreRow(num(x.more)))} className="block h-full bg-success" style={{ width: w(x.more) }} />}
              </span>
              <span className="flex items-center gap-3 text-end">
                <span className="flex flex-col leading-tight">
                  <b className="tnum text-sm" style={{ color }}><Num>{num(r.store)}</Num></b>
                  <span className="text-[10px] text-text-muted">{pick(words.side)}</span>
                </span>
                <span className="flex flex-col leading-tight">
                  <b className="tnum text-sm text-text-primary"><Num>{r.claimed === null ? '—' : num(r.claimed)}</Num></b>
                  <span className="text-[10px] text-text-muted">{t('المنصة', 'Platform')}</span>
                </span>
              </span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/**
 * STORE-TRAIL-PARTS-001 — which parts that name platforms the board draws: a report draws what its sections sent, the analytics tab what
 * its reader switched on. The store's own totals and its sources by group are always drawn.
 */
export interface TrailShow { platforms?: boolean; versus?: boolean }

export default function StoreTrailBoard({ data, ar, show = {}, onToggle }: { data: StoreTrailPayload | undefined; ar: boolean; compare?: ThreeSourcesPayload | null; spend?: TrailSpend | null; show?: TrailShow; onToggle?: (part: keyof TrailShow) => void }) {
  const [active, setActive] = useState<string | null>(null)
  if (!data || data.state !== 'ready' || !data.tiers) return null

  const t = T(ar)
  const cur = data.currency
  const prev = data.previous ?? null
  const others = data.others ?? []
  const othersTotal = others.reduce((a, o) => a + o.orders, 0)
  const known = data.tiers.confirmed.orders + data.tiers.partial.orders
  const knownRevenue = data.tiers.confirmed.revenue === null && data.tiers.partial.revenue === null ? null : (data.tiers.confirmed.revenue ?? 0) + (data.tiers.partial.revenue ?? 0)
  const contested = data.tiers.contested.orders
  const unknown = Math.max(0, data.tiers.unknown.orders - othersTotal)
  const othersRevenue = others.reduce((a, o) => a + (o.revenue ?? 0), 0)
  const unknownRevenue = data.tiers.unknown.revenue === null ? null : Math.max(0, data.tiers.unknown.revenue - othersRevenue)
  const tierList = [data.tiers.confirmed, data.tiers.partial, data.tiers.contested, data.tiers.unknown]
  const totalRevenue = tierList.every((x) => x.revenue === null) ? null : tierList.reduce((a, x) => a + (x.revenue ?? 0), 0)
  const showPlatforms = show.platforms !== false
  const showVersus = show.versus !== false
  const prevOf = (k: string) => prev?.platforms?.find((p) => canonicalPlatform(p.platform) === k)?.orders ?? null
  const prevAds = prev ? (prev.ads ?? (prev.platforms ? prev.platforms.reduce((a, p) => a + p.orders, 0) : null)) : null
  const claimOf = (k: string): number | null => {
    const d = data.differences.find((x) => canonicalPlatform(x.platform) === k)
    return d ? d.claimed : null
  }

  // Every platform the store confirms OR that counts orders: a platform with orders and no trace in the store is still a row.
  const keys = [...new Set([...data.platforms.filter((p) => p.orders > 0).map((p) => canonicalPlatform(p.platform)), ...data.differences.filter((d) => d.claimed > 0).map((d) => canonicalPlatform(d.platform))])]
  const versus: Versus[] = keys.map((k) => {
    const p = data.platforms.find((x) => canonicalPlatform(x.platform) === k)
    return { key: k, store: p?.orders ?? 0, claimed: claimOf(k), revenue: p?.revenue ?? null }
  }).sort((a, b) => Math.max(b.store, b.claimed ?? 0) - Math.max(a.store, a.claimed ?? 0))

  const adRows: Source[] = [
    ...data.platforms.filter((p) => p.orders > 0).map((p) => {
      const k = canonicalPlatform(p.platform)
      return { key: k, name: providerLabel(k, ar ? 'ar' : 'en'), orders: p.orders, revenue: p.revenue, color: platformColor(k), icon: <ProviderMark provider={k} size={18} bare />, before: prevOf(k) }
    }),
    ...(contested > 0 ? [{ key: 'contested', name: t('مشترك بين منصتين', 'Shared by two platforms'), orders: contested, revenue: data.tiers.contested.revenue, color: 'var(--warning)', icon: <ShieldAlert size={16} aria-hidden className="text-warning" /> }] : []),
  ].sort((a, b) => b.orders - a.orders)
  const otherRows: Source[] = others.map((o) => {
    const I = OTHER_ICON[o.kind as keyof typeof OTHER_ICON] ?? Link2
    return { key: `other-${o.key}`, name: otherName(o, ar), orders: o.orders, revenue: o.revenue, color: 'var(--purple)', icon: <I size={16} aria-hidden className="text-purple" /> }
  }).sort((a, b) => b.orders - a.orders)
  const groups: SourceGroup[] = [
    { key: 'ads' as const, label: t('من الإعلانات', 'From ads'), icon: <ShieldCheck size={14} aria-hidden className="text-success" />, color: 'var(--success)', total: known + contested,
      revenue: knownRevenue === null && data.tiers.contested.revenue === null ? null : (knownRevenue ?? 0) + (data.tiers.contested.revenue ?? 0), before: prevAds, rows: showPlatforms ? adRows : [] },
    { key: 'others' as const, label: t('تكامل تسويقي', 'Integrated marketing'), icon: <Layers size={14} aria-hidden className="text-purple" />, color: 'var(--purple)', total: othersTotal, revenue: othersTotal > 0 ? othersRevenue : null, before: prev?.others, rows: otherRows },
    { key: 'unknown' as const, label: t('غير مباشر', 'Indirect'), icon: <Route size={14} aria-hidden className="text-text-muted" />, color: 'var(--text-secondary)', total: unknown, revenue: unknownRevenue, before: prev?.unknown, rows: [] },
  ].filter((g) => g.total > 0)

  // STORE-READ-COMPLETE-001 — said only when the store holds orders on the days read that have not reached the board yet.
  const readRate = data.read && data.read.reported > 0 ? Math.min(1, data.read.stored / data.read.reported) : null

  return (
    <section data-testid="store-trail" className="@container flex min-w-0 flex-col gap-3">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-extrabold text-text-primary"><Route size={15} aria-hidden />{t('مصادر الطلبات الحقيقية', 'Real order sources')}</h3>
        {/* STORE-TRAIL-PARTS-001 — on the analytics tab the reader shows or hides each part that names platforms; a report has its own switches. */}
        {onToggle && (
          <span role="group" aria-label={t('الأجزاء', 'Parts')} className="flex flex-wrap items-center gap-1.5">
            {([['platforms', t('حسب المنصة', 'By platform'), showPlatforms], ['versus', t('المنصات مقابل المتجر', 'Platforms against the store'), showVersus]] as const).map(([k, label, on]) => (
              <button key={k} type="button" aria-pressed={on} data-testid={`store-trail-toggle-${k}`} onClick={() => onToggle(k)}
                className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold ${on ? 'border-border text-text-primary' : 'border-dashed border-border text-text-muted'}`}>
                {on ? <Eye size={14} aria-hidden /> : <EyeOff size={14} aria-hidden />}{label}
              </button>
            ))}
          </span>
        )}
        {data.read && readRate !== null && readRate < 0.98 && (
          <span data-testid="store-trail-read" title={t(`المتجر يقول ${num(data.read.reported)} طلب في ${daysWord(data.read.days, 'ar')} مقروءة، ووصل منها ${num(data.read.stored)}`, `The store says ${num(data.read.reported)} orders over ${daysWord(data.read.days, 'en')} read; ${num(data.read.stored)} of them arrived`)}
            className="inline-flex items-center gap-1.5 rounded-full bg-warning/10 px-2.5 py-1 text-xs font-semibold text-warning">
            <DatabaseZap size={14} aria-hidden />{t('قيد القراءة من المتجر', 'Still reading from the store')}<b className="tnum"><Num>{percent(readRate, 0)}</Num></b>
          </span>
        )}
      </div>

      <StoreStrip testId="store-trail-tiers" icon={<Route size={18} aria-hidden />} cells={[
        { testId: 'store-trail-tier-total', label: t('طلبات المتجر', 'Store orders'), value: num(data.orders), foot: money(totalRevenue, cur), delta: <Change now={data.orders} before={prev?.orders} testId="store-trail-total-change" /> },
        { testId: 'store-trail-tier-known', label: t('من الإعلانات', 'From ads'), value: num(known + contested), foot: `${percent(data.orders > 0 ? (known + contested) / data.orders : null, 0)} · ${money(knownRevenue, cur)}`, delta: <Change now={known + contested} before={prevAds} /> },
        { testId: 'store-trail-tier-others', label: t('تكامل تسويقي', 'Integrated marketing'), value: num(othersTotal), foot: `${percent(data.orders > 0 ? othersTotal / data.orders : null, 0)} · ${money(othersTotal > 0 ? othersRevenue : null, cur)}`, delta: <Change now={othersTotal} before={prev?.others} /> },
        { testId: 'store-trail-tier-unknown', label: t('غير مباشر', 'Indirect'), value: num(unknown), foot: `${percent(data.orders > 0 ? unknown / data.orders : null, 0)} · ${money(unknownRevenue, cur)}`, delta: <Change now={unknown} before={prev?.unknown} /> },
      ]} />

      <section data-testid="store-trail-sources-card" className="min-w-0 rounded-2xl border border-border bg-surface p-4">
        <h3 className="mb-3 truncate text-sm font-extrabold text-text-primary">{t('من وين جت الطلبات', 'Where the orders came from')}</h3>
        <SourceGroups groups={groups} total={data.orders} currency={cur} active={active} onActive={setActive}
          donut={<Donut testId="store-trail-donut" active={active} onActive={setActive} size="h-32 w-32" total={num(data.orders)} totalLabel={t('طلب', 'orders')}
            parts={groups.map((g) => ({ key: g.key, label: g.label, value: g.total, color: g.key === 'unknown' ? 'var(--text-muted)' : g.color }))} />} />
      </section>

      {showVersus && <PlatformsVersus rows={versus} pool={data.tiers.unknown.orders} currency={cur} ar={ar} />}
    </section>
  )
}
