import { useState } from 'react'
import { ArrowLeftRight, Calculator, CircleHelp, Radar, Route, ShieldCheck } from 'lucide-react'
import { Num } from '@/components/ui/Num'
import { StatCard } from '@/components/ui/StatCard'
import { ProviderMark } from '@/components/ProviderMark'
import { canonicalPlatform } from '@/lib/platforms'
import { platformColor } from '@/lib/colors'
import { providerLabel } from '@/features/campaigns/labels'
import { num, percent, wholeMoney } from './format'
import { Donut } from './StoreDonut'
import type { StoreTrailPayload, TrailDifference, TrailPlatform } from './storeAnalyticsApi'

/**
 * STORE-TRAIL-EXEC-001 (Owner 2026-12-22) — the client reads outputs only: how many real store orders each platform brought, the
 * totals, the platform's claim beside it and why they differ. Campaign, ad-group, ad and order rows stay in the backend answer and are
 * never drawn here. One board for the analytics store tab and the live and saved reports. An order with no evidence is «غير معروف»,
 * never guessed into a platform. Money only where the server sent it; a null is «—».
 */
const money = (v: number | null, c: string | null) => (v === null || !c ? '—' : wholeMoney(v, c))

const REASON = {
  measured: { icon: ShieldCheck, color: 'var(--success)' },
  estimated: { icon: Calculator, color: 'var(--info)' },
  unexplained: { icon: CircleHelp, color: 'var(--text-muted)' },
} as const

const SHORT: Record<string, { ar: string; en: string }> = {
  overlap: { ar: 'تداخل منصات', en: 'Platforms overlap' },
  voided: { ar: 'طلبات ملغاة', en: 'Voided orders' },
  untraced: { ar: 'بلا أثر تتبع', en: 'No tracking trace' },
  unexplained: { ar: 'غير مفسَّر', en: 'Unexplained' },
}

function PlatformCard({ p, d, total, currency, ar }: { p: TrailPlatform; d: TrailDifference | undefined; total: number; currency: string | null; ar: boolean }) {
  const key = canonicalPlatform(p.platform)
  const T = (a: string, e: string) => (ar ? a : e)
  const color = platformColor(key)
  const claimed = d?.claimed ?? null
  const peak = Math.max(1, p.orders, claimed ?? 0)
  const reasons = d && d.gap > 0
    ? [...d.reasons.map((r) => ({ key: r.key, kind: r.kind, value: r.orders, text: ar ? r.ar : r.en })),
      ...(d.unexplained > 0 ? [{ key: 'unexplained', kind: 'unexplained' as const, value: d.unexplained, text: T('فرق لا يفسّره دليل في الطلبات', 'A difference no order evidence explains') }] : [])]
    : []

  return (
    <li data-testid={`store-trail-platform-${key}`} className="min-w-0">
      <StatCard
        label={<span className="flex min-w-0 items-center gap-2"><ProviderMark provider={key} size={18} bare /><span className="truncate">{providerLabel(key, ar ? 'ar' : 'en')}</span></span>}
        value={<Num>{num(p.orders)}</Num>}
        hint={money(p.revenue, currency)}
        trailing={<span className="tnum rounded-full bg-surface-secondary px-2 py-0.5 text-[11px] font-bold text-text-secondary"><Num>{percent(total > 0 ? p.orders / total : null, 0)}</Num></span>}
        spark={claimed !== null ? (
        <div className="flex min-w-0 flex-col gap-1" data-testid={`store-trail-diff-${key}`} title={T('ما تقوله المنصة مقابل ما يؤكده المتجر', 'What the platform claims against what the store confirms')}>
          <span className="flex h-1.5 overflow-hidden rounded-full bg-surface-secondary" dir="ltr"><span className="block h-full rounded-full" style={{ width: `${(p.orders / peak) * 100}%`, background: color }} /></span>
          <span className="flex h-1.5 overflow-hidden rounded-full bg-surface-secondary" dir="ltr">
            <span className="block h-full" style={{ width: `${(Math.min(p.orders, claimed) / peak) * 100}%`, background: color, opacity: 0.45 }} />
            {reasons.map((r) => (
              <span key={r.key} data-testid={`store-trail-reason-${key}-${r.key}`} title={`${T((SHORT[r.key] ?? SHORT.unexplained).ar, (SHORT[r.key] ?? SHORT.unexplained).en)} ${num(Math.round(r.value))} · ${r.text}`}
                className="block h-full" style={{ width: `${(r.value / peak) * 100}%`, background: REASON[r.kind].color, opacity: r.kind === 'unexplained' ? 0.4 : 0.8 }} />
            ))}
          </span>
          <span className="flex min-w-0 items-center justify-between gap-2 text-[11px] font-bold text-text-secondary">
            {reasons.length > 0 || claimed > p.orders
              ? <span>{T('المنصة تقول', 'Platform says')} <span className="tnum text-text-primary"><Num>{num(claimed)}</Num></span></span>
              : <span className="text-success">{d && d.gap < 0 ? T('المتجر يؤكد أكثر مما أبلغت', 'The store confirms more than it reported') : T('متطابق', 'In agreement')}</span>}
            {claimed > 0 && p.orders > 0 && <span className="tnum"><Num>{`${(claimed / p.orders).toFixed(1)}×`}</Num></span>}
          </span>
        </div>
        ) : undefined}
      />
    </li>
  )
}

