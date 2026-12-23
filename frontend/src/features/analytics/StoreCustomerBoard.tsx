import { useState } from 'react'
import { CalendarClock, Repeat, Users } from 'lucide-react'
import { Num } from '@/components/ui/Num'
import { StatCard } from '@/components/ui/StatCard'
import { formatNumber } from '@/lib/numerals'
import { num, percent, wholeMoney } from './format'
import { Donut } from './StoreDonut'
import type { RfmSegmentKey, StoreCustomersPayload } from './storeAnalyticsApi'

/**
 * STORE-CUSTOMER-INTELLIGENCE-001 (Owner 2026-12-19) — the customers the store's own orders describe, as one board.
 *
 * Three cards (the customer's historical value, how many came back, how long they took to), the retention heat map by the month of
 * the first order, and the customers folded into named segments by recency, frequency and value, beside a ring. Every figure is read
 * from the server's answer; a figure the data cannot support is «—» with the reason as a chip, and a month that has not happened is an
 * empty cell, never a zero. The value is HISTORICAL — what each customer has netted the shop so far — and no forecast is drawn.
 */
type L = { ar: string; en: string }

const SEGMENT: Record<RfmSegmentKey, { label: L; color: string }> = {
  champions: { label: { ar: 'عملاء متميزون', en: 'Champions' }, color: 'var(--success)' },
  loyal: { label: { ar: 'عملاء أوفياء', en: 'Loyal' }, color: 'var(--brand-500)' },
  new: { label: { ar: 'عملاء جدد', en: 'New' }, color: 'var(--info)' },
  promising: { label: { ar: 'عملاء واعدون', en: 'Promising' }, color: 'var(--teal)' },
  at_risk: { label: { ar: 'معرّضون للفقد', en: 'At risk' }, color: 'var(--warning)' },
  hibernating: { label: { ar: 'عملاء خاملون', en: 'Hibernating' }, color: 'var(--text-muted)' },
  steady: { label: { ar: 'عملاء ثابتون', en: 'Steady' }, color: 'var(--purple)' },
}

const REASON: Record<string, L> = {
  too_few_customers: { ar: 'عدد العملاء قليل', en: 'Too few customers' },
  too_few_repeat_customers: { ar: 'عدد من أعادوا الشراء قليل', en: 'Too few repeat buyers' },
}

const Chip = ({ children }: { children: string }) => <span className="rounded-full bg-surface-secondary px-2 py-0.5 text-[11px] font-bold text-text-muted">{children}</span>

