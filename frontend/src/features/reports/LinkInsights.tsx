import { useQuery } from '@tanstack/react-query'
import { CalendarClock, Download, Eye, Laptop, Lock, MapPin, ShieldCheck, Smartphone, Tablet, TrendingDown, TrendingUp, UserRound, Users } from 'lucide-react'
import { InfoTip } from '@/components/fit/InfoTip'
import { Num } from '@/components/ui/Num'
import { Skeleton } from '@/components/ui/States'
import { linkInsights, type LinkInsights } from './api'
import { placeName } from '@/lib/placeName'
import { formatPeriodDay } from '@/lib/period/formatPeriodLabel'

/*
 * REPORT-LINK-INSIGHTS-001 (Owner 2026-12-24 22:49) — what a client link's opens tell the team, drawn rather than listed, and told
 * the way a respectful product tells it: anonymous visitors by their order of first appearance, device classes, hours and days. No
 * address, no browser string, no location and no identity reach this screen — the server never sends them (`ShareInsights`).
 */

const WEEKDAYS_AR = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت']
const WEEKDAYS_AR_SHORT = ['أحد', 'إثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت']
const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

const DEVICE: Record<LinkInsights['events'][number]['device'], { ar: string; en: string; icon: typeof Smartphone; tone: string }> = {
  phone: { ar: 'جوال', en: 'Phone', icon: Smartphone, tone: 'bg-brand-600' },
  desktop: { ar: 'كمبيوتر', en: 'Computer', icon: Laptop, tone: 'bg-info' },
  tablet: { ar: 'جهاز لوحي', en: 'Tablet', icon: Tablet, tone: 'bg-warning' },
  unknown: { ar: 'غير معروف', en: 'Unknown', icon: UserRound, tone: 'bg-text-muted' },
}

const BROWSER: Record<string, string> = {
  chrome: 'Chrome', safari: 'Safari', edge: 'Edge', firefox: 'Firefox', samsung: 'Samsung Internet', opera: 'Opera', other: '—',
}

/** Seven hues for visitors, so «زائر 2» reads as one colour down the timeline. */
const VISITOR_TONES = ['bg-brand-600', 'bg-info', 'bg-warning', 'bg-success', 'bg-violet-500', 'bg-pink-500', 'bg-teal-500']
const visitorTone = (n: number | null) => (n === null ? 'bg-text-muted' : VISITOR_TONES[(n - 1) % VISITOR_TONES.length])

