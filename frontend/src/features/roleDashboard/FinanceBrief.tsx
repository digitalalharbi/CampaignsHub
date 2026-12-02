import { Link } from 'react-router-dom'
import { ChevronLeft, ChevronRight, CircleSlash, Clock, RefreshCw, CheckCircle2 } from 'lucide-react'
import type { Brief } from '@/features/notifications/followupApi'
import { daysLabel } from '@/features/notifications/briefDates'
import { financeRows, type FinanceRow } from './financeBriefModel'
import { useAr } from './parts'

/**
 * FINANCE-BRIEF-CLEAR-001 — the finance Home's brief says what finance must do (Owner 2026-12-02: «وش مطلوب وش تحتاج …
 * غير متوازي والبطاقات ليست بالشكل المطلوب والمتساوي»).
 * - Three even tiles, always three, one row: projects to record a budget for, budgets to renew, how many are late.
 * - One list, a row per project: the action in words, the days late or left as a pill and a bar, the whole row opening that
 *   project's budget drawer. Rows share one grid so every column lines up.
 */
const T = {
  ar: { set: 'سجّل ميزانية', renew: 'جدّد الميزانية', late: 'متأخرة', todo: 'المطلوب منك', lateBy: 'متأخرة', left: 'باقي', today: 'تنتهي اليوم', clear: 'لا شيء مطلوب اليوم' },
  en: { set: 'Record a budget', renew: 'Renew the budget', late: 'Late', todo: 'What you need to do', lateBy: 'late', left: 'left', today: 'Ends today', clear: 'Nothing needed today' },
}

type Tone = 'danger' | 'warning' | 'success'
const TONE: Record<Tone, { text: string; soft: string; bar: string }> = {
  danger: { text: 'text-danger', soft: 'bg-danger-soft', bar: 'bg-danger' },
  warning: { text: 'text-warning', soft: 'bg-warning-soft', bar: 'bg-warning' },
  success: { text: 'text-success', soft: 'bg-success-soft', bar: 'bg-success' },
}

export function FinanceBrief({ brief, portal }: { brief: Brief; portal: 'agency' | 'app' }) {
  const ar = useAr()
  const t = ar ? T.ar : T.en
  const rows = financeRows(brief)
  const sets = rows.filter((r) => r.action === 'set').length
  const renews = rows.length - sets
  const late = rows.filter((r) => r.late > 0).length
  const maxLate = Math.max(1, ...rows.map((r) => r.late))

  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="finance-brief">
      <div className="grid auto-rows-fr grid-cols-3 gap-2" data-testid="finance-brief-tiles">
        <Tile testId="finance-brief-set" label={t.set} n={sets} tone={sets ? 'danger' : 'success'} icon={<CircleSlash size={16} />} />
        <Tile testId="finance-brief-renew" label={t.renew} n={renews} tone={renews ? 'warning' : 'success'} icon={<RefreshCw size={16} />} />
        <Tile testId="finance-brief-late" label={t.late} n={late} tone={late ? 'danger' : 'success'} icon={<Clock size={16} />} />
      </div>

      {rows.length === 0 ? (
        <div className="flex items-center gap-2 rounded-xl bg-success-soft px-3 py-3 text-sm font-semibold text-success" data-testid="finance-brief-clear">
          <CheckCircle2 size={18} aria-hidden /> {t.clear}
        </div>
      ) : (
        <section className="min-w-0" data-testid="finance-brief-list">
          <h3 className="mb-2 text-sm font-bold text-text-primary">{t.todo}</h3>
          <ul className="flex flex-col gap-2">
            {rows.slice(0, 6).map((r) => <Row key={r.projectId} r={r} portal={portal} maxLate={maxLate} ar={ar} />)}
          </ul>
        </section>
      )}
    </div>
  )
}

function Tile({ testId, label, n, tone, icon }: { testId: string; label: string; n: number; tone: Tone; icon: React.ReactNode }) {
  return (
    <div data-testid={testId} className="flex min-w-0 flex-col justify-between gap-2 rounded-xl border border-border bg-surface p-3">
      <div className="flex items-start justify-between gap-1">
        <span className="text-xs font-semibold leading-snug text-text-secondary">{label}</span>
        <span className={`flex size-7 shrink-0 items-center justify-center rounded-lg ${TONE[tone].soft} ${TONE[tone].text}`} aria-hidden>{icon}</span>
      </div>
      <span className={`tnum text-3xl font-bold leading-none ${TONE[tone].text}`}>{n}</span>
    </div>
  )
}

function Row({ r, portal, maxLate, ar }: { r: FinanceRow; portal: 'agency' | 'app'; maxLate: number; ar: boolean }) {
  const t = ar ? T.ar : T.en
  const Chevron = ar ? ChevronLeft : ChevronRight
  const isLate = r.late > 0
  const left = r.left ?? 0
  const tone: Tone = isLate || (r.left !== null && left === 0) ? 'danger' : 'warning'
  const pill = isLate ? `${t.lateBy} ${daysLabel(r.late, ar)}` : r.left === null ? t.lateBy : left === 0 ? t.today : `${t.left} ${daysLabel(left, ar)}`
  const fill = isLate ? Math.max(8, Math.round((100 * r.late) / maxLate)) : Math.max(8, Math.round((100 * (7 - Math.min(7, left))) / 7))

  return (
    <li>
      <Link
        to={`/${portal}/budgets?project=${encodeURIComponent(r.projectId)}`}
        data-testid={`finance-brief-row-${r.projectId}`}
        data-action={r.action}
        className="grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-x-3 gap-y-2 rounded-xl border border-border bg-surface px-3 py-2.5 hover:border-border-strong focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600"
      >
        <span className={`flex size-8 items-center justify-center rounded-lg ${TONE[tone].soft} ${TONE[tone].text}`} aria-hidden>
          {r.action === 'set' ? <CircleSlash size={16} /> : <RefreshCw size={16} />}
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-sm font-bold text-text-primary">{r.name}</span>
          <span className="truncate text-xs font-semibold text-text-secondary">{r.action === 'set' ? t.set : t.renew}</span>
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
