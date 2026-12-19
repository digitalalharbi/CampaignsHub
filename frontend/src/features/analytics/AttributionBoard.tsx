import { useMemo, useState, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, BarChart3, Megaphone, Scale, ShoppingBag } from 'lucide-react'
import { ProviderMark } from '@/components/ProviderMark'
import { StatCard } from '@/components/ui/StatCard'
import { Num } from '@/components/ui/Num'
import { canonicalPlatform } from '@/lib/platforms'
import { providerLabel } from '@/features/campaigns/labels'
import { ChartCard, KpiSparkline, MetricLineChart } from './charts'
import { platformColor } from './components'
import { Donut } from './StoreDonut'
import { compact, money, num, percent, ratio } from './format'
import type { MatchPayload } from './ga4/matchTypes'
import type { ThreeSourcesPayload } from './storeAnalyticsApi'

/**
 * ATTRIBUTION-BOARD-001 (Owner 2026-12-19) — «مطابقة الإسناد» as ONE analytical board, drawn by the analytics tab, the live link and the
 * saved report from the same inputs.
 *
 * Three sources count the same sales in three ways: what the platforms reported, what the website measured and what the store confirmed.
 * They are laid side by side and NEVER added; a difference is a difference of method, not proof of a double count, so no
 * figure here is called an error. A source the project does not have is simply not drawn; a figure a source did not state is «—».
 *
 *  - four cards that are also the path: platforms → website → store, then the gap between them;
 *  - a paired bar per platform (its mark, then one slim bar per source) with the gap as a neutral chip;
 *  - a ring of the attributed results by source, the store's unattributed orders as the muted part;
 *  - a daily line of the three sources, when the host has the daily series;
 *  - one switch of five measures: orders, revenue, cost per order, return, the gap.
 *
 * Money is compared only where it shares a unit (USD, from the match); the store's own currency stays beside its own figure.
 */
export type BoardMetric = 'orders' | 'revenue' | 'cost' | 'roas' | 'gap'
export type SourceKey = 'platform' | 'site' | 'store'

export interface BoardRow {
  platform: string
  /** orders / revenue(USD) per source; null = the source did not state it. */
  orders: Record<SourceKey, number | null>
  revenueUsd: Record<SourceKey, number | null>
  spendUsd: number | null
}

export interface DailyPoint { date: string; platform: number | null; site: number | null; store: number | null }

export interface BoardInput {
  rows: BoardRow[]
  has: Record<SourceKey, boolean>
  storeUnattributed: number | null
  /** Every order the store recorded in the period (attributed or not) — shown as a neutral chip when the store attributes none to a platform. */
  storeTotal: number | null
  /** The store's own revenue, in its own currency — shown beside its figure, never compared with USD. */
  storeRevenue: { amount: number; currency: string } | null
  /** Site orders that no platform got (other paid, direct, organic…), for the ring when there is no store. */
  siteOther: number | null
}