export default function StoreTrailBoard({ data, ar }: { data: StoreTrailPayload | undefined; ar: boolean }) {
  const [active, setActive] = useState<string | null>(null)
  if (!data || data.state !== 'ready' || !data.tiers) return null

  const T = (a: string, e: string) => (ar ? a : e)
  const cur = data.currency
  const known = data.tiers.confirmed.orders + data.tiers.partial.orders
  const knownRevenue = (data.tiers.confirmed.revenue ?? 0) + (data.tiers.partial.revenue ?? 0)
  const unknown = data.tiers.unknown.orders
  const contested = data.tiers.contested.orders
  const claimedTotal = data.differences.reduce((a, d) => a + d.claimed, 0)
  const platforms = [...data.platforms].sort((x, y) => y.orders - x.orders)
  const diffOf = (k: string) => data.differences.find((d) => canonicalPlatform(d.platform) === k)
  const gapReasons = (() => {
    const sum = new Map<string, { key: string; kind: keyof typeof REASON; value: number; text: string }>()
    data.differences.filter((d) => d.gap > 0).forEach((d) => {
      d.reasons.forEach((r) => { const x = sum.get(r.key); sum.set(r.key, { key: r.key, kind: r.kind, value: (x?.value ?? 0) + r.orders, text: ar ? r.ar : r.en }) })
      if (d.unexplained > 0) { const x = sum.get('unexplained'); sum.set('unexplained', { key: 'unexplained', kind: 'unexplained', value: (x?.value ?? 0) + d.unexplained, text: T('فرق لا يفسّره دليل في الطلبات', 'A difference no order evidence explains') }) }
    })
    return [...sum.values()].sort((x, y) => y.value - x.value)
  })()
  const parts = [
    ...platforms.map((p) => { const k = canonicalPlatform(p.platform); return { key: k, label: providerLabel(k, ar ? 'ar' : 'en'), value: p.orders, color: platformColor(k) } }),
    ...(contested > 0 ? [{ key: 'contested', label: T('متعارض', 'Contested'), value: contested, color: 'var(--warning)' }] : []),
    { key: 'unknown', label: T('غير معروف', 'Unknown'), value: unknown, color: 'var(--text-muted)' },
  ]

  return (
    <section data-testid="store-trail" className="flex min-w-0 flex-col gap-4 rounded-2xl border border-border bg-surface p-4">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-extrabold text-text-primary"><Route size={15} aria-hidden />{T('المصدر الحقيقي للطلبات', 'Where the orders really came from')}</h3>
        <span data-testid="store-trail-coverage" className="inline-flex items-center gap-2 text-xs font-bold text-text-secondary" title={T('طلبات ربطها كود التتبع بزيارة قبلها من إجمالي الطلبات', 'Orders the tracking code tied to an earlier visit, of all orders')}>
          <Radar size={13} aria-hidden />
          <span className="block h-1.5 w-16 overflow-hidden rounded-full bg-surface-secondary" dir="ltr"><span className="block h-full rounded-full bg-success" style={{ width: `${(data.coverage.rate ?? 0) * 100}%` }} /></span>
          <Num>{data.coverage.rate === null ? '—' : percent(data.coverage.rate, 0)}</Num>
        </span>
      </div>

      <div className="grid min-w-0 items-stretch gap-4 lg:grid-cols-[auto_minmax(0,1fr)]">
        <div className="flex min-w-0 items-center justify-center rounded-2xl bg-surface-secondary/30 p-3">
          <Donut testId="store-trail-donut" active={active} onActive={setActive} size="h-40 w-40" total={num(data.orders)} totalLabel={T('طلب', 'orders')} parts={parts} />
        </div>
        <ul data-testid="store-trail-tiers" className="grid min-w-0 grid-cols-2 gap-3 md:grid-cols-4">
          {[
            { k: 'total', label: T('طلبات المتجر', 'Store orders'), value: num(data.orders), sub: money(knownRevenue + (data.tiers.unknown.revenue ?? 0) || null, cur) },
            { k: 'known', label: T('من الإعلانات', 'From ads'), value: num(known), sub: `${percent(data.orders > 0 ? known / data.orders : null, 0)} · ${money(knownRevenue || null, cur)}` },
            { k: 'claimed', label: T('تقوله المنصات', 'Platforms claim'), value: claimedTotal > 0 ? num(claimedTotal) : '—', sub: claimedTotal > 0 && known > 0 ? `${(claimedTotal / known).toFixed(1)}× ${T('الحقيقي', 'the real')}` : undefined },
            { k: 'unknown', label: T('غير معروف', 'Unknown'), value: num(unknown), sub: percent(data.orders > 0 ? unknown / data.orders : null, 0) },
          ].map((c) => (
            <li key={c.k} className="min-w-0"><StatCard testid={`store-trail-tier-${c.k}`} label={c.label} value={<Num>{c.value}</Num>} hint={c.sub} /></li>
          ))}
        </ul>
      </div>

      {platforms.length > 0 && (
        <ul data-testid="store-trail-diffs" className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {platforms.map((p) => <PlatformCard key={p.platform} p={p} d={diffOf(canonicalPlatform(p.platform))} total={data.orders} currency={cur} ar={ar} />)}
        </ul>
      )}

      {gapReasons.length > 0 && (
        <ul data-testid="store-trail-why" className="flex min-w-0 flex-wrap items-center gap-2 text-[11px] font-bold text-text-secondary">
          <li className="inline-flex items-center gap-1 text-text-muted" title={T('كل منصة تنسب الطلب لنفسها، والمتجر يحسبه مرة واحدة', 'Each platform credits itself; the store counts once')}><ArrowLeftRight size={12} aria-hidden />{T('ليش الفرق', 'Why the gap')}</li>
          {gapReasons.map((r) => {
            const K = REASON[r.kind]
            const label = SHORT[r.key] ?? SHORT.unexplained

            return (
              <li key={r.key} title={r.text} className="inline-flex items-center gap-1 rounded-full bg-surface-secondary px-2 py-0.5">
                <span className="size-2 rounded-full" style={{ background: K.color }} aria-hidden /><K.icon size={11} style={{ color: K.color }} aria-hidden />
                <span>{T(label.ar, label.en)}</span><span className="tnum text-text-primary"><Num>{num(Math.round(r.value))}</Num></span>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
