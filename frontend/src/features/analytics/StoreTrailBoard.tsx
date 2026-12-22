import { useState, type ReactNode } from 'react'
import { ArrowDown, ArrowLeftRight, ArrowUp, Calculator, CircleHelp, FileSearch, Globe, Layers, Link2, Radar, Route, ShieldAlert, ShieldCheck, Ticket } from 'lucide-react'
import { Num } from '@/components/ui/Num'
import { ProviderMark } from '@/components/ProviderMark'
import { canonicalPlatform } from '@/lib/platforms'
import { platformColor } from '@/lib/colors'
import { providerLabel } from '@/features/campaigns/labels'
import { num, percent, wholeMoney } from './format'
import { Donut } from './StoreDonut'
import type { StoreTrailPayload, ThreeSourcesPayload, TrailDifference, TrailOther } from './storeAnalyticsApi'

/**
 * STORE-SOURCE-BOARD-001 (Owner 2026-12-22 16:53–17:04) — «احتاج اعطي مخرجات واضحة للعميل … المصادر الحقيقية والطلبات وليش الفرق …
 * لا تبخل بالبيانات … قلل الابعاد … ووحّدها سوا بالتحليلات او بالتقارير».
 *
 * ONE board for the store's real order sources, drawn by the analytics store tab and by the live and saved reports alike. It takes the
 * place of the boards that each told part of the story (the attribution centre, the sources ring, the source tracking and the match
 * grades): the totals, who brought the orders (a ring beside a ranked list: the ad platforms beside coupons, the merchant's own UTM
 * sources and referring sites), one card per platform (real orders against its claim, the multiple, the gap split by its reasons, the
 * real cost per order and return where the spend is known), one «why the gap» line and one strip of how sure each order is.
 *
 * Outputs only (STORE-TRAIL-EXEC-001): no campaign, ad group, ad or order row is drawn, and a report does not even carry them. An order
 * with no evidence is «بلا دليل», never guessed into a platform. Money only where the server sent it; a null reads «—», never a zero. A
 * change against the window before appears only where the server sent that window.
 */

/** Each platform's spend, where the surface knows it; compared only when it is in the board's currency. */
export interface TrailSpend { currency: string | null; byPlatform: Record<string, number | null> }

const T = (ar: boolean) => (a: string, e: string) => (ar ? a : e)
const money = (v: number | null | undefined, c: string | null) => (v === null || v === undefined || !c ? '—' : wholeMoney(v, c))
const ratioX = (v: number | null) => (v === null || !Number.isFinite(v) ? '—' : `${v.toFixed(v >= 10 ? 1 : 2)}×`)
const div = (a: number | null | undefined, b: number | null | undefined): number | null =>
  a === null || a === undefined || b === null || b === undefined || b <= 0 ? null : a / b

const REASON = {
  measured: { icon: ShieldCheck, color: 'var(--success)' },
  estimated: { icon: Calculator, color: 'var(--info)' },
  unexplained: { icon: CircleHelp, color: 'var(--text-muted)' },
} as const

const SHORT: Record<string, { ar: string; en: string }> = {
  overlap: { ar: 'تداخل منصات', en: 'Platforms overlap' },
  voided: { ar: 'ملغاة أو مسترجعة', en: 'Cancelled or refunded' },
  untraced: { ar: 'بلا أثر تتبع', en: 'No tracking trace' },
  unexplained: { ar: 'تحسبه المنصة لنفسها', en: 'Credited by the platform itself' },
}

/** What platforms count that no order row can measure; named in the tooltip only, never given a number. */
const UNMEASURED = {
  ar: 'فرق لا يفسّره دليل في الطلبات، ويشمل عادةً ما تنسبه المنصة لمشاهدة بلا نقرة أو لنافذة إسناد أطول — المنصات لا ترسلها طلبًا طلبًا',
  en: 'A difference no order evidence explains; it usually includes what a platform credits to a view without a click or to a longer attribution window — platforms do not send these order by order',
}

const OTHER_ICON = { coupon: Ticket, utm: Link2, referral: Globe, rest: Layers } as const