/** Builds the board's input from the two payloads the product already has; either may be absent. */
export function boardInput(match: MatchPayload | null | undefined, three: ThreeSourcesPayload | null | undefined): BoardInput {
  const byPlatform = new Map<string, BoardRow>()
  const get = (key: string): BoardRow => {
    const k = canonicalPlatform(key)
    let r = byPlatform.get(k)
    if (!r) { r = { platform: k, orders: { platform: null, site: null, store: null }, revenueUsd: { platform: null, site: null, store: null }, spendUsd: null }; byPlatform.set(k, r) }

    return r
  }
  for (const p of match?.platforms ?? []) {
    const r = get(p.platform)
    r.orders.platform = p.claimed?.conversions ?? null
    r.orders.site = p.ga4?.purchases ?? null
    r.revenueUsd.platform = p.claimed?.revenue_usd ?? null
    r.revenueUsd.site = p.ga4?.revenue_usd ?? null
    r.spendUsd = p.claimed?.spend_usd ?? null
  }
  let storeRevenue = 0
  let storeCurrency = three?.store_currency ?? null
  for (const t of three?.rows ?? []) {
    const r = get(t.platform)
    if (r.orders.platform === null) r.orders.platform = t.platform_reported?.orders ?? null
    if (r.orders.site === null) r.orders.site = t.ga4_measured?.orders ?? null
    r.orders.store = t.store_confirmed?.orders ?? null
    if (t.store_confirmed?.revenue != null) { storeRevenue += t.store_confirmed.revenue; storeCurrency = t.store_confirmed.currency ?? storeCurrency }
  }
  const rows = [...byPlatform.values()].filter((r) => Object.values(r.orders).some((v) => v !== null && v > 0) || Object.values(r.revenueUsd).some((v) => v !== null && v > 0))
  // A store is a comparison reference only when it ATTRIBUTES orders to platforms. A store whose per-platform figures are all zero (a
  // new store, a demo store, no tracking links) has nothing to compare: drawing «platforms 302, store 0, gap 100%» would read as an
  // error rate that was never measured.
  const storeAttributed = rows.reduce((a, r) => a + (r.orders.store ?? 0), 0)
  const has: Record<SourceKey, boolean> = {
    platform: rows.some((r) => r.orders.platform !== null),
    site: rows.some((r) => r.orders.site !== null),
    store: Boolean(three?.available?.store_confirmed) && storeAttributed > 0,
  }
  const storeTotal = three?.available?.store_confirmed ? storeAttributed + (three?.store_unattributed?.orders ?? 0) : null
  const other = (match?.other_paid?.ga4.purchases ?? 0) + (match?.unattributed?.classes ?? []).reduce((a, c) => a + (c.purchases ?? 0), 0)

  return {
    rows,
    has,
    storeUnattributed: three?.store_unattributed?.orders ?? null,
    storeTotal: storeTotal !== null && storeTotal > 0 ? storeTotal : null,
    storeRevenue: has.store && storeRevenue > 0 && storeCurrency ? { amount: storeRevenue, currency: storeCurrency } : null,
    siteOther: other > 0 ? Math.round(other) : null,
  }
}

const SOURCE: Record<SourceKey, { ar: string; en: string; color: string; icon: typeof Megaphone; hintAr: string; hintEn: string }> = {
  platform: { ar: 'المنصات', en: 'Platforms', color: '#f5b942', icon: Megaphone, hintAr: 'ما أبلغت به المنصات الإعلانية', hintEn: 'What the ad platforms reported' },
  site: { ar: 'الموقع', en: 'Website', color: '#60a5fa', icon: BarChart3, hintAr: 'ما قاسه الموقع (التحليلات)', hintEn: 'What the website analytics measured' },
  store: { ar: 'المتجر', en: 'Store', color: 'var(--brand-600)', icon: ShoppingBag, hintAr: 'ما أكّده المتجر', hintEn: 'What the store confirmed' },
}
const METRICS: Array<{ key: BoardMetric; ar: string; en: string }> = [
  { key: 'orders', ar: 'الطلبات', en: 'Orders' },
  { key: 'revenue', ar: 'الإيرادات', en: 'Revenue' },
  { key: 'cost', ar: 'تكلفة الطلب', en: 'Cost per order' },
  { key: 'roas', ar: 'العائد', en: 'Return' },
  { key: 'gap', ar: 'فجوة الإسناد', en: 'Gap' },
]
const SOURCES: SourceKey[] = ['platform', 'site', 'store']

