import { useMemo, useState } from 'react'
import { Calculator, CheckCircle2, ChevronDown, CircleHelp, Crosshair, Radar, Route, ShoppingBag } from 'lucide-react'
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
  tracker: { ar: 'سكربت التتبع', en: 'Tracking script', icon: Radar },
}

const label = (n: string | null | undefined, ar: boolean) => n ?? (ar ? 'غير مطابق' : 'Not matched')
const money = (v: number | null, c: string | null) => (v === null || !c ? '—' : wholeMoney(v, c))

function Bar({ value, peak, color }: { value: number; peak: number; color: string }) {
  return <span className="block h-1.5 overflow-hidden rounded-full bg-surface" dir="ltr"><span className="block h-full rounded-full" style={{ width: `${peak > 0 ? Math.max(value > 0 ? 3 : 0, (value / peak) * 100) : 0}%`, background: color }} /></span>
}

function PathTree({ platforms, ar, currency, only }: { platforms: TrailPlatform[]; ar: boolean; currency: string | null; only: string | null }) {
  const [open, setOpen] = useState<string | null>(null)
  const shown = platforms.filter((p) => !only || canonicalPlatform(p.platform) === only)
  const peak = Math.max(1, ...shown.flatMap((p) => p.campaigns.map((c) => c.orders)))

  return (
    <ul data-testid="store-trail-paths" className="flex min-w-0 flex-col gap-2">
      {shown.flatMap((p) => p.campaigns.map((c, i) => {
        const key = `${p.platform}:${i}`
        const color = platformColor(canonicalPlatform(p.platform))
        const isOpen = open === key
        const deep = c.ad_sets.length > 0

        return (
          <li key={key} data-testid="store-trail-campaign" className="min-w-0 rounded-xl bg-surface-secondary/40">
            <button type="button" disabled={!deep} aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : key)}
              className="grid w-full min-w-0 grid-cols-[1.75rem_minmax(0,1fr)_auto_1rem] items-center gap-3 rounded-xl px-3 py-2 text-start disabled:cursor-default">
              <ProviderMark provider={canonicalPlatform(p.platform)} size={16} bare />
              <span className="flex min-w-0 flex-col gap-1">
                <span className="truncate text-sm font-bold text-text-primary" title={label(c.name, ar)}>{label(c.name, ar)}</span>
                <Bar value={c.orders} peak={peak} color={color} />
              </span>
              <span className="tnum text-xs font-extrabold text-text-primary"><Num>{`${num(c.orders)} · ${money(c.revenue, currency)}`}</Num></span>
              {deep ? <ChevronDown size={14} className={`text-text-muted transition-transform ${isOpen ? 'rotate-180' : ''}`} aria-hidden /> : <span />}
            </button>
            {isOpen && (
              <ul className="flex min-w-0 flex-col gap-2 px-3 pb-3 ps-12">
                {c.ad_sets.map((s, j) => (
                  <li key={j} className="flex min-w-0 flex-col gap-1.5 border-s-2 ps-3" style={{ borderColor: color }}>
                    <span className="flex min-w-0 items-center justify-between gap-2 text-xs font-bold text-text-primary">
                      <span className="truncate" title={label(s.name, ar)}>{label(s.name, ar)}</span>
                      <span className="tnum shrink-0"><Num>{num(s.orders)}</Num></span>
                    </span>
                    {s.ads.map((a) => (
                      <span key={a.name} className="flex min-w-0 items-center justify-between gap-2 text-[11px] font-semibold text-text-secondary ps-3">
                        <span className="truncate" title={a.name}>{a.name}</span>
                        <span className="tnum shrink-0"><Num>{`${num(a.orders)} · ${money(a.revenue, currency)}`}</Num></span>
                      </span>
                    ))}
                  </li>
                ))}
              </ul>
            )}
          </li>
        )
      }))}
    </ul>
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

