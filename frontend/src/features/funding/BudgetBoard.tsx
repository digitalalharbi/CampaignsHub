import { FreshnessChip } from './FreshnessChip'
import { ProviderMark } from '@/components/ProviderMark'
import { providerLabel } from '@/features/campaigns/labels'
import { CHART_SERIES } from '@/features/analytics/charts'
import { Badge } from '@/components/ui/Badge'
import { useUi } from '@/stores/ui'
import { openEnded, type BudgetRow } from './fundingApi'
import { L, MODE, PLAN_DIFF, STATUS, TONE_BAR } from './labels'
import { Money, moneyNumber } from './money'
import { withMark } from '@/lib/money/mark'
import { formatPeriodBounds } from '@/lib/period/formatPeriodLabel'
import { days as countedDays } from '@/lib/counted'
import { ArrowDown, ArrowLeft, ArrowRight } from 'lucide-react'
import { budgetNeed } from './budgetNeed'

type Lang = { ar: string; en: string }

/** A figure in riyals, its mark beside it (the one money component: `Money`). */
export function Sar({ n, ar: _ar, className = '' }: { n: number | null | undefined; ar: boolean; className?: string }) {
  return <Money n={n} currency="SAR" className={className} />
}

/** The budget line's days in the Owner's one period format (an open end reads «…»). */
export function PeriodChip({ start, end, stated, ar }: { start: string | null; end: string | null; stated?: boolean; ar: boolean }) {
  if (start === null) return <span className="text-xs text-text-muted">—</span>
  const full = formatPeriodBounds(start, end, ar ? 'ar' : 'en')

  return (
    <span
      dir={ar ? 'rtl' : 'ltr'}
      title={full}
      data-testid="period-chip"
      className={`tnum inline-flex items-center gap-1 whitespace-nowrap rounded-[var(--radius-pill)] border px-2 py-0.5 text-xs font-semibold ${stated ? 'border-brand-600/50 text-brand-700' : 'border-border text-text-secondary'}`}
    >
      {full}
    </span>
  )
}

/**
 * One platform's part as text: its own spend in USD (the platforms' one unit). With no rate for some of its days, the amount is
 * shown in its OWN currency's mark beside «بدون سعر صرف» — never a guessed conversion.
 */
export function platformTip(i: BudgetRow['by_platform'][number], ar: boolean): string {
  const name = providerLabel(i.provider, ar ? 'ar' : 'en')
  const usd = i.spent_usd === null || i.spent_usd === undefined ? null : withMark(moneyNumber(i.spent_usd), 'USD')
  const raw = (i.unconverted ?? []).map((u) => withMark(moneyNumber(u.amount), u.currency))
  const parts = [usd, ...raw].filter(Boolean)

  return `${name} · ${parts.join(' + ') || '—'}${i.unconverted_days ? ` · ${ar ? L.noRate.ar : L.noRate.en}` : ''}`
}

/** The platforms' parts of one project's spend as a mini bar: a segment each, the name and figure in its tooltip. */
export function PlatformSplit({ items, ar, height = 'h-2.5' }: { items: BudgetRow['by_platform']; ar: boolean; height?: string }) {
  const total = items.reduce((s, i) => s + i.spent, 0)
  if (items.length === 0) return <span className="text-xs text-text-muted">—</span>

  return (
    <div className={`flex ${height} w-full min-w-[3rem] overflow-hidden rounded-full bg-surface-secondary`} data-testid="platform-split" dir="ltr">
      {items.map((i, n) => (
        <div
          key={i.provider}
          title={platformTip(i, ar)}
          data-testid={`split-${i.provider}`}
          style={{ width: total > 0 ? `${(i.spent / total) * 100}%` : `${100 / items.length}%`, background: CHART_SERIES[n % CHART_SERIES.length] }}
          className={i.unconverted_days ? 'opacity-60' : ''}
        />
      ))}
    </div>
  )
}

/**
 * BUDGET-LIVE-001 — Owner 2026-11-20: is anything still running under this budget? Green = spend and impressions in the
 * last 3 days, grey = stopped — the colours the ad platforms use. No sentence; the meaning rides in the tooltip.
 */
