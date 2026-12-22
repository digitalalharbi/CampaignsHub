import { useState } from 'react'
import { ArrowLeftRight, Calculator, CircleHelp, Radar, Route, ShieldCheck } from 'lucide-react'
import { Num } from '@/components/ui/Num'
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
    <li data-testid={`store-trail-platform-${key}`} className="flex min-w-0 flex-col gap-3 rounded-2xl border border-border bg-surface-secondary/30 p-4">
      <div className="flex min-w-0 items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2 text-sm font-extrabold text-text-primary" title={providerLabel(key, ar ? 'ar' : 'en')}>
          <ProviderMark provider={key} size={20} bare /><span className="truncate">{providerLabel(key, ar ? 'ar' : 'en')}</span>
        </span>
        <span className="tnum rounded-full bg-surface px-2 py-0.5 text-[11px] font-bold text-text-secondary"><Num>{percent(total > 0 ? p.orders / total : null, 0)}</Num></span>
      </div>

      <div className="flex min-w-0 items-end justify-between gap-2">
        <div className="flex min-w-0 flex-col">
          <span className="tnum text-3xl font-extrabold leading-none text-text-primary"><Num>{num(p.orders)}</Num></span>
          <span className="mt-1 text-[11px] font-bold text-text-muted">{T('طلب حقيقي في المتجر', 'real store orders')}</span>
        </div>
        <span className="tnum text-sm font-extrabold text-text-primary"><Num>{money(p.revenue, currency)}</Num></span>
      </div>

      {claimed !== null && (
        <div className="flex min-w-0 flex-col gap-1.5" data-testid={`store-trail-diff-${key}`} title={T('ما تقوله المنصة مقابل ما يؤكده المتجر', 'What the platform claims against what the store confirms')}>
          <div className="flex items-center gap-2" dir="ltr">
            <span className="block h-2 flex-1 overflow-hidden rounded-full bg-surface"><span className="block h-full rounded-full" style={{ width: `${(p.orders / peak) * 100}%`, background: color }} /></span>
          </div>
          <div className="flex items-center gap-2" dir="ltr">
            <span className="block h-2 flex-1 overflow-hidden rounded-full bg-surface"><span className="block h-full rounded-full opacity-35" style={{ width: `${(claimed / peak) * 100}%`, background: color }} /></span>
          </div>
          <span className="flex min-w-0 items-center justify-between gap-2 text-[11px] font-bold text-text-secondary">
            <span>{T('المنصة تقول', 'Platform says')} <span className="tnum text-text-primary"><Num>{num(claimed)}</Num></span></span>
            {claimed > 0 && p.orders > 0 && <span className="tnum"><Num>{`${(claimed / p.orders).toFixed(1)}×`}</Num></span>}
          </span>
          {reasons.length > 0 ? (
            <ul className="flex min-w-0 flex-wrap gap-1.5">
              {reasons.map((r) => {
                const K = REASON[r.kind]
                const label = SHORT[r.key] ?? SHORT.unexplained

                return (
                  <li key={r.key} title={r.text} className="inline-flex max-w-full items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-[11px] font-bold text-text-secondary">
                    <K.icon size={11} style={{ color: K.color }} aria-hidden /><span className="truncate">{T(label.ar, label.en)}</span>
                    <span className="tnum text-text-primary"><Num>{num(Math.round(r.value))}</Num></span>
                  </li>
                )
              })}
            </ul>
          ) : (
            <span className="text-[11px] font-bold text-success">{d && d.gap < 0 ? T('المتجر يؤكد أكثر مما أبلغت', 'The store confirms more than it reported') : T('متطابق', 'In agreement')}</span>
          )}
        </div>
      )}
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
            { k: 'claimed', label: T('تقوله المنصات', 'Platforms claim'), value: claimedTotal > 0 ? num(claimedTotal) : '—', sub: claimedTotal > 0 && known > 0 ? `${(claimedTotal / known).toFixed(1)}× ${T('الحقيقي', 'the real')}` : '' },
            { k: 'unknown', label: T('غير معروف', 'Unknown'), value: num(unknown), sub: percent(data.orders > 0 ? unknown / data.orders : null, 0) },
          ].map((c) => (
            <li key={c.k} data-testid={`store-trail-tier-${c.k}`} className="flex min-w-0 flex-col justify-center gap-1 rounded-2xl bg-surface-secondary/30 p-3">
              <span className="truncate text-[11px] font-bold text-text-muted">{c.label}</span>
              <span className="tnum text-2xl font-extrabold leading-none text-text-primary"><Num>{c.value}</Num></span>
              <span className="tnum truncate text-[11px] font-bold text-text-secondary"><Num>{c.sub}</Num></span>
            </li>
          ))}
        </ul>
      </div>

      {platforms.length > 0 && (
        <ul data-testid="store-trail-diffs" className="grid min-w-0 auto-rows-fr gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {platforms.map((p) => <PlatformCard key={p.platform} p={p} d={diffOf(canonicalPlatform(p.platform))} total={data.orders} currency={cur} ar={ar} />)}
        </ul>
      )}

      {claimedTotal > 0 && (
        <p className="flex min-w-0 items-center gap-2 text-[11px] font-bold text-text-muted" title={T('كل منصة تنسب لنفسها الطلب نفسه، والمتجر يحسبه مرة واحدة', 'Each platform credits itself with the same order; the store counts it once')}>
          <ArrowLeftRight size={12} aria-hidden />{T('الفرق: كل منصة تنسب الطلب لنفسها، والمتجر يحسبه مرة واحدة', 'The gap: each platform credits itself, the store counts once')}
        </p>
      )}
    </section>
  )
}
