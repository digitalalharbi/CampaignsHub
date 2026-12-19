import { useState, type ReactNode } from 'react'
import { BarChart3, Megaphone, Scale, ShoppingBag } from 'lucide-react'
import { Num } from '@/components/ui/Num'
import { StatCard } from '@/components/ui/StatCard'
import { ProviderMark } from '@/components/ProviderMark'
import { canonicalPlatform } from '@/lib/platforms'
import { formatNumber } from '@/lib/numerals'
import { providerLabel } from '@/features/campaigns/labels'
import { num, percent, wholeMoney } from './format'
import { Donut } from './StoreDonut'
import type { ThreeSourceCell, ThreeSourcesPayload } from './storeAnalyticsApi'

/**
 * STORE-ATTRIBUTION-CENTER-001 (Owner 2026-12-19) — «مركز مطابقة الإسناد للمتجر … مقارنة ثلاثية بين المنصات وGA4 والمتجر».
 *
 * One board, drawn from the one three-sources answer (never summed across sources): the three counts as cards, the two gaps against
 * the store as signed shares, each platform's three bars with its gap, and how much of the store's orders carry evidence of where
 * they came from. A measure switch moves the whole board between orders and revenue; the key names each colour and is also a
 * filter. Revenue is compared only when every figure on the board states the same currency — never converted by guess, never
 * shown beside a different one. A source that did not report is «—», never zero; a gap with no store figure to stand on is «—».
 */
type Source = 'platform' | 'site' | 'store'
type Measure = 'orders' | 'revenue'
type Row = ThreeSourcesPayload['rows'][number]

const SOURCES: Source[] = ['platform', 'site', 'store']
const META: Record<Source, { ar: string; en: string; hintAr: string; hintEn: string; color: string; icon: typeof Megaphone }> = {
  platform: { ar: 'المنصات', en: 'Platforms', hintAr: 'ما أبلغت به المنصات الإعلانية', hintEn: 'What the ad platforms reported', color: 'var(--warning)', icon: Megaphone },
  site: { ar: 'الموقع', en: 'Website', hintAr: 'ما قاسه الموقع (GA4)', hintEn: 'What the website analytics measured', color: 'var(--info)', icon: BarChart3 },
  store: { ar: 'المتجر', en: 'Store', hintAr: 'ما سجّله المتجر بدليل', hintEn: 'What the store recorded with evidence', color: 'var(--success)', icon: ShoppingBag },
}
const CELL: Record<Source, keyof Pick<Row, 'platform_reported' | 'ga4_measured' | 'store_confirmed'>> = { platform: 'platform_reported', site: 'ga4_measured', store: 'store_confirmed' }

const cellOf = (r: Row, s: Source): ThreeSourceCell | null => r[CELL[s]]
const figure = (c: ThreeSourceCell | null, m: Measure): number | null => (c ? (m === 'orders' ? c.orders : c.revenue) : null)
const sum = (xs: Array<number | null>): number | null => (xs.some((x) => x !== null) ? xs.reduce<number>((a, b) => a + (b ?? 0), 0) : null)

/** The share a source stands above (+) or below (−) the store's own figure; none without a store figure to stand on. */
export function gapShare(value: number | null, store: number | null): number | null {
  return value !== null && store !== null && store > 0 ? (value - store) / store : null
}
const signed = (g: number | null): string => (g === null ? '—' : `${g > 0 ? '+' : g < 0 ? '−' : ''}${formatNumber(Math.abs(g) * 100, { maximumFractionDigits: 1 })}%`)

/** The one currency every stated revenue figure shares, or null when they differ or one of them names none. */
export function boardCurrency(compare: ThreeSourcesPayload): string | null {
  const codes = new Set<string | null>()
  for (const r of compare.rows) {
    for (const s of SOURCES) {
      const c = cellOf(r, s)
      if (c && c.revenue !== null) codes.add(c.currency ?? (s === 'store' ? compare.store_currency : null))
    }
  }
  if (compare.store_unattributed) codes.add(compare.store_currency)

  return codes.size === 1 && [...codes][0] ? ([...codes][0] as string) : null
}

const Dot = ({ color }: { color: string }) => <span className="inline-block size-2.5 shrink-0 rounded-full" style={{ background: color }} aria-hidden />

