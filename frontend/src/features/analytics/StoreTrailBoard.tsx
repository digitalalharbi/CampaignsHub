import { useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, DatabaseZap, Globe, Layers, Link2, Route, Scale, ShieldAlert, ShieldCheck, Ticket } from 'lucide-react'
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


interface Source { key: string; name: string; orders: number; revenue: number | null; color: string; icon: ReactNode; before?: number | null }

interface SourceGroup { key: 'ads' | 'others' | 'unknown'; label: string; icon: ReactNode; color: string; total: number; revenue: number | null; before: number | null | undefined; rows: Source[] }

/**
 * STORE-SOURCES-GROUPS-001 (Owner 2026-12-22 22:28, «"من وين جت الطلبات" غير متناسق مع هذا الجزء … تحرى الدقة 100%») — the store's orders
 * in the same three groups, colours and words as the strip and the matching: «من الإعلانات», «تكامل تسويقي», «غير مباشر». Each group a
 * card with its total and its sources ranked under it; the three add up to the store's orders.
 */
function SourceGroups({ groups, total, currency, active, onActive, donut }: { groups: SourceGroup[]; total: number; currency: string | null; active: string | null; onActive: (k: string | null) => void; donut: ReactNode }) {
  const card = (g: SourceGroup, fill = false) => {
    const top = Math.max(1, ...g.rows.map((r) => r.orders))

    return (
      <li key={g.key} data-testid={`store-trail-group-${g.key}`} onMouseEnter={() => onActive(g.key)} onMouseLeave={() => onActive(null)}
        className={`flex min-w-0 list-none flex-col gap-2 rounded-xl bg-surface-secondary/50 px-3 py-2.5 transition-opacity ${fill ? 'order-last flex-1 @3xl:order-none' : ''} ${active && active !== g.key ? 'opacity-50' : ''}`}>
        <span className="flex min-w-0 items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-text-secondary">{g.icon}<span className="truncate">{g.label}</span></span>
          <span className="tnum text-[11px] text-text-muted"><Num>{percent(total > 0 ? g.total / total : null, 0)}</Num></span>
        </span>
        <span className="flex min-w-0 items-end justify-between gap-2">
          <b className="tnum text-lg font-extrabold leading-tight" style={{ color: g.color }}><Num>{num(g.total)}</Num></b>
          <Change now={g.total} before={g.before} testId={`store-trail-group-${g.key}-change`} />
        </span>
        {g.revenue !== null && <span className="tnum text-[11px] text-text-muted"><Num>{money(g.revenue, currency)}</Num></span>}
        {g.rows.length > 0 && (
          <ul className="flex min-w-0 flex-col gap-1.5 border-t border-border/60 pt-2">
            {g.rows.map((r) => (
              <li key={r.key} data-testid={`store-trail-source-${r.key}`} className="grid min-w-0 grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center gap-2">
                {r.icon}
                <span className="flex min-w-0 flex-col gap-1">
                  <b className="truncate text-xs" dir="auto" title={r.name}>{r.name}</b>
                  <span className="block h-1.5 overflow-hidden rounded-full bg-surface" dir="ltr"><span className="block h-full rounded-full" style={{ width: `${Math.max(2, (r.orders / top) * 100)}%`, background: r.color }} /></span>
                </span>
                <span className="flex items-center gap-1.5">
                  <Change now={r.orders} before={r.before} testId={`store-trail-source-${r.key}-change`} />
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
    <div data-testid="store-trail-sources" className="grid min-w-0 grid-cols-1 items-stretch gap-2 @3xl:grid-cols-[minmax(0,13rem)_minmax(0,1fr)]">
      {/* On a phone the ring comes first and a group with no sources last, after the groups that list theirs. */}
      <ul className="contents @3xl:flex @3xl:min-w-0 @3xl:flex-col @3xl:gap-2">
        <li className="order-first flex list-none justify-center rounded-xl bg-surface-secondary/50 py-3 @3xl:order-none">{donut}</li>
        {bare.map((g) => card(g, true))}
      </ul>
      <ul className={`grid min-w-0 grid-cols-1 items-stretch gap-2 ${listed.length > 1 ? '@xl:grid-cols-2' : ''}`}>{listed.map((g) => card(g))}</ul>
    </div>
  )
}

interface Versus { key: string; store: number; claimed: number | null; revenue: number | null }

/**
 * STORE-BOARD-CLEAR-001 — each platform against the store, on one scale: the orders the store confirms for it (solid, its colour), what
 * it counts beyond them as its indirect influence (the same colour, light), and where the store confirms more than it counted (green).
 */
function PlatformsVsStore({ rows, currency, ar }: { rows: Versus[]; currency: string | null; ar: boolean }) {
  const t = T(ar)
  if (rows.length === 0) return null
  const peak = Math.max(1, ...rows.map((r) => Math.max(r.store, r.claimed ?? 0)))
  const store = rows.reduce((a, r) => a + r.store, 0)
  const claimed = rows.some((r) => r.claimed !== null) ? rows.reduce((a, r) => a + (r.claimed ?? 0), 0) : null
  const anyMore = rows.some((r) => r.claimed !== null && r.store > r.claimed)
  const anyIndirect = rows.some((r) => r.claimed !== null && r.claimed > r.store)
  const light = (c: string) => `color-mix(in srgb, ${c} 32%, transparent)`

  return (
    <section data-testid="store-trail-versus" className="flex min-w-0 flex-col gap-3 rounded-2xl border border-border bg-surface p-4">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-text-primary"><Scale size={15} aria-hidden className="text-brand-600" />{t('المنصات مقابل المتجر', 'Platforms against the store')}</h3>
        <span className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-text-secondary">
          <span data-testid="store-trail-versus-store" className="inline-flex items-center gap-1.5 rounded-full bg-success/10 px-2.5 py-1"><ShieldCheck size={14} aria-hidden className="text-success" />{t('مؤكد من المتجر', 'Confirmed by the store')}<b className="tnum text-text-primary"><Num>{num(store)}</Num></b></span>
          {claimed !== null && <span data-testid="store-trail-versus-claimed" className="inline-flex items-center gap-1.5 rounded-full bg-surface-secondary px-2.5 py-1"><Layers size={14} aria-hidden />{t('تحسبه المنصات', 'Platforms count')}<b className="tnum text-text-primary"><Num>{num(claimed)}</Num></b></span>}
        </span>
      </div>

      <ul className="flex min-w-0 flex-col gap-2.5">
        {rows.map((r) => {
          const color = platformColor(r.key)
          const base = r.claimed === null ? r.store : Math.min(r.store, r.claimed)
          const indirect = r.claimed === null ? 0 : Math.max(0, r.claimed - r.store)
          const more = r.claimed === null ? 0 : Math.max(0, r.store - r.claimed)
          const w = (n: number) => `${(n / peak) * 100}%`

          return (
            <li key={r.key} data-testid={`store-trail-platform-${r.key}`} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 @xl:grid-cols-[minmax(0,8.5rem)_minmax(0,1fr)_auto]">
              <span className="flex min-w-0 items-center gap-2">
                <ProviderMark provider={r.key} size={18} bare />
                <span className="flex min-w-0 flex-col leading-tight">
                  <b className="truncate text-xs">{providerLabel(r.key, ar ? 'ar' : 'en')}</b>
                  {r.revenue !== null && <span className="tnum truncate text-[11px] text-text-muted"><Num>{money(r.revenue, currency)}</Num></span>}
                </span>
              </span>
              <span className="order-last col-span-2 flex h-3 min-w-0 overflow-hidden rounded-full bg-surface-secondary @xl:order-none @xl:col-span-1">
                <span title={t('مؤكد من المتجر', 'Confirmed by the store')} className="block h-full" style={{ width: w(base), background: color }} />
                {indirect > 0 && <span data-testid={`store-trail-platform-${r.key}-indirect`} title={t(`أثر غير مباشر ${num(indirect)}: طلبات شاف أصحابها إعلان المنصة وأكملوا من طريق ثاني`, `Indirect influence ${num(indirect)}: orders whose buyers saw the platform's ad and finished another way`)} className="block h-full" style={{ width: w(indirect), background: light(color) }} />}
                {more > 0 && <span data-testid={`store-trail-platform-${r.key}-more`} title={t(`المتجر يؤكد ${num(more)} طلب أكثر مما حسبته المنصة`, `The store confirms ${num(more)} more orders than the platform counted`)} className="block h-full bg-success" style={{ width: w(more) }} />}
              </span>
              <span className="flex items-center gap-3 text-end">
                <span className="flex flex-col leading-tight">
                  <b className="tnum text-sm" style={{ color }}><Num>{num(r.store)}</Num></b>
                  <span className="text-[10px] text-text-muted">{t('من المتجر', 'Store')}</span>
                </span>
                <span className="flex flex-col leading-tight">
                  <b className="tnum text-sm text-text-primary"><Num>{r.claimed === null ? '—' : num(r.claimed)}</Num></b>
                  <span className="text-[10px] text-text-muted">{t('تحسبه المنصة', 'Platform')}</span>
                </span>
              </span>
            </li>
          )
        })}
      </ul>

      <ul data-testid="store-trail-versus-key" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-semibold text-text-secondary">
        <li className="inline-flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-4 rounded-sm bg-text-secondary" />{t('مؤكد من المتجر', 'Confirmed by the store')}</li>
        {anyIndirect && <li className="inline-flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-4 rounded-sm" style={{ background: light('var(--text-secondary)') }} />{t('أثر غير مباشر', 'Indirect influence')}</li>}
        {anyMore && <li className="inline-flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-4 rounded-sm bg-success" />{t('المتجر يؤكد أكثر', 'The store confirms more')}</li>}
      </ul>
    </section>
  )
}

export default function StoreTrailBoard({ data, ar }: { data: StoreTrailPayload | undefined; ar: boolean; compare?: ThreeSourcesPayload | null; spend?: TrailSpend | null }) {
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
  const prevOf = (k: string) => prev?.platforms.find((p) => canonicalPlatform(p.platform) === k)?.orders ?? null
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
      revenue: knownRevenue === null && data.tiers.contested.revenue === null ? null : (knownRevenue ?? 0) + (data.tiers.contested.revenue ?? 0), before: prev ? prev.platforms.reduce((a, p) => a + p.orders, 0) : null, rows: adRows },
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
        { testId: 'store-trail-tier-known', label: t('من الإعلانات', 'From ads'), value: num(known + contested), foot: `${percent(data.orders > 0 ? (known + contested) / data.orders : null, 0)} · ${money(knownRevenue, cur)}`, delta: <Change now={known + contested} before={prev ? prev.platforms.reduce((a, p) => a + p.orders, 0) : null} /> },
        { testId: 'store-trail-tier-others', label: t('تكامل تسويقي', 'Integrated marketing'), value: num(othersTotal), foot: `${percent(data.orders > 0 ? othersTotal / data.orders : null, 0)} · ${money(othersTotal > 0 ? othersRevenue : null, cur)}`, delta: <Change now={othersTotal} before={prev?.others} /> },
        { testId: 'store-trail-tier-unknown', label: t('غير مباشر', 'Indirect'), value: num(unknown), foot: `${percent(data.orders > 0 ? unknown / data.orders : null, 0)} · ${money(unknownRevenue, cur)}`, delta: <Change now={unknown} before={prev?.unknown} /> },
      ]} />

      <section data-testid="store-trail-sources-card" className="min-w-0 rounded-2xl border border-border bg-surface p-4">
        <h3 className="mb-3 truncate text-sm font-extrabold text-text-primary">{t('من وين جت الطلبات', 'Where the orders came from')}</h3>
        <SourceGroups groups={groups} total={data.orders} currency={cur} active={active} onActive={setActive}
          donut={<Donut testId="store-trail-donut" active={active} onActive={setActive} size="h-32 w-32" total={num(data.orders)} totalLabel={t('طلب', 'orders')}
            parts={groups.map((g) => ({ key: g.key, label: g.label, value: g.total, color: g.key === 'unknown' ? 'var(--text-muted)' : g.color }))} />} />
      </section>

      <PlatformsVsStore rows={versus} currency={cur} ar={ar} />
    </section>
  )
}
