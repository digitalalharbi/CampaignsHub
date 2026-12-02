import { Link } from 'react-router-dom'
import { CalendarClock, CheckCircle2, ChevronLeft, ChevronRight, CircleSlash, Clock, RefreshCw } from 'lucide-react'
import type { Brief } from '@/features/notifications/followupApi'
import { dayMonth, daysLabel } from '@/features/notifications/briefDates'
import { financeRows, type FinanceRow } from './financeBriefModel'
import { useAr } from './parts'

/**
 * FINANCE-BRIEF-CLEAR-001 — the finance Home's brief says what finance must do (Owner 2026-12-02: «وش مطلوب وش تحتاج …
 * غير متوازي والبطاقات ليست بالشكل المطلوب والمتساوي»; then «اضبط الأبعاد وعبّ المساحات الفارغة، البطاقات والشاشة مليانة
 * تفاصيل إبداعية»).
 * - Three even tiles, always three, one row. Each carries its figure, a strip with one block per project coloured by its
 *   urgency, the projects themselves as chips, and one fact (the oldest delay, the nearest run-out) — no empty corner.
 * - One list, a row per project in two even columns on a wide screen: the action, the days late or left as a pill and a bar,
 *   the date it started or ends, the whole row opening that project's budget drawer. Rows share one grid so columns line up.
 */
const T = {
  ar: { set: 'سجّل ميزانية', renew: 'جدّد الميزانية', late: 'متأخرة', todo: 'المطلوب منك', lateBy: 'متأخرة', left: 'باقي', today: 'تنتهي اليوم', clear: 'لا شيء مطلوب اليوم', since: 'منذ', ends: 'تنتهي', oldest: 'الأقدم', nearest: 'الأقرب', none: 'لا يوجد', more: 'أخرى' },
  en: { set: 'Record a budget', renew: 'Renew the budget', late: 'Late', todo: 'What you need to do', lateBy: 'late', left: 'left', today: 'Ends today', clear: 'Nothing needed today', since: 'since', ends: 'ends', oldest: 'oldest', nearest: 'nearest', none: 'none', more: 'more' },
}

type Tone = 'danger' | 'warning' | 'success'
const TONE: Record<Tone, { text: string; soft: string; bar: string }> = {
  danger: { text: 'text-danger', soft: 'bg-danger-soft', bar: 'bg-danger' },
  warning: { text: 'text-warning', soft: 'bg-warning-soft', bar: 'bg-warning' },
  success: { text: 'text-success', soft: 'bg-success-soft', bar: 'bg-success' },
}

const rowTone = (r: FinanceRow): Tone => (r.late > 0 || r.left === 0 ? 'danger' : 'warning')

export function FinanceBrief({ brief, portal }: { brief: Brief; portal: 'agency' | 'app' }) {
  const ar = useAr()
  const t = ar ? T.ar : T.en
  const rows = financeRows(brief)
  const sets = rows.filter((r) => r.action === 'set')
  const renews = rows.filter((r) => r.action === 'renew')
  const late = rows.filter((r) => r.late > 0)
  const maxLate = Math.max(1, ...rows.map((r) => r.late))
  const nearest = renews.reduce<FinanceRow | null>((m, r) => (r.left !== null && (m === null || (m.left ?? 99) > r.left) ? r : m), null)
  const oldest = late[0] ?? null

  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="finance-brief">
      <div className="grid auto-rows-fr grid-cols-1 gap-2 sm:grid-cols-3" data-testid="finance-brief-tiles">
        <Tile testId="finance-brief-set" label={t.set} rows={sets} tone="danger" icon={<CircleSlash size={16} />} ar={ar}
          fact={sets.length ? `${t.oldest}: ${sets.some((r) => r.late) ? daysLabel(Math.max(...sets.map((r) => r.late)), ar) : sets[0].name}` : t.none} />
        <Tile testId="finance-brief-renew" label={t.renew} rows={renews} tone="warning" icon={<RefreshCw size={16} />} ar={ar}
          fact={nearest ? `${t.nearest}: ${nearest.left === 0 ? t.today : `${t.left} ${daysLabel(nearest.left ?? 0, ar)}`}` : t.none} />
        <Tile testId="finance-brief-late" label={t.late} rows={late} tone="danger" icon={<Clock size={16} />} ar={ar}
          fact={oldest ? `${t.oldest}: ${daysLabel(oldest.late, ar)}` : t.none} />
      </div>

      {rows.length === 0 ? (
        <div className="flex items-center gap-2 rounded-xl bg-success-soft px-3 py-3 text-sm font-semibold text-success" data-testid="finance-brief-clear">
          <CheckCircle2 size={18} aria-hidden /> {t.clear}
        </div>
      ) : (
        <section className="min-w-0" data-testid="finance-brief-list">
          <h3 className="mb-2 flex items-center gap-2 text-sm font-bold text-text-primary">
            {t.todo}
            <span className="tnum rounded-full bg-surface-secondary px-2 py-0.5 text-xs text-text-secondary">{rows.length}</span>
          </h3>
          <ul className="grid auto-rows-fr grid-cols-1 gap-2 lg:grid-cols-2 lg:[&>li:last-child:nth-child(odd)]:col-span-2">
            {rows.slice(0, 8).map((r) => <Row key={r.projectId} r={r} portal={portal} maxLate={maxLate} ar={ar} />)}
          </ul>
        </section>
      )}
    </div>
  )
}