/** One figure of one row for one source and measure — null when it cannot honestly be stated. */
export function figureOf(metric: BoardMetric, src: SourceKey, r: { orders: Record<SourceKey, number | null>; revenueUsd: Record<SourceKey, number | null>; spendUsd: number | null }): number | null {
  const orders = r.orders[src]
  if (metric === 'orders' || metric === 'gap') return orders
  if (metric === 'revenue') return r.revenueUsd[src]
  if (metric === 'cost') return r.spendUsd !== null && orders !== null && orders > 0 ? r.spendUsd / orders : null
  const rev = r.revenueUsd[src]

  return r.spendUsd !== null && r.spendUsd > 0 && rev !== null ? rev / r.spendUsd : null
}

const sum = (xs: Array<number | null>): number | null => {
  const v = xs.filter((x): x is number => x !== null)

  return v.length === 0 ? null : v.reduce((a, b) => a + b, 0)
}

/** The measure's total for one source over the rows that state it (ratios from the sums, never an average of ratios). */
function totalOf(metric: BoardMetric, src: SourceKey, rows: BoardRow[]): number | null {
  if (metric === 'orders' || metric === 'gap') return sum(rows.map((r) => r.orders[src]))
  if (metric === 'revenue') return sum(rows.map((r) => r.revenueUsd[src]))
  const stated = rows.filter((r) => r.orders[src] !== null && r.spendUsd !== null)
  const spend = sum(stated.map((r) => r.spendUsd))
  if (metric === 'cost') { const o = sum(stated.map((r) => r.orders[src])); return spend !== null && o !== null && o > 0 ? spend / o : null }
  const withRev = rows.filter((r) => r.revenueUsd[src] !== null && r.spendUsd !== null)
  const s2 = sum(withRev.map((r) => r.spendUsd))

  return s2 !== null && s2 > 0 ? (sum(withRev.map((r) => r.revenueUsd[src])) ?? 0) / s2 : null
}

/** Every money figure on this board comes from the match payload's `revenue_usd` / `spend_usd`: the unit is in the name, as the money guard requires. */
const usdText = (usd: number): string => money(usd, 'USD')

function textOf(metric: BoardMetric, v: number | null): string {
  if (v === null) return '—'
  if (metric === 'revenue' || metric === 'cost') return usdText(v)
  if (metric === 'roas') return ratio(v)

  return compact(v)
}