export function LiveDot({ on, ar, testId }: { on: boolean | undefined; ar: boolean; testId?: string }) {
  if (on === undefined) return null
  const label = on ? (ar ? 'شغّالة — إنفاق اليوم أو أمس' : 'Running — spend today or yesterday') : (ar ? 'متوقفة — لا إنفاق اليوم ولا أمس' : 'Stopped — no spend today or yesterday')
  return (
    <span className="relative inline-flex h-2.5 w-2.5 shrink-0" title={label} data-testid={testId} data-on={on ? 'true' : 'false'}>
      {on && <span aria-hidden className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-50" />}
      <span aria-hidden className={`relative inline-flex h-2.5 w-2.5 rounded-full ${on ? 'bg-success' : 'bg-text-muted/60'}`} />
      <span className="sr-only">{label}</span>
    </span>
  )
}

/** BUDGET-LIVE-001 — each platform's mark with its own running/stopped dot. */
export function LivePlatforms({ platforms, ar }: { platforms: Record<string, boolean> | undefined; ar: boolean }) {
  const entries = Object.entries(platforms ?? {})
  if (entries.length === 0) return null
  return (
    <span className="mt-1 flex flex-wrap items-center gap-1.5" data-testid="live-platforms">
      {entries.sort((a, b) => Number(b[1]) - Number(a[1])).map(([provider, on]) => (
        <span key={provider} className={`relative inline-flex ${on ? '' : 'opacity-50 grayscale'}`} title={`${providerLabel(provider, ar ? 'ar' : 'en')} · ${on ? (ar ? 'شغّالة' : 'Running') : (ar ? 'متوقفة' : 'Stopped')}`} data-testid={`live-platform-${provider}`} data-on={on ? 'true' : 'false'}>
          <ProviderMark provider={provider} size={16} />
          <span aria-hidden className={`absolute -bottom-0.5 -end-0.5 h-1.5 w-1.5 rounded-full ring-1 ring-[var(--surface)] ${on ? 'bg-success' : 'bg-text-muted'}`} />
        </span>
      ))}
    </span>
  )
}

/**
 * BUDGET-LIVE-MERGED-001 — Owner 2026-11-21: «شغّالة ولا واقفة» is not a column of its own; it rides the budget.
 * The platforms of one budget, in one order shared by the bar and the marks: by spend, largest first, then any platform that
 * delivers with no spend in the period yet. Each keeps its series colour so a mark names its own segment.
 */
export type RowPlatform = { provider: string; spent: number; color: string; on: boolean | undefined; part?: BudgetRow['by_platform'][number] }

export function rowPlatforms(row: Pick<BudgetRow, 'by_platform' | 'delivering_platforms'>): RowPlatform[] {
  const live = row.delivering_platforms ?? {}
  const spent = [...(row.by_platform ?? [])].sort((a, b) => b.spent - a.spent)
  const seen = new Set(spent.map((p) => p.provider))
  const list = [
    ...spent.map((p) => ({ provider: p.provider, spent: p.spent, on: live[p.provider], part: p })),
    ...Object.keys(live).filter((p) => !seen.has(p)).map((p) => ({ provider: p, spent: 0, on: live[p], part: undefined })),
  ]

  return list.map((p, n) => ({ ...p, color: CHART_SERIES[n % CHART_SERIES.length] }))
}

/** The whole budget as one track; the spent part is cut into the platforms' shares, in their colours. */
export function SpendTrack({ platforms, used, red, tone, ar }: { platforms: RowPlatform[]; used: number | null; red: boolean; tone: 'success' | 'warning' | 'danger' | 'neutral'; ar: boolean }) {
  const withSpend = platforms.filter((p) => p.part !== undefined)
  const total = withSpend.reduce((s, p) => s + p.spent, 0)
  const width = used === null ? 100 : Math.round(used * 100)

  return (
    <span
      className={`flex h-2.5 min-w-0 flex-1 overflow-hidden rounded-full bg-surface-secondary ${red ? 'ring-1 ring-danger' : ''}`}
      data-testid="platform-split"
      dir={ar ? 'rtl' : 'ltr'}
    >
      <span className="flex h-full overflow-hidden rounded-full" style={{ width: `${width}%` }}>
        {withSpend.length === 0 ? (
          <span className={`block h-full w-full ${TONE_BAR[red ? 'danger' : tone]}`} />
        ) : (
          withSpend.map((p) => (
            <span
              key={p.provider}
              title={platformTip(p.part!, ar)}
              data-testid={`split-${p.provider}`}
              className={`block h-full ${p.part!.unconverted_days ? 'opacity-60' : ''}`}
              style={{ width: total > 0 ? `${(p.spent / total) * 100}%` : `${100 / withSpend.length}%`, background: p.color }}
            />
          ))
        )}
      </span>
    </span>
  )
}

/** Each platform's own mark: full colour with a green ring = شغّالة, grey and faded = واقفة; its colour line ties it to the bar. */
export function PlatformMarks({ platforms, ar, testId = 'live-platforms', size = 16 }: { platforms: RowPlatform[]; ar: boolean; testId?: string; size?: number }) {
  if (platforms.length === 0) return null
  const ordered = [...platforms].sort((a, b) => Number(b.on === true) - Number(a.on === true))

  return (
    <span className="flex shrink-0 flex-wrap items-center gap-1" data-testid={testId}>
      {ordered.map((p) => {
        const state = p.on === undefined ? null : p.on ? (ar ? 'شغّالة' : 'Running') : (ar ? 'واقفة' : 'Stopped')
        const money = p.part ? platformTip(p.part, ar) : providerLabel(p.provider, ar ? 'ar' : 'en')
        return (
          <span
            key={p.provider}
            title={[money, state].filter(Boolean).join(' · ')}
            data-testid={`live-platform-${p.provider}`}
            data-on={p.on === undefined ? undefined : p.on ? 'true' : 'false'}
            className="relative inline-flex"
          >
            <span style={{ width: size, height: size }} className={`inline-flex items-center justify-center rounded-md bg-surface ring-[1.5px] ${p.on ? 'ring-success' : 'opacity-60 grayscale ring-border-strong'}`}>
              <ProviderMark provider={p.provider} size={Math.round(size * 0.62)} bare />
            </span>
            {state && <span className="sr-only">{`${providerLabel(p.provider, ar ? 'ar' : 'en')} · ${state}`}</span>}
          </span>
        )
      })}
    </span>
  )
}

/** The budget's own state beside the client: one chip, green «شغّالة» or grey «واقفة». */
export function LiveChip({ on, ar, testId }: { on: boolean | undefined; ar: boolean; testId?: string }) {
  if (on === undefined) return null
  // DELIVERY-RULE-7D-001 — the one rule, said where it is shown.
  const why = on ? (ar ? 'إنفاق اليوم أو أمس' : 'Spend today or yesterday') : (ar ? 'لا إنفاق اليوم ولا أمس' : 'No spend today or yesterday')

  return (
    <span
      title={why}
      data-testid={testId}
      data-on={on ? 'true' : 'false'}
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-pill)] px-1.5 py-px text-[11px] font-bold ${on ? 'bg-success/12 text-success' : 'bg-surface-secondary text-text-muted'}`}
    >
      <LiveDot on={on} ar={ar} />
      {on ? (ar ? 'شغّالة' : 'Running') : (ar ? 'واقفة' : 'Stopped')}
    </span>
  )
}

export const needsAttention =(r: BudgetRow) => ['over', 'margin', 'low', 'incomplete', 'credit_over', 'credit_near'].includes(r.status) || r.plan_alerts > 0
const isRed = (r: BudgetRow) => r.status === 'over' || r.status === 'credit_over'

/**
 * BUDGET-MONTH-STATEMENT-001 — the month's budget as two parts: what was carried in and what was added this month, in two shades,
 * so «الميزانية» never reads as the running total of every amount ever approved. A carried overspend shows as a red part.
 */
export function CarryAddBar({ carried, added, ar }: { carried: number | null; added: number; ar: boolean }) {
  const c = carried ?? 0
  const pos = Math.max(0, c) + Math.max(0, added)
  if (pos <= 0 && c >= 0) return null
  const tip = `${ar ? L.carriedShort.ar : L.carriedShort.en} ${moneyNumber(c)} + ${ar ? L.addedShort.ar : L.addedShort.en} ${moneyNumber(added)}`
  return (
    <span className="mt-0.5 flex h-1 w-full overflow-hidden rounded-full bg-surface-secondary" title={tip} data-testid="carry-add-bar" dir={ar ? 'rtl' : 'ltr'}>
      {c < 0 && <span className="block h-full bg-danger" style={{ width: `${Math.min(100, (Math.abs(c) / Math.max(1, pos + Math.abs(c))) * 100)}%` }} />}
      {c > 0 && <span className="block h-full bg-brand-600/45" style={{ width: `${(c / Math.max(1, pos)) * 100}%` }} />}
      {added > 0 && <span className="block h-full bg-brand-600" style={{ width: `${(added / Math.max(1, pos + Math.max(0, -c))) * 100}%` }} />}
    </span>
  )
}

/** BUDGET-STRICT-ALERT-001 — the strict state of a row, as a pulsing red chip: over the budget while money still goes out. */
export function OverRunningChip({ row, ar }: { row: BudgetRow; ar: boolean }) {
  if (!row.over_running && !(row.status === 'margin' && row.running)) return null
  const strict = row.over_running === true
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-pill)] px-1.5 py-px text-xs font-bold ${strict ? 'bg-danger text-white' : 'bg-warning/15 text-warning'}`}
      data-testid={`over-running-${row.project_id}`}
      title={ar ? (strict ? L.overRunning.ar : L.marginRunning.ar) : (strict ? L.overRunning.en : L.marginRunning.en)}
    >
      <span className="relative inline-flex h-2 w-2">
        <span aria-hidden className={`absolute inline-flex h-full w-full animate-ping rounded-full ${strict ? 'bg-white' : 'bg-warning'} opacity-60`} />
        <span aria-hidden className={`relative inline-flex h-2 w-2 rounded-full ${strict ? 'bg-white' : 'bg-warning'}`} />
      </span>
      {strict ? '!' : '≈'}
    </span>
  )
}

