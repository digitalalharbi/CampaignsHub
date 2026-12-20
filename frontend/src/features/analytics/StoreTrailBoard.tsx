import { useMemo, useState } from 'react'
import { Calculator, CheckCircle2, CircleHelp, Crosshair, Radar, Route, ShoppingBag } from 'lucide-react'
import { Num } from '@/components/ui/Num'
import { ProviderMark } from '@/components/ProviderMark'
import { canonicalPlatform } from '@/lib/platforms'
import { platformColor } from '@/lib/colors'
import { providerLabel } from '@/features/campaigns/labels'
import { num, percent, wholeMoney } from './format'
import { Donut } from './StoreDonut'
import type { StoreTrailPayload, TrailDifference, TrailLayer, TrailOrder, TrailPlatform, TrailTier } from './storeAnalyticsApi'

/**
 * STORE-TRAIL-001 (Owner 2026-12-20) — «من أي منصة وحملة ومجموعة وإعلان جاء كل طلب، ولماذا يختلف عن رقم المنصة».
 *
 * One board for the analytics store tab and the live and saved reports. From the one trail answer: a ring of confidence tiers, the
 * path platform → campaign → ad group → ad as ranked bars (press a platform, press a campaign), the difference between each platform's
 * claim and the store as one stacked bar whose segments say how each reason is known (measured, estimated, unexplained), and the latest
 * orders, each opening its own trail. An order with no evidence is «غير معروف»: never guessed into a platform, never called direct.
 * Money is shown only where the server sent it; a null is «—». Long names are clipped with the whole name on hover.
 */
const TIERS: TrailTier[] = ['confirmed', 'partial', 'contested', 'unknown']
const META: Record<TrailTier, { ar: string; en: string; hintAr: string; hintEn: string; color: string }> = {
  confirmed: { ar: 'مؤكد', en: 'Confirmed', hintAr: 'المنصة والحملة والإعلان كلها متطابقة بمعرّف أو باسم مطابق تمامًا', hintEn: 'Platform, campaign and ad all matched by an id or an exact name', color: 'var(--success)' },
  partial: { ar: 'جزئي', en: 'Partial', hintAr: 'المنصة معروفة والحملة أو الإعلان غير مطابق', hintEn: 'The platform is known; the campaign or the ad is not matched', color: 'var(--info)' },
  contested: { ar: 'متعارض', en: 'Contested', hintAr: 'أدلة منصتين مختلفتين على الطلب نفسه، فلا يُنسب لأي منهما', hintEn: 'Two platforms’ evidence on one order, given to neither', color: 'var(--warning)' },
  unknown: { ar: 'غير معروف', en: 'Unknown', hintAr: 'لا دليل على منصة إعلانية، ولا يُخمَّن له مصدر', hintEn: 'No evidence of an ad platform; no source is guessed', color: 'var(--text-muted)' },
}
const KIND = {
  measured: { ar: 'مقيس', en: 'Measured', icon: CheckCircle2, color: 'var(--success)' },
  estimated: { ar: 'تقدير', en: 'Estimated', icon: Calculator, color: 'var(--info)' },
  unexplained: { ar: 'غير مفسَّر', en: 'Unexplained', icon: CircleHelp, color: 'var(--text-muted)' },
} as const
const LAYER: Record<TrailLayer, { ar: string; en: string; icon: typeof Radar }> = {
  store: { ar: 'بيانات المتجر', en: 'Store data', icon: ShoppingBag },
  tracker: { ar: 'بصمة المصدر', en: 'Source mark', icon: Radar },
}

const money = (v: number | null, c: string | null) => (v === null || !c ? '—' : wholeMoney(v, c))

function Bar({ value, peak, color }: { value: number; peak: number; color: string }) {
  return <span className="block h-1.5 overflow-hidden rounded-full bg-surface" dir="ltr"><span className="block h-full rounded-full" style={{ width: `${peak > 0 ? Math.max(value > 0 ? 3 : 0, (value / peak) * 100) : 0}%`, background: color }} /></span>
}

interface PathRow { key: string; platform: string; campaign: string | null; adSet: string | null; ad: string | null; orders: number; revenue: number | null }

