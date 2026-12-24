import { Activity, CalendarClock, Laptop, LogIn, MapPin, ShieldCheck, Smartphone, Tablet, UserRound } from 'lucide-react'
import { InfoTip } from '@/components/fit/InfoTip'
import { Num } from '@/components/ui/Num'
import { days as countedDays } from '@/lib/counted'
import { formatPeriodDay } from '@/lib/period/formatPeriodLabel'
import { placeName } from '@/lib/placeName'
import type { ActivityArea, MemberActivityEntry } from './accessApi'

/*
 * MEMBER-ACTIVITY-001 (Owner 2026-12-24 23:26 «اخر دخول بتاريخ والوقت ومن وين … ومعرفة اهتمام الاعضاء») — what a workspace manager
 * reads about a member, drawn: a pulse (active in the last five days, idle beyond two weeks), the last sign-in with its place and
 * device, sign-ins and working days in 30 days, and the areas they worked in. From this workspace's own trail; no address.
 */

const RECENT_DAYS = 5
const IDLE_DAYS = 14

const DEVICE = {
  phone: { ar: 'جوال', en: 'Phone', icon: Smartphone },
  desktop: { ar: 'كمبيوتر', en: 'Computer', icon: Laptop },
  tablet: { ar: 'جهاز لوحي', en: 'Tablet', icon: Tablet },
  unknown: { ar: 'جهاز غير معروف', en: 'Unknown device', icon: UserRound },
} as const

const BROWSER: Record<string, string> = { chrome: 'Chrome', safari: 'Safari', edge: 'Edge', firefox: 'Firefox', samsung: 'Samsung Internet', opera: 'Opera' }

export const AREA_LABEL: Record<ActivityArea, { ar: string; en: string }> = {
  reports: { ar: 'التقارير', en: 'Reports' },
  campaigns: { ar: 'الحملات', en: 'Campaigns' },
  finance: { ar: 'المالية', en: 'Finance' },
  integrations: { ar: 'التكاملات', en: 'Integrations' },
  agents: { ar: 'الوكلاء والأتمتة', en: 'Agents and automation' },
  clients: { ar: 'العملاء والمشاريع', en: 'Clients and projects' },
  leads: { ar: 'العملاء المحتملون', en: 'Leads' },
  influencers: { ar: 'المؤثرون', en: 'Influencers' },
  settings: { ar: 'الإعدادات', en: 'Settings' },
  other: { ar: 'أخرى', en: 'Other' },
}

const daysSince = (iso: string): number => {
  const d = new Date(iso)
  const today = new Date()
  return Math.round((Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) - Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())) / 86_400_000)
}

/** «اليوم 23:06» · «أمس» · «قبل 3 أيام» · a date beyond a month. */
export function whenText(iso: string | null | undefined, ar: boolean, withTime = false): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  const n = daysSince(iso)
  const time = d.toLocaleTimeString(ar ? 'ar-u-nu-latn' : 'en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  if (n <= 0) return `${ar ? 'اليوم' : 'today'}${withTime ? ` ${time}` : ''}`
  if (n === 1) return `${ar ? 'أمس' : 'yesterday'}${withTime ? ` ${time}` : ''}`
  if (n < 30) return ar ? `قبل ${countedDays(n, 'ar')}` : `${countedDays(n, 'en')} ago`
  return formatPeriodDay(iso.slice(0, 10), ar ? 'ar' : 'en')
}

export type Pulse = 'active' | 'idle' | 'quiet' | 'never'

/** The latest of the last sign-in and the last action decides: within five days active, beyond two weeks idle. */
export function pulseOf(a: MemberActivityEntry | undefined, lastLogin: string | null): Pulse {
  const stamps = [a?.last_sign_in?.at, a?.last_action_at, lastLogin].filter((x): x is string => !!x).map((x) => Date.parse(x)).filter((x) => !Number.isNaN(x))
  if (stamps.length === 0) return 'never'
  const n = daysSince(new Date(Math.max(...stamps)).toISOString())
  return n <= RECENT_DAYS ? 'active' : n > IDLE_DAYS ? 'idle' : 'quiet'
}