const fmtWhen = (iso: string, ar: boolean, tz: string): string => {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  try {
    return d.toLocaleString(ar ? 'ar-u-nu-latn' : 'en-GB', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  } catch {
    return d.toISOString().slice(0, 16).replace('T', ' ')
  }
}

const peakOf = (xs: number[]): number => xs.reduce((best, v, i) => (v > xs[best] ? i : best), 0)

/** «+50%» / «−20%», or null when the 30 days before had nothing to compare with. */
const changeOf = (now: number, before: number): { text: string; up: boolean } | null => {
  if (before === 0) return null
  const pct = Math.round(((now - before) / before) * 100)

  return { text: `${pct > 0 ? '+' : pct < 0 ? '−' : ''}${Math.abs(pct)}%`, up: pct >= 0 }
}

/** «24 ديسمبر، 17:33» on the report's clock. */
const fmtStamp = (iso: string | null | undefined, ar: boolean, tz: string): string => {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  try {
    return d.toLocaleString(ar ? 'ar-u-nu-latn' : 'en-GB', { timeZone: tz, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  } catch {
    return d.toISOString().slice(0, 16).replace('T', ' ')
  }
}

export function LinkInsightsPanel({ projectId, reportId, shareId, ar, withTotals = true }: {
  projectId: string
  reportId: string
  shareId: string
  ar: boolean
  /** The count tiles; off where something beside the panel already states the counts. */
  withTotals?: boolean
}) {
  const q = useQuery({
    queryKey: ['link-insights', projectId, reportId, shareId],
    queryFn: () => linkInsights(projectId, reportId, shareId),
    retry: false,
  })

  if (q.isLoading) return <Skeleton className="h-40 w-full" />
  if (q.isError || !q.data) return null
  const d = q.data

  const all: Array<{ key: string; icon: typeof Eye; label: string; value: number; hint?: string }> = [
    { key: 'visitors', icon: Users, label: ar ? 'زوار' : 'Visitors', value: d.visitors, hint: ar ? 'أجهزة مختلفة شاهدت الرابط — تقدير، مو أشخاص' : 'Different devices that opened the link — an estimate, not people' },
    { key: 'returning', icon: UserRound, label: ar ? 'عادوا' : 'Returned', value: d.returning, hint: ar ? 'زوار رجعوا له في أكثر من يوم' : 'Visitors who opened it on more than one day' },
    { key: 'opens', icon: Eye, label: ar ? 'المشاهدات' : 'Views', value: d.opens },
    { key: 'downloads', icon: Download, label: ar ? 'تنزيلات' : 'Downloads', value: d.downloads },
    ...(d.denied > 0 ? [{ key: 'denied', icon: Lock, label: ar ? 'محاولات مرفوضة' : 'Refused', value: d.denied, hint: ar ? 'كلمة مرور خاطئة أو جزء خارج الرابط' : 'A wrong password or a part outside the link' }] : []),
  ]
  const tiles = withTotals ? all : all.filter((t) => t.key === 'returning' || t.key === 'denied')
  const deviceTotal = d.devices.phone + d.devices.tablet + d.devices.desktop + d.devices.unknown
  const maxHour = Math.max(1, ...d.hours)
  const maxDay = Math.max(1, ...d.weekdays)
  const peakHour = peakOf(d.hours)
  const peakDay = peakOf(d.weekdays)
  const days = ar ? WEEKDAYS_AR : WEEKDAYS_EN
  const series = d.days ?? []
  const monthOpens = series.reduce((n, x) => n + x.opens, 0)
  const maxDayOpens = Math.max(1, ...series.map((x) => x.opens))
  const change = changeOf(monthOpens, d.previous_opens ?? 0)

  if (d.opens === 0 && d.denied === 0) {
    return (
      <p data-testid="link-insights-empty" className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-border py-6 text-sm text-text-muted">
        <Eye size={15} aria-hidden /> {ar ? 'لا مشاهدات لهذا الرابط بعد.' : 'This link has no views yet.'}
      </p>
    )
  }

  return (
    <section data-testid="link-insights" className="flex flex-col gap-3">
      <header className="flex items-center gap-2 text-xs font-semibold text-text-secondary">
        <ShieldCheck size={14} aria-hidden className="text-success" />
        {ar ? 'مشاهدات مجمّعة ومجهولة' : 'Aggregated, anonymous views'}
        <InfoTip
          text={ar
            ? 'تُقرأ من سجل المشاهدات فقط: لا تُعرض عناوين IP ولا بيانات المتصفح ولا هوية من شاهد، والمنطقة على مستوى الدولة والمدينة فقط. «زائر 1» جهاز بحسب ترتيب أول مشاهدة على هذا الرابط وحده، ومعاينات الروابط في واتساب وغيره مستبعدة. بيانات المواقع: IP Geolocation by DB-IP.'
            : 'Read from the access log only: no IP address, browser data or identity is shown, and places stop at country and city. «Visitor 1» is a device by its order of first view on this link alone, and link previews (WhatsApp and the like) are left out. Location data: IP Geolocation by DB-IP.'}
          label={ar ? 'كيف تُحسب' : 'How it is counted'}
        />
      </header>

      <div className={`grid gap-2 ${tiles.length <= 2 ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-4'}`} data-testid="link-insights-tiles">
        {tiles.map((t) => (
          <div key={t.key} title={t.hint} data-testid={`link-insights-${t.key}`} className={`flex items-center gap-2 rounded-xl border border-border bg-surface-secondary/60 px-2.5 py-2 ${tiles.length % 4 === 1 && t === tiles[tiles.length - 1] ? 'col-span-2 sm:col-span-4' : ''}`}>
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-surface text-text-secondary"><t.icon size={14} aria-hidden /></span>
            <span className="min-w-0">
              <span className="block truncate text-2xs text-text-muted">{t.label}</span>
              <Num className="tnum block text-base font-bold leading-5 text-text-primary">{t.value.toLocaleString('en-US')}</Num>
            </span>
          </div>
        ))}
      </div>

      {series.length > 0 && (
        <div className="rounded-xl border border-border p-2.5" data-testid="link-insights-days">
          <p className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-text-muted">
            <span>{ar ? 'آخر 30 يوم' : 'Last 30 days'} <Num className="tnum font-bold text-text-primary">{monthOpens.toLocaleString('en-US')}</Num></span>
            {change && (
              <span data-testid="link-insights-change" title={ar ? 'مقارنة بالـ 30 يوم التي قبلها' : 'Against the 30 days before'}
                className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-px font-semibold ${change.up ? 'bg-success/10 text-success' : 'bg-danger/10 text-danger'}`}>
                {change.up ? <TrendingUp size={11} aria-hidden /> : <TrendingDown size={11} aria-hidden />}<Num className="tnum">{change.text}</Num>
              </span>
            )}
            <span className="ms-auto inline-flex items-center gap-1" data-testid="link-insights-span">
              <CalendarClock size={12} aria-hidden />
              {ar ? 'أول مشاهدة' : 'First'} <Num className="tnum text-text-secondary">{fmtStamp(d.first_at, ar, d.timezone)}</Num>
              <span aria-hidden>·</span>
              {ar ? 'آخر مشاهدة' : 'Last'} <Num className="tnum font-semibold text-text-primary">{fmtStamp(d.last_at, ar, d.timezone)}</Num>
            </span>
          </p>
          <div className="flex h-14 items-end gap-px" dir="ltr">
            {series.map((x) => (
              <span key={x.date} title={`${formatPeriodDay(x.date, ar ? 'ar' : 'en')} · ${x.opens}`}
                className="min-w-0 flex-1 rounded-t-sm bg-brand-600" style={{ height: `${x.opens === 0 ? 2 : Math.max(6, (x.opens / maxDayOpens) * 56)}px`, opacity: x.opens === 0 ? 0.15 : 1 }} />
            ))}
          </div>
          <div className="mt-1 flex justify-between text-2xs text-text-muted" dir="ltr">
            <Num className="tnum">{formatPeriodDay(series[0].date, ar ? 'ar' : 'en')}</Num>
            <Num className="tnum">{formatPeriodDay(series[series.length - 1].date, ar ? 'ar' : 'en')}</Num>
          </div>
        </div>
      )}

      {deviceTotal > 0 && (
        <div className="rounded-xl border border-border p-2.5" data-testid="link-insights-devices">
          <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-surface-secondary">
            {(['phone', 'desktop', 'tablet', 'unknown'] as const).filter((k) => d.devices[k] > 0).map((k) => (
              <span key={k} className={DEVICE[k].tone} style={{ width: `${(d.devices[k] / deviceTotal) * 100}%` }} />
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-2xs text-text-secondary">
            {(['phone', 'desktop', 'tablet', 'unknown'] as const).filter((k) => d.devices[k] > 0).map((k) => {
              const Icon = DEVICE[k].icon
              return (
                <span key={k} className="inline-flex items-center gap-1">
                  <span aria-hidden className={`h-2 w-2 rounded-full ${DEVICE[k].tone}`} />
                  <Icon size={12} aria-hidden /> {ar ? DEVICE[k].ar : DEVICE[k].en}
                  <Num className="tnum font-bold text-text-primary">{Math.round((d.devices[k] / deviceTotal) * 100)}%</Num>
                </span>
              )
            })}
          </div>
        </div>
      )}

      {d.places_available && (d.places?.length ?? 0) > 0 && (
        <div className="rounded-xl border border-border p-2.5" data-testid="link-insights-places">
          <p className="mb-1.5 flex items-center gap-1 text-2xs text-text-muted"><MapPin size={12} aria-hidden /> {ar ? 'من وين يشاهدون' : 'Where they view from'}</p>
          <ul className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
            {d.places!.map((p) => (
              <li key={`${p.country ?? '-'}|${p.city ?? '-'}`} className="flex min-w-0 items-center gap-2 text-2xs">
                <span className="min-w-0 flex-1 truncate font-semibold text-text-primary" title={placeName(p.country, p.city, ar)}>{placeName(p.country, p.city, ar)}</span>
                <span className="h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-surface-secondary">
                  <span className={`block h-full rounded-full ${p.country ? 'bg-brand-600' : 'bg-text-muted'}`} style={{ width: `${(p.visitors / Math.max(1, d.visitors)) * 100}%` }} />
                </span>
                <Num className="tnum w-6 shrink-0 text-end text-text-secondary">{p.visitors}</Num>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid gap-2 sm:grid-cols-2">
        <div className="rounded-xl border border-border p-2.5" data-testid="link-insights-hours">
          <p className="mb-1.5 flex items-center justify-between text-2xs text-text-muted">
            <span>{ar ? 'أوقات المشاهدة' : 'Hours of the day'}</span>
            {d.opens > 0 && <span>{ar ? 'الذروة' : 'Peak'} <Num className="tnum font-bold text-text-primary">{String(peakHour).padStart(2, '0')}:00</Num></span>}
          </p>
          <div className="grid grid-cols-[repeat(24,minmax(0,1fr))] gap-0.5" dir="ltr">
            {d.hours.map((n, h) => (
              <span key={h} title={`${String(h).padStart(2, '0')}:00 · ${n}`}
                className="h-6 rounded-sm bg-brand-600" style={{ opacity: n === 0 ? 0.08 : 0.25 + 0.75 * (n / maxHour) }} />
            ))}
          </div>
          <div className="mt-1 flex justify-between text-2xs text-text-muted" dir="ltr"><span>00</span><span>06</span><span>12</span><span>18</span><span>23</span></div>
        </div>
        <div className="rounded-xl border border-border p-2.5" data-testid="link-insights-weekdays">
          <p className="mb-1.5 flex items-center justify-between text-2xs text-text-muted">
            <span>{ar ? 'أيام الأسبوع' : 'Days of the week'}</span>
            {d.opens > 0 && <span>{ar ? 'الأكثر' : 'Most'} <span className="font-bold text-text-primary">{days[peakDay]}</span></span>}
          </p>
          <div className="flex h-10 items-end gap-1">
            {d.weekdays.map((n, i) => (
              <span key={i} className="flex flex-1 flex-col items-center gap-0.5" title={`${days[i]} · ${n}`}>
                <span className={`w-full rounded-t-sm ${i === peakDay && n > 0 ? 'bg-brand-600' : 'bg-brand-600/35'}`} style={{ height: `${Math.max(n === 0 ? 2 : 8, (n / maxDay) * 32)}px` }} />
              </span>
            ))}
          </div>
          <div className="mt-1 flex gap-1 text-2xs text-text-muted">
            {(ar ? WEEKDAYS_AR_SHORT : WEEKDAYS_EN).map((x) => <span key={x} className="min-w-0 flex-1 truncate text-center">{x}</span>)}
          </div>
        </div>
      </div>

      {d.events.length > 0 && (
        <ol className="flex max-h-56 flex-col gap-1 overflow-y-auto" data-testid="link-insights-events">
          {d.events.map((e, i) => {
            const Icon = DEVICE[e.device].icon
            return (
              <li key={`${e.at}-${i}`} className="flex items-center gap-2 rounded-lg border border-border px-2 py-1.5 text-2xs">
                <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${visitorTone(e.visitor)}`} />
                <span className="w-14 shrink-0 font-semibold text-text-primary">{e.visitor === null ? '—' : `${ar ? 'زائر' : 'Visitor'} ${e.visitor}`}</span>
                <span className={`shrink-0 font-semibold ${e.action === 'denied' ? 'text-danger' : e.action === 'download' ? 'text-info' : 'text-text-secondary'}`}>
                  {e.action === 'view' ? (ar ? 'شاهد' : 'Viewed') : e.action === 'download' ? (ar ? 'تنزيل' : 'Downloaded')
                    : e.reason === 'password' ? (ar ? 'كلمة مرور خاطئة' : 'Wrong password') : (ar ? 'رُفض' : 'Refused')}
                </span>
                <span className="inline-flex min-w-0 items-center gap-1 truncate text-text-muted">
                  <Icon size={12} aria-hidden className="shrink-0" /> {ar ? DEVICE[e.device].ar : DEVICE[e.device].en}{BROWSER[e.browser] && BROWSER[e.browser] !== '—' ? ` · ${BROWSER[e.browser]}` : ''}
                  {e.place && <> · <MapPin size={11} aria-hidden className="shrink-0" />{placeName(e.place.country, e.place.city, ar)}</>}
                </span>
                <Num className="tnum ms-auto shrink-0 whitespace-nowrap text-text-secondary">{fmtWhen(e.at, ar, d.timezone)}</Num>
              </li>
            )
          })}
        </ol>
      )}

      {d.bot_opens > 0 && (
        <p className="text-2xs text-text-muted">{ar ? `استُبعدت ${d.bot_opens} معاينة آلية (واتساب وغيره).` : `${d.bot_opens} automated preview${d.bot_opens === 1 ? '' : 's'} left out (WhatsApp and the like).`}</p>
      )}
    </section>
  )
}