/** Every platform → campaign → ad group → ad as flat rows: nothing hides behind a press. A level the store could not match stays «—». */
function flatten(platforms: TrailPlatform[], only: string | null): PathRow[] {
  const rows: PathRow[] = []
  platforms.filter((p) => !only || canonicalPlatform(p.platform) === only).forEach((p) => {
    p.campaigns.forEach((c, ci) => {
      if (c.ad_sets.length === 0) { rows.push({ key: `${p.platform}:${ci}`, platform: p.platform, campaign: c.name, adSet: null, ad: null, orders: c.orders, revenue: c.revenue }); return }
      c.ad_sets.forEach((s, si) => {
        if (s.ads.length === 0) { rows.push({ key: `${p.platform}:${ci}:${si}`, platform: p.platform, campaign: c.name, adSet: s.name, ad: null, orders: s.orders, revenue: s.revenue }); return }
        s.ads.forEach((a, ai) => rows.push({ key: `${p.platform}:${ci}:${si}:${ai}`, platform: p.platform, campaign: c.name, adSet: s.name, ad: a.name, orders: a.orders, revenue: a.revenue }))
      })
    })
  })

  return rows.sort((x, y) => y.orders - x.orders)
}

const COLS = 'grid grid-cols-[1.75rem_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_3.5rem_5.5rem_minmax(0,0.8fr)] items-center gap-3'

function PathTable({ platforms, currency, only, ar }: { platforms: TrailPlatform[]; currency: string | null; only: string | null; ar: boolean }) {
  const rows = flatten(platforms, only)
  const peak = Math.max(1, ...rows.map((r) => r.orders))
  const T = (a: string, e: string) => (ar ? a : e)
  const cell = (v: string | null) => <span className={`truncate ${v ? 'text-text-primary' : 'text-text-muted'}`} title={v ?? undefined}>{v ?? '—'}</span>

  return (
    <div className="min-w-0 overflow-x-auto rounded-xl border border-border" data-testid="store-trail-paths">
      <div className="min-w-[44rem]">
        <div className={`${COLS} bg-surface-secondary/40 px-3 py-2 text-[11px] font-bold text-text-muted`}>
          <span /><span>{T('الحملة', 'Campaign')}</span><span>{T('المجموعة', 'Ad group')}</span><span>{T('الإعلان', 'Ad')}</span>
          <span className="text-end">{T('الطلبات', 'Orders')}</span><span className="text-end">{T('المبلغ', 'Amount')}</span><span>{T('الحصة', 'Share')}</span>
        </div>
        {rows.map((r) => {
          const key = canonicalPlatform(r.platform)

          return (
            <div key={r.key} data-testid="store-trail-campaign" className={`${COLS} border-t border-border px-3 py-2 text-xs font-bold`}>
              <ProviderMark provider={key} size={16} bare />
              {cell(r.campaign)}{cell(r.adSet)}{cell(r.ad)}
              <span className="tnum text-end text-text-primary"><Num>{num(r.orders)}</Num></span>
              <span className="tnum text-end text-text-primary"><Num>{money(r.revenue, currency)}</Num></span>
              <Bar value={r.orders} peak={peak} color={platformColor(key)} />
            </div>
          )
        })}
      </div>
    </div>
  )
}

function Difference({ d, ar }: { d: TrailDifference; ar: boolean }) {
  const key = canonicalPlatform(d.platform)
  const T = (a: string, e: string) => (ar ? a : e)
  const peak = Math.max(1, d.claimed, d.store)
  const segments = [
    ...d.reasons.map((r) => ({ key: r.key, kind: r.kind, value: r.orders, text: ar ? r.ar : r.en })),
    ...(d.unexplained > 0 ? [{ key: 'unexplained', kind: 'unexplained' as const, value: d.unexplained, text: T('فرق لا يفسّره دليل في الطلبات', 'A difference no order evidence explains') }] : []),
  ]

  return (
    <li data-testid={`store-trail-diff-${key}`} className="flex min-w-0 flex-col gap-2 rounded-xl bg-surface-secondary/40 p-3">
      <div className="flex min-w-0 items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2 text-sm font-bold text-text-primary" title={providerLabel(key, ar ? 'ar' : 'en')}>
          <ProviderMark provider={key} size={16} bare /><span className="truncate">{providerLabel(key, ar ? 'ar' : 'en')}</span>
        </span>
        <span className="tnum text-xs font-extrabold text-text-primary" dir="ltr"><Num>{`${num(d.claimed)} → ${num(d.store)}`}</Num></span>
      </div>
      <span className="flex h-2.5 overflow-hidden rounded-full bg-surface" dir="ltr" title={T('ما أبلغت به المنصة مقابل ما يربطه المتجر بها', 'What the platform claimed against what the store ties to it')}>
        <span className="h-full" style={{ width: `${(Math.min(d.store, d.claimed) / peak) * 100}%`, background: platformColor(key) }} />
        {d.gap > 0 && segments.map((s) => (
          <span key={s.key} className="h-full" title={`${T(KIND[s.kind].ar, KIND[s.kind].en)} · ${s.text}`}
            style={{ width: `${(s.value / peak) * 100}%`, background: KIND[s.kind].color, opacity: s.kind === 'measured' ? 1 : s.kind === 'estimated' ? 0.55 : 0.25 }} />
        ))}
      </span>
      {d.gap > 0 ? (
        <ul className="flex min-w-0 flex-wrap gap-1.5">
          {segments.map((s) => {
            const K = KIND[s.kind]

            return (
              <li key={s.key} title={s.text} className="inline-flex max-w-full items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-[11px] font-bold text-text-secondary">
                <K.icon size={11} style={{ color: K.color }} aria-hidden /><span className="truncate">{T(K.ar, K.en)}</span><span className="tnum text-text-primary"><Num>{num(s.value)}</Num></span>
              </li>
            )
          })}
        </ul>
      ) : (
        <span className="text-[11px] font-bold text-text-muted">{d.gap < 0 ? T('المتجر يربط بها أكثر مما أبلغت', 'The store ties more to it than it reported') : T('متطابق', 'In agreement')}</span>
      )}
    </li>
  )
}