const PULSE = {
  active: { ar: 'نشط', en: 'Active', dot: 'bg-success', text: 'text-success' },
  quiet: { ar: 'هادئ', en: 'Quiet', dot: 'bg-warning', text: 'text-warning' },
  idle: { ar: 'خامل', en: 'Idle', dot: 'bg-text-muted', text: 'text-text-muted' },
  never: { ar: 'ما دخل بعد', en: 'Never signed in', dot: 'bg-border', text: 'text-text-muted' },
} as const

/** The board row's last column: the pulse, when they last signed in, and from where. */
export function ActivityCell({ a, lastLogin, ar }: { a: MemberActivityEntry | undefined; lastLogin: string | null; ar: boolean }) {
  const pulse = pulseOf(a, lastLogin)
  const p = PULSE[pulse]
  const sign = a?.last_sign_in
  const Device = sign ? DEVICE[sign.device].icon : null
  const at = sign?.at ?? lastLogin
  return (
    <span className="inline-flex min-w-0 max-w-full items-center gap-1.5 text-xs text-text-muted" data-testid="member-activity-cell" data-pulse={pulse}
      data-tip={ar ? `${p.ar} — آخر دخول ${whenText(at, true, true)}` : `${p.en} — last sign-in ${whenText(at, false, true)}`}>
      <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${p.dot}`} />
      <span className={`shrink-0 font-semibold ${p.text}`}>{ar ? p.ar : p.en}</span>
      {at && <Num className="tnum shrink-0 whitespace-nowrap">{whenText(at, ar)}</Num>}
      {Device && <Device size={12} aria-hidden className="shrink-0" />}
      {sign?.place && <span className="inline-flex min-w-0 items-center gap-0.5 truncate"><MapPin size={11} aria-hidden className="shrink-0" />{placeName(sign.place.country, sign.place.city, ar)}</span>}
    </span>
  )
}

/** The drawer's panel: the pulse, the last sign-in in full, the 30 days in two counts, the areas as bars and the places. */
export function ActivityPanel({ a, lastLogin, ar, days }: { a: MemberActivityEntry | undefined; lastLogin: string | null; ar: boolean; days: number }) {
  const pulse = pulseOf(a, lastLogin)
  const p = PULSE[pulse]
  const sign = a?.last_sign_in
  const Device = sign ? DEVICE[sign.device].icon : UserRound
  const maxArea = Math.max(1, ...(a?.areas ?? []).map((x) => x.n))
  return (
    <section className="space-y-2 rounded-xl border border-border p-3" data-testid="member-activity">
      <header className="flex items-center gap-2 text-xs font-semibold text-text-secondary">
        <Activity size={14} aria-hidden className="text-brand-600" />
        {ar ? 'النشاط' : 'Activity'}
        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-2xs ${p.text} bg-surface-secondary`} data-testid="member-activity-pulse"><span aria-hidden className={`h-1.5 w-1.5 rounded-full ${p.dot}`} />{ar ? p.ar : p.en}</span>
        <span className="ms-auto inline-flex items-center gap-1 text-2xs font-normal text-text-muted">
          <ShieldCheck size={12} aria-hidden className="text-success" />{ar ? 'لمدير المساحة فقط' : 'Workspace managers only'}
          <InfoTip label={ar ? 'كيف يُحسب' : 'How it is counted'}
            text={ar
              ? 'من سجل العمليات في هذه المساحة فقط: الدخول والإجراءات اللي سجلها النظام. المكان على مستوى الدولة والمدينة، والجهاز نوعه فقط؛ ما يُعرض عنوان IP ولا بيانات المتصفح، ولا شي سجّلته مساحة ثانية. بيانات المواقع: IP Geolocation by DB-IP.'
              : 'From this workspace’s own audit trail only: sign-ins and the actions the system recorded. Places stop at country and city and the device is a class; no IP address, browser string or anything another workspace recorded is shown. Location data: IP Geolocation by DB-IP.'} />
        </span>
      </header>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="col-span-2 flex items-center gap-2 rounded-lg bg-surface-secondary/60 px-2.5 py-2" data-testid="member-activity-last">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-surface text-text-secondary"><Device size={14} aria-hidden /></span>
          <span className="min-w-0">
            <span className="block text-2xs text-text-muted">{ar ? 'آخر دخول' : 'Last sign-in'}</span>
            <Num className="tnum block truncate text-sm font-bold text-text-primary">{whenText(sign?.at ?? lastLogin, ar, true)}</Num>
            {sign && (
              <span className="block truncate text-2xs text-text-secondary">
                {ar ? DEVICE[sign.device].ar : DEVICE[sign.device].en}{BROWSER[sign.browser] ? ` · ${BROWSER[sign.browser]}` : ''}
                {sign.place && <> · {placeName(sign.place.country, sign.place.city, ar)}</>}
              </span>
            )}
          </span>
        </div>
        <div className="flex items-center gap-2 rounded-lg bg-surface-secondary/60 px-2.5 py-2" data-testid="member-activity-sign-ins">
          <LogIn size={14} aria-hidden className="shrink-0 text-text-muted" />
          <span className="min-w-0"><span className="block truncate text-2xs text-text-muted">{ar ? `الدخول خلال ${countedDays(days, 'ar')}` : `Sign-ins in ${countedDays(days, 'en')}`}</span><Num className="tnum block text-sm font-bold text-text-primary">{a?.sign_ins ?? 0}</Num></span>
        </div>
        <div className="flex items-center gap-2 rounded-lg bg-surface-secondary/60 px-2.5 py-2" data-testid="member-activity-days">
          <CalendarClock size={14} aria-hidden className="shrink-0 text-text-muted" />
          <span className="min-w-0"><span className="block truncate text-2xs text-text-muted">{ar ? `أيام العمل خلال ${countedDays(days, 'ar')}` : `Working days in ${countedDays(days, 'en')}`}</span><Num className="tnum block text-sm font-bold text-text-primary">{a?.active_days ?? 0}</Num></span>
        </div>
      </div>

      {(a?.areas.length ?? 0) > 0 && (
        <div data-testid="member-activity-areas">
          <p className="mb-1 flex items-center justify-between text-2xs text-text-muted">
            <span>{ar ? 'وين يشتغل أكثر' : 'Where they work most'}</span>
            {a?.last_action_at && <span>{ar ? 'آخر إجراء' : 'Last action'} <Num className="tnum font-semibold text-text-primary">{whenText(a.last_action_at, ar, true)}</Num></span>}
          </p>
          <ul className="space-y-1">
            {a!.areas.map((x) => (
              <li key={x.area} className="flex items-center gap-2 text-2xs">
                <span className="w-28 shrink-0 truncate font-semibold text-text-primary">{ar ? AREA_LABEL[x.area]?.ar ?? x.area : AREA_LABEL[x.area]?.en ?? x.area}</span>
                <span className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-surface-secondary"><span className="block h-full rounded-full bg-brand-600" style={{ width: `${(x.n / maxArea) * 100}%` }} /></span>
                <Num className="tnum w-8 shrink-0 text-end text-text-secondary">{x.n}</Num>
              </li>
            ))}
          </ul>
        </div>
      )}

      {(a?.places.length ?? 0) > 1 && (
        <p className="flex flex-wrap items-center gap-1 text-2xs text-text-muted" data-testid="member-activity-places">
          <MapPin size={12} aria-hidden />{ar ? `دخل خلال ${countedDays(days, 'ar')} من:` : `Signed in during ${countedDays(days, 'en')} from:`}
          {a!.places.map((pl) => <span key={`${pl.country}|${pl.city ?? ''}`} className="rounded-full bg-surface-secondary px-2 py-0.5 text-text-secondary">{placeName(pl.country, pl.city, ar)}</span>)}
        </p>
      )}

      {pulse === 'never' && <p className="text-2xs text-text-muted">{ar ? 'ما سجّل دخول في هذه المساحة بعد.' : 'Has not signed in to this workspace yet.'}</p>}
    </section>
  )
}
