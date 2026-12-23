import type { ReactNode } from 'react'
import { AlertTriangle, CalendarDays, Crown, Globe2, LogIn, Users } from 'lucide-react'
import { Num } from '@/components/ui/Num'
import { num, percent } from '../format'
import { usdFirst } from './Ga4StoreView'
import type { StoreSeriesDay, StoreSessionRow, StoreTable } from './storeTypes'

/**
 * SITE-HIGHLIGHTS-001 (Owner 2026-12-23 14:48, «احصائيات الموقع اجعلها توازي المتجر ! اكبر احصائيات ممكنة ابداعية») — the website read
 * the way the store tab reads its orders: the busiest days of the window, the week, new against returning visitors, the countries and
 * the landing pages, each with what it turned into (orders per visit). One component for the analytics site tab, the live link and the
 * saved report (`ga4_highlights`); every figure comes from the server for the chosen dates, and a figure the link withholds is not
 * drawn (a withheld amount arrives as null and leaves its line, never a zero).
 */

type L = { ar: string; en: string }
export interface SiteHighlightsData {
  series?: StoreSeriesDay[] | null
  visitors?: StoreTable<StoreSessionRow> | null
  countries?: StoreTable<StoreSessionRow> | null
  landing_pages?: StoreTable<StoreSessionRow> | null
  currency?: string | null
}

const DAYS: L[] = [
  { ar: 'الأحد', en: 'Sun' }, { ar: 'الاثنين', en: 'Mon' }, { ar: 'الثلاثاء', en: 'Tue' }, { ar: 'الأربعاء', en: 'Wed' },
  { ar: 'الخميس', en: 'Thu' }, { ar: 'الجمعة', en: 'Fri' }, { ar: 'السبت', en: 'Sat' },
]
const VISITOR: Record<string, L> = { new: { ar: 'زوار جدد', en: 'New visitors' }, returning: { ar: 'زوار عائدون', en: 'Returning visitors' } }
const COUNTRY: Record<string, string> = {
  'saudi arabia': 'السعودية', 'united arab emirates': 'الإمارات', kuwait: 'الكويت', qatar: 'قطر', bahrain: 'البحرين', oman: 'عُمان',
  egypt: 'مصر', jordan: 'الأردن', iraq: 'العراق', yemen: 'اليمن', lebanon: 'لبنان', syria: 'سوريا', morocco: 'المغرب', algeria: 'الجزائر',
  tunisia: 'تونس', libya: 'ليبيا', sudan: 'السودان', palestine: 'فلسطين', turkey: 'تركيا', türkiye: 'تركيا', 'united states': 'الولايات المتحدة',
  'united kingdom': 'المملكة المتحدة', germany: 'ألمانيا', france: 'فرنسا', india: 'الهند', pakistan: 'باكستان', '(not set)': 'غير محدد',
}
/** A page with fewer visits than this is not crowned for its conversion: a handful of visits proves nothing. */
const MIN_SAMPLE = 30

/** A landing page as people read it: an encoded Arabic path decoded, a broken encoding kept as sent. */
export function pagePath(name: string): string {
  try {
    return decodeURIComponent(name)
  } catch {
    return name
  }
}

const rate = (purchases: number | null | undefined, sessions: number) => (purchases == null || sessions <= 0 ? null : purchases / sessions)

function Panel({ testId, icon, title, children }: { testId: string; icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div data-testid={testId} className="flex min-w-0 flex-col gap-2.5 rounded-xl bg-surface-secondary/50 p-3">
      <span className="flex items-center gap-1.5 text-xs font-extrabold text-text-secondary">{icon}{title}</span>
      {children}
    </div>
  )
}

function Bar({ share, tone = 'var(--brand-500)' }: { share: number; tone?: string }) {
  return <span className="block h-1.5 overflow-hidden rounded-full bg-surface" dir="ltr"><span className="block h-full rounded-full" style={{ width: `${Math.max(2, Math.min(1, share) * 100)}%`, background: tone }} /></span>
}