const OCOLS = 'grid grid-cols-[0.75rem_1.75rem_minmax(0,0.9fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_5.5rem_3.5rem_4.5rem] items-center gap-3'

function OrderTable({ orders, ar, currency }: { orders: TrailOrder[]; ar: boolean; currency: string | null }) {
  const T = (a: string, e: string) => (ar ? a : e)
  const cell = (v: string | null) => <span className={`truncate ${v ? 'text-text-primary' : 'text-text-muted'}`} title={v ?? undefined}>{v ?? '—'}</span>

  return (
    <div data-testid="store-trail-orders" className="min-w-0 overflow-x-auto rounded-xl border border-border">
      <div className="min-w-[52rem]">
        <div className={`${OCOLS} bg-surface-secondary/40 px-3 py-2 text-[11px] font-bold text-text-muted`}>
          <span /><span /><span>{T('الطلب', 'Order')}</span><span>{T('الحملة', 'Campaign')}</span><span>{T('المجموعة', 'Ad group')}</span><span>{T('الإعلان', 'Ad')}</span>
          <span className="text-end">{T('المبلغ', 'Amount')}</span><span>{T('التاريخ', 'Date')}</span><span>{T('الدليل', 'Evidence')}</span>
        </div>
        {orders.map((o, i) => {
          const key = o.platform ? canonicalPlatform(o.platform) : null

          return (
            <div key={i} data-testid="store-trail-order" className={`${OCOLS} border-t border-border px-3 py-2 text-xs font-bold`}>
              <span className="size-2.5 rounded-full" style={{ background: META[o.tier].color }} title={T(META[o.tier].ar, META[o.tier].en)} aria-hidden />
              {key ? <ProviderMark provider={key} size={16} bare /> : <Crosshair size={16} className="text-text-muted" aria-hidden />}
              <span className="tnum truncate text-text-primary" title={o.reference ?? undefined}><Num>{o.reference ? `#${o.reference}` : '—'}</Num></span>
              {cell(o.campaign)}{cell(o.ad_set)}{cell(o.ad)}
              <span className="tnum text-end text-text-primary"><Num>{money(o.revenue, currency)}</Num></span>
              <span className="tnum text-text-muted" dir="ltr"><Num>{o.placed_on ?? '—'}</Num></span>
              <span className="flex items-center gap-1" data-testid="store-trail-layers">
                {o.layers.length === 0 && <span className="text-text-muted" title={T('بلا أثر', 'No trace')}>—</span>}
                {o.layers.map((l) => { const L = LAYER[l]; return <span key={l} title={T(L.ar, L.en)} className="inline-flex size-5 items-center justify-center rounded-full bg-surface-secondary"><L.icon size={11} aria-hidden /></span> })}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export default function StoreTrailBoard({ data, ar }: { data: StoreTrailPayload | undefined; ar: boolean }) {
  const [active, setActive] = useState<string | null>(null)
  const [only, setOnly] = useState<string | null>(null)
    const platforms = useMemo(() => data?.platforms ?? [], [data])
  if (!data || data.state !== 'ready' || !data.tiers) return null

  const T = (a: string, e: string) => (ar ? a : e)
  const cur = data.currency
  const diffs = data.differences.filter((d) => d.gap !== 0 || d.claimed > 0)

  return (
    <section data-testid="store-trail" className="flex min-w-0 flex-col gap-4 rounded-2xl border border-border bg-surface p-4">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-extrabold text-text-primary"><Route size={15} aria-hidden />{T('المصدر', 'Source')}</h3>
        <span data-testid="store-trail-coverage" className="inline-flex items-center gap-2 text-xs font-bold text-text-secondary" title={T('طلبات ربطتها بصمة المصدر بزيارة قبلها من إجمالي الطلبات', 'Orders the source mark tied to an earlier visit, of all orders')}>
          <Radar size={13} aria-hidden />{T('التغطية', 'Coverage')}
          <span className="block h-1.5 w-16 overflow-hidden rounded-full bg-surface-secondary" dir="ltr"><span className="block h-full rounded-full bg-success" style={{ width: `${(data.coverage.rate ?? 0) * 100}%` }} /></span>
          <Num>{data.coverage.rate === null ? '—' : percent(data.coverage.rate, 0)}</Num>
        </span>
      </div>

      <div className="grid items-stretch gap-4 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col items-center justify-center gap-3 rounded-2xl bg-surface-secondary/40 p-3">
          <Donut testId="store-trail-donut" active={active} onActive={setActive} size="h-36 w-36" total={num(data.orders)} totalLabel={T('طلب', 'orders')}
            parts={TIERS.map((t) => ({ key: t, label: ar ? META[t].ar : META[t].en, value: data.tiers[t].orders, color: META[t].color }))} />
        </div>
        <ul data-testid="store-trail-tiers" className="flex min-w-0 flex-col justify-center gap-2 lg:col-span-2">
          {TIERS.map((t) => (
            <li key={t} data-testid={`store-trail-tier-${t}`} onMouseEnter={() => setActive(t)} onMouseLeave={() => setActive(null)} title={T(META[t].hintAr, META[t].hintEn)}
              className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl bg-surface-secondary/40 px-3 py-2">
              <div className="flex min-w-0 flex-col gap-1">
                <span className="flex min-w-0 items-center gap-2 text-sm font-bold text-text-primary"><span className="size-2.5 shrink-0 rounded-full" style={{ background: META[t].color }} aria-hidden /><span className="truncate">{T(META[t].ar, META[t].en)}</span></span>
                <Bar value={data.tiers[t].orders} peak={data.orders} color={META[t].color} />
              </div>
              <span className="tnum text-xs font-extrabold text-text-primary"><Num>{`${num(data.tiers[t].orders)} · ${percent(data.orders > 0 ? data.tiers[t].orders / data.orders : null, 0)}`}</Num></span>
            </li>
          ))}
        </ul>
      </div>

      {platforms.length > 0 && (
        <div className="flex min-w-0 flex-col gap-3">
          <div data-testid="store-trail-platforms" className="grid min-w-0 grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-5">
            {platforms.map((p) => {
              const k = canonicalPlatform(p.platform)

              return (
                <button key={p.platform} type="button" aria-pressed={only === k} onClick={() => setOnly(only === k ? null : k)} title={providerLabel(k, ar ? 'ar' : 'en')}
                  className={`flex min-w-0 items-center gap-2 rounded-xl border px-3 py-2 ${only === k ? 'border-brand-500 bg-brand-500/10' : 'border-border bg-surface-secondary/40'}`}>
                  <ProviderMark provider={k} size={18} bare />
                  <span className="min-w-0 flex-1 truncate text-start text-xs font-bold text-text-secondary">{providerLabel(k, ar ? 'ar' : 'en')}</span>
                  <span className="tnum text-base font-extrabold text-text-primary"><Num>{num(p.orders)}</Num></span>
                  <span className="tnum text-[11px] font-bold text-text-muted"><Num>{percent(data.orders > 0 ? p.orders / data.orders : null, 0)}</Num></span>
                </button>
              )
            })}
          </div>
          <PathTable platforms={platforms} ar={ar} currency={cur} only={only} />
        </div>
      )}

      {diffs.length > 0 && (
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-3 text-[11px] font-bold text-text-secondary" data-testid="store-trail-kinds">
            {(Object.keys(KIND) as Array<keyof typeof KIND>).map((k) => { const K = KIND[k]; return <span key={k} className="inline-flex items-center gap-1"><K.icon size={12} style={{ color: K.color }} aria-hidden />{T(K.ar, K.en)}</span> })}
          </div>
          <ul data-testid="store-trail-diffs" className="grid min-w-0 gap-2 md:grid-cols-2">{diffs.map((d) => <Difference key={d.platform} d={d} ar={ar} />)}</ul>
        </div>
      )}

      {data.recent.length > 0 && <OrderTable orders={data.recent} ar={ar} currency={cur} />}
    </section>
  )
}