/**
 * The period a row is read for, always named (Owner 2026-12-01: «يجب إظهار الفترة»): the month («ديسمبر 2026») with «مبدئي» /
 * «معتمد» once it has closed, or «الإجمالي التراكمي» from the budget's first day. A planned end that has passed is said beside it.
 */
export function MonthStateChip({ row, ar }: { row: BudgetRow; ar: boolean }) {
  const m = row.month
  if (!m) return null
  const thisMonth = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 7)
  const all = m.month === 'all'
  const name = all
    ? (ar ? L.allPeriods.ar : L.allPeriods.en)
    : (() => { const [y, mo] = m.month.split('-').map(Number); return new Date(Date.UTC(y, mo - 1, 1)).toLocaleDateString(ar ? 'ar-SA-u-nu-latn-ca-gregory' : 'en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }) })()
  const closed = !all && m.month < thisMonth
  const passed = row.period_end && row.period_end < new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10)
  const loc = ar ? 'ar' : 'en'
  // BUDGET-MONTH-PERIOD-001 — Owner 2026-12-01: the chip says the period from–to under the month, and the month's state in words:
  // «الشهر الجاري», «مبدئي» (still settling, until settles_on) or «معتمد».
  const stateLabel = all ? null : !closed ? L.currentMonth : m.fixed ? L.approvedMonth : L.provisional
  const stateTip = !all && closed && !m.fixed ? `${ar ? L.provisionalHint.ar : L.provisionalHint.en}${m.settles_on ? ` · ${m.settles_on}` : ''}` : undefined
  const range = m.from && m.to ? formatPeriodBounds(m.from, m.to, loc) : null
  return (
    <span className="flex flex-wrap items-center gap-1" data-testid="month-state">
      <span className="tnum whitespace-nowrap rounded-[var(--radius-pill)] border border-border px-2 py-0.5 text-xs font-bold text-text-secondary" title={name} data-testid="month-range">{all ? name : (range ?? name)}</span>
      {stateLabel && (
        <span data-testid="month-state-label" title={stateTip} className={`whitespace-nowrap rounded-[var(--radius-pill)] px-1.5 py-0.5 text-xs font-bold ${!closed ? 'bg-brand-primary-soft text-brand-700' : m.fixed ? 'bg-success/12 text-success' : 'bg-warning/12 text-warning'}`}>
          {ar ? stateLabel.ar : stateLabel.en}
        </span>
      )}
      {passed && <span className="whitespace-nowrap text-xs font-bold text-warning" data-testid="planned-end-passed" title={row.period_end ?? undefined}>{ar ? 'انتهت المخططة' : 'Planned end passed'}</span>}
    </span>
  )
}

/** The mode chip of a row: مباشر / بالأجل, and مخطّطة beside it when the budget has a platform split. */
export function ModeBadges({ row, ar }: { row: BudgetRow; ar: boolean }) {
  const chip = (label: { ar: string; en: string }, testid: string) => (
    <span key={testid} data-testid={testid} className="whitespace-nowrap rounded-[var(--radius-pill)] bg-surface-secondary px-2 py-0.5 text-xs font-bold text-text-secondary">{ar ? label.ar : label.en}</span>
  )

  return (
    <span className="flex shrink-0 items-center gap-1">
      {chip(MODE[row.payment_mode ?? 'direct'], `mode-chip-${row.payment_mode ?? 'direct'}`)}
      {row.planned && chip(MODE.planned, 'mode-chip-planned')}
    </span>
  )
}

/** A small ring of the used share; the colour is the state's, the number is in the row. */
export function Ring({ ratio, tone, size = 34 }: { ratio: number; tone: 'success' | 'warning' | 'danger' | 'neutral'; size?: number }) {
  const r = 14
  const c = 2 * Math.PI * r
  const color = { success: 'var(--color-success, #0d8a6f)', warning: 'var(--color-warning, #d98a1c)', danger: 'var(--color-danger, #c8453b)', neutral: 'var(--color-border-strong, #b8b4a8)' }[tone]

  return (
    <svg width={size} height={size} viewBox="0 0 36 36" className="shrink-0 -rotate-90" data-testid="budget-ring" role="img" aria-label={`${Math.round(ratio * 100)}%`}>
      <circle cx="18" cy="18" r={r} fill="none" stroke="currentColor" strokeOpacity="0.12" strokeWidth="4" />
      <circle cx="18" cy="18" r={r} fill="none" stroke={color} strokeWidth="4" strokeLinecap="round" strokeDasharray={`${Math.min(1, ratio) * c} ${c}`} />
    </svg>
  )
}

/** The same name written twice («جمعية افق / جمعية افق») is drawn once. */
export function sameName(a?: string | null, b?: string | null): boolean {
  return (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase()
}

function Fig({ label, children }: { label: { ar: string; en: string }; children: React.ReactNode }) {
  const ar = useUi((s) => s.locale) === 'ar'

  return (
    <span className="flex min-w-0 flex-col leading-tight">
      <span className="truncate text-xs font-semibold leading-none text-text-muted">{ar ? label.ar : label.en}</span>
      <span className="truncate text-sm font-extrabold leading-tight text-text-primary">{children}</span>
    </span>
  )
}

const TONE_TEXT: Record<'success' | 'warning' | 'danger' | 'neutral', string> = {
  success: 'text-success', warning: 'text-warning', danger: 'text-danger', neutral: 'text-text-primary',
}

/**
 * BUDGETS-CARDS-001 — Owner 2026-12-21: «ابي بكل النظام والاجزاء بنفس المنطق». One project, one card in the automation board's
 * logic: the head names the project, the sentence draws what happened (the budget box: what was spent of what, the platforms'
 * parts) → what it asks for («المطلوب», in the state's colour), and the foot carries the period, the pace and the freshness.
 * The figures follow the mode, as before:
 *  - مباشر: الميزانية · الإنفاق · المتبقي, a ring and a bar;
 *  - بالأجل: الإنفاق حتى الآن · هذا الشهر (للفوترة), and a bar only when a ceiling is set;
 *  - مخطّطة: the same as its mode, plus one «فرق عن الخطة» chip when a platform is off its share.
 * Opens the drawer; never moves the page. Every figure is the server's; nothing here computes money.
 */
export function BudgetBoardRow({ row, active, onOpen, ar }: { row: BudgetRow; active: boolean; onOpen: () => void; ar: boolean }) {
  const st = STATUS[row.status]
  const credit = openEnded(row.payment_mode)
  // BUDGET-MONTH-STATEMENT-001 — the board reads the chosen month: its budget (carried + added), its spend, what it left.
  const m = row.month
  const monthBudget = !credit && m && m.budget !== null ? m.budget : null
  const monthSpent = m ? m.spent : row.spent
  const shownRemaining = !credit && m && m.remaining_end !== null ? m.remaining_end : row.remaining
  const used = monthBudget !== null ? (monthBudget > 0 ? Math.min(1, monthSpent / monthBudget) : (monthSpent > 0 ? 1 : null)) : (row.used_ratio === null ? null : Math.min(1, row.used_ratio))
  // BUDGET-ROW-001 — under the alert floor is red only once money has been spent: a small budget that is untouched is not «قرّبت تخلص».
  const red = isRed(row) || (!credit && row.spent > 0 && row.remaining !== null && row.remaining < row.alert_floor)
  const off = row.plan_alerts > 0 || (row.plan ?? []).some((p) => p.flag !== null)
  const platforms = rowPlatforms(row)
  const tone = red ? 'danger' : st.tone
  const need = budgetNeed(row)
  const Arrow = ar ? ArrowLeft : ArrowRight
  const pct = used === null ? null : Math.round(used * 100)

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-current={active}
      data-testid={`budget-row-${row.project_id}`}
      data-need={need.key}
      className={`@container flex h-full w-full min-w-0 flex-col gap-2 rounded-2xl border p-3 text-start transition ${active ? 'border-brand-600 bg-surface' : 'border-border bg-surface hover:border-border-strong'}`}
    >
      <span className="flex min-w-0 items-start justify-between gap-2">
        <span className="flex min-w-0 items-start gap-1.5">
          <span
            className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${needsAttention(row) ? (isRed(row) ? 'bg-danger' : 'bg-warning') : 'bg-transparent'}`}
            data-testid={needsAttention(row) ? 'alert-dot' : undefined}
            aria-hidden
          />
          <span className="flex min-w-0 flex-col gap-0.5 leading-tight">
            {/* BUDGET-PROJECT-FIRST-001 — the project leads in the primary text colour; the client's commercial name follows, once, and only when it differs. */}
            <span className="truncate text-base font-extrabold text-text-primary" title={row.project_name ?? undefined} data-testid="budget-project-name">{row.project_name}</span>
            <span className="flex min-w-0 flex-wrap items-center gap-1.5">
              <LiveChip on={row.delivering} ar={ar} testId={`budget-live-${row.project_id}`} />
              {row.client_name && !sameName(row.client_name, row.project_name) ? (
                <span className="min-w-0 max-w-[12rem] truncate text-xs text-text-muted" title={row.client_name} data-testid="budget-client-name">{row.client_name}</span>
              ) : null}
              <ModeBadges row={row} ar={ar} />
            </span>
          </span>
        </span>
        <OverRunningChip row={row} ar={ar} />
      </span>

      <span className="flex min-w-0 flex-col items-stretch gap-1.5 @md:flex-row" data-testid="budget-card-sentence">
        <span className="flex min-w-0 flex-col gap-1.5 rounded-xl bg-surface-secondary px-2.5 py-2 @md:flex-[3]" data-testid="row-figures" data-mode={row.payment_mode}>
          <span className="flex min-w-0 items-center justify-between gap-2">
            <span className="text-xs font-bold text-text-muted">{credit ? (ar ? 'الإنفاق بالأجل' : 'Credit spend') : (ar ? 'صُرف من الميزانية' : 'Spent of the budget')}</span>
            {pct !== null && (
              <span className="flex shrink-0 items-center gap-1.5" title={`${ar ? 'صُرف' : 'Spent'} ${pct}% ${ar ? 'من الميزانية' : 'of the budget'}`}>
                {!credit && used !== null && <Ring ratio={used} tone={tone} size={24} />}
                <bdi dir="ltr" className={`tnum text-xl font-extrabold leading-none ${TONE_TEXT[tone]}`} data-testid="used-percent">{pct}%</bdi>
              </span>
            )}
          </span>
          {credit ? (
            <span className="grid grid-cols-2 gap-2">
              <Fig label={L.spentToDate}><Money n={row.to_date} currency="SAR" /></Fig>
              <Fig label={L.thisMonth}><Money n={row.this_month} currency="SAR" /></Fig>
            </span>
          ) : (
            <span className="grid grid-cols-3 gap-2">
              {/* Owner 2026-12-01: «قلل الأبعاد» — one line per figure; the carried / added split rides in the tooltip. */}
              <span className="min-w-0" title={m ? `${ar ? L.carriedShort.ar : L.carriedShort.en} ${moneyNumber(m.carried ?? 0)} + ${ar ? L.addedShort.ar : L.addedShort.en} ${moneyNumber(m.added)}` : undefined}>
                <Fig label={m && monthBudget !== null && (m.carried ?? 0) !== 0 ? (m.added > 0 ? L.carriedPlusAdded : L.carriedBudget) : L.approved}><span data-testid="row-month-budget"><Money n={monthBudget ?? row.approved} currency="SAR" /></span></Fig>
              </span>
              <Fig label={L.spent}><span data-testid="row-month-spent"><Money n={monthSpent} currency="SAR" /></span></Fig>
              <Fig label={L.remaining}><span data-testid="row-remaining"><Money n={shownRemaining} currency="SAR" className={(shownRemaining ?? 0) < 0 || red ? 'text-danger' : ''} /></span></Fig>
            </span>
          )}
          {/* BUDGET-ROW-001 + BUDGET-LIVE-MERGED-001 — one track is the whole budget; the filled part is what was spent, cut by
              platform in their colours. With no ceiling (بالأجل) the track is the spend itself, split by platform. */}
          {(used !== null || platforms.some((p) => p.part)) && (
            <span className="flex min-w-0 items-center gap-1.5">
              <PlatformMarks platforms={platforms} ar={ar} />
              <SpendTrack platforms={platforms} used={used} red={red} tone={tone} ar={ar} />
              {credit && row.ceiling !== null && <span className="shrink-0 whitespace-nowrap text-xs text-text-muted">{ar ? L.ceiling.ar : L.ceiling.en} <Money n={row.ceiling} currency="SAR" /></span>}
            </span>
          )}
          {used === null && !platforms.some((p) => p.part) && platforms.length > 0 && <PlatformMarks platforms={platforms} ar={ar} />}
        </span>

        <span className="hidden shrink-0 items-center text-text-muted @md:flex" aria-hidden><Arrow size={16} strokeWidth={2.6} /></span>
        <span className="flex justify-center text-text-muted @md:hidden" aria-hidden><ArrowDown size={14} strokeWidth={2.6} /></span>

        <span
          data-testid="budget-card-required"
          data-need={need.key}
          className={`flex min-w-0 flex-col justify-center gap-0.5 rounded-xl px-2.5 py-2 text-white dark:text-slate-950 @md:flex-[2] ${need.tone}`}
        >
          <span className="text-xs font-bold opacity-90">{ar ? 'المطلوب' : 'Required'}</span>
          <span className="line-clamp-2 text-sm font-bold leading-snug">{ar ? need.ar : need.en}</span>
          <span className="truncate text-xs opacity-90" title={ar ? STATUS_WHY[row.status].ar : STATUS_WHY[row.status].en} data-testid="row-status">{ar ? need.subAr : need.subEn}</span>
        </span>
      </span>

      <span className="mt-auto flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <MonthStateChip row={row} ar={ar} />
        <span className="flex min-w-0 flex-wrap items-center gap-1.5">
          <PaceNote row={row} ar={ar} />
          {/* PROJECT-LIFECYCLE-001 §7 — what the spend excludes (no rate) and the old rate used, named; the drawer shows the full statement. */}
          {row.fx && row.fx.excluded.length > 0 && (
            <span className="max-w-[16rem] truncate text-[11px] text-warning" title={(ar ? row.fx.statement : (row.fx.statement_en ?? row.fx.statement)) ?? undefined} data-testid="row-fx-excluded">
              {row.fx.excluded.map((e) => `${e.currency ?? '?'} · ${e.account_name}`).join('، ')}
            </span>
          )}
          {off && <Badge tone="warning" className="whitespace-nowrap" data-testid="plan-diff-chip">{ar ? PLAN_DIFF.ar : PLAN_DIFF.en}</Badge>}
          <FreshnessChip freshness={row.freshness} testid="row-freshness" />
        </span>
      </span>
    </button>
  )
}

/**
 * BUDGET-LOGIC-001 — Owner 2026-11-19: the board says WHY a budget is in its class, not only the class. Each status reads its
 * rule (the same rule the server applies in `FundingNotifier`), shown on the badge.
 */
export const STATUS_WHY: Record<BudgetRow['status'], Lang> = {
  ok: { ar: 'المتبقي فوق حد التنبيه ويكفي أكثر من 7 أيام بسرعة الصرف الحالية', en: 'Remaining is above the alert floor and lasts over 7 days at the current pace' },
  low: { ar: 'المتبقي تحت حد التنبيه أو يخلص خلال أقل من 7 أيام بسرعة الصرف الحالية', en: 'Remaining is under the alert floor or runs out within 7 days at the current pace' },
  margin: { ar: 'خلصت الميزانية والفرق داخل هامش السماح (فرق بسيط)', en: 'The budget is used up and the difference is inside the tolerance' },
  over: { ar: 'الإنفاق تجاوز الميزانية بأكثر من هامش السماح', en: 'Spend is above the budget by more than the tolerance' },
  incomplete: { ar: 'جزء من الإنفاق بعملة بلا سعر صرف، فالمتبقي غير مكتمل', en: 'Part of the spend has no exchange rate, so the remaining is incomplete' },
  no_budget: { ar: 'المشروع ينفق ولا توجد له ميزانية معتمدة', en: 'The project spends with no approved budget' },
  direct: { ar: 'العميل يدفع للمنصة مباشرة؛ الإنفاق للمتابعة فقط', en: 'The client pays the platform directly; spend is tracked only' },
  unset: { ar: 'طريقة الدفع لم تُحدد بعد', en: 'The payment method is not set yet' },
  void: { ar: 'ميزانية محذوفة', en: 'A deleted budget' },
  credit: { ar: 'بالأجل: يُفوتر الإنفاق بعده، ولم يقترب من الحد', en: 'On credit: spend is invoiced afterwards and is not near the limit' },
  credit_near: { ar: 'بالأجل: الإنفاق قريب من الحد', en: 'On credit: spend is near the limit' },
  credit_over: { ar: 'بالأجل: الإنفاق تجاوز الحد', en: 'On credit: spend is above the limit' },
  performance: { ar: 'على الأداء: ميزانية مفتوحة بلا مبلغ؛ الإنفاق يُحتسب ولا تُرسل تنبيهات ميزانية', en: 'On performance: an open budget with no amount; spend is counted and no budget notice is sent' },
}

/** The order the classes are read in: what needs action first. */
export const STATUS_ORDER: BudgetRow['status'][] = ['over', 'credit_over', 'margin', 'low', 'credit_near', 'incomplete', 'no_budget', 'unset', 'ok', 'credit', 'performance', 'direct', 'void']

/**
 * BUDGET-LOGIC-001 — the pace behind the class, under the badge: the day the balance runs out at the last 3 days' rate, and
 * that rate. Warning-coloured when it runs out before the budget's own period ends. Nothing is shown without a real pace.
 */
export function PaceNote({ row, ar }: { row: BudgetRow; ar: boolean }) {
  if (openEnded(row.payment_mode) || row.status === 'void' || row.remaining === null || row.remaining <= 0) return null
  // BUDGET-PERIOD-CARD-001 — «when does it run out» is a statement about NOW: a past month and the cumulative total carry none.
  if (row.month && row.month.month !== new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 7)) return null
  const pace = row.pace_3d ?? row.pace_per_day
  if (pace === null || pace === undefined || pace <= 0) return null
  const early = !!row.run_out_date && !!row.period_end && row.run_out_date < row.period_end
  const when = row.run_out_date
    ? <>{ar ? 'يخلص' : 'Runs out'} <bdi dir="ltr" className="tnum">{row.run_out_date.slice(5).replace('-', '/')}</bdi></>
    : row.days_left !== null ? <>{ar ? `يكفي ${countedDays(row.days_left, 'ar')}` : `Lasts ${countedDays(row.days_left, 'en')}`}</> : null

  return (
    <span
      className={`whitespace-nowrap text-xs font-semibold ${early ? 'text-warning' : 'text-text-muted'}`}
      data-testid="row-pace"
      data-early={early ? 'true' : undefined}
      title={ar ? 'بمعدل صرف آخر 3 أيام مكتملة' : 'At the last 3 full days\' pace'}
    >
      {when}{when && ' · '}<Money n={pace} currency="SAR" />{ar ? '/يوم' : '/day'}
    </span>
  )
}

/** BUDGET-LOGIC-001 — the classes on the board with their counts; pressing one shows only its budgets. */
export function ClassStrip({ rows, value, onChange, ar }: { rows: BudgetRow[]; value: BudgetRow['status'] | null; onChange: (v: BudgetRow['status'] | null) => void; ar: boolean }) {
  const counts = new Map<BudgetRow['status'], number>()
  for (const r of rows) counts.set(r.status, (counts.get(r.status) ?? 0) + 1)
  const present = STATUS_ORDER.filter((s) => counts.has(s))
  if (present.length < 2) return null
  const chip = (key: string, label: string, n: number, active: boolean, onClick: () => void, title?: string, tone?: string) => (
    <button
      key={key}
      type="button"
      onClick={onClick}
      aria-pressed={active}
      title={title}
      data-testid={`budget-class-${key}`}
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-[var(--radius-pill)] border px-2.5 py-0.5 text-xs font-bold transition ${active ? 'border-brand-600 bg-brand-600/10 text-text-primary' : 'border-border text-text-secondary hover:border-border-strong'}`}
    >
      {tone && <span className={`h-1.5 w-1.5 rounded-full ${tone}`} aria-hidden />}
      {label} <bdi dir="ltr" className="tnum">{n}</bdi>
    </button>
  )

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1" role="group" aria-label={ar ? 'تصنيف الميزانيات' : 'Budget classes'} data-testid="budget-classes">
      {chip('all', ar ? 'الكل' : 'All', rows.length, value === null, () => onChange(null))}
      {present.map((s) => chip(s, ar ? STATUS[s].ar : STATUS[s].en, counts.get(s) ?? 0, value === s, () => onChange(value === s ? null : s), ar ? STATUS_WHY[s].ar : STATUS_WHY[s].en, TONE_BAR[STATUS[s].tone]))}
    </div>
  )
}

