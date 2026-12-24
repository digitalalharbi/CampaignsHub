import { useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, CalendarClock, ChevronDown, Copy, DatabaseZap, Eye, Globe, Layers, Link2, Megaphone, MessageCircle, Route, Scale, ShieldAlert, ShieldCheck, ShoppingBag, Sparkles, Store, Ticket } from 'lucide-react'
import { Num } from '@/components/ui/Num'
import { ProviderMark } from '@/components/ProviderMark'
import { StoreMark, storeKey } from '@/components/brand/StoreMark'
import { canonicalPlatform } from '@/lib/platforms'
import { platformColor } from '@/lib/colors'
import { providerLabel } from '@/features/campaigns/labels'
import { num, percent, wholeMoney } from './format'
import { Donut } from './StoreDonut'
import { StoreStrip } from './StoreStrips'
import { sourceWord } from './storeSourceWords'
import { days as daysWord } from '@/lib/counted'
import { StorePlatformDetails, type DetailRow } from './StorePlatformDetails'
import type { AdsTotals, StoreTrailPayload, ThreeSourcesPayload, TrailOther } from './storeAnalyticsApi'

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

export interface SourceGroup { key: 'ads' | 'others' | 'unknown'; label: string; icon: ReactNode; color: string; total: number; revenue: number | null; before: number | null | undefined; rows: Source[]; marks?: string[] }

/** One fact of a row's details: a label above its figure, the same size everywhere. */
export function Fact({ label, value, testId, tone }: { label: string; value: ReactNode; testId?: string; tone?: string }) {
  return (
    <span data-testid={testId} className="flex min-w-0 flex-col gap-0.5 rounded-lg bg-surface px-2.5 py-1.5">
      <span className="truncate text-[10px] font-semibold text-text-muted">{label}</span>
      <b className="tnum truncate text-xs text-text-primary" style={tone ? { color: tone } : undefined}><Num>{value}</Num></b>
    </span>
  )
}

/**
 * STORE-SOURCES-PARALLEL-001 (Owner 2026-12-23 11:33, «الجداول خلها متوازيه ومتناسقة … اضيف فيها تفاصيل سحب للاسفل والخط الجانبي يكون
 * ابداعي») — every source row is the same grid in every card: its mark on a side rail in the group's colour, its name and bar, a fixed slot
 * for the change (empty or not) and a fixed slot for the count, so the bars start and end on one line across rows and cards. A row opens
 * downwards to its details: orders, share of its group and of the store, sales, average order, and the window before.
 */