export function AttributionBoard({ input, daily, ar, testId = 'attribution-board', footer }: { input: BoardInput; daily?: DailyPoint[]; ar: boolean; testId?: string; footer?: ReactNode }) {
  const [metric, setMetric] = useState<BoardMetric>('orders')
  const T = (a: string, e: string) => (ar ? a : e)
  const { rows, has } = input
  const shown = SOURCES.filter((s) => has[s])
  // The key is also a filter: pressing a source hides its bars, so a reader can isolate one reading. The last visible source stays.
  const [hidden, setHidden] = useState<SourceKey[]>([])
  const visible = shown.filter((s) => !hidden.includes(s))
  const toggle = (s: SourceKey) => setHidden((h) => (h.includes(s) ? h.filter((x) => x !== s) : visible.length > 1 ? [...h, s] : h))
  const barMetric: BoardMetric = metric === 'gap' ? 'orders' : metric
  // The reference a gap is measured against: the store when the project has one, else the website.
  const reference: SourceKey | null = has.store ? 'store' : has.site ? 'site' : null
  const gapSource = metric === 'orders' || metric === 'gap' ? reference : has.site ? 'site' : null

  const gapOf = (r: BoardRow): number | null => {
    if (!gapSource || !has.platform) return null
    const a = figureOf(barMetric, 'platform', r)
    const b = figureOf(barMetric, gapSource, r)

    return a !== null && b !== null ? a - b : null
  }
  const totalGap = useMemo(() => {
    if (!gapSource || !has.platform) return null
    const a = totalOf(barMetric, 'platform', rows)
    const b = totalOf(barMetric, gapSource, rows)

    return a !== null && b !== null ? { value: a - b, share: a !== 0 ? (a - b) / a : null } : null
  }, [rows, barMetric, gapSource, has.platform])

  const parts = useMemo(() => {
    const out: Array<{ key: string; label: string; value: number; color: string }> = []
    rows.forEach((r) => {
      const v = has.store ? r.orders.store : r.orders.site
      if (v !== null && v > 0) out.push({ key: r.platform, label: providerLabel(r.platform, ar ? 'ar' : 'en'), value: v, color: platformColor(r.platform) })
    })
    const unattributed = has.store ? input.storeUnattributed : input.siteOther
    if (unattributed !== null && unattributed > 0) out.push({ key: '__unattributed', label: T('غير مسندة', 'Unattributed'), value: unattributed, color: 'var(--text-muted)' })

    return out
  }, [rows, has.store, input.storeUnattributed, input.siteOther, ar])
  const [active, setActive] = useState<string | null>(null)
  const ringTotal = parts.reduce((a, p) => a + p.value, 0)

  if (rows.length === 0 || shown.length === 0) return null
  const peak = Math.max(1, ...rows.flatMap((r) => visible.map((s) => figureOf(barMetric, s, r) ?? 0)))
  const Arrow = ar ? ArrowLeft : ArrowRight
  const maxGap = Math.max(1, ...rows.map((r) => Math.abs(gapOf(r) ?? 0)))
  // The daily series is ORDERS per source: a card draws its line only while the board shows orders (or their gap), never under revenue or cost.
  const sparkable = barMetric === 'orders'
  const pointsOf = (s: SourceKey): number[] => (daily ?? []).map((d) => d[s]).filter((v): v is number => v !== null)
  const gapPoints: number[] = reference ? (daily ?? []).flatMap((d) => (d.platform !== null && d[reference] !== null ? [d.platform - (d[reference] as number)] : [])) : []
  const sparkOf = (pts: number[], color: string) => (sparkable && pts.length >= 2 ? <div className="h-9" aria-hidden data-testid={`${testId}-spark`}><KpiSparkline points={pts} color={color} height={36} /></div> : undefined)
  const legend = metric === 'gap' ? (
    <div data-testid={`${testId}-legend`} className="flex flex-wrap items-center justify-end gap-1.5 text-[11px] font-semibold text-text-secondary">
      <span className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5"><span aria-hidden className="size-2.5 rounded-full" style={{ background: SOURCE.platform.color }} />{T('المنصات أعلى', 'Platforms higher')}</span>
      <span className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5"><span aria-hidden className="size-2.5 rounded-full" style={{ background: SOURCE.site.color }} />{T('المنصات أدنى', 'Platforms lower')}</span>
    </div>
  ) : (
    <div role="group" aria-label={T('مفتاح المصادر', 'Sources key')} data-testid={`${testId}-legend`} className="flex flex-wrap items-center justify-end gap-1.5">
      {shown.map((s) => {
        const Icon = SOURCE[s].icon
        const on = !hidden.includes(s)
        const hint = T(SOURCE[s].hintAr, SOURCE[s].hintEn)

        return (
          <button key={s} type="button" aria-pressed={on} data-testid={`${testId}-legend-${s}`} title={hint} aria-label={`${T(SOURCE[s].ar, SOURCE[s].en)} — ${hint}`} onClick={() => toggle(s)}
            className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-bold transition-opacity ${on ? 'border-border text-text-primary' : 'border-dashed border-border text-text-muted opacity-50'}`}>
            <span aria-hidden className="size-2.5 rounded-full" style={{ background: SOURCE[s].color }} />
            <Icon size={12} aria-hidden />{T(SOURCE[s].ar, SOURCE[s].en)}
          </button>
        )
      })}
    </div>
  )

  return (
    <section data-testid={testId} className="flex min-w-0 flex-col gap-4">
      <div role="group" aria-label={T('المؤشر', 'Measure')} data-testid={`${testId}-metrics`} className="flex flex-wrap gap-1.5">
        {METRICS.filter((m) => m.key !== 'gap' || (has.platform && reference !== null)).map((m) => (
          <button key={m.key} type="button" aria-pressed={metric === m.key} data-testid={`${testId}-metric-${m.key}`} onClick={() => setMetric(m.key)}
            className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${metric === m.key ? 'border-brand-500 bg-brand-500/10 text-text-primary' : 'border-border text-text-muted hover:text-text-primary'}`}>
            {ar ? m.ar : m.en}
          </button>
        ))}
      </div>

      {!has.store && input.storeTotal !== null && (
        <span data-testid={`${testId}-store-total`} title={T('طلبات المتجر لم تُسنَد لأي منصة، فلا مقارنة معها', 'The store attributed none of its orders to a platform, so there is nothing to compare')} className="inline-flex w-fit items-center gap-1.5 rounded-full border border-border bg-surface-secondary px-2.5 py-1 text-xs font-bold text-text-secondary">
          <ShoppingBag size={13} aria-hidden /><span className="tnum" dir="ltr"><Num>{num(input.storeTotal)}</Num></span>
          <span className="sr-only">{T('طلبات المتجر لم تُسنَد لأي منصة، فلا مقارنة معها', 'The store attributed none of its orders to a platform, so there is nothing to compare')}</span>
        </span>
      )}

      {/* The path: platforms → website → store, then the gap between them — the relation between the sources, by icons. */}
      <div data-testid={`${testId}-path`} className="grid min-w-0 grid-cols-2 items-stretch gap-2 lg:flex lg:flex-nowrap [&>*]:min-w-0">
        {shown.map((s, i) => {
          const Icon = SOURCE[s].icon
          const v = totalOf(barMetric, s, rows)

          return (
            <div key={s} className="flex min-w-0 flex-1 items-center gap-2">
              <div className="min-w-0 flex-1" style={{ ['--src' as string]: SOURCE[s].color }}>
                <StatCard
                  testid={`${testId}-card-${s}`}
                  label={<span className="inline-flex items-center gap-1.5"><Icon size={14} aria-hidden style={{ color: SOURCE[s].color }} />{T(SOURCE[s].ar, SOURCE[s].en)}</span>}
                  value={<span dir="ltr">{textOf(barMetric, v)}</span>}
                  exact={v !== null ? String(v) : undefined}
                  spark={sparkOf(pointsOf(s), SOURCE[s].color)}
                />
              </div>
              {i < shown.length - 1 && <Arrow size={16} aria-hidden className="hidden shrink-0 text-text-muted lg:block" />}
            </div>
          )
        })}
        {totalGap && (
          <div className="min-w-0 flex-1" data-testid={`${testId}-card-gap`}>
            <StatCard
              tone="neutral"
              label={<span className="inline-flex items-center gap-1.5"><Scale size={14} aria-hidden />{T('الفجوة', 'Gap')}{gapSource && <span className="inline-flex items-center gap-0.5 text-text-muted"><Megaphone size={11} aria-hidden />{gapSource === 'store' ? <ShoppingBag size={11} aria-hidden /> : <BarChart3 size={11} aria-hidden />}</span>}</span>}
              value={<span dir="ltr">{totalGap.value > 0 ? '+' : ''}{textOf(barMetric, totalGap.value)}</span>}
              hint={totalGap.share !== null ? `${percent(Math.abs(totalGap.share), 0)}` : undefined}
              spark={sparkOf(gapPoints, 'var(--text-muted)')}
            />
          </div>
        )}
      </div>

      <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <ChartCard title={T('كل منصة بمصادر القياس', 'Each platform by source')} action={legend} className="h-full">
          <ul data-testid={`${testId}-bars`} className="flex flex-1 flex-col justify-between gap-3">
            {rows.map((r) => {
              const g = gapOf(r)

              return (
                <li key={r.platform} data-testid={`${testId}-row-${r.platform}`} className="grid min-w-0 grid-cols-[2.25rem_minmax(0,1fr)_auto] items-center gap-3">
                  <span title={providerLabel(r.platform, ar ? 'ar' : 'en')} className="grid h-9 w-9 place-items-center rounded-full bg-surface-secondary"><ProviderMark provider={r.platform} size={16} bare /></span>
                  <span className="flex min-w-0 flex-col gap-1">
                    {metric === 'gap' ? (
                      <span className="flex items-center gap-2"><span className="h-2 rounded-full" style={{ width: `${g === null ? 0 : Math.max(3, (Math.abs(g) / maxGap) * 100)}%`, background: g !== null && g < 0 ? '#60a5fa' : '#f5b942' }} /></span>
                    ) : visible.map((s) => {
                      const v = figureOf(barMetric, s, r)

                      return (
                        <span key={s} className="flex items-center gap-2" title={`${T(SOURCE[s].ar, SOURCE[s].en)} ${textOf(barMetric, v)}`}>
                          <span className="h-2.5 rounded-full transition-[width]" style={{ width: v === null ? '0%' : `${Math.max(2, (v / peak) * 100)}%`, background: SOURCE[s].color }} />
                          <span className="tnum text-[11px] font-bold text-text-primary" dir="ltr"><Num>{textOf(barMetric, v)}</Num></span>
                        </span>
                      )
                    })}
                  </span>
                  <span data-testid={`${testId}-gap-${r.platform}`} className="tnum inline-flex items-center gap-1 rounded-full bg-surface-secondary px-2 py-0.5 text-xs font-bold text-text-secondary" dir="ltr">
                    <Scale size={11} aria-hidden /><Num>{g === null ? '—' : `${g > 0 ? '+' : ''}${textOf(barMetric, g)}`}</Num>
                  </span>
                </li>
              )
            })}
          </ul>
        </ChartCard>

        {parts.length > 0 && (
          <ChartCard title={T('توزيع النتائج المسندة', 'Attributed results by source')} className="h-full">
            <div className="flex flex-1 flex-col items-center justify-center gap-3">
              <Donut testId={`${testId}-ring`} parts={parts} active={active} onActive={setActive} total={compact(ringTotal)} totalLabel={has.store ? T('طلبات المتجر', 'Store orders') : T('طلبات الموقع', 'Website orders')} size="h-32 w-32" />
              <ul className="flex w-full flex-col gap-1" onMouseLeave={() => setActive(null)}>
                {parts.map((p) => (
                  <li key={p.key} onMouseEnter={() => setActive(p.key)} className={`flex items-center justify-between gap-2 rounded-lg px-1.5 py-0.5 text-xs ${active && active !== p.key ? 'opacity-50' : ''}`}>
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                      <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: p.color }} />
                      {p.key !== '__unattributed' && <ProviderMark provider={p.key} size={13} bare />}
                      <span className="truncate font-semibold text-text-secondary" title={p.label}>{p.label}</span>
                    </span>
                    <span className="tnum shrink-0 font-bold text-text-primary" dir="ltr"><Num>{`${num(p.value)} · ${percent(p.value / ringTotal, 0)}`}</Num></span>
                  </li>
                ))}
              </ul>
            </div>
          </ChartCard>
        )}
      </div>

      {daily && daily.filter((d) => shown.some((s) => d[s] !== null)).length > 1 && (
        <ChartCard title={T('الاتجاه اليومي للطلبات', 'Daily orders')}>
          <div data-testid={`${testId}-line`}>
            <MetricLineChart
              height={220}
              connectNulls
              data={daily.map((d) => ({ date: d.date, platform: d.platform, site: d.site, store: d.store }))}
              series={shown.map((s) => ({ key: s, name: T(SOURCE[s].ar, SOURCE[s].en), color: SOURCE[s].color, kind: 'num' as const }))}
            />
          </div>
        </ChartCard>
      )}
      {footer}
    </section>
  )
}