/** The slim totals line: budget, spend, remaining, alerts — one row that never leaves the screen. */
export function TotalsStrip({ totals, ar }: { totals: { approved: number; spent: number; remaining: number; needs_attention: number; credit_count?: number; credit_spent?: number; over_running?: number; month_carried?: number; month_added?: number; month_spent?: number; month_remaining_end?: number } | null; ar: boolean }) {
  const tx = (v: Lang) => (ar ? v.ar : v.en)
  const cell = (label: Lang, node: React.ReactNode, testid: string, accent: string) => (
    <span className="flex min-w-0 items-center gap-1.5" data-testid={testid}>
      <span className={`h-3.5 w-1 shrink-0 rounded-full ${accent}`} aria-hidden />
      <span className="text-xs font-semibold text-text-secondary">{tx(label)}</span>
      <span className="truncate text-sm font-extrabold text-text-primary">{node}</span>
    </span>
  )
  // BUDGET-MONTH-STATEMENT-001 — the chosen month: its budget (carried + added), its spend, what it left at its end.
  const lens = totals?.month_spent !== undefined
  const budget = lens ? (totals?.month_carried ?? 0) + (totals?.month_added ?? 0) : totals?.approved
  const spent = lens ? totals?.month_spent : totals?.spent
  const remaining = lens ? totals?.month_remaining_end : totals?.remaining
  const negative = (remaining ?? 0) < 0

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1" data-testid="budgets-tiles">
      {cell(L.approved, <Sar n={budget} ar={ar} />, 'tile-approved', 'bg-brand-600')}
      {cell(L.spent, <Sar n={spent} ar={ar} />, 'tile-spent', 'bg-info')}
      {cell(L.remaining, <Sar n={remaining} ar={ar} className={negative ? 'text-danger' : ''} />, 'tile-remaining', negative ? 'bg-danger' : 'bg-success')}
      {(totals?.over_running ?? 0) > 0 && cell(L.overRunning, <span className="text-danger">{String(totals?.over_running)}</span>, 'tile-over-running', 'bg-danger animate-pulse')}
      {(totals?.credit_count ?? 0) > 0 && cell({ ar: 'بالأجل · الإنفاق', en: 'Credit · spent' }, <Sar n={totals?.credit_spent} ar={ar} />, 'tile-credit', 'bg-warning')}
      {cell(L.alerts, totals ? String(totals.needs_attention) : '—', 'tile-alerts', (totals?.needs_attention ?? 0) > 0 ? 'bg-warning' : 'bg-border-strong')}
    </div>
  )
}