/**
 * STORE-SOURCE-WORDS-001 — a merchant's UTM source or referring site in words a reader knows, never a raw tag («affiliate»,
 * «businesschat», «chatgpt com»). Only words whose meaning is fixed; any other source keeps its own name, a Latin one capitalised.
 */
const SOURCE_WORDS: Record<string, [string, string]> = {
  affiliate: ['التسويق بالعمولة', 'Affiliates'],
  affiliates: ['التسويق بالعمولة', 'Affiliates'],
  referral: ['إحالة من موقع', 'Referral'],
  wishlist: ['قائمة الأمنيات', 'Wishlist'],
  tamara: ['تمارا', 'Tamara'],
  tabby: ['تابي', 'Tabby'],
  businesschat: ['محادثة الأعمال', 'Business chat'],
  chatgpt: ['ChatGPT', 'ChatGPT'],
  chatgptcom: ['ChatGPT', 'ChatGPT'],
  whatsapp: ['واتساب', 'WhatsApp'],
  instagram: ['إنستقرام', 'Instagram'],
  facebook: ['فيسبوك', 'Facebook'],
  youtube: ['يوتيوب', 'YouTube'],
  email: ['البريد الإلكتروني', 'Email'],
  newsletter: ['النشرة البريدية', 'Newsletter'],
  sms: ['الرسائل النصية', 'SMS'],
  direct: ['دخول مباشر', 'Direct'],
  salla: ['سلة', 'Salla'],
}

export function sourceWord(label: string, ar: boolean): string {
  const key = label.toLowerCase().replace(/^www\./, '').replace(/\.(com|sa|net|org|io)$/, '').replace(/[\s._-]+/g, '')
  const word = SOURCE_WORDS[key]
  if (word) return ar ? word[0] : word[1]

  return /^[a-z]/.test(label) ? label.charAt(0).toUpperCase() + label.slice(1) : label
}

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

function Tile({ testId, label, value, sub, change, tone }: { testId: string; label: string; value: ReactNode; sub?: ReactNode; change?: ReactNode; tone?: string }) {
  return (
    <li data-testid={testId} className="flex min-w-0 flex-col gap-0.5 rounded-xl border border-border bg-surface-secondary/30 px-3 py-2">
      <span className="flex min-w-0 items-center justify-between gap-1.5 text-[11px] font-bold text-text-secondary"><span className="truncate">{label}</span>{change}</span>
      <span className="tnum truncate text-lg font-extrabold leading-tight" style={tone ? { color: tone } : undefined}>{value}</span>
      {sub !== undefined && <span className="tnum truncate text-[11px] text-text-muted">{sub}</span>}
    </li>
  )
}

interface Source { key: string; name: string; orders: number; revenue: number | null; color: string; icon: ReactNode; before?: number | null }

