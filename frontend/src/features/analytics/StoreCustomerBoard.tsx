import { useState } from 'react'
import { CalendarClock, Repeat, Users } from 'lucide-react'
import { Num } from '@/components/ui/Num'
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

const Chip = ({ children }: { children: string }) => <span className="rounded-full bg-surface-secondary px-2 py-0.5 text-2xs font-bold text-text-muted">{children}</span>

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
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-extrabold text-text-primary">{T('عملاء المتجر', 'Store customers')}</h3>
        {/* STORE-CUSTOMERS-AS-OF-001 — these figures read the store's whole ledger up to the period's end, so the end is stated. */}
        {data.as_of && (
          <span data-testid="store-customers-as-of" className="inline-flex items-center gap-1 rounded-full bg-surface-secondary px-2.5 py-1 text-2xs font-semibold text-text-secondary"
            title={T('القيمة والتكرار والشرائح تُقرأ من سجل المتجر كاملًا حتى نهاية الفترة المختارة', 'Value, repeat buying and segments read the store’s whole ledger up to the end of the chosen period')}>
            <CalendarClock size={12} aria-hidden />{T('سجل العملاء حتى', 'Customer ledger to')} <span dir="auto">{new Date(`${data.as_of}T00:00:00Z`).toLocaleDateString(ar ? 'ar-SA-u-nu-latn-ca-gregory' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}</span>
          </span>
        )}
      </div>

      {/* STORE-CUSTOMERS-CREATIVE-001 (Owner 2026-12-23 11:39, «عملاء المتجر … بشكل ابداعي اكثر») — the three figures drawn: a ring of
          who came back, the value as the average against the median, and the road from the first order to the second. Same figures. */}
      <div className="grid grid-cols-1 items-stretch gap-3 sm:grid-cols-3">
        <div data-testid="store-customers-repeat" className="flex min-w-0 items-center gap-3 rounded-2xl bg-surface-secondary/40 p-3">
          <span className="relative grid shrink-0 place-items-center">
            <svg viewBox="0 0 120 120" className="h-24 w-24 -rotate-90" aria-hidden>
              <circle cx="60" cy="60" r="48" fill="none" stroke="var(--surface)" strokeWidth="13" />
              {clv.repeat_rate !== null && <circle cx="60" cy="60" r="48" fill="none" stroke="var(--info)" strokeWidth="13" strokeLinecap="round"
                strokeDasharray={`${Math.max(0, Math.min(1, clv.repeat_rate)) * 2 * Math.PI * 48} ${2 * Math.PI * 48}`} />}
            </svg>
            <b className="tnum absolute text-sm font-extrabold text-text-primary"><Num>{percent(clv.repeat_rate, 1)}</Num></b>
          </span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="flex items-center gap-1 text-xs font-semibold text-text-secondary"><Repeat size={13} aria-hidden className="text-info" />{T('عملاء أعادوا الشراء', 'Repeat buyers')}</span>
            <b className="tnum text-sm text-text-primary"><Num>{num(clv.repeat_customers)}</Num> {T('من', 'of')} <Num>{num(data.customers)}</Num></b>
            <span className="text-2xs text-text-muted">{T('عميل اشترى أكثر من مرة', 'customers bought more than once')}</span>
          </span>
        </div>

        <div data-testid="store-customers-clv" className="flex min-w-0 flex-col justify-center gap-2 rounded-2xl bg-surface-secondary/40 p-3">
          <span className="flex items-center gap-1 text-xs font-semibold text-text-secondary"><Users size={13} aria-hidden className="text-success" />{T('قيمة العميل التاريخية', 'Customer lifetime value')}</span>
          <b className="tnum text-xl font-extrabold text-text-primary"><Num>{amount(clv.average_revenue)}</Num></b>
          {clv.average_revenue === null ? (reason(clv.reason) && <Chip>{reason(clv.reason)!}</Chip>) : (
            <span className="flex min-w-0 flex-col gap-1">
              {([['avg', T('المتوسط', 'Average'), clv.average_revenue, 'var(--success)'], ['median', T('نصف العملاء دون', 'Half below'), clv.median_revenue, 'color-mix(in srgb, var(--success) 45%, transparent)']] as const).map(([k, label, v, color]) => (
                <span key={k} data-testid={`store-customers-clv-${k}`} className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 text-2xs"
                  title={k === 'avg' ? T('مجموع قيمة العملاء مقسومًا على عددهم', 'All customers’ value divided by their number') : T('نصف العملاء قيمتهم أقل من هذا الرقم ونصفهم أعلى — لا يتأثر بعميل واحد كبير', 'Half the customers are worth less than this and half more — one big customer does not move it')}>
                  <span className="font-semibold text-text-muted">{label}</span>
                  <span className="block h-1.5 overflow-hidden rounded-full bg-surface" dir="ltr"><span className="block h-full rounded-full" style={{ width: `${v === null ? 0 : (v / Math.max(1, clv.average_revenue ?? 0, clv.median_revenue ?? 0)) * 100}%`, background: color }} /></span>
                  <span className="tnum font-bold text-text-secondary"><Num>{amount(v)}</Num></span>
                </span>
              ))}
            </span>
          )}
        </div>

        <div data-testid="store-customers-gap" className="flex min-w-0 flex-col justify-center gap-2 rounded-2xl bg-surface-secondary/40 p-3">
          <span className="flex items-center gap-1 text-xs font-semibold text-text-secondary"><CalendarClock size={13} aria-hidden className="text-warning" />{T('من الطلب الأول إلى الثاني', 'From the first order to the second')}</span>
          {repurchase.median_days === null ? (reason(repurchase.reason) && <Chip>{reason(repurchase.reason)!}</Chip>) : (
            <>
              <span className="relative flex min-w-0 items-center justify-between gap-2 py-2">
                <span aria-hidden className="absolute inset-x-3 top-1/2 h-0.5 -translate-y-1/2 rounded-full bg-gradient-to-l from-warning to-warning/20" />
                <span className="relative z-[1] grid size-6 place-items-center rounded-full border-2 border-warning bg-surface text-2xs font-extrabold text-warning"><Num>1</Num></span>
                <b className="tnum relative z-[1] rounded-full bg-warning px-2.5 py-0.5 text-xs font-extrabold text-white"><Num>{formatNumber(repurchase.median_days, { maximumFractionDigits: 1 })}</Num> {T('يوم', 'days')}</b>
                <span className="relative z-[1] grid size-6 place-items-center rounded-full border-2 border-warning bg-warning text-2xs font-extrabold text-white"><Num>2</Num></span>
              </span>
              <span className="tnum text-2xs text-text-muted">{T('نصفهم رجع خلالها، من', 'Half came back within it, of')} <Num>{num(repurchase.customers)}</Num> {T('عميل', 'customers')}</span>
            </>
          )}
        </div>
      </div>

      {retention.cohorts.filter((c) => c.retained[1] !== undefined).length >= 2 && (
      <div data-testid="store-customers-retention" className="min-w-0 rounded-2xl bg-surface-secondary/40 p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-extrabold text-text-secondary">{T('الاحتفاظ بالعملاء حسب شهر أول طلب', 'Retention by month of first order')}</h4>
          {retention.last_month_partial && <Chip>{T('الشهر الأخير لم يكتمل', 'The last month is not complete')}</Chip>}
        </div>
        {retention.cohorts.length === 0 ? (
          <p className="text-xs font-semibold text-text-muted">{T('لا دفعات عملاء جدد في هذه الفترة', 'No new-customer cohort in this period')}</p>
        ) : (
          <div className="overflow-x-auto" dir="ltr">
            <table className="w-full min-w-[34rem] border-separate border-spacing-1 text-center text-2xs">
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
      )}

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
