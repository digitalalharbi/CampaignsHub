import type { ReactNode } from 'react'
import { ArrowDown, ArrowUp, CalendarDays, Clock, Crown, Ticket } from 'lucide-react'
import { Num } from '@/components/ui/Num'
import { num, percent } from './format'
import type { StoreInsightsPayload } from './storeAnalyticsApi'

/**
 * STORE-WHEN-BUY-001 / STORE-COUPONS-BOARD-001 (Owner 2026-12-23 11:39, «اي تفاصيل بالتحليلات اضيفها في التقارير … مبيعات الكوبونات وش
 * افضل الايام طلبا، وعملاء المتجر لكن هذي يفضل تكون بشكل ابداعي اكثر») — two parts of the store's orders board, drawn the same on the
 * analytics store tab and in link and saved reports (the report draws this board through `depthFromStoreBlock`).
 *
 * When people buy: the busiest dates of the window as a ranked podium, the week as seven columns and the day as twenty-four, the best of
 * each crowned; the hour-by-day grid stays under them. Coupons: the share of orders that used one as a ring, what they sold and the
 * discount they gave, the average order with a coupon against without, and — on the analytics tab only, where the codes are read — the
 * codes ranked. A report never carries a code (an influencer's code is a name). Every figure is the server's; nothing is estimated.
 */

type L = { ar: string; en: string }
type Pair = (n: number | null | undefined) => { main: string; second: string | null }

const DAYS: L[] = [
  { ar: 'الأحد', en: 'Sun' }, { ar: 'الاثنين', en: 'Mon' }, { ar: 'الثلاثاء', en: 'Tue' }, { ar: 'الأربعاء', en: 'Wed' },
  { ar: 'الخميس', en: 'Thu' }, { ar: 'الجمعة', en: 'Fri' }, { ar: 'السبت', en: 'Sat' },
]
const hourText = (h: number, ar: boolean) => (ar ? `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'ص' : 'م'}` : `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? 'am' : 'pm'}`)

function Panel({ testId, icon, title, children }: { testId: string; icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div data-testid={testId} className="flex min-w-0 flex-col gap-2.5 rounded-xl bg-surface-secondary/50 p-3">
      <span className="flex items-center gap-1.5 text-xs font-extrabold text-text-secondary">{icon}{title}</span>
      {children}
    </div>
  )
}