/** Visits, then orders and the rate; a hidden figure leaves its part out. */
function Figures({ sessions, purchases, ar }: { sessions: number | null; purchases: number | null; ar: boolean }) {
  const r = sessions != null ? rate(purchases, sessions) : null

  return (
    <span className="flex flex-col items-end leading-tight">
      {sessions != null && <b className="tnum text-xs text-text-primary"><Num>{num(sessions)}</Num></b>}
      {purchases != null && <span className="tnum truncate text-2xs text-text-muted" title={ar ? 'الطلبات · نسبتها من الزيارات' : 'Orders · as a share of visits'}><Num>{num(purchases)}</Num> {ar ? 'طلب' : 'orders'}{r != null && <> · <Num>{percent(r, 1)}</Num></>}</span>}
    </span>
  )
}

/** The window's busiest dates by visits, and the week the visits fell on. */
function DaysPanels({ series, currency, ar }: { series: StoreSeriesDay[]; currency: string | null | undefined; ar: boolean }) {
  const t = (a: string, e: string) => (ar ? a : e)
  const days = series.filter((d) => (d.sessions ?? 0) > 0)
  const top = [...days].sort((a, b) => (b.sessions ?? 0) - (a.sessions ?? 0) || a.date.localeCompare(b.date)).slice(0, 5)
  const topMax = Math.max(1, ...top.map((d) => d.sessions ?? 0))
  const week = Array.from({ length: 7 }, () => ({ sessions: 0, purchases: 0, seen: false }))
  for (const d of days) {
    const w = week[new Date(`${d.date}T00:00:00Z`).getUTCDay()]
    w.sessions += d.sessions ?? 0
    w.purchases += d.purchases ?? 0
    w.seen = true
  }
  const weekMax = Math.max(1, ...week.map((w) => w.sessions))
  const bestDay = week.reduce((best, w, i) => (w.sessions > (week[best]?.sessions ?? -1) ? i : best), 0)
  const purchasesKnown = days.some((d) => d.purchases != null)
  if (top.length === 0) return null

  return (
    <>
      <Panel testId="site-when-top-days" icon={<Crown size={14} aria-hidden className="text-warning" />} title={t('أعلى الأيام زيارة', 'The busiest days')}>
        <ol className="flex min-w-0 flex-col gap-1.5">
          {top.map((d, i) => {
            const at = new Date(`${d.date}T00:00:00Z`)
            const money = d.revenue != null ? usdFirst(d.revenue_usd, d.revenue, currency) : null
            return (
              <li key={d.date} data-testid={`site-when-top-${i}`} className="grid min-w-0 grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-2">
                <span className={`tnum grid h-6 w-6 place-items-center rounded-full text-2xs font-extrabold ${i === 0 ? 'bg-warning text-white' : 'bg-surface text-text-secondary'}`}><Num>{num(i + 1)}</Num></span>
                <span className="flex min-w-0 flex-col gap-1">
                  <span className="flex min-w-0 items-baseline justify-between gap-2">
                    <b className="tnum truncate text-xs text-text-primary" dir="auto">{at.toLocaleDateString(ar ? 'ar-SA-u-nu-latn-ca-gregory' : 'en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })}</b>
                    <span className="truncate text-2xs text-text-muted">{ar ? DAYS[at.getUTCDay()].ar : DAYS[at.getUTCDay()].en}</span>
                  </span>
                  <Bar share={(d.sessions ?? 0) / topMax} tone={i === 0 ? 'var(--warning)' : 'var(--brand-500)'} />
                </span>
                <span className="flex flex-col items-end leading-tight" title={money?.original ?? undefined}>
                  <Figures sessions={d.sessions} purchases={d.purchases} ar={ar} />
                  {money && <span className="tnum truncate text-2xs text-text-muted"><Num>{money.text}</Num></span>}
                </span>
              </li>
            )
          })}
        </ol>
      </Panel>
      <Panel testId="site-when-week" icon={<CalendarDays size={14} aria-hidden className="text-brand-600" />} title={t('أيام الأسبوع', 'Days of the week')}>
        <div className="flex min-h-32 min-w-0 flex-1 items-end gap-1.5">
          {week.map((w, i) => (
            <span key={i} data-testid={`site-when-day-${i}`} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1"
              title={`${ar ? DAYS[i].ar : DAYS[i].en} · ${num(w.sessions)}${purchasesKnown ? ` · ${num(w.purchases)} ${ar ? 'طلب' : 'orders'}` : ''}`}>
              <span className={`tnum inline-flex items-center gap-0.5 text-2xs font-bold ${i === bestDay && w.seen ? 'text-warning' : 'text-text-secondary'}`}>{i === bestDay && w.seen && <Crown size={10} aria-hidden />}<Num>{num(w.sessions)}</Num></span>
              <span className="w-full rounded-t-md" style={{ height: `${Math.max(4, (w.sessions / weekMax) * 62)}%`, background: i === bestDay ? 'var(--brand-600)' : 'color-mix(in srgb, var(--brand-600) 35%, transparent)' }} />
              <span className="w-full truncate text-center text-2xs font-semibold text-text-muted">{ar ? DAYS[i].ar.replace('ال', '') : DAYS[i].en}</span>
            </span>
          ))}
        </div>
      </Panel>
    </>
  )
}

/** New against returning visitors: the share of visits each brought and what each turned into. */
function VisitorsPanel({ table, currency, ar }: { table: StoreTable<StoreSessionRow>; currency: string | null | undefined; ar: boolean }) {
  const rows = table.rows.filter((r) => VISITOR[r.name] && r.sessions > 0)
  const total = rows.reduce((s, r) => s + r.sessions, 0)
  if (rows.length === 0 || total <= 0) return null
  const ordered = ['new', 'returning'].map((k) => rows.find((r) => r.name === k)).filter((r): r is StoreSessionRow => Boolean(r))
  const rates = ordered.map((r) => r.conversion_rate ?? rate(r.purchases, r.sessions))
  const best = rates.every((x) => x != null) && rates.length === 2 && rates[0] !== rates[1] ? (rates[0]! > rates[1]! ? 0 : 1) : -1
  const tone = ['var(--brand-600)', '#6a4ce2']
  const orders = ordered.every((r) => r.purchases != null) ? ordered.reduce((s, r) => s + (r.purchases ?? 0), 0) : 0

  return (
    <Panel testId="site-visitors" icon={<Users size={14} aria-hidden className="text-brand-600" />} title={ar ? 'زوار الموقع' : 'Website visitors'}>
      {[{ k: 'visits', label: ar ? 'من الزيارات' : 'Of visits', of: (r: StoreSessionRow) => r.sessions / total },
        ...(orders > 0 ? [{ k: 'orders', label: ar ? 'من الطلبات' : 'Of orders', of: (r: StoreSessionRow) => (r.purchases ?? 0) / orders }] : [])].map((bar) => (
        <div key={bar.k} data-testid={`site-visitors-bar-${bar.k}`} className="grid min-w-0 grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-2">
          <span className="truncate text-2xs font-semibold text-text-muted">{bar.label}</span>
          <div className="flex h-3 overflow-hidden rounded-full bg-surface" dir="ltr">
            {ordered.map((r, i) => <div key={r.name} className="h-full" title={`${ar ? VISITOR[r.name].ar : VISITOR[r.name].en} · ${percent(bar.of(r), 0)}`} style={{ width: `${bar.of(r) * 100}%`, background: tone[i] }} />)}
          </div>
        </div>
      ))}
      <div className="grid min-w-0 flex-1 grid-cols-2 gap-2">
        {ordered.map((r, i) => (
          <div key={r.name} data-testid={`site-visitors-${r.name}`} className="flex min-w-0 flex-col gap-0.5 rounded-xl bg-surface px-3 py-2">
            <span className="flex items-center justify-between gap-1">
              <span className="flex min-w-0 items-center gap-1.5 text-2xs font-semibold text-text-muted"><span className="h-2 w-2 shrink-0 rounded-full" style={{ background: tone[i] }} aria-hidden /><span className="truncate">{ar ? VISITOR[r.name].ar : VISITOR[r.name].en}</span></span>
              {i === best && <Crown size={12} aria-label={ar ? 'الأعلى تحويلًا' : 'Converts best'} className="shrink-0 text-warning" />}
            </span>
            <b className="tnum truncate text-base font-extrabold leading-tight text-text-primary"><Num>{percent(r.sessions / total, 0)}</Num></b>
            <span className="tnum truncate text-2xs text-text-muted"><Num>{num(r.sessions)}</Num>{r.purchases != null && <> · <Num>{num(r.purchases)}</Num> {ar ? 'طلب' : 'orders'}</>}</span>
            <span className="mt-auto grid gap-1 border-t border-border pt-1.5 text-2xs">
              {orders > 0 && <span data-testid={`site-visitors-${r.name}-orders-share`} className="flex items-baseline justify-between gap-1"><span className="truncate text-text-muted">{ar ? 'من الطلبات' : 'Of orders'}</span><b className="tnum text-text-secondary"><Num>{percent((r.purchases ?? 0) / orders, 0)}</Num></b></span>}
              {rates[i] != null && <span data-testid={`site-visitors-${r.name}-rate`} className="flex items-baseline justify-between gap-1"><span className="truncate text-text-muted">{ar ? 'معدل التحويل' : 'Conversion rate'}</span><b className="tnum text-text-secondary"><Num>{percent(rates[i]!, 1)}</Num></b></span>}
              {r.revenue != null && <span data-testid={`site-visitors-${r.name}-sales`} className="flex items-baseline justify-between gap-1"><span className="truncate text-text-muted">{ar ? 'المبيعات' : 'Sales'}</span><b className="tnum truncate text-text-secondary" title={usdFirst(r.revenue_usd, r.revenue, currency).original ?? undefined}><Num>{usdFirst(r.revenue_usd, r.revenue, currency).text}</Num></b></span>}
              {r.engagement_rate != null && <span data-testid={`site-visitors-${r.name}-engaged`} className="flex items-baseline justify-between gap-1"><span className="truncate text-text-muted">{ar ? 'معدل التفاعل' : 'Engagement rate'}</span><b className="tnum text-text-secondary"><Num>{percent(r.engagement_rate, 0)}</Num></b></span>}
            </span>
          </div>
        ))}
      </div>
    </Panel>
  )
}

/** A ranked list: visits as the bar, orders and their rate beside it; the best rate with enough visits crowned, a big page that does not sell marked. */
function RankPanel({ testId, icon, title, table, label, ar, overall, path = false }: { testId: string; icon: ReactNode; title: string; table: StoreTable<StoreSessionRow>; label: (name: string) => string; ar: boolean; overall: number | null; path?: boolean }) {
  const rows = table.rows.filter((r) => r.sessions > 0).slice(0, 6)
  if (rows.length === 0) return null
  const max = Math.max(1, ...rows.map((r) => r.sessions))
  const sample = Math.max(MIN_SAMPLE, rows.reduce((s, r) => s + r.sessions, 0) * 0.05)
  const rateOf = (r: StoreSessionRow) => r.conversion_rate ?? rate(r.purchases, r.sessions)
  const eligible = rows.map((r, i) => ({ i, v: rateOf(r) })).filter((x) => x.v != null && x.v > 0 && rows[x.i].sessions >= sample)
  const crowned = eligible.length > 1 ? eligible.reduce((a, b) => (b.v! > a.v! ? b : a)).i : -1
  const leak = overall != null && overall > 0 ? rows.findIndex((r) => r.sessions >= sample && (rateOf(r) ?? 1) < overall / 2) : -1

  return (
    <Panel testId={testId} icon={icon} title={title}>
      <ol className="flex min-w-0 flex-col gap-1.5">
        {rows.map((r, i) => (
          <li key={`${r.name}|${r.sub ?? ''}`} data-testid={`${testId}-${i}`} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
            <span className="flex min-w-0 flex-col gap-1">
              <span className="flex min-w-0 items-center gap-1">
                {i === crowned && <Crown size={11} aria-label={ar ? 'الأعلى تحويلًا' : 'Converts best'} className="shrink-0 text-warning" />}
                {i === leak && <AlertTriangle size={11} aria-label={ar ? 'زيارات كثيرة وطلبات أقل من نصف المعدل' : 'Many visits, under half the usual orders'} className="shrink-0 text-danger" />}
                <b className="min-w-0 truncate text-xs text-text-primary" dir={path ? 'ltr' : 'auto'} title={label(r.name)}>{label(r.name)}</b>
              </span>
              <Bar share={r.sessions / max} tone={i === crowned ? 'var(--warning)' : i === leak ? 'var(--danger)' : 'var(--brand-500)'} />
            </span>
            <Figures sessions={r.sessions} purchases={r.purchases} ar={ar} />
          </li>
        ))}
      </ol>
    </Panel>
  )
}

const COLS: Record<number, string> = { 1: '', 2: '@3xl:grid-cols-2', 3: '@3xl:grid-cols-3' }

export function SiteHighlights({ data, ar }: { data: SiteHighlightsData; ar: boolean }) {
  const series = Array.isArray(data.series) ? data.series : []
  const sessions = series.reduce((s, d) => s + (d.sessions ?? 0), 0)
  const purchases = series.some((d) => d.purchases != null) ? series.reduce((s, d) => s + (d.purchases ?? 0), 0) : null
  const overall = purchases != null && sessions > 0 ? purchases / sessions : null
  const days = series.some((d) => (d.sessions ?? 0) > 0)
  const visitors = data.visitors && data.visitors.rows.some((r) => VISITOR[r.name] && r.sessions > 0) ? data.visitors : null
  const countries = data.countries && data.countries.rows.some((r) => r.sessions > 0) ? data.countries : null
  const pages = data.landing_pages && data.landing_pages.rows.some((r) => r.sessions > 0) ? data.landing_pages : null
  if (!days && !visitors && !countries && !pages) return null

  const top = days ? 2 : 0
  const bottom = (visitors ? 1 : 0) + (countries ? 1 : 0) + (pages ? 1 : 0)
  const country = (name: string) => (ar ? COUNTRY[name.toLowerCase()] ?? name : name)

  return (
    <section data-testid="site-highlights" className="@container flex min-w-0 flex-col gap-3">
      {top > 0 && (
        <div className={`grid min-w-0 grid-cols-1 items-stretch gap-3 ${COLS[top]}`}>
          {days && <DaysPanels series={series} currency={data.currency} ar={ar} />}
        </div>
      )}
      {bottom > 0 && (
        <div className={`grid min-w-0 grid-cols-1 items-stretch gap-3 ${COLS[bottom]}`}>
          {visitors && <VisitorsPanel table={visitors} currency={data.currency} ar={ar} />}
          {countries && <RankPanel testId="site-countries" icon={<Globe2 size={14} aria-hidden className="text-brand-600" />} title={ar ? 'الدول' : 'Countries'} table={countries} label={country} ar={ar} overall={overall} />}
          {pages && <RankPanel testId="site-landing" icon={<LogIn size={14} aria-hidden className="text-brand-600" />} title={ar ? 'صفحات الهبوط' : 'Landing pages'} table={pages} label={pagePath} ar={ar} overall={overall} path />}
        </div>
      )}
    </section>
  )
}