function OrderRow({ o, ar, currency, shown, onToggle }: { o: TrailOrder; ar: boolean; currency: string | null; shown: boolean; onToggle: () => void }) {
  const T = (a: string, e: string) => (ar ? a : e)
  const key = o.platform ? canonicalPlatform(o.platform) : null
  const path = [o.campaign, o.ad_set, o.ad].filter(Boolean).join(' › ')

  return (
    <li data-testid="store-trail-order" className="min-w-0 rounded-xl bg-surface-secondary/40">
      <button type="button" onClick={onToggle} aria-expanded={shown} className="grid w-full min-w-0 grid-cols-[0.75rem_1.75rem_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2 text-start">
        <span className="size-2.5 rounded-full" style={{ background: META[o.tier].color }} title={T(META[o.tier].ar, META[o.tier].en)} aria-hidden />
        {key ? <ProviderMark provider={key} size={16} bare /> : <Crosshair size={16} className="text-text-muted" aria-hidden />}
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-xs font-bold text-text-primary" title={path || T(META[o.tier].ar, META[o.tier].en)}>{path || T(META[o.tier].ar, META[o.tier].en)}</span>
          <span className="tnum text-[11px] font-semibold text-text-muted" dir="ltr"><Num>{o.placed_on ?? '—'}</Num></span>
        </span>
        <span className="tnum text-xs font-extrabold text-text-primary"><Num>{money(o.revenue, currency)}</Num></span>
      </button>
      {shown && (
        <dl className="flex min-w-0 flex-wrap gap-x-5 gap-y-1 px-3 pb-3 ps-12 text-[11px] font-semibold text-text-secondary">
          {([['platform', T('المنصة', 'Platform'), key ? providerLabel(key, ar ? 'ar' : 'en') : null], ['campaign', T('الحملة', 'Campaign'), o.campaign], ['ad_set', T('المجموعة', 'Ad group'), o.ad_set], ['ad', T('الإعلان', 'Ad'), o.ad]] as const).map(([k, l, v]) => (
            <div key={k} className="flex min-w-0 max-w-full items-baseline gap-1"><dt className="shrink-0 text-text-muted">{l}</dt><dd className="truncate font-bold text-text-primary" title={v ?? undefined}>{v ?? '—'}</dd></div>
          ))}
          {o.reference && <div className="flex items-baseline gap-1"><dt className="text-text-muted">{T('رقم الطلب', 'Order')}</dt><dd className="tnum font-bold text-text-primary"><Num>{o.reference}</Num></dd></div>}
          <div className="flex items-center gap-1.5" data-testid="store-trail-layers">
            {o.layers.length === 0 && <span className="text-text-muted">{T('بلا أثر', 'No trace')}</span>}
            {o.layers.map((l) => { const L = LAYER[l]; return <span key={l} title={T(L.ar, L.en)} className="inline-flex items-center gap-1 rounded-full bg-surface px-2 py-0.5"><L.icon size={11} aria-hidden />{T(L.ar, L.en)}</span> })}
          </div>
        </dl>
      )}
    </li>
  )
}

export default function StoreTrailBoard({ data, ar }: { data: StoreTrailPayload | undefined; ar: boolean }) {
  const [active, setActive] = useState<string | null>(null)
  const [only, setOnly] = useState<string | null>(null)
  const [openOrder, setOpenOrder] = useState<number | null>(null)
  const platforms = useMemo(() => data?.platforms ?? [], [data])
  if (!data || data.state !== 'ready' || !data.tiers) return null

  const T = (a: string, e: string) => (ar ? a : e)
  const cur = data.currency
  const diffs = data.differences.filter((d) => d.gap !== 0 || d.claimed > 0)

  return (
    <section data-testid="store-trail" className="flex min-w-0 flex-col gap-4 rounded-2xl border border-border bg-surface p-4">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-extrabold text-text-primary"><Route size={15} aria-hidden />{T('مسار مصدر الطلب', 'Order source trail')}</h3>
        <span data-testid="store-trail-coverage" className="inline-flex items-center gap-2 text-xs font-bold text-text-secondary" title={T('طلبات ربطها سكربت التتبع بزيارة قبلها من إجمالي الطلبات', 'Orders the tracking script tied to an earlier visit, of all orders')}>
          <Radar size={13} aria-hidden />{T('تغطية التتبع', 'Tracking coverage')}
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
          <div data-testid="store-trail-platforms" className="flex min-w-0 flex-wrap gap-2">
            <button type="button" aria-pressed={only === null} onClick={() => setOnly(null)} className={`rounded-full border px-3 py-1 text-xs font-bold ${only === null ? 'border-brand-500 bg-brand-500/10 text-text-primary' : 'border-border text-text-secondary'}`}>{T('كل المنصات', 'All platforms')}</button>
            {platforms.map((p) => {
              const k = canonicalPlatform(p.platform)

              return (
                <button key={p.platform} type="button" aria-pressed={only === k} onClick={() => setOnly(only === k ? null : k)} title={providerLabel(k, ar ? 'ar' : 'en')}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold ${only === k ? 'border-brand-500 bg-brand-500/10 text-text-primary' : 'border-border text-text-secondary'}`}>
                  <ProviderMark provider={k} size={14} bare /><span className="tnum"><Num>{num(p.orders)}</Num></span>
                </button>
              )
            })}
          </div>
          <PathTree platforms={platforms} ar={ar} currency={cur} only={only} />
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

      {data.recent.length > 0 && (
        <ul data-testid="store-trail-orders" className="flex min-w-0 flex-col gap-2">
          {data.recent.map((o, i) => <OrderRow key={i} o={o} ar={ar} currency={cur} shown={openOrder === i} onToggle={() => setOpenOrder(openOrder === i ? null : i)} />)}
        </ul>
      )}
    </section>
  )
}