export default function StoreCustomerBoard({ data, ar, currency }: { data: StoreCustomersPayload | undefined; ar: boolean; currency: string | null }) {
  const [active, setActive] = useState<string | null>(null)
  if (!data || data.state !== 'ready' || !data.clv || !data.repurchase || !data.retention || !data.rfm) return null

  const T = (a: string, e: string) => (ar ? a : e)
  const { clv, repurchase, retention, rfm } = data
  const amount = (v: number | null) => (v === null ? '—' : wholeMoney(v, currency ?? undefined))
  const reason = (k: string | null) => (k && REASON[k] ? (ar ? REASON[k].ar : REASON[k].en) : null)
  const segments = rfm.segments.filter((s) => s.customers > 0).sort((a, b) => b.customers - a.customers)
  const peakSegment = Math.max(1, ...segments.map((s) => s.customers))
  const columns = Array.from({ length: retention.months }, (_, k) => k)

  return (
    <section data-testid="store-customer-board" className="flex min-w-0 flex-col gap-4 rounded-2xl border border-border bg-surface p-4">
      <h3 className="text-sm font-extrabold text-text-primary">{T('عملاء المتجر', 'Store customers')}</h3>

      <div className="grid grid-cols-1 items-stretch gap-3 sm:grid-cols-3">
        <StatCard testid="store-customers-clv" label={T('قيمة العميل التاريخية', 'Customer lifetime value')} value={<Num>{amount(clv.average_revenue)}</Num>}
          hint={clv.average_revenue === null ? (reason(clv.reason) ?? undefined) : `${T('الوسيط', 'Median')} ${amount(clv.median_revenue)}`}
          trailing={<span className="grid size-6 place-items-center rounded-md bg-success/10 text-success"><Users size={13} aria-hidden /></span>} />
        <StatCard testid="store-customers-repeat" label={T('عملاء أعادوا الشراء', 'Repeat buyers')} value={<Num>{percent(clv.repeat_rate, 1)}</Num>}
          hint={`${num(clv.repeat_customers)} ${T('من', 'of')} ${num(data.customers)}`}
          trailing={<span className="grid size-6 place-items-center rounded-md bg-info/10 text-info"><Repeat size={13} aria-hidden /></span>} />
        <StatCard testid="store-customers-gap" label={T('الأيام بين الطلب الأول والثاني', 'Days to the second order')} value={<Num>{repurchase.median_days === null ? '—' : formatNumber(repurchase.median_days, { maximumFractionDigits: 1 })}</Num>}
          hint={repurchase.median_days === null ? (reason(repurchase.reason) ?? undefined) : `${T('الوسيط، لـ', 'Median, across')} ${num(repurchase.customers)}`}
          trailing={<span className="grid size-6 place-items-center rounded-md bg-warning/10 text-warning"><CalendarClock size={13} aria-hidden /></span>} />
      </div>

      <div data-testid="store-customers-retention" className="min-w-0 rounded-2xl bg-surface-secondary/40 p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-extrabold text-text-secondary">{T('الاحتفاظ بالعملاء حسب شهر أول طلب', 'Retention by month of first order')}</h4>
          {retention.last_month_partial && <Chip>{T('الشهر الأخير لم يكتمل', 'The last month is not complete')}</Chip>}
        </div>
        {retention.cohorts.length === 0 ? (
          <p className="text-xs font-semibold text-text-muted">{T('لا دفعات عملاء جدد في هذه الفترة', 'No new-customer cohort in this period')}</p>
        ) : (
          <div className="overflow-x-auto" dir="ltr">
            <table className="w-full min-w-[34rem] border-separate border-spacing-1 text-center text-[11px]">
              <thead>
                <tr className="text-text-muted">
                  <th className="px-1 text-start font-semibold">{T('الدفعة', 'Cohort')}</th>
                  <th className="px-1 font-semibold">{T('العملاء', 'Size')}</th>
                  {columns.map((k) => <th key={k} className="px-1 font-semibold"><Num>{`M${k}`}</Num></th>)}
                </tr>
              </thead>
              <tbody>
                {retention.cohorts.map((c) => (
                  <tr key={c.month} data-testid={`store-cohort-${c.month}`}>
                    <th className="whitespace-nowrap px-1 text-start font-bold text-text-primary"><Num>{c.month}</Num></th>
                    <td className="px-1 font-bold text-text-secondary"><span className="tnum"><Num>{num(c.size)}</Num></span></td>
                    {columns.map((k) => {
                      const v = c.retained[k]
                      if (v === undefined) return <td key={k} className="rounded-md border border-dashed border-border" aria-label={T('لم يأتِ بعد', 'Not yet')} />

                      return (
                        <td key={k} data-testid={`store-cohort-${c.month}-${k}`} className="rounded-md px-1 py-1.5 font-bold text-text-primary" title={`${percent(v, 1)}`}
                          style={{ background: `color-mix(in srgb, var(--success) ${Math.round(v * 100)}%, var(--surface))` }}>
                          <span className="tnum"><Num>{percent(v, 0)}</Num></span>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div data-testid="store-customers-rfm" className="grid items-stretch gap-4 rounded-2xl bg-surface-secondary/40 p-3 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col items-center justify-center gap-2">
          <h4 className="self-start text-xs font-extrabold text-text-secondary">{T('شرائح العملاء', 'Customer segments')}</h4>
          {rfm.state === 'ready' ? (
            <Donut testId="store-rfm-donut" active={active} onActive={setActive} size="h-36 w-36" total={num(data.customers)} totalLabel={T('عميل', 'customers')}
              parts={segments.map((s) => ({ key: s.key, label: ar ? SEGMENT[s.key].label.ar : SEGMENT[s.key].label.en, value: s.customers, color: SEGMENT[s.key].color }))} />
          ) : (
            <Chip>{reason(rfm.reason) ?? ''}</Chip>
          )}
        </div>
        <ul className="flex min-w-0 flex-col justify-center gap-2.5 lg:col-span-2">
          {segments.map((s) => (
            <li key={s.key} data-testid={`store-rfm-${s.key}`} onMouseEnter={() => setActive(s.key)} onMouseLeave={() => setActive(null)} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
              <div className="flex min-w-0 flex-col gap-1">
                <span className="flex min-w-0 items-center gap-2 text-sm font-bold text-text-primary"><span className="size-2.5 shrink-0 rounded-full" style={{ background: SEGMENT[s.key].color }} aria-hidden /><span className="truncate" title={ar ? SEGMENT[s.key].label.ar : SEGMENT[s.key].label.en}>{ar ? SEGMENT[s.key].label.ar : SEGMENT[s.key].label.en}</span></span>
                <span className="block h-1.5 overflow-hidden rounded-full bg-surface" dir="ltr"><span className="block h-full rounded-full" style={{ width: `${Math.max(3, (s.customers / peakSegment) * 100)}%`, background: SEGMENT[s.key].color }} /></span>
              </div>
              <span className="flex flex-col items-end text-xs font-semibold text-text-secondary">
                <span className="tnum font-extrabold text-text-primary"><Num>{`${num(s.customers)} · ${percent(s.share, 0)}`}</Num></span>
                <span className="tnum"><Num>{s.average_revenue === null ? '—' : amount(s.average_revenue)}</Num></span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