function Tile({ testId, label, rows, tone, icon, fact, ar }: { testId: string; label: string; rows: FinanceRow[]; tone: Tone; icon: React.ReactNode; fact: string; ar: boolean }) {
  const t = ar ? T.ar : T.en
  const n = rows.length
  const shown = n ? tone : 'success'

  return (
    <div data-testid={testId} className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-border bg-surface p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold text-text-secondary">{label}</span>
        <span className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${TONE[shown].soft} ${TONE[shown].text}`} aria-hidden>{n ? icon : <CheckCircle2 size={16} />}</span>
      </div>
      <div className="flex items-end justify-between gap-2">
        <span className={`tnum text-4xl font-bold leading-none ${TONE[shown].text}`}>{n}</span>
        <span className="truncate text-xs font-semibold text-text-muted">{fact}</span>
      </div>
      <div className="flex h-2 gap-1" aria-hidden>
        {n === 0 ? <span className="flex-1 rounded-full bg-success-soft" /> : rows.slice(0, 10).map((r) => <span key={r.projectId} className={`flex-1 rounded-full ${TONE[rowTone(r)].bar}`} />)}
      </div>
      <div className="flex min-h-6 flex-wrap gap-1">
        {rows.slice(0, 3).map((r) => (
          <span key={r.projectId} className="max-w-full truncate rounded-full bg-surface-secondary px-2 py-0.5 text-xs font-semibold text-text-secondary">{r.name}</span>
        ))}
        {n > 3 && <span className="rounded-full bg-surface-secondary px-2 py-0.5 text-xs font-semibold text-text-muted">+{n - 3} {t.more}</span>}
      </div>
    </div>
  )
}

function Row({ r, portal, maxLate, ar }: { r: FinanceRow; portal: 'agency' | 'app'; maxLate: number; ar: boolean }) {
  const t = ar ? T.ar : T.en
  const Chevron = ar ? ChevronLeft : ChevronRight
  const isLate = r.late > 0
  const left = r.left ?? 0
  const tone = rowTone(r)
  const pill = isLate ? `${t.lateBy} ${daysLabel(r.late, ar)}` : r.left === null ? t.lateBy : left === 0 ? t.today : `${t.left} ${daysLabel(left, ar)}`
  const fill = isLate ? Math.max(8, Math.round((100 * r.late) / maxLate)) : Math.max(8, Math.round((100 * (7 - Math.min(7, left))) / 7))
  const when = r.until ? `${t.ends} ${dayMonth(r.until, ar)}` : r.since ? `${t.since} ${dayMonth(r.since, ar)}` : null

  return (
    <li className="min-w-0">
      <Link
        to={`/${portal}/budgets?project=${encodeURIComponent(r.projectId)}`}
        data-testid={`finance-brief-row-${r.projectId}`}
        data-action={r.action}
        className="grid h-full grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-x-3 gap-y-2 rounded-xl border border-border bg-surface px-3 py-2.5 hover:border-border-strong focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600"
      >
        <span className={`flex size-9 items-center justify-center rounded-lg ${TONE[tone].soft} ${TONE[tone].text}`} aria-hidden>
          {r.action === 'set' ? <CircleSlash size={17} /> : <RefreshCw size={17} />}
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-sm font-bold text-text-primary">{r.name}</span>
          <span className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-text-secondary">
            <span className="truncate">{r.action === 'set' ? t.set : t.renew}</span>
            {when && <span className="tnum flex shrink-0 items-center gap-1 text-text-muted"><CalendarClock size={12} aria-hidden />{when}</span>}
          </span>
        </span>
        <span className={`tnum whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold ${TONE[tone].soft} ${TONE[tone].text}`}>{pill}</span>
        <Chevron size={16} className="text-text-muted" aria-hidden />
        <span className="col-span-4 h-1.5 rounded-full bg-surface-secondary" aria-hidden>
          <span className={`block h-1.5 rounded-full ${TONE[tone].bar}`} style={{ width: `${fill}%` }} />
        </span>
      </Link>
    </li>
  )
}