export function SourceRow({ r, prefix, top, groupTotal, total, currency, color, ar, open, onToggle, extra }: {
  r: Source; prefix: string; top: number; groupTotal: number; total: number; currency: string | null; color: string; ar: boolean; open: boolean; onToggle: () => void; extra?: ReactNode
}) {
  const t = T(ar)
  const aov = r.revenue !== null && r.orders > 0 ? r.revenue / r.orders : null
  const change = r.before !== null && r.before !== undefined && r.before > 0 ? r.orders - r.before : null

  return (
    <li data-testid={`${prefix}-source-${r.key}`} className="relative list-none">
      <button type="button" aria-expanded={open} data-testid={`${prefix}-source-${r.key}-toggle`} onClick={onToggle}
        className={`grid w-full min-w-0 grid-cols-[1.5rem_minmax(0,1fr)_3.25rem_3.25rem_0.875rem] items-center gap-2 rounded-lg py-1 text-start transition-colors hover:bg-surface/70 ${open ? 'bg-surface/70' : ''}`}>
        <span className="relative z-[1] flex h-6 w-6 items-center justify-center rounded-full border bg-surface" style={{ borderColor: `color-mix(in srgb, ${color} 45%, transparent)` }}>{r.icon}</span>
        <span className="flex min-w-0 flex-col gap-1">
          {/* A Latin name keeps its own direction (its ellipsis at its end) and sits on the same side as every other name. */}
          {/* REPORT-PHONE-FIT-001 — on a phone «Waqe3 channel» read «Waqe3 cha…»: the name takes a second line rather than being cut. */}
          <b dir="auto" className={`line-clamp-2 break-words text-xs ${ar ? 'text-right' : 'text-left'}`} title={r.name}>{r.name}</b>
          <span dir="ltr" className="block h-1.5 overflow-hidden rounded-full bg-surface"><span className="block h-full rounded-full" style={{ width: `${Math.max(2, (r.orders / top) * 100)}%`, background: r.color }} /></span>
        </span>
        <span className="flex justify-end"><Change now={r.orders} before={r.before} testId={`${prefix}-source-${r.key}-change`} /></span>
        <b className="tnum text-end text-xs text-text-primary"><Num>{num(r.orders)}</Num></b>
        <ChevronDown size={14} aria-hidden className={`text-text-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div data-testid={`${prefix}-source-${r.key}-details`} className="ms-8 mt-1 grid min-w-0 grid-cols-2 gap-1.5 rounded-xl border-s-2 bg-surface-secondary/60 p-2 @xl:grid-cols-3" style={{ borderColor: color }}>
          <Fact label={t('الطلبات', 'Orders')} value={num(r.orders)} />
          <Fact label={t('من المجموعة', 'Of its group')} value={percent(groupTotal > 0 ? r.orders / groupTotal : null, 1)} />
          <Fact label={t('من كل الطلبات', 'Of all orders')} value={percent(total > 0 ? r.orders / total : null, 1)} />
          <Fact label={t('المبيعات', 'Sales')} value={money(r.revenue, currency)} />
          <Fact label={t('متوسط السلة', 'Average order')} value={money(aov, currency)} />
          <Fact label={t('الفترة السابقة', 'Window before')} value={r.before === null || r.before === undefined ? '—' : `${num(r.before)}${change === null ? '' : ` (${change >= 0 ? '+' : '−'}${num(Math.abs(change))})`}`}
            tone={change === null ? undefined : change >= 0 ? 'var(--success)' : 'var(--danger)'} />
          {extra}
        </div>
      )}
    </li>
  )
}

/**
 * STORE-SOURCES-GROUPS-001 (Owner 2026-12-22 22:28, «"من وين جت الطلبات" غير متناسق مع هذا الجزء … تحرى الدقة 100%») — the store's orders
 * in the same three groups, colours and words as the strip and the matching: «من الإعلانات», «تكامل تسويقي», «غير مباشر». Each group a
 * card with its total and its sources ranked under it; the three add up to the store's orders.
 */
export function SourceGroups({ groups, total, currency, active, onActive, donut, prefix = 'store-trail', ar = true }: { groups: SourceGroup[]; total: number; currency: string | null; active: string | null; onActive: (k: string | null) => void; donut: ReactNode; prefix?: string; ar?: boolean }) {
  const [open, setOpen] = useState<string | null>(null)
  const card = (g: SourceGroup, wide = false) => {
    const top = Math.max(1, ...g.rows.map((r) => r.orders))

    return (
      <li key={g.key} data-testid={`${prefix}-group-${g.key}`} onMouseEnter={() => onActive(g.key)} onMouseLeave={() => onActive(null)}
        className={`relative flex min-w-0 list-none flex-col gap-2 overflow-hidden rounded-xl bg-surface-secondary/50 py-2.5 pe-3 ps-4 transition-opacity ${active && active !== g.key ? 'opacity-50' : ''}`}>
        {/* The side line: the group's colour running down the card's start, fading as it goes. */}
        <span aria-hidden className="absolute inset-y-0 start-0 w-1" style={{ background: `linear-gradient(to bottom, ${g.color}, color-mix(in srgb, ${g.color} 10%, transparent))` }} />
        <span className="flex min-w-0 items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-text-secondary">{g.icon}<span className="truncate">{g.label}</span></span>
          <span className="tnum text-[11px] text-text-muted"><Num>{percent(total > 0 ? g.total / total : null, 0)}</Num></span>
        </span>
        <span className="flex min-w-0 items-end justify-between gap-2">
          <b className="tnum text-lg font-extrabold leading-tight" style={{ color: g.color }}><Num>{num(g.total)}</Num></b>
          <Change now={g.total} before={g.before} testId={`${prefix}-group-${g.key}-change`} />
        </span>
        {g.revenue !== null && <span className="tnum text-[11px] text-text-muted"><Num>{money(g.revenue, currency)}</Num></span>}
        {g.marks && g.marks.length > 0 && (
          <span data-testid={`${prefix}-group-${g.key}-marks`} className="flex items-center" title={g.marks.map((k) => providerLabel(k, ar ? 'ar' : 'en')).join(' · ')}>
            {g.marks.slice(0, 7).map((k, i) => <span key={k} className={`flex h-6 w-6 items-center justify-center rounded-full border border-border bg-surface ${i ? '-ms-1.5' : ''}`}><ProviderMark provider={k} size={13} bare /></span>)}
          </span>
        )}
        {g.rows.length > 0 && (
          <div className={`grid min-w-0 grid-cols-1 gap-x-6 border-t border-border/60 pt-2 ${wide ? '@3xl:grid-cols-2' : ''}`}>
            {(wide ? [g.rows.slice(0, Math.ceil(g.rows.length / 2)), g.rows.slice(Math.ceil(g.rows.length / 2))] : [g.rows]).filter((c) => c.length > 0).map((col, ci) => (
              <ul key={ci} className="relative flex min-w-0 flex-col gap-0.5">
                {/* The rail the rows hang from, in the group's colour. */}
                <span aria-hidden className="absolute bottom-3 top-3 start-[0.71875rem] w-0.5 rounded-full" style={{ background: `linear-gradient(to bottom, color-mix(in srgb, ${g.color} 55%, transparent), transparent)` }} />
                {col.map((r) => (
                  <SourceRow key={r.key} r={r} prefix={prefix} top={top} groupTotal={g.total} total={total} currency={currency} color={g.color} ar={ar}
                    open={open === r.key} onToggle={() => setOpen((o) => (o === r.key ? null : r.key))} />
                ))}
              </ul>
            ))}
          </div>
        )}
      </li>
    )
  }
  const listed = groups.filter((g) => g.rows.length > 0)
  const bare = groups.filter((g) => g.rows.length === 0)
  // STORE-SOURCES-PARALLEL-001 — no card is stretched over empty space: the ring and the groups with no sources under them sit side by
  // side in one row of equal cards; a group that lists its sources runs the whole width under them, its rows in two columns when it is
  // the only one, so the board has no hollow column beside a long list.
  const wide = listed.length === 1

  return (
    <div data-testid={`${prefix}-sources`} className="flex min-w-0 flex-col gap-2">
      <ul className={`grid min-w-0 grid-cols-1 items-stretch gap-2 ${bare.length === 0 ? '' : bare.length === 1 ? '@xl:grid-cols-[minmax(0,13rem)_minmax(0,1fr)]' : '@xl:grid-cols-2 @3xl:grid-cols-[minmax(0,13rem)_repeat(2,minmax(0,1fr))]'}`}>
        <li className={`flex list-none justify-center rounded-xl bg-surface-secondary/50 py-3 ${bare.length > 1 ? '@xl:col-span-2 @3xl:col-span-1' : ''}`}>{donut}</li>
        {bare.map((g) => card(g))}
      </ul>
      {listed.length > 0 && <ul className={`grid min-w-0 grid-cols-1 items-stretch gap-2 ${listed.length > 1 ? '@xl:grid-cols-2' : ''}`}>{listed.map((g) => card(g, wide))}</ul>}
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
 * STORE-ADS-TOTALS-001 (Owner 2026-12-23 10:15, «المطلوب في التقارير يكون الاجماليات! المنصات اي الاعلانات كلها مقابل المتجر وبشكل ابداعي
 * احترافي»; 10:26 «ايقونات المنصات وايقونة سلة او زد … بحجم متناسق جدا») — every ad platform's count added up, facing the store's own
 * orders. Two poles of the same size (the platforms that counted, as their marks; the store, as its own mark), a ring between them that
 * gives the ads' share of the store's orders as a range — what the store confirms, up to what it holds with no ad link — and two bars on
 * one scale: the ads' count in its three states over the store's orders in their three groups, the confirmed part bridged between them.
 * No platform's own figure, no return, no verdict: the range is the honest answer, neither proven nor denied beyond it.
 */
function Ring({ low, high }: { low: number; high: number }) {
  const r = 46
  const c = 2 * Math.PI * r
  const a = Math.max(0, Math.min(1, low)) * c
  const b = Math.max(0, Math.min(1, high) - Math.min(1, low)) * c

  return (
    <svg viewBox="0 0 120 120" className="h-32 w-32 -rotate-90" aria-hidden>
      <circle cx="60" cy="60" r={r} fill="none" stroke="var(--surface-secondary)" strokeWidth="12" />
      <circle cx="60" cy="60" r={r} fill="none" stroke="var(--success)" strokeWidth="12" strokeDasharray={`${a} ${c - a}`} strokeLinecap="butt" />
      {b > 0 && <circle cx="60" cy="60" r={r} fill="none" stroke={LIGHT('var(--success)')} strokeWidth="12" strokeDasharray={`${b} ${c - b}`} strokeDashoffset={-a} />}
    </svg>
  )
}

function Pole({ testId, mark, label, value, foot, delta }: { testId: string; mark: ReactNode; label: string; value: number | null; foot?: string | null; delta?: ReactNode }) {
  return (
    <div data-testid={testId} className="flex min-w-0 flex-col items-center gap-2 rounded-xl bg-surface-secondary/50 px-3 py-4 text-center">
      <span className="flex h-9 items-center justify-center">{mark}</span>
      <span className="text-xs font-semibold text-text-muted">{label}</span>
      <span className="flex items-center gap-1.5"><b className="tnum text-xl font-extrabold leading-none text-text-primary"><Num>{value === null ? '—' : num(value)}</Num></b>{delta}</span>
      {foot && <span className="tnum text-[11px] text-text-muted"><Num>{foot}</Num></span>}
    </div>
  )
}

const platformsWord = (n: number, ar: boolean) => (ar ? (n === 1 ? 'منصة واحدة' : n === 2 ? 'منصتان' : n <= 10 ? `${num(n)} منصات` : `${num(n)} منصة`) : `${num(n)} ${n === 1 ? 'platform' : 'platforms'}`)

/** A mark in a round frame, every one the same size, so the platforms and the store read as peers. */
const Disc = ({ children, first = false }: { children: ReactNode; first?: boolean }) => (
  <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-surface ${first ? '' : '-ms-2.5'}`}>{children}</span>
)

export function AdsVersusStore({ ads, data, ar, words = SIDE_WORDS.store, prefix = 'store-trail', why = true }: { why?: boolean; ads: AdsTotals; data: StoreTrailPayload; ar: boolean; words?: (typeof SIDE_WORDS)['store']; prefix?: string }) {
  const t = T(ar)
  const pick = (pair: readonly [string, string]) => (ar ? pair[0] : pair[1])
  if (ads.claimed === null || data.orders <= 0) return null
  const cur = data.currency
  const others = (data.others ?? []).reduce((a, o) => a + o.orders, 0)
  const fromAds = data.tiers.confirmed.orders + data.tiers.partial.orders + data.tiers.contested.orders
  const unlinked = Math.max(0, data.orders - fromAds)
  const indirectStore = Math.max(0, unlinked - others)
  const low = fromAds / data.orders
  const high = Math.min(1, (fromAds + ads.indirect) / data.orders)
  const scale = Math.max(1, ads.claimed, data.orders)
  const w = (n: number) => `${(Math.max(0, n) / scale) * 100}%`
  const tiers = [data.tiers.confirmed, data.tiers.partial, data.tiers.contested, data.tiers.unknown]
  const storeRevenue = tiers.every((x) => x.revenue === null) ? null : tiers.reduce((a, x) => a + (x.revenue ?? 0), 0)
  // STORE-MARKS-001 (Owner 10:42, «اذا كان المصدر سلة حط شعار سلة بس واذا زد حط شعار زد بس») — the marks of the stores the orders came from, and only those.
  const stores = [...new Set((data.stores ?? []).map((k) => storeKey(k)).filter((k): k is NonNullable<ReturnType<typeof storeKey>> => k !== null))]
  const store = stores.length === 1 ? stores[0] : null
  const marks = ads.platforms.slice(0, 7)
  const prevAds = data.previous ? (data.previous.ads ?? null) : null

  const adStates = [
    { key: 'confirmed', label: t('مؤكد', 'Confirmed'), value: ads.confirmed, style: { background: 'var(--success)' }, hint: pick(words.confirmed) },
    { key: 'indirect', label: t('غير مباشر', 'Indirect'), value: ads.indirect, style: { background: LIGHT('var(--success)') }, hint: pick(words.indirect(num(unlinked))) },
    { key: 'unconfirmed', label: t('غير مؤكد', 'Unconfirmed'), value: ads.unconfirmed, style: { backgroundImage: HATCH('var(--warning)') }, hint: pick(words.unconfirmed) },
  ]
  const storeParts = [
    { key: 'ads', label: t('من الإعلانات', 'From ads'), value: fromAds, style: { background: 'var(--success)' } },
    { key: 'others', label: t('تكامل تسويقي', 'Integrated marketing'), value: others, style: { background: 'var(--purple)' } },
    { key: 'indirect', label: t('غير مباشر', 'Indirect'), value: indirectStore, style: { background: 'var(--text-muted)', opacity: 0.45 } },
  ]
  const Bar = ({ testId, icon, label, parts, total }: { testId: string; icon: ReactNode; label: string; parts: Array<{ key: string; label: string; value: number; style: React.CSSProperties; hint?: string }>; total: number }) => (
    <div data-testid={testId} className="grid min-w-0 grid-cols-[minmax(0,5.5rem)_minmax(0,1fr)_auto] items-center gap-2">
      <span className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-text-secondary">{icon}<span className="truncate">{label}</span></span>
      <span className="flex h-4 min-w-0 overflow-hidden rounded-full bg-surface-secondary">
        {parts.filter((x) => x.value > 0).map((x) => <span key={x.key} data-testid={`${testId}-${x.key}`} title={x.hint ?? `${x.label} ${num(x.value)}`} className="block h-full" style={{ width: w(x.value), ...x.style }} />)}
      </span>
      <b className="tnum w-14 text-end text-sm text-text-primary"><Num>{num(total)}</Num></b>
    </div>
  )

  return (
    <section data-testid={`${prefix}-totals`} className="@container flex min-w-0 flex-col gap-4 rounded-2xl border border-border bg-surface p-4">
      <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-text-primary"><Scale size={15} aria-hidden className="text-brand-600" />{t('الإعلانات كلها مقابل المتجر', 'All ads against the store')}</h3>

      <div className="grid min-w-0 grid-cols-2 items-stretch gap-2 @2xl:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <Pole testId={`${prefix}-totals-ads`} label={t('تحسبه الإعلانات', 'Ads count')} value={ads.claimed}
          foot={platformsWord(ads.platforms.length, ar)}
          mark={<span className="flex items-center" title={ads.platforms.map((k) => providerLabel(k, ar ? 'ar' : 'en')).join(' · ')}>{marks.map((k, i) => <Disc key={k} first={i === 0}><ProviderMark provider={k} size={18} bare /></Disc>)}</span>} />
        <div data-testid={`${prefix}-totals-share`} className="order-last col-span-2 flex min-w-0 flex-col items-center justify-center gap-1 @2xl:order-none @2xl:col-span-1 @2xl:px-2">
          <span className="relative flex items-center justify-center">
            <Ring low={low} high={high} />
            <span className="absolute flex flex-col items-center leading-tight">
              <b className="tnum text-[15px] font-extrabold text-text-primary"><Num>{high - low >= 0.005 ? `${percent(low, 0)}–${percent(high, 0)}` : percent(low, 0)}</Num></b>
              <span className="text-[10px] text-text-muted">{t('من طلبات المتجر', 'of store orders')}</span>
            </span>
          </span>
          <span className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-[11px] text-text-muted">
            <span className="inline-flex items-center gap-1"><span aria-hidden className="h-2 w-2 rounded-full bg-success" />{t('مؤكد', 'Confirmed')}</span>
            {high - low >= 0.005 && <span className="inline-flex items-center gap-1"><span aria-hidden className="h-2 w-2 rounded-full" style={{ background: LIGHT('var(--success)') }} />{t('مع غير المباشر', 'With indirect')}</span>}
          </span>
        </div>
        <Pole testId={`${prefix}-totals-store`} label={t('سجّله المتجر', 'The store recorded')} value={data.orders} foot={money(storeRevenue, cur)}
          delta={<Change now={data.orders} before={data.previous?.orders} testId={`${prefix}-totals-store-change`} />}
          mark={store ? <span className="flex items-center gap-2"><Disc first><StoreMark store={store} size={18} /></Disc><StoreMark store={store} variant="word" size={22} /></span>
            : stores.length > 1 ? <span className="flex items-center">{stores.map((k, i) => <Disc key={k} first={i === 0}><StoreMark store={k} size={18} /></Disc>)}</span>
              : <Disc first><Store size={18} aria-hidden className="text-text-secondary" /></Disc>} />
      </div>

      {/* The two bars on one scale; a dashed line runs through both where the confirmed part ends, the orders both sides name. */}
      <div className="relative flex min-w-0 flex-col gap-2.5">
        <Bar testId={`${prefix}-totals-bar-ads`} icon={<Megaphone size={14} aria-hidden />} label={t('الإعلانات', 'Ads')} parts={adStates} total={ads.claimed} />
        <Bar testId={`${prefix}-totals-bar-store`} icon={store ? <StoreMark store={store} size={14} /> : <Store size={14} aria-hidden />} label={t('المتجر', 'Store')} parts={storeParts} total={data.orders} />
        <span aria-hidden className="pointer-events-none absolute inset-y-0 grid w-full grid-cols-[minmax(0,5.5rem)_minmax(0,1fr)_auto] gap-2">
          <span />
          <span className="relative min-w-0"><span className="absolute -inset-y-1 border-s-2 border-dashed border-success" style={{ insetInlineStart: w(Math.min(ads.confirmed, fromAds)) }} /></span>
          <span className="w-14" />
        </span>
      </div>

      <ul className="flex min-w-0 flex-wrap items-center gap-1.5">
        {adStates.map((x) => (
          <li key={x.key} data-testid={`${prefix}-totals-${x.key}`} title={x.hint} className="inline-flex items-center gap-1.5 rounded-full bg-surface-secondary/60 px-2.5 py-1 text-xs font-semibold text-text-secondary">
            <span aria-hidden className="h-2.5 w-4 rounded-sm" style={x.style} />{x.label}<b className="tnum text-text-primary"><Num>{num(x.value)}</Num></b>
          </li>
        ))}
        {ads.more > 0 && (
          <li data-testid={`${prefix}-totals-more`} title={pick(words.moreHint)} className="inline-flex items-center gap-1.5 rounded-full bg-success/10 px-2.5 py-1 text-xs font-semibold text-success">
            <ShieldCheck size={14} aria-hidden />{pick(words.more)}<b className="tnum"><Num>{num(ads.more)}</Num></b>
          </li>
        )}
        {prevAds !== null && <li className="inline-flex items-center gap-1.5 rounded-full bg-surface-secondary/60 px-2.5 py-1 text-xs font-semibold text-text-secondary">{t('من الإعلانات', 'From ads')}<b className="tnum text-text-primary"><Num>{num(fromAds)}</Num></b><Change now={fromAds} before={prevAds} /></li>}
      </ul>

      {why && <WhyGap ar={ar} platforms={ads.platforms} store={store ?? stores[0] ?? null} coupon={(data.others ?? []).some((o) => o.kind === 'coupon')} prefix={prefix} />}
    </section>
  )
}

/**
 * STORE-WHY-GAP-001 (Owner 2026-12-23 10:43, «وليش الفرق! … توضح بشكل ابداعي الاتربيوشن … شاهد الاعلان مثلا عند مشهور او مؤثر وتكرر
 * الاعلان الى 28 يوم ثم اشترى») — why the ads count more than the store links to them, drawn as one shopper's journey rather than said:
 * an influencer first, then the platforms that counted (their own marks) showing the ad again over the days, then a coupon or a direct
 * return, then one order in the store. Every platform that showed the ad inside its window counts that order; the store records it once.
 * It is an example of the path, labelled as one, built from this report's own platforms and the store's own mark; it states no figure.
 */
function WhyGap({ ar, platforms, store, coupon, prefix }: { ar: boolean; platforms: string[]; store: string | null; coupon: boolean; prefix: string }) {
  const t = T(ar)
  const seen = platforms.slice(0, 3)
  const day = (n: number) => t(`يوم ${num(n)}`, `Day ${num(n)}`)
  const steps: Array<{ key: string; mark: ReactNode; label: string; when: string; tone?: 'ad' | 'store' }> = [
    { key: 'influencer', mark: <Sparkles size={16} aria-hidden className="text-purple" />, label: t('مؤثر', 'Influencer'), when: day(1) },
    ...seen.map((k, i) => ({ key: k, mark: <ProviderMark provider={k} size={16} bare />, label: providerLabel(k, ar ? 'ar' : 'en'), when: day([4, 11, 19][i] ?? 19), tone: 'ad' as const })),
    { key: 'return', mark: coupon ? <Ticket size={16} aria-hidden className="text-purple" /> : <MessageCircle size={16} aria-hidden className="text-purple" />, label: coupon ? t('كوبون', 'Coupon') : t('واتساب', 'WhatsApp'), when: day(26) },
    { key: 'order', mark: store ? <StoreMark store={store} size={16} /> : <ShoppingBag size={16} aria-hidden className="text-success" />, label: t('اشترى', 'Bought'), when: day(28), tone: 'store' },
  ]
  const facts = [
    { key: 'repeat', icon: <Eye size={13} aria-hidden />, label: t('الإعلان يتكرر على أكثر من منصة', 'The ad repeats across platforms') },
    { key: 'window', icon: <CalendarClock size={13} aria-hidden />, label: t('كل منصة تحسب الطلب في نافذتها حتى 28 يوم', 'Each platform counts the order in its window, up to 28 days') },
    { key: 'once', icon: <Copy size={13} aria-hidden />, label: t('طلب واحد في المتجر تحسبه أكثر من منصة', 'One store order counted by several platforms') },
    { key: 'last', icon: <Ticket size={13} aria-hidden />, label: t('الطلب يكمل من كوبون أو رجوع مباشر', 'The order completes from a coupon or a direct return') },
  ]

  return (
    <div data-testid={`${prefix}-why`} className="flex min-w-0 flex-col gap-3 rounded-xl bg-surface-secondary/40 p-3">
      <span className="flex items-center justify-between gap-2">
        <b className="text-xs font-extrabold text-text-primary">{t('ليش الفرق؟', 'Why the difference?')}</b>
        <span className="rounded-full bg-surface px-2 py-0.5 text-[10px] font-semibold text-text-muted">{t('مثال رحلة عميل', 'An example journey')}</span>
      </span>
      <ol data-testid={`${prefix}-why-journey`} className="relative flex min-w-0 items-start justify-between gap-1">
        <span aria-hidden className="absolute inset-x-4 top-[18px] border-t-2 border-dashed border-border" />
        {steps.map((x) => (
          <li key={x.key} data-testid={`${prefix}-why-${x.key}`} className="relative flex min-w-0 flex-1 flex-col items-center gap-1 text-center">
            <span className={`flex h-9 w-9 items-center justify-center rounded-full border bg-surface ${x.tone === 'store' ? 'border-success' : x.tone === 'ad' ? 'border-border' : 'border-purple/40'}`}>{x.mark}</span>
            {/* REPORT-PHONE-FIT-001 — «سناب شات» read «سناب …» at 360 px: the name stays on one line and spills evenly into the gap beside it. */}
            <span className="flex w-full justify-center whitespace-nowrap text-[10px] font-semibold text-text-secondary">{x.label}</span>
            <span className="tnum text-[10px] text-text-muted"><Num>{x.when}</Num></span>
          </li>
        ))}
      </ol>
      <span aria-hidden className="flex min-w-0 items-center gap-2 text-[10px] font-semibold">
        <span className="flex min-w-0 flex-1 items-center gap-1 rounded-full bg-warning/10 px-2 py-0.5 text-warning"><Megaphone size={11} />{t('كل منصة تحسبه', 'Every platform counts it')}</span>
        <span className="flex shrink-0 items-center gap-1 rounded-full bg-success/10 px-2 py-0.5 text-success"><ShieldCheck size={11} />{t('المتجر يسجّله مرة', 'The store records it once')}</span>
      </span>
      <ul className="grid min-w-0 grid-cols-1 gap-1.5 @xl:grid-cols-2">
        {facts.map((f) => <li key={f.key} className="flex min-w-0 items-center gap-1.5 text-[11px] text-text-secondary"><span className="text-text-muted">{f.icon}</span><span className="truncate" title={f.label}>{f.label}</span></li>)}
      </ul>
    </div>
  )
}

/**
 * STORE-TRAIL-PARTS-001 — which parts that name platforms the board draws: a report draws what its sections sent, the analytics tab what
 * its reader switched on. The store's own totals and its sources by group are always drawn.
 */
export interface TrailShow { platforms?: boolean; versus?: boolean; totals?: boolean; products?: boolean; /** REPORT-PART-SWITCHES-001 — «من وين جت الطلبات» and «ليش الفرق؟», each a card a report can switch off. */ sources?: boolean; why?: boolean }

export default function StoreTrailBoard({ data, ar, show = {} }: { data: StoreTrailPayload | undefined; ar: boolean; compare?: ThreeSourcesPayload | null; spend?: TrailSpend | null; show?: TrailShow }) {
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
  const showTotals = show.totals !== false
  const showProducts = show.products !== false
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
    const d = data.differences.find((x) => canonicalPlatform(x.platform) === k)
    return { key: k, store: p?.orders ?? d?.store ?? 0, claimed: showVersus ? claimOf(k) : null, revenue: p?.revenue ?? null }
  }).sort((a, b) => Math.max(b.store, b.claimed ?? 0) - Math.max(a.store, a.claimed ?? 0))
  const splits = splitClaims(versus, data.tiers.unknown.orders)
  const detailRows: DetailRow[] = versus.map((v, i) => ({ ...v, ...splits[i], key: v.key, before: showPlatforms ? prevOf(v.key) : null }))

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
      revenue: knownRevenue === null && data.tiers.contested.revenue === null ? null : (knownRevenue ?? 0) + (data.tiers.contested.revenue ?? 0), before: prevAds, rows: [],
      // STORE-PLATFORM-DETAILS-001 (Owner 11:24, «اعزل مصادر الطلبات من بين المنصات بجزء فرعي») — the platforms' own counts live in the
      // details below; the group shows only which platforms brought its orders.
      marks: data.ads?.platforms ?? (showPlatforms ? adRows.filter((r) => r.key !== 'contested').map((r) => r.key) : []) },
    { key: 'others' as const, label: t('تكامل تسويقي', 'Integrated marketing'), icon: <Layers size={14} aria-hidden className="text-purple" />, color: 'var(--purple)', total: othersTotal, revenue: othersTotal > 0 ? othersRevenue : null, before: prev?.others, rows: otherRows },
    { key: 'unknown' as const, label: t('غير مباشر', 'Indirect'), icon: <Route size={14} aria-hidden className="text-text-muted" />, color: 'var(--text-secondary)', total: unknown, revenue: unknownRevenue, before: prev?.unknown, rows: [] },
  ].filter((g) => g.total > 0)

  // STORE-READ-COMPLETE-001 — said only when the store holds orders on the days read that have not reached the board yet.
  const readRate = data.read && data.read.reported > 0 ? Math.min(1, data.read.stored / data.read.reported) : null

  return (
    <section data-testid="store-trail" className="@container flex min-w-0 flex-col gap-3">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-extrabold text-text-primary"><Route size={15} aria-hidden />{t('مصادر الطلبات الحقيقية', 'Real order sources')}</h3>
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

      {show.sources !== false && <section data-testid="store-trail-sources-card" className="min-w-0 rounded-2xl border border-border bg-surface p-4">
        <h3 className="mb-3 truncate text-sm font-extrabold text-text-primary">{t('من وين جت الطلبات', 'Where the orders came from')}</h3>
        <SourceGroups groups={groups} total={data.orders} currency={cur} active={active} onActive={setActive} ar={ar}
          donut={<Donut testId="store-trail-donut" active={active} onActive={setActive} size="h-32 w-32" total={num(data.orders)} totalLabel={t('طلب', 'orders')}
            parts={groups.map((g) => ({ key: g.key, label: g.label, value: g.total, color: g.key === 'unknown' ? 'var(--text-muted)' : g.color }))} />} />
      </section>}

      {showTotals && data.ads && <AdsVersusStore ads={data.ads} data={data} ar={ar} why={show.why !== false} />}

      {/* STORE-PLATFORM-DETAILS-001 — each platform's own figures, folded away until opened: a sub-part, never on the board directly. */}
      <StorePlatformDetails data={data} ar={ar} rows={showPlatforms || showVersus ? detailRows : []} products={showProducts ? data.products ?? null : null} />
    </section>
  )
}