/** The busiest dates, the week and the day, above the hour-by-day grid. */
export function WhenBuyPanels({ h, trend, ar, pair }: { h: StoreInsightsPayload['heatmap']; trend: Array<{ date: string; orders: number; net: number | null }>; ar: boolean; pair: Pair }) {
  const t = (a: string, e: string) => (ar ? a : e)
  const top = [...trend].filter((d) => d.orders > 0).sort((a, b) => b.orders - a.orders || a.date.localeCompare(b.date)).slice(0, 5)
  const topMax = Math.max(1, ...top.map((d) => d.orders))
  const week = h.by_day.length === 7 ? h.by_day : []
  const weekMax = Math.max(1, ...week)
  const bestDay = week.length ? week.indexOf(Math.max(...week)) : -1
  const hours = h.by_hour.length === 24 ? h.by_hour : []
  const hourMax = Math.max(1, ...hours)
  const bestHour = hours.length ? hours.indexOf(Math.max(...hours)) : -1
  const dateLabel = (iso: string) => {
    const d = new Date(`${iso}T00:00:00Z`)
    return {
      day: d.toLocaleDateString(ar ? 'ar-SA-u-nu-latn-ca-gregory' : 'en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }),
      weekday: ar ? DAYS[d.getUTCDay()].ar : DAYS[d.getUTCDay()].en,
    }
  }
  if (top.length === 0 && week.length === 0 && hours.length === 0) return null

  return (
    <div data-testid="store-when" className="mb-4 grid min-w-0 grid-cols-1 items-stretch gap-3 @3xl:grid-cols-3">
      {top.length > 0 && (
        <Panel testId="store-when-top-days" icon={<Crown size={14} aria-hidden className="text-warning" />} title={t('أعلى الأيام طلبًا', 'The busiest days')}>
          <ol className="flex min-w-0 flex-col gap-1.5">
            {top.map((d, i) => {
              const l = dateLabel(d.date)
              const m = pair(d.net)
              return (
                <li key={d.date} data-testid={`store-when-top-${i}`} className="grid min-w-0 grid-cols-[1.5rem_minmax(0,1fr)_3.5rem] items-center gap-2">
                  <span className={`tnum grid h-6 w-6 place-items-center rounded-full text-2xs font-extrabold ${i === 0 ? 'bg-warning text-white' : 'bg-surface text-text-secondary'}`}><Num>{num(i + 1)}</Num></span>
                  <span className="flex min-w-0 flex-col gap-1">
                    <span className="flex min-w-0 items-baseline justify-between gap-2">
                      <b className="tnum truncate text-xs text-text-primary" dir="auto">{l.day}</b>
                      <span className="truncate text-2xs text-text-muted">{l.weekday}</span>
                    </span>
                    <span dir="ltr" className="block h-1.5 overflow-hidden rounded-full bg-surface"><span className="block h-full rounded-full" style={{ width: `${(d.orders / topMax) * 100}%`, background: i === 0 ? 'var(--warning)' : 'var(--brand-500)' }} /></span>
                  </span>
                  <span className="flex flex-col items-end leading-tight">
                    <b className="tnum text-xs text-text-primary"><Num>{num(d.orders)}</Num></b>
                    {d.net !== null && <span className="tnum truncate text-2xs text-text-muted" title={m.second ?? undefined}><Num>{m.main}</Num></span>}
                  </span>
                </li>
              )
            })}
          </ol>
        </Panel>
      )}
      {week.length > 0 && (
        <Panel testId="store-when-week" icon={<CalendarDays size={14} aria-hidden className="text-brand-600" />} title={t('أيام الأسبوع', 'Days of the week')}>
          <div className="flex h-32 min-w-0 items-end gap-1.5">
            {week.map((n, d) => (
              <span key={d} data-testid={`store-when-day-${d}`} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1" title={`${ar ? DAYS[d].ar : DAYS[d].en} · ${num(n)}`}>
                <span className={`tnum inline-flex items-center gap-0.5 text-2xs font-bold ${d === bestDay ? 'text-warning' : 'text-text-secondary'}`}>{d === bestDay && <Crown size={10} aria-hidden />}<Num>{num(n)}</Num></span>
                <span className="w-full rounded-t-md" style={{ height: `${Math.max(4, (n / weekMax) * 62)}%`, background: d === bestDay ? 'var(--brand-600)' : 'color-mix(in srgb, var(--brand-600) 35%, transparent)' }} />
                <span className="w-full truncate text-center text-2xs font-semibold text-text-muted">{ar ? DAYS[d].ar.replace('ال', '') : DAYS[d].en}</span>
              </span>
            ))}
          </div>
        </Panel>
      )}
      {hours.length > 0 && (
        <Panel testId="store-when-hours" icon={<Clock size={14} aria-hidden className="text-brand-600" />} title={t('ساعات اليوم', 'Hours of the day')}>
          <div className="flex min-w-0 flex-col gap-1">
            <span className="flex items-center justify-between text-2xs">
              <span className="text-text-muted">{t('أقوى ساعة', 'Best hour')}</span>
              <b data-testid="store-when-best-hour" dir={ar ? 'rtl' : 'ltr'} className="tnum text-brand-700">{bestHour >= 0 ? hourText(bestHour, ar) : '—'}</b>
            </span>
            <div className="flex h-24 min-w-0 items-end gap-[2px]" dir="ltr">
              {hours.map((n, hr) => (
                <span key={hr} title={`${hourText(hr, ar)} · ${num(n)}`} className="min-w-0 flex-1 rounded-t-sm"
                  style={{ height: `${Math.max(3, (n / hourMax) * 100)}%`, background: hr === bestHour ? 'var(--brand-600)' : 'color-mix(in srgb, var(--brand-600) 30%, transparent)' }} />
              ))}
            </div>
            <span dir="ltr" className="grid grid-cols-4 text-2xs text-text-muted">
              {[0, 6, 12, 18].map((hr) => <span key={hr} dir={ar ? 'rtl' : 'ltr'} className="text-left">{hourText(hr, ar)}</span>)}
            </span>
          </div>
        </Panel>
      )}
    </div>
  )
}

function Tile({ testId, label, value, second, delta, tone }: { testId: string; label: string; value: string; second?: string | null; delta?: ReactNode; tone?: string }) {
  return (
    <div data-testid={testId} className="flex min-w-0 flex-col gap-0.5 rounded-xl bg-surface px-3 py-2">
      <span className="flex items-center justify-between gap-1.5"><span className="min-w-0 break-words text-2xs font-semibold text-text-muted">{label}</span>{delta}</span>
      {/* REPORT-PHONE-FIT-001 — a figure wider than a phone's half card («117,849.16 USD» at 360 px) takes a second line rather than losing digits. */}
      <b className="tnum break-words text-base font-extrabold leading-tight" style={{ color: tone ?? 'var(--text-primary)' }}><Num>{value}</Num></b>
      {second && <span className="tnum truncate text-2xs text-text-muted"><Num>{second}</Num></span>}
    </div>
  )
}

/** The coupons as sales: the share that used one, what they sold and gave, the basket with against without, and the codes where read. */
export function CouponsBoard({ c, live, ar, pair }: { c: StoreInsightsPayload['coupons']; live: number; ar: boolean; pair: Pair }) {
  const t = (a: string, e: string) => (ar ? a : e)
  if (!c || c.orders_with_coupon <= 0) return null
  const share = c.share ?? (live > 0 ? c.orders_with_coupon / live : null)
  const r = 46
  const circ = 2 * Math.PI * r
  const arc = Math.max(0, Math.min(1, share ?? 0)) * circ
  const sales = pair(c.net_with)
  const discount = pair(c.discount_with)
  const withAov = pair(c.aov_with)
  const withoutAov = pair(c.aov_without)
  const lift = c.aov_with !== null && c.aov_with !== undefined && c.aov_without ? (c.aov_with - c.aov_without) / c.aov_without : null
  const rows = c.rows.slice(0, 8)
  const rowMax = Math.max(1, ...rows.map((x) => x.orders))
  const basketMax = Math.max(1, c.aov_with ?? 0, c.aov_without ?? 0)
  // A report that withholds money carries no amount here: the money parts are left out, never drawn as a dash or a zero.
  const hasTotals = c.net_with != null || c.discount_with != null
  const hasBasket = c.aov_with != null || c.aov_without != null
  const middle = hasTotals || hasBasket
  const cols = [middle, rows.length > 0].filter(Boolean).length

  return (
    <section data-testid="store-coupons" className="@container min-w-0 rounded-2xl border border-border bg-surface p-4">
      <div className="mb-3 flex min-w-0 flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-text-primary"><Ticket size={15} aria-hidden className="text-warning" />{t('مبيعات الكوبونات', 'Coupon sales')}</h3>
        {c.codes !== null && c.codes !== undefined && c.codes > 0 && (
          <span data-testid="store-coupons-codes" className="tnum rounded-full bg-warning/10 px-2.5 py-1 text-xs font-bold text-warning"><Num>{num(c.codes)}</Num> {t('كود مستخدم', 'codes used')}</span>
        )}
      </div>
      <div className={`grid min-w-0 grid-cols-1 items-stretch gap-3 ${cols === 2 ? '@3xl:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_minmax(0,1fr)]' : cols === 1 ? '@xl:grid-cols-[minmax(0,12rem)_minmax(0,1fr)]' : ''}`}>
        <div className="flex min-w-0 flex-col items-center justify-center gap-1.5 rounded-xl bg-surface-secondary/50 p-3">
          <span className="relative flex items-center justify-center">
            <svg viewBox="0 0 120 120" className="h-32 w-32 -rotate-90" aria-hidden>
              <circle cx="60" cy="60" r={r} fill="none" stroke="var(--surface)" strokeWidth="12" />
              <circle cx="60" cy="60" r={r} fill="none" stroke="var(--warning)" strokeWidth="12" strokeLinecap="round" strokeDasharray={`${arc} ${circ - arc}`} />
            </svg>
            <span className="absolute flex flex-col items-center leading-tight">
              <b data-testid="store-coupons-share" className="tnum text-lg font-extrabold text-text-primary"><Num>{percent(share, 1)}</Num></b>
              <span className="text-2xs text-text-muted">{t('من الطلبات', 'of orders')}</span>
            </span>
          </span>
          <span data-testid="store-coupons-orders" className="tnum text-center text-xs font-semibold text-text-secondary"><Num>{num(c.orders_with_coupon)}</Num> {t('طلب بكوبون من', 'of')} <Num>{num(live)}</Num>{t('', ' orders used a coupon')}</span>
        </div>

        {middle && <div className="flex min-w-0 flex-col gap-2">
          {hasTotals && <div className={`grid min-w-0 gap-2 ${c.net_with != null && c.discount_with != null ? 'grid-cols-2' : 'grid-cols-1'}`}>
            {c.net_with != null && <Tile testId="store-coupons-sales" label={t('مبيعات الكوبونات', 'Sales with a coupon')} value={sales.main} second={sales.second} tone="var(--warning)" />}
            {/* An order that states no discount leaves the total unknown: the tile is left out rather than drawn as a dash. */}
            {c.discount_with != null && <Tile testId="store-coupons-discount" label={t('خصومات الكوبونات', 'Coupon discounts')} value={discount.main} second={discount.second} />}
          </div>}
          {hasBasket && <div data-testid="store-coupons-basket" className="flex min-w-0 flex-1 flex-col justify-center gap-2 rounded-xl bg-surface-secondary/50 p-3">
            <span className="flex items-center justify-between gap-2 text-2xs font-semibold text-text-secondary">
              {t('متوسط السلة', 'Average order')}
              {lift !== null && Number.isFinite(lift) && Math.abs(lift) >= 0.005 && (
                <span data-testid="store-coupons-lift" className={`tnum inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-2xs font-extrabold ${lift >= 0 ? 'bg-success/10 text-success' : 'bg-danger/10 text-danger'}`}>
                  {lift >= 0 ? <ArrowUp size={10} aria-hidden /> : <ArrowDown size={10} aria-hidden />}<Num>{percent(Math.abs(lift), 0)}</Num>
                </span>
              )}
            </span>
            {([['with', t('بكوبون', 'With a coupon'), c.aov_with, withAov, 'var(--warning)'], ['without', t('بدون كوبون', 'Without'), c.aov_without, withoutAov, 'var(--text-muted)']] as const).map(([k, label, v, m, color]) => (
              <span key={k} data-testid={`store-coupons-aov-${k}`} className="grid min-w-0 grid-cols-[4.5rem_minmax(0,1fr)_5.5rem] items-center gap-2 text-xs">
                <span className="truncate font-semibold text-text-secondary">{label}</span>
                <span dir="ltr" className="block h-2 overflow-hidden rounded-full bg-surface"><span className="block h-full rounded-full" style={{ width: `${v ? (v / basketMax) * 100 : 0}%`, background: color }} /></span>
                <b className="tnum truncate text-end text-text-primary" title={m.second ?? undefined}><Num>{m.main}</Num></b>
              </span>
            ))}
          </div>}
        </div>}

        {rows.length > 0 && (
          <div data-testid="store-coupons-rows" className="flex min-w-0 flex-col gap-1 rounded-xl bg-surface-secondary/50 p-3">
            <span className="mb-1 text-2xs font-semibold text-text-secondary">{t('الأكواد', 'Codes')}</span>
            {rows.map((x, i) => {
              const m = pair(x.net)
              return (
                <span key={x.code} data-testid={`store-coupons-row-${i}`} className="grid min-w-0 grid-cols-[1.25rem_minmax(0,1fr)_2.75rem_5rem] items-center gap-2 text-xs" title={x.discount === null ? undefined : `${t('الخصم', 'Discount')} ${pair(x.discount).main}`}>
                  <span className="tnum text-2xs font-bold text-text-muted"><Num>{num(i + 1)}</Num></span>
                  <span className="flex min-w-0 flex-col gap-1">
                    <b className="truncate font-mono text-2xs" dir="ltr" style={{ textAlign: ar ? 'right' : 'left' }}>{x.code}</b>
                    <span dir="ltr" className="block h-1 overflow-hidden rounded-full bg-surface"><span className="block h-full rounded-full bg-warning" style={{ width: `${(x.orders / rowMax) * 100}%` }} /></span>
                  </span>
                  <b className="tnum text-end text-text-primary"><Num>{num(x.orders)}</Num></b>
                  <span className="tnum truncate text-end text-text-secondary"><Num>{m.main}</Num></span>
                </span>
              )
            })}
          </div>
        )}
      </div>
    </section>
  )
}