export default function StoreAttributionCenter({ compare, ar, storeOrders }: { compare: ThreeSourcesPayload | undefined; ar: boolean; storeOrders: number }) {
  const [measure, setMeasure] = useState<Measure>('orders')
  const [hidden, setHidden] = useState<Source[]>([])
  const [on, setOn] = useState<string | null>(null)
  const rows = (compare?.rows ?? [])
    .filter((r) => SOURCES.some((s) => (cellOf(r, s)?.orders ?? 0) > 0 || (cellOf(r, s)?.revenue ?? 0) > 0))
    .sort((a, b) => (cellOf(b, 'platform')?.orders ?? 0) - (cellOf(a, 'platform')?.orders ?? 0))
  if (!compare || rows.length === 0) return null

  const currency = boardCurrency(compare)
  const m: Measure = measure === 'revenue' && currency ? 'revenue' : 'orders'
  const T = (a: string, e: string) => (ar ? a : e)
  const shown = SOURCES.filter((s) => !hidden.includes(s))
  const toggle = (s: Source) => setHidden((h) => (h.includes(s) ? h.filter((x) => x !== s) : shown.length > 1 ? [...h, s] : h))
  const fmt = (v: number | null) => (v === null ? '—' : m === 'revenue' && currency ? wholeMoney(v, currency) : num(v))
  const unattributed = compare.store_unattributed
  const totals: Record<Source, number | null> = {
    platform: sum(rows.map((r) => figure(cellOf(r, 'platform'), m))),
    site: compare.available.ga4_measured ? sum(rows.map((r) => figure(cellOf(r, 'site'), m))) : null,
    // The store's whole figure: what carries evidence of a platform plus what carries none (the orders the depth read counts).
    store: m === 'orders' ? storeOrders : sum([...rows.map((r) => figure(cellOf(r, 'store'), m)), unattributed ? unattributed.revenue : null]),
  }
  const gaps = { platform: gapShare(totals.platform, totals.store), site: gapShare(totals.site, totals.store) }
  const confirmed = sum(rows.map((r) => r.store_confirmed?.orders ?? null)) ?? 0
  const none = unattributed?.orders ?? 0
  const covered = confirmed + none > 0 ? confirmed / (confirmed + none) : null
  const peak = Math.max(1, ...rows.flatMap((r) => shown.map((s) => figure(cellOf(r, s), m) ?? 0)))

  const card = (s: Source): ReactNode => {
    const I = META[s].icon

    return (
      <StatCard key={s} testid={`store-center-card-${s}`} label={T(META[s].ar, META[s].en)} value={<Num>{fmt(totals[s])}</Num>}
        hint={s === 'site' && !compare.available.ga4_measured ? T('غير مربوط', 'Not connected') : T(META[s].hintAr, META[s].hintEn)}
        trailing={<span className="grid size-6 place-items-center rounded-md" style={{ background: `color-mix(in srgb, ${META[s].color} 16%, transparent)`, color: META[s].color }}><I size={13} aria-hidden /></span>} />
    )
  }
  const gapCard = (k: 'platform' | 'site'): ReactNode => (
    <StatCard key={`gap-${k}`} testid={`store-center-gap-${k}`} label={k === 'platform' ? T('فجوة المنصات مقابل المتجر', 'Platforms vs store gap') : T('فجوة الموقع مقابل المتجر', 'Website vs store gap')}
      value={<Num>{signed(gaps[k])}</Num>}
      hint={gaps[k] === null ? T('لا رقم متجر للمقارنة', 'No store figure to compare') : `${fmt(totals[k])} ${T('مقابل', 'vs')} ${fmt(totals.store)}`}
      trailing={<span className="grid size-6 place-items-center rounded-md bg-surface-secondary text-text-secondary"><Scale size={13} aria-hidden /></span>} />
  )

  return (
    <section data-testid="store-attribution-center" className="flex min-w-0 flex-col gap-4 rounded-2xl border border-border bg-surface p-4">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-extrabold text-text-primary">{T('مركز مطابقة الإسناد', 'Attribution match center')}</h3>
        <div role="group" aria-label={T('القياس', 'Measure')} className="flex items-center gap-1.5">
          {(['orders', 'revenue'] as Measure[]).map((k) => {
            const off = k === 'revenue' && !currency

            return (
              <button key={k} type="button" disabled={off} aria-pressed={m === k} data-testid={`store-center-measure-${k}`} onClick={() => setMeasure(k)}
                title={off ? T('تختلف عملات الأرقام، فلا تُقارن الإيرادات', 'The figures use different currencies, so revenue is not compared') : undefined}
                className={`min-h-8 rounded-full border px-3 text-xs font-bold ${m === k ? 'border-brand-600 bg-brand-600/15 text-text-primary' : 'border-border text-text-secondary'} disabled:opacity-40`}>
                {k === 'orders' ? T('الطلبات', 'Orders') : T('الإيرادات', 'Revenue')}
              </button>
            )
          })}
        </div>
      </div>

      <div className="grid grid-cols-2 items-stretch gap-3 lg:grid-cols-5">
        {card('platform')}{card('site')}{card('store')}{gapCard('platform')}{gapCard('site')}
      </div>

      <div className="grid items-stretch gap-4 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-3 rounded-2xl bg-surface-secondary/40 p-3 lg:col-span-2">
          <div role="group" aria-label={T('مفتاح المصادر', 'Sources key')} data-testid="store-center-legend" className="flex flex-wrap items-center justify-end gap-1.5">
            {SOURCES.map((s) => {
              const I = META[s].icon
              const isOn = !hidden.includes(s)

              return (
                <button key={s} type="button" aria-pressed={isOn} data-testid={`store-center-legend-${s}`} title={T(META[s].hintAr, META[s].hintEn)} onClick={() => toggle(s)}
                  className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-bold ${isOn ? 'border-border text-text-primary' : 'border-dashed border-border text-text-muted opacity-50'}`}>
                  <Dot color={META[s].color} /><I size={12} aria-hidden />{T(META[s].ar, META[s].en)}
                </button>
              )
            })}
          </div>
          <ul data-testid="store-center-rows" className="flex flex-1 flex-col justify-between gap-3">
            {rows.map((r) => {
              const key = canonicalPlatform(r.platform)
              const gap = gapShare(figure(cellOf(r, 'platform'), m), figure(cellOf(r, 'store'), m))

              return (
                <li key={r.platform} data-testid={`store-center-row-${key}`} className="grid min-w-0 grid-cols-[2.25rem_minmax(0,1fr)_auto] items-center gap-3">
                  <span className="grid size-9 place-items-center rounded-full bg-surface"><ProviderMark provider={key} size={16} bare /></span>
                  <div className="flex min-w-0 flex-col gap-1" dir="ltr">
                    {shown.map((s) => {
                      const v = figure(cellOf(r, s), m)

                      return (
                        <div key={s} className="flex items-center gap-2" title={`${providerLabel(key, ar ? 'ar' : 'en')} — ${T(META[s].ar, META[s].en)}`}>
                          <span className="h-2.5 rounded-full transition-[width]" style={{ width: v === null ? '0%' : `${Math.max(v > 0 ? 2 : 0, (v / peak) * 86)}%`, background: META[s].color }} />
                          <span className="tnum shrink-0 text-xs font-bold text-text-secondary"><Num>{fmt(v)}</Num></span>
                        </div>
                      )
                    })}
                  </div>
                  <span className="tnum rounded-full bg-surface px-2 py-0.5 text-xs font-bold text-text-secondary" data-testid={`store-center-row-gap-${key}`}><Num>{signed(gap)}</Num></span>
                </li>
              )
            })}
          </ul>
        </div>

        <div data-testid="store-center-coverage" className="flex min-w-0 flex-col items-center justify-center gap-3 rounded-2xl bg-surface-secondary/40 p-3">
          <h4 className="self-start text-xs font-extrabold text-text-secondary">{T('تغطية المطابقة', 'Match coverage')}</h4>
          <Donut testId="store-center-donut" active={on} onActive={setOn} size="h-32 w-32" total={covered === null ? '—' : percent(covered, 0)} totalLabel={T('طلبات بدليل مصدر', 'Orders with a source')}
            parts={[
              { key: 'confirmed', label: T('بدليل مصدر', 'With evidence'), value: confirmed, color: META.store.color },
              { key: 'none', label: T('بلا مصدر', 'No source'), value: none, color: 'var(--text-muted)' },
            ]} />
          <ul className="flex w-full flex-col gap-1.5 text-xs font-semibold text-text-secondary">
            <li className="flex items-center justify-between gap-2"><span className="flex items-center gap-1.5"><Dot color={META.store.color} />{T('بدليل مصدر', 'With evidence')}</span><span className="tnum font-extrabold text-text-primary"><Num>{num(confirmed)}</Num></span></li>
            <li className="flex items-center justify-between gap-2"><span className="flex items-center gap-1.5"><Dot color="var(--text-muted)" />{T('بلا مصدر', 'No source')}</span><span className="tnum font-extrabold text-text-primary"><Num>{num(none)}</Num></span></li>
          </ul>
        </div>
      </div>
    </section>
  )
}