function SourceList({ list, total, currency, active, onActive }: { list: Source[]; total: number; currency: string | null; active: string | null; onActive: (k: string | null) => void }) {
  const top = Math.max(1, ...list.map((s) => s.orders))

  return (
    <ul data-testid="store-trail-sources" className="min-w-0 gap-x-6 @5xl:columns-2">
      {list.map((s) => (
        <li key={s.key} data-testid={`store-trail-source-${s.key}`} className="break-inside-avoid">
          <button type="button" onMouseEnter={() => onActive(s.key)} onMouseLeave={() => onActive(null)} onFocus={() => onActive(s.key)} onBlur={() => onActive(null)}
            className={`grid w-full min-w-0 grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-2 rounded-lg px-1.5 py-1 text-start transition-opacity ${active && active !== s.key ? 'opacity-40' : ''}`}>
            {s.icon}
            <span className="flex min-w-0 flex-col gap-1">
              <span className="flex min-w-0 items-center justify-between gap-2 text-xs">
                <b className="truncate" dir="auto" title={s.name}>{s.name}</b>
                <span className="tnum shrink-0 text-[11px] text-text-muted"><Num>{money(s.revenue, currency)}</Num></span>
              </span>
              <span className="block h-1.5 overflow-hidden rounded-full bg-surface-secondary" dir="ltr"><span className="block h-full rounded-full" style={{ width: `${Math.max(2, (s.orders / top) * 100)}%`, background: s.color }} /></span>
            </span>
            <span className="flex shrink-0 items-center gap-1.5">
              <Change now={s.orders} before={s.before} testId={`store-trail-source-${s.key}-change`} />
              <span className="flex flex-col items-end leading-none">
                <b className="tnum text-sm" style={{ color: s.key === 'unknown' ? undefined : s.color }}><Num>{num(s.orders)}</Num></b>
                <span className="tnum text-[10px] text-text-muted"><Num>{percent(total > 0 ? s.orders / total : null, 0)}</Num></span>
              </span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}

interface CardFacts { key: string; orders: number; revenue: number | null; confirmed: number; partial: number; diff: TrailDifference | undefined; site: number | null; spend: number | null; claimedRevenue: number | null }

function PlatformCard({ f, total, currency, ar }: { f: CardFacts; total: number; currency: string | null; ar: boolean }) {
  const t = T(ar)
  const color = platformColor(f.key)
  const claimed = f.diff?.claimed ?? null
  const peak = Math.max(1, f.orders, claimed ?? 0)
  const reasons = f.diff && f.diff.gap > 0
    ? [...f.diff.reasons.map((r) => ({ key: r.key as string, kind: r.kind as keyof typeof REASON, value: r.orders, text: ar ? r.ar : r.en })),
      ...(f.diff.unexplained > 0 ? [{ key: 'unexplained', kind: 'unexplained' as const, value: f.diff.unexplained, text: ar ? UNMEASURED.ar : UNMEASURED.en }] : [])]
    : []
  const cpo = div(f.spend, f.orders)
  const roas = div(f.revenue, f.spend)
  const facts = [
    { k: 'revenue', label: t('المبيعات الحقيقية', 'Real sales'), value: money(f.revenue, currency), hint: undefined as string | undefined, show: f.revenue !== null },
    { k: 'spend', label: t('الإنفاق', 'Spend'), value: money(f.spend, currency), hint: undefined, show: f.spend !== null },
    { k: 'cpo', label: t('تكلفة الطلب', 'Cost per order'), value: money(cpo, currency), hint: claimed ? `${t('حسب المنصة', 'Platform says')} ${money(div(f.spend, claimed), currency)}` : undefined, show: cpo !== null },
    { k: 'roas', label: t('العائد الحقيقي', 'Real return'), value: ratioX(roas), hint: f.claimedRevenue !== null ? `${t('حسب المنصة', 'Platform says')} ${ratioX(div(f.claimedRevenue, f.spend))}` : undefined, show: roas !== null },
  ].filter((x) => x.show)
  const sure = f.confirmed + f.partial

  return (
    <li data-testid={`store-trail-platform-${f.key}`} className="flex min-w-0 flex-[1_1_15rem] flex-col gap-2 rounded-xl border border-border bg-surface-secondary/30 p-3">
      <span className="flex min-w-0 items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 text-xs font-extrabold"><ProviderMark provider={f.key} size={16} bare /><span className="truncate">{providerLabel(f.key, ar ? 'ar' : 'en')}</span></span>
        <span className="tnum rounded-full bg-surface px-1.5 py-0.5 text-[10px] font-bold text-text-secondary"><Num>{percent(total > 0 ? f.orders / total : null, 0)}</Num></span>
      </span>

      <span className="flex min-w-0 items-end justify-between gap-2">
        {f.orders > 0
          ? <b className="tnum text-xl font-extrabold leading-none" style={{ color }}><Num>{num(f.orders)}</Num></b>
          : <span data-testid={`store-trail-platform-${f.key}-untraced`} className="rounded-full bg-surface px-2 py-0.5 text-[11px] font-bold text-text-muted">{t('بلا أثر في المتجر', 'No trace in the store')}</span>}
        <span className="flex flex-col items-end gap-0.5 text-[10px] font-bold text-text-secondary">
          {claimed !== null && <span>{t('المنصة تقول', 'Platform says')} <b className="tnum text-text-primary"><Num>{num(claimed)}</Num></b>{claimed > 0 && f.orders > 0 && <span className="tnum"> · <Num>{`${(claimed / f.orders).toFixed(1)}×`}</Num></span>}</span>}
          {f.site !== null && <span data-testid={`store-trail-platform-${f.key}-site`}>{t('الموقع', 'Site')} <b className="tnum text-text-primary"><Num>{num(f.site)}</Num></b></span>}
        </span>
      </span>

      {claimed !== null && (
        <span data-testid={`store-trail-diff-${f.key}`} className="flex flex-col gap-1" title={t('المتجر مقابل ما تقوله المنصة، والفرق مقسوم بأسبابه', 'The store against the platform’s claim, the gap split by its reasons')}>
          <span className="flex h-2 overflow-hidden rounded-full bg-surface" dir="ltr">
            <span className="block h-full" style={{ width: `${(Math.min(f.orders, claimed) / peak) * 100}%`, background: color }} />
            {reasons.map((r) => (
              <span key={r.key} data-testid={`store-trail-reason-${f.key}-${r.key}`} title={`${t((SHORT[r.key] ?? SHORT.unexplained).ar, (SHORT[r.key] ?? SHORT.unexplained).en)} ${num(Math.round(r.value))} · ${r.text}`}
                className="block h-full" style={{ width: `${(r.value / peak) * 100}%`, background: REASON[r.kind].color, opacity: r.kind === 'unexplained' ? 0.45 : 0.85 }} />
            ))}
          </span>
          {reasons.length === 0 && (
            <span className={`text-[10px] font-bold ${f.diff && f.diff.gap < 0 ? 'text-info' : 'text-success'}`}>
              {f.diff && f.diff.gap < 0 ? t('المتجر يؤكد أكثر مما أبلغت', 'The store confirms more than it reported') : t('متطابق', 'In agreement')}
            </span>
          )}
        </span>
      )}

      {facts.length > 0 && (
        <span className="grid grid-cols-2 gap-1.5">
          {facts.map((x, n) => (
            <span key={x.k} data-testid={`store-trail-platform-${f.key}-${x.k}`} title={x.hint} className={`flex min-w-0 flex-col rounded-lg bg-surface px-2 py-1 ${n === facts.length - 1 && facts.length % 2 === 1 ? 'col-span-2' : ''}`}>
              <span className="truncate text-[10px] text-text-muted">{x.label}</span>
              <b className="tnum truncate text-xs"><Num>{x.value}</Num></b>
              {x.hint && <span className="tnum truncate text-[10px] text-text-muted"><Num>{x.hint}</Num></span>}
            </span>
          ))}
        </span>
      )}

      {sure > 0 && (
        <span className="flex items-center gap-1.5" title={t('دليل كامل حتى الإعلان مقابل دليل يسمّي المنصة فقط', 'Evidence down to the ad against evidence naming the platform only')}>
          <span className="flex h-1.5 flex-1 overflow-hidden rounded-full bg-surface" dir="ltr">
            <span className="block h-full bg-success" style={{ width: `${(f.confirmed / sure) * 100}%` }} />
            <span className="block h-full bg-info" style={{ width: `${(f.partial / sure) * 100}%` }} />
          </span>
          <span className="tnum text-[10px] font-bold text-success"><Num>{percent(f.confirmed / sure, 0)}</Num></span>
        </span>
      )}
    </li>
  )
}

export default function StoreTrailBoard({ data, ar, compare = null, spend = null }: { data: StoreTrailPayload | undefined; ar: boolean; compare?: ThreeSourcesPayload | null; spend?: TrailSpend | null }) {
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
  const claimedTotal = data.differences.reduce((a, d) => a + d.claimed, 0)
  const sameCurrency = !!spend && !!cur && (spend.currency === null || spend.currency === cur)
  const spendOf = (k: string): number | null => (sameCurrency && spend ? spend.byPlatform[k] ?? null : null)
  const prevOf = (k: string) => prev?.platforms.find((p) => canonicalPlatform(p.platform) === k)?.orders ?? null
  const diffOf = (k: string) => data.differences.find((d) => canonicalPlatform(d.platform) === k)
  const rowOf = (k: string) => compare?.rows.find((r) => canonicalPlatform(r.platform) === k)

  // Every platform the store confirms OR that claims orders: a claim with no trace in the store is still a card («بلا أثر»), never hidden.
  const keys = [...new Set([...data.platforms.map((p) => canonicalPlatform(p.platform)), ...data.differences.filter((d) => d.claimed > 0).map((d) => canonicalPlatform(d.platform))])]
  const cards: CardFacts[] = keys.map((k) => {
    const p = data.platforms.find((x) => canonicalPlatform(x.platform) === k)
    const r = rowOf(k)

    return {
      key: k, orders: p?.orders ?? 0, revenue: p?.revenue ?? null, confirmed: p?.confirmed ?? 0, partial: p?.partial ?? 0, diff: diffOf(k),
      site: r?.ga4_measured?.orders ?? null, spend: spendOf(k), claimedRevenue: r?.platform_reported?.revenue ?? null,
    }
  }).sort((a, b) => b.orders - a.orders || (b.diff?.claimed ?? 0) - (a.diff?.claimed ?? 0))

  const adSpend = keys.reduce<number | null>((a, k) => { const s = spendOf(k); return s === null ? a : (a ?? 0) + s }, null)

  const sources: Source[] = [
    ...data.platforms.filter((p) => p.orders > 0).map((p) => {
      const k = canonicalPlatform(p.platform)
      return { key: k, name: providerLabel(k, ar ? 'ar' : 'en'), orders: p.orders, revenue: p.revenue, color: platformColor(k), icon: <ProviderMark provider={k} size={20} bare />, before: prevOf(k) }
    }),
    ...others.map((o) => {
      const I = OTHER_ICON[o.kind as keyof typeof OTHER_ICON] ?? Link2
      return { key: `other-${o.key}`, name: otherName(o, ar), orders: o.orders, revenue: o.revenue, color: 'var(--purple)', icon: <span className="grid h-5 w-5 place-items-center rounded-md bg-surface-secondary text-text-secondary"><I size={12} aria-hidden /></span> }
    }),
    ...(contested > 0 ? [{ key: 'contested', name: t('متعارضة بين منصتين', 'Contested by two platforms'), orders: contested, revenue: data.tiers.contested.revenue, color: 'var(--warning)', icon: <span className="grid h-5 w-5 place-items-center rounded-md bg-surface-secondary text-warning"><ShieldAlert size={12} aria-hidden /></span> }] : []),
    ...(unknown > 0 ? [{ key: 'unknown', name: t('بلا دليل', 'No evidence'), orders: unknown, revenue: unknownRevenue, color: 'var(--text-muted)', icon: <span className="grid h-5 w-5 place-items-center rounded-md bg-surface-secondary text-text-muted"><CircleHelp size={12} aria-hidden /></span>, before: prev?.unknown ?? null }] : []),
  ].sort((a, b) => (a.key === 'unknown' ? 1 : b.key === 'unknown' ? -1 : b.orders - a.orders))

  const gapReasons = (() => {
    const sum = new Map<string, { key: string; kind: keyof typeof REASON; value: number; text: string }>()
    data.differences.filter((d) => d.gap > 0).forEach((d) => {
      d.reasons.forEach((r) => { const x = sum.get(r.key); sum.set(r.key, { key: r.key, kind: r.kind, value: (x?.value ?? 0) + r.orders, text: ar ? r.ar : r.en }) })
      if (d.unexplained > 0) { const x = sum.get('unexplained'); sum.set('unexplained', { key: 'unexplained', kind: 'unexplained', value: (x?.value ?? 0) + d.unexplained, text: ar ? UNMEASURED.ar : UNMEASURED.en }) }
    })
    return [...sum.values()].sort((x, y) => y.value - x.value)
  })()
  const gapTotal = data.differences.reduce((a, d) => a + Math.max(0, d.gap), 0)

  const strip = [
    { key: 'confirmed', label: t('دليل كامل', 'Full evidence'), hint: t('المنصة والحملة والإعلان مؤكدة من الطلب نفسه', 'Platform, campaign and ad proven by the order itself'), value: data.tiers.confirmed.orders, color: 'var(--success)' },
    { key: 'partial', label: t('دليل جزئي', 'Partial evidence'), hint: t('المنصة مؤكدة ولم يُعرف الإعلان', 'The platform is proven, the ad is not known'), value: data.tiers.partial.orders, color: 'var(--info)' },
    { key: 'contested', label: t('متعارضة', 'Contested'), hint: t('دليلان لمنصتين مختلفتين، لا تُنسب لأيّ منهما', 'Evidence for two platforms; given to neither'), value: contested, color: 'var(--warning)' },
    { key: 'other', label: t('مصدر آخر', 'Other source'), hint: t('كوبون أو رابط UTM من التاجر أو موقع محيل', 'A coupon, a merchant UTM or a referring site'), value: othersTotal, color: 'var(--purple)' },
    { key: 'none', label: t('بلا دليل', 'No evidence'), hint: t('لا دليل في الطلب، ولا يُخمَّن له مصدر', 'No evidence on the order; no source is guessed'), value: unknown, color: 'var(--text-muted)' },
  ].filter((s) => s.value > 0)

  const realCpo = div(adSpend, known)
  const claimedCpo = div(adSpend, claimedTotal)

  return (
    <section data-testid="store-trail" className="@container flex min-w-0 flex-col gap-3 rounded-2xl border border-border bg-surface p-3">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-extrabold text-text-primary"><Route size={15} aria-hidden />{t('مصادر الطلبات الحقيقية', 'Real order sources')}</h3>
        <span className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-text-secondary">
          {data.sources_read && (
            <span data-testid="store-trail-sources-read" title={t('طلبات قُرئ مصدرها من تفاصيلها في المتجر', 'Orders whose source was read from their details in the store')} className="inline-flex items-center gap-1 rounded-full bg-surface-secondary px-2 py-0.5">
              <FileSearch size={12} aria-hidden /><Num>{percent(data.sources_read.rate, 0)}</Num>
            </span>
          )}
          {/* Drawn only once the store's tracking code has tied at least one order to a visit: a store without it reads nothing, never «0%». */}
          {data.coverage.tracked > 0 && (
            <span data-testid="store-trail-coverage" title={t('طلبات ربطها كود التتبع بزيارة قبلها', 'Orders the tracking code tied to an earlier visit')} className="inline-flex items-center gap-1 rounded-full bg-surface-secondary px-2 py-0.5">
              <Radar size={12} aria-hidden /><Num>{percent(data.coverage.rate, 0)}</Num>
            </span>
          )}
        </span>
      </div>

      <ul data-testid="store-trail-tiers" className="grid min-w-0 grid-cols-2 gap-2 @xl:grid-cols-3 @5xl:grid-cols-6">
        <Tile testId="store-trail-tier-total" label={t('طلبات المتجر', 'Store orders')} value={<Num>{num(data.orders)}</Num>} sub={<Num>{money(totalRevenue, cur)}</Num>} change={<Change now={data.orders} before={prev?.orders} testId="store-trail-total-change" />} />
        <Tile testId="store-trail-tier-known" label={t('من الإعلانات', 'From ads')} value={<Num>{num(known)}</Num>} sub={<Num>{`${percent(data.orders > 0 ? known / data.orders : null, 0)} · ${money(knownRevenue, cur)}`}</Num>}
          change={<Change now={known} before={prev ? prev.platforms.reduce((a, p) => a + p.orders, 0) : null} />} tone="var(--success)" />
        <Tile testId="store-trail-tier-others" label={t('مصادر أخرى', 'Other sources')} value={<Num>{num(othersTotal)}</Num>} sub={<Num>{percent(data.orders > 0 ? othersTotal / data.orders : null, 0)}</Num>} change={<Change now={othersTotal} before={prev?.others} />} tone="var(--purple)" />
        <Tile testId="store-trail-tier-unknown" label={t('بلا دليل', 'No evidence')} value={<Num>{num(unknown)}</Num>} sub={<Num>{percent(data.orders > 0 ? unknown / data.orders : null, 0)}</Num>} change={<Change now={unknown} before={prev?.unknown} />} />
        <Tile testId="store-trail-tier-claimed" label={t('تقوله المنصات', 'Platforms claim')} value={<Num>{claimedTotal > 0 ? num(claimedTotal) : '—'}</Num>} sub={claimedTotal > 0 && known > 0 ? <Num>{`${(claimedTotal / known).toFixed(1)}× ${t('الحقيقي', 'the real')}`}</Num> : undefined} tone="var(--warning)" />
        <Tile testId="store-trail-tier-cpo" label={t('تكلفة الطلب الحقيقية', 'Real cost per order')} value={<Num>{money(realCpo, cur)}</Num>} sub={claimedCpo !== null ? <Num>{`${t('حسب المنصات', 'Platforms say')} ${money(claimedCpo, cur)}`}</Num> : undefined} />
      </ul>

      <div className="grid min-w-0 items-center gap-3 @3xl:grid-cols-[auto_minmax(0,1fr)]">
        <div className="flex justify-center">
          <Donut testId="store-trail-donut" active={active} onActive={setActive} size="h-32 w-32" total={num(data.orders)} totalLabel={t('طلب', 'orders')}
            parts={sources.map((s) => ({ key: s.key, label: s.name, value: s.orders, color: s.color }))} />
        </div>
        <SourceList list={sources} total={data.orders} currency={cur} active={active} onActive={setActive} />
      </div>

      {cards.length > 0 && (
        <ul data-testid="store-trail-diffs" className="flex min-w-0 flex-wrap gap-2">
          {cards.map((f) => <PlatformCard key={f.key} f={f} total={data.orders} currency={cur} ar={ar} />)}
        </ul>
      )}

      {gapReasons.length > 0 && (
        <ul data-testid="store-trail-why" className="flex min-w-0 flex-wrap items-center gap-1.5 text-[11px] font-bold text-text-secondary">
          <li className="inline-flex items-center gap-1 text-text-primary" title={t('كل منصة تنسب الطلب لنفسها، والمتجر يحسبه مرة واحدة', 'Each platform credits itself; the store counts once')}>
            <ArrowLeftRight size={12} aria-hidden />{t('ليش الفرق', 'Why the gap')} <span className="tnum"><Num>{num(Math.round(gapTotal))}</Num></span>
          </li>
          {gapReasons.map((r) => {
            const K = REASON[r.kind]
            const label = SHORT[r.key] ?? SHORT.unexplained

            return (
              <li key={r.key} data-testid={`store-trail-why-${r.key}`} title={r.text} className="inline-flex items-center gap-1 rounded-full bg-surface-secondary px-2 py-0.5">
                <K.icon size={11} style={{ color: K.color }} aria-hidden />
                <span>{t(label.ar, label.en)}</span><span className="tnum text-text-primary"><Num>{num(Math.round(r.value))}</Num></span>
              </li>
            )
          })}
        </ul>
      )}

      {strip.length > 0 && (
        <div data-testid="store-trail-confidence" className="flex min-w-0 flex-col gap-1.5">
          <span className="flex h-2 overflow-hidden rounded-full bg-surface-secondary" dir="ltr">
            {strip.map((s) => <span key={s.key} title={s.hint} className="block h-full" style={{ width: `${(s.value / Math.max(1, data.orders)) * 100}%`, background: s.color }} />)}
          </span>
          <ul className="flex min-w-0 flex-wrap gap-x-3 gap-y-1 text-[11px] text-text-secondary">
            {strip.map((s) => (
              <li key={s.key} data-testid={`store-trail-confidence-${s.key}`} title={s.hint} className="inline-flex items-center gap-1">
                <span className="size-2 rounded-full" style={{ background: s.color }} aria-hidden />{s.label}
                <b className="tnum text-text-primary"><Num>{num(s.value)}</Num></b>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
