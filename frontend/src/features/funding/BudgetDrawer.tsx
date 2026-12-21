import { FreshnessChip } from './FreshnessChip'
import { useState } from 'react'
import { formatPeriodFromTo } from '@/lib/period/formatPeriodLabel'
import { Archive, Pencil, Plus, Undo2 } from 'lucide-react'
import { fmtDateTime } from '@/lib/datetime'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { MetricLineChart, CHART_SERIES } from '@/features/analytics/charts'
import { providerLabel } from '@/features/campaigns/labels'
import { SlideOver } from './SlideOver'
import { ModeBadges, Sar } from './BudgetBoard'
import { ContributionBoard } from '@/features/analytics/ContributionBoard'
import { platformColor } from '@/features/analytics/platformColor'
import { ProviderMark } from '@/components/ProviderMark'
import { FinancialDisclaimer } from './FinancialDisclaimer'
import { downloadBudgets, openEnded, useBudget, useReallocateBudget, type BudgetDetail, type BudgetPeriod } from './fundingApi'
import { BudgetLimits } from './BudgetLimits'
import { LedgerEntryButton } from './LedgerEntryDialog'
import { KIND, L, PLAN_DIFF, STATUS, TONE_BAR } from './labels'
import { Money, formatMoney } from './money'
import { FxSpendNote } from '@/components/money/FxAmount'

type Lang = { ar: string; en: string }

/**
 * One project, opened over the board: its figures and period, what each platform spent, the month, and the
 * ledger — every entry with who/when/why, «تراجع» on the latest only. «إضافة مبلغ» (main), «تصحيح» (mistakes only) and «إيقاف وأرشفة» live here (BUDGET-ACTIONS-001).
 */
export function BudgetDrawer({ projectId, month, onClose, ar, canManage, onEdit, onRenew, onDelete, onUndo, undoPending }: {
  projectId: string | null
  /** BUDGET-PERIOD-CARD-001 — the period the page is on (YYYY-MM, or `all`): every figure of the card is read for it. */
  month: string
  onClose: () => void
  ar: boolean
  canManage: boolean
  onEdit: (b: BudgetDetail) => void
  onRenew: (b: BudgetDetail) => void
  onDelete: (b: BudgetDetail) => void
  onUndo: (b: BudgetDetail, entryId: string) => void
  undoPending: boolean
}) {
  const { data } = useBudget(projectId, month, true)
  const tx = (v: Lang) => (ar ? v.ar : v.en)
  const st = data ? STATUS[data.status] : null

  return (
    <SlideOver
      open={projectId !== null}
      onClose={onClose}
      closeLabel={tx(L.close)}
      testid="budget-drawer"
      center
      title={
        data && st ? (
          <div className="flex min-w-0 flex-col gap-0.5">
            {/* BUDGET-PROJECT-FIRST-001 — project first, in the brand colour; the client's commercial name under it, never repeated. */}
            <span className="truncate text-base font-extrabold text-text-primary" data-testid="budget-drawer-project">{data.project_name}</span>
            {!data.client_name ? null : (
              <span className="truncate text-sm font-semibold text-text-secondary" data-testid="budget-drawer-client">{ar ? 'العميل: ' : 'Client: '}{data.client_name}</span>
            )}
            <span className="flex flex-wrap items-center gap-2">
              <Badge tone={st.tone}>{tx(st)}</Badge>
              <ModeBadges row={data} ar={ar} />
              <PeriodFromTo period={periodOf(data)} ar={ar} testid="budget-period-header" />
            </span>
          </div>
        ) : <span className="text-sm font-bold">{tx(L.title)}</span>
      }
    >
      {!data ? <div className="min-h-[12rem]" aria-busy /> : (() => { const p = periodOf(data); return (
        <div className="flex min-w-0 flex-col gap-2" data-testid="budget-panel" data-period={p.key}>
          {/* BUDGET-DRAWER-FIT-001 — Owner 2026-11-17: the panel was taller than the screen. From a laptop width it is two columns: the figures, limits and actions on one side, the chart and the platform split on the other; the long records follow underneath. */}
          <div className="grid min-w-0 gap-x-4 gap-y-2 lg:grid-cols-2 lg:items-start">
          <div className="flex min-w-0 flex-col gap-2">
          {openEnded(data.payment_mode) ? (
            <div className="flex flex-col gap-1.5" data-testid="credit-figures">
              <div className="grid grid-cols-2 gap-2">
                <Fig label={L.spentToDate} ar={ar}><Sar n={data.to_date} ar={ar} /></Fig>
                <Fig label={data.period && !(p.kind === 'month' && p.current) ? L.periodSpent : L.thisMonth} ar={ar}><span data-testid="budget-this-month"><Sar n={data.period ? p.spent : data.this_month} ar={ar} /></span></Fig>
              </div>
              {data.ceiling !== null && data.ceiling_ratio !== null && (
                <div className="flex items-center gap-2" data-testid="ceiling-bar">
                  <span className="text-xs font-semibold text-text-secondary">{tx(L.ceiling)} <Sar n={data.ceiling} ar={ar} /></span>
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-surface-secondary" aria-hidden>
                    <span className={`block h-full rounded-full ${TONE_BAR[data.status === 'credit_over' ? 'danger' : data.status === 'credit_near' ? 'warning' : 'success']}`} style={{ width: `${Math.min(100, Math.round(data.ceiling_ratio * 100))}%` }} />
                  </span>
                  <bdi dir="ltr" className="tnum text-xs font-extrabold">{Math.round(data.ceiling_ratio * 100)}%</bdi>
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-2" data-testid="direct-figures">
              {/* BUDGET-POPUP-001 — Owner 2026-11-17: the REMAINING is the line the accountant follows; the budget and the spend are the setting and the check, so they sit small beside it. */}
              <div className="flex items-end justify-between gap-3">
                <div className="flex min-w-0 flex-col">
                  <span className="text-xs font-bold text-text-secondary">{tx(L.remaining)}</span>
                  <span className="text-3xl font-extrabold leading-tight" data-testid="budget-remaining">
                    <Sar n={p.remaining} ar={ar} className={p.remaining !== null && p.remaining < 0 ? 'text-danger' : ''} />
                  </span>
                </div>
                {p.budget ? p.remaining !== null && (
                  <bdi dir="ltr" className="tnum text-sm font-extrabold text-text-secondary">{Math.max(0, Math.round((p.remaining / p.budget) * 100))}%</bdi>
                ) : null}
              </div>
              {p.budget ? p.remaining !== null && (
                <span className="h-3 w-full overflow-hidden rounded-full bg-surface-secondary" aria-hidden data-testid="remaining-line">
                  <span className={`block h-full rounded-full ${TONE_BAR[data.status === 'over' ? 'danger' : st?.tone === 'warning' ? 'warning' : 'success']}`} style={{ width: `${Math.max(0, Math.min(100, Math.round((p.remaining / p.budget) * 100)))}%` }} />
                </span>
              ) : null}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-text-muted">
                <span data-testid="budget-period-budget">{tx(p.kind === 'month' && (p.carried_in ?? 0) !== 0 ? (p.added > 0 ? L.carriedPlusAdded : L.carriedBudget) : L.approved)} <b className="tnum font-bold text-text-secondary"><Sar n={p.budget ?? data.approved} ar={ar} /></b></span>
                <span>{tx(L.spent)} <b className="tnum font-bold text-text-secondary" data-testid="budget-period-spent"><Sar n={p.spent} ar={ar} /></b></span>
              </div>
            </div>
          )}

          {p.run_out_date && (
            <p className="text-xs font-semibold text-text-secondary" data-testid="budget-run-out" title={ar ? 'من متوسط إنفاق آخر 3 أيام' : 'From the average spend of the last 3 days'}>
              {ar ? 'تخلص تقريبًا في' : 'Runs out about'} <bdi dir="ltr" className="tnum">{p.run_out_date}</bdi>
            </p>
          )}
          <FreshnessChip freshness={data.freshness} testid="budget-freshness" />
          <FxSpendNote note={data.fx} ar={ar} testId="budget-fx-note" />
          {/* ONE-BUDGET-UI-001 — the budget is the spend limit: its alert steps and finer limits live here, not on a second page. */}
          {!openEnded(data.payment_mode) && <BudgetLimits projectId={data.project_id} usedRatio={data.used_ratio} ar={ar} />}

          {canManage && data.status !== 'void' && (
            <div className="flex flex-wrap gap-2">
              {/* BUDGET-ACTIONS-001 — money in is «إضافة مبلغ» (the main action); «تصحيح» is for a mistake only; «إيقاف وأرشفة» when the client stops. */}
              <Button size="sm" onClick={() => onRenew(data)} data-testid="budget-renew"><Plus className="h-4 w-4" aria-hidden /> {tx(L.renew)}</Button>
              <Button size="sm" variant="ghost" onClick={() => onEdit(data)} data-testid="budget-edit" title={tx(L.editHint)}><Pencil className="h-4 w-4" aria-hidden /> {tx(L.edit)}</Button>
              {!openEnded(data.payment_mode) && !data.history.some((h) => h.kind === 'opening' && !h.reversed) && <LedgerEntryButton kind="opening" projectId={data.project_id} ar={ar} />}
              {!openEnded(data.payment_mode) && (data.remaining ?? 0) > 0 && <LedgerEntryButton kind="refund" projectId={data.project_id} ar={ar} max={data.remaining ?? 0} />}
              <Button size="sm" variant="ghost" onClick={() => onDelete(data)} data-testid="budget-delete" className="text-danger"><Archive className="h-4 w-4" aria-hidden /> {tx(L.del)}</Button>
            </div>
          )}

          </div>
          <div className="flex min-w-0 flex-col gap-2">
          {data.payment_mode === 'direct' && p.series.length > 1 && (
            <div className="min-w-0" data-testid="budget-chart">
              <MetricLineChart
                data={p.series.map((pt) => ({ date: pt.date, remaining: pt.remaining, approved: pt.approved }))}
                height={84}
                series={[
                  { key: 'remaining', name: tx(L.remaining), color: CHART_SERIES[0], kind: 'money' },
                  { key: 'approved', name: tx(L.approved), color: CHART_SERIES[3], kind: 'money' },
                ]}
                currency="SAR"
              />
            </div>
          )}

          {/* The plan is each platform's share of the WHOLE approved amount: it is read against the cumulative total, never beside a single month. */}
          {data.plan && data.plan.length > 0 && p.kind === 'all' ? (
            <PlanBars data={data} ar={ar} canManage={canManage} />
          ) : p.by_platform.length > 0 && (
            <div className="flex min-w-0 flex-col gap-1.5" data-testid="budget-platforms">
              {/* CONTRIBUTION-BOARD-001 — what each platform spent is the shared ring + ranked table, the same board analytics and the
                  reports draw (constitutionGuards). The figures are the server's: SAR as recorded against the budget, USD as the platform spent it. */}
              <ContributionBoard
                testId="budget-platform-board"
                ar={ar}
                compact
                showShare
                nameLabel={ar ? 'المنصة' : 'Platform'}
                title={tx(L.platforms)}
                rows={p.by_platform.map((i) => ({
                  key: i.provider,
                  label: providerLabel(i.provider, ar ? 'ar' : 'en'),
                  color: platformColor(i.provider),
                  mark: <ProviderMark provider={i.provider} size={15} bare />,
                  values: { spent: i.spent, spent_usd: i.spent_usd ?? null },
                }))}
                metrics={[
                  { key: 'spent', label: tx(L.spent), format: (v) => formatMoney(v, 'SAR'), additive: true, directional: false },
                  { key: 'spent_usd', label: ar ? 'الإنفاق بالدولار' : 'Spend in USD', format: (v) => formatMoney(v, 'USD'), additive: true, directional: false },
                ]}
                footer={p.by_platform.some((i) => (i.unconverted ?? []).length > 0 || !!i.unconverted_days) ? (
                  <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-text-secondary" data-testid="budget-platforms-unconverted">
                    {p.by_platform.filter((i) => (i.unconverted ?? []).length > 0 || !!i.unconverted_days).map((i) => (
                      <li key={i.provider} className="flex items-center gap-1">{providerLabel(i.provider, ar ? 'ar' : 'en')} <PlatformFigure item={i} ar={ar} /></li>
                    ))}
                  </ul>
                ) : undefined}
              />
            </div>
          )}

          </div>
          </div>

          {openEnded(data.payment_mode) && data.invoice_months.length > 0 && <InvoiceMonths data={data} ar={ar} />}

          <History data={data} entries={p.history} ar={ar} canManage={canManage} onUndo={onUndo} pending={undoPending} />
          <PeriodCard period={p} projectId={data.project_id} ar={ar} title={data.project_name ?? undefined} />
          <FinancialDisclaimer className="border-t border-border pt-2" />
        </div>
      ) })()}
    </SlideOver>
  )
}

function Fig({ label, children, ar }: { label: Lang; children: React.ReactNode; ar: boolean }) {
  return (
    <div className="flex min-w-0 flex-col rounded-[10px] bg-surface-secondary px-2 py-1.5">
      <span className="text-xs font-semibold text-text-secondary">{ar ? label.ar : label.en}</span>
      <span className="truncate text-sm font-extrabold text-text-primary">{children}</span>
    </div>
  )
}

/** The ledger, newest first. An undone entry is struck through; the undo itself is an entry too. */
function History({ data, entries, ar, canManage, onUndo, pending }: { data: BudgetDetail; entries: BudgetDetail['history']; ar: boolean; canManage: boolean; onUndo: (b: BudgetDetail, id: string) => void; pending: boolean }) {
  const tx = (v: Lang) => (ar ? v.ar : v.en)

  return (
    <div className="flex min-w-0 flex-col gap-1.5" data-testid="budget-payments">
      <span className="text-xs font-bold text-text-secondary">{tx(L.history)}</span>
      <ul className="flex max-h-28 flex-col gap-1 overflow-y-auto">
        {entries.map((p) => {
          const kind = KIND[p.kind]
          const sign = p.amount_sar < 0 ? '−' : '+'

          return (
            <li key={p.id} data-testid={`history-${p.kind}`} className={`flex min-w-0 items-center gap-2 text-xs ${p.reversed ? 'opacity-50' : ''}`}>
              {/* BUDGET-CARRY-001 — when it was written and by whom, to the minute: the record the Owner relies on. */}
              <span className="tnum shrink-0 text-text-muted" title={`${tx(L.date)}: ${p.paid_on}`} data-testid="history-at"><bdi dir="ltr">{fmtDateTime(p.added_at)}</bdi></span>
              <span className="shrink-0 rounded-md bg-surface-secondary px-1.5 py-0.5 font-bold text-text-secondary">{tx(kind)}</span>
              {/* FIN-WALLET-001 — every deposit names its source. */}
              {p.source && (
                <span data-testid={`history-source-${p.source.type}`} className={`shrink-0 rounded-md px-1.5 py-0.5 font-semibold ${p.source.type === 'invoice_payment' ? 'bg-brand-primary-soft text-brand-700' : 'bg-surface-secondary text-text-muted'}`}>
                  {p.source.type === 'invoice_payment' ? tx({ ar: 'دفعة في النظام', en: 'System payment' }) : p.source.type === 'spend_limit' ? tx({ ar: 'من حد إنفاق', en: 'From a limit' }) : tx({ ar: 'إدخال يدوي', en: 'Manual entry' })}
                </span>
              )}
              <HistoryNote text={[
                p.added_by,
                p.carried != null ? `${tx(p.carried < 0 ? L.overCarried : L.carried)} ${formatMoney(Math.abs(p.carried), 'SAR')}` : null,
                p.period_after ? `${tx(L.periodTo)} ${p.period_after}` : null,
                p.reference,
                p.reason ?? p.note,
              ].filter(Boolean).join(' · ')} />
              {p.amount_sar !== 0 && <span className={`shrink-0 font-bold ${p.amount_sar < 0 ? 'text-danger' : 'text-success'} ${p.reversed ? 'line-through' : ''}`}><bdi dir="ltr">{sign}</bdi><Money n={Math.abs(p.amount_sar)} currency="SAR" /></span>}
              {canManage && p.can_undo && (
                <button
                  type="button"
                  onClick={() => onUndo(data, p.id)}
                  disabled={pending}
                  data-testid="history-undo"
                  className="flex shrink-0 items-center gap-1 rounded-md border border-border px-1.5 py-0.5 font-bold text-brand-700 hover:bg-surface-hover disabled:opacity-50"
                >
                  <Undo2 className="h-3 w-3" aria-hidden /> {tx(L.undo)}
                </button>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/**
 * BUDGET-PERIOD-STAMP-001 — the card's period written as two named days, «من … إلى …», the same dates the page's period filter
 * reads. A period that is still running says up to which day the spend is counted («اليوم»), so nothing is left to guess.
 */
function PeriodFromTo({ period, ar, testid }: { period: BudgetPeriod; ar: boolean; testid: string }) {
  const loc = ar ? 'ar' : 'en'
  const today = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10)
  // A running month reads from its first day to TODAY — the day its figures were last refreshed — never to a month end it has not reached.
  const to = period.current && period.to > today ? today : period.to

  return (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-x-1.5 text-xs" data-testid={testid}>
      <span className="font-semibold text-text-muted">{ar ? 'الفترة:' : 'Period:'}</span>
      <bdi className="tnum rounded-[var(--radius-pill)] bg-success-soft px-2 py-0.5 font-bold text-success" data-testid={`${testid}-range`}>
        {formatPeriodFromTo(period.from, to, loc)}
      </bdi>
    </span>
  )
}

/**
 * The card as one period reads it, from the same range as every figure above it: the balance carried in from the previous
 * month, what was added, what was spent and what was left. A month is live while it runs, «مبدئي» while it settles, then fixed;
 * the cumulative total has nothing carried in (it starts at the first counted day) and ends at what is left now.
 */
function PeriodCard({ period, projectId, ar, title }: { period: BudgetPeriod; projectId: string; ar: boolean; title?: string }) {
  const [failed, setFailed] = useState(false)
  const tx = (v: Lang) => (ar ? v.ar : v.en)
  const all = period.kind === 'all'
  const cell = (label: Lang, value: number | null, tone = 'text-text-primary', testid?: string) => (
    <div className="flex min-w-0 flex-col" data-testid={testid}>
      <span className="text-xs text-text-muted">{tx(label)}</span>
      <Sar n={value} ar={ar} className={`text-sm font-extrabold ${tone}`} />
    </div>
  )
  const showCarried = !all && period.carried_in !== null

  return (
    <div className="flex min-w-0 flex-col gap-1.5 border-t border-border pt-2" data-testid="budget-month">
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <span className="text-xs font-bold text-text-secondary">{tx(all ? L.cumulativeSummary : L.month)}</span>
        <PeriodFromTo period={period} ar={ar} testid="budget-period-range" />
        {!all && <Badge tone={period.fixed ? 'info' : 'neutral'}>{period.fixed ? tx(L.fixed) : tx(L.live)}</Badge>}
        <button
          type="button"
          onClick={() => void downloadBudgets('xlsx', { project_id: projectId, month: all ? 'all' : period.from.slice(0, 7), title, lang: ar ? 'ar' : 'en' }).then((ok) => setFailed(!ok))}
          className="ms-auto text-xs font-semibold text-brand-600"
          data-testid="budget-month-export"
        >
          {failed ? tx(L.exportFailed) : tx(L.export)}
        </button>
      </div>
      <div className={`grid gap-2 ${showCarried ? 'grid-cols-4' : 'grid-cols-3'}`}>
        {showCarried && cell(L.start, period.carried_in, 'text-text-primary', 'period-carried')}
        {cell(L.added, period.added, 'text-success', 'period-added')}
        {cell(L.spent, period.spent, 'text-text-primary', 'period-spent')}
        {cell(all ? L.remainingNow : L.end, period.remaining, period.remaining !== null && period.remaining < 0 ? 'text-danger' : 'text-text-primary', 'period-remaining')}
      </div>
    </div>
  )
}

/**
 * The card's period. The server answers it with `period`; an older server (no `period`) is read as the budget's whole life, which
 * is what its figures always were — so the card never mixes two periods, whichever server answers.
 */
function periodOf(d: BudgetDetail): BudgetPeriod {
  return d.period ?? {
    key: 'all', kind: 'all', from: d.period_start ?? '', to: '', current: true, closed: false, future: false, fixed: false, settles_on: null,
    carried_in: null, added: d.approved, budget: d.approved, spent: d.spent, remaining: d.remaining, used_ratio: d.used_ratio,
    by_platform: d.by_platform, series: d.series, history: d.history, run_out_date: d.run_out_date ?? null, pace_3d: d.pace_3d ?? null,
    pace_per_day: d.pace_per_day, days_left: d.days_left, spend_without_rate: d.spend_without_rate, complete: d.complete,
  }
}

/** A platform's own spend: USD (the platforms' one unit); a day with no rate keeps its own currency and says «بدون سعر صرف». */
export function PlatformFigure({ item, ar }: { item: BudgetDetail['by_platform'][number]; ar: boolean }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {item.spent_usd !== null && item.spent_usd !== undefined && <Money n={item.spent_usd} currency="USD" className="font-semibold text-text-primary" />}
      {(item.unconverted ?? []).map((u) => (
        <Money key={u.currency} n={u.amount} currency={u.currency} className="font-semibold text-text-primary" />
      ))}
      {!!item.unconverted_days && <Badge tone="warning">{ar ? L.noRate.ar : L.noRate.en}</Badge>}
    </span>
  )
}

/** مخطّطة: one bar per platform — planned against spent, the share in %, and at most one «فرق عن الخطة» chip. «أعد التوزيع» is one click. */
function PlanBars({ data, ar, canManage }: { data: BudgetDetail; ar: boolean; canManage: boolean }) {
  const tx = (v: Lang) => (ar ? v.ar : v.en)
  const realloc = useReallocateBudget()
  const [failed, setFailed] = useState(false)
  const rows = data.plan ?? []
  const off = rows.some((r) => r.flag !== null)

  return (
    <div className="flex min-w-0 flex-col gap-1.5" data-testid="budget-plan">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-text-secondary">{tx(L.planVsActual)}</span>
        <span className="flex items-center gap-1.5">
          {off && <Badge tone="warning" data-testid="plan-diff-chip">{tx(PLAN_DIFF)}</Badge>}
          {canManage && data.status !== 'void' && (
            <Button
              size="sm"
              variant="secondary"
              loading={realloc.isPending}
              data-testid="budget-reallocate"
              onClick={() => { setFailed(false); realloc.mutate({ projectId: data.project_id, reason: tx(L.reallocAuto) }, { onError: () => setFailed(true) }) }}
            >
              {tx(L.realloc)}
            </Button>
          )}
        </span>
      </div>
      {failed && <span role="alert" className="text-xs font-semibold text-danger">{tx(L.undoFailed)}</span>}
      <ul className="flex flex-col gap-2">
        {rows.map((r, n) => {
          const share = r.share_used === null ? null : Math.round(r.share_used * 100)
          const over = (r.share_used ?? 0) >= 1

          return (
            <li key={r.provider} className="flex min-w-0 flex-col gap-0.5" data-testid={`plan-bar-${r.provider}`}>
              <span className="flex min-w-0 items-baseline justify-between gap-2 text-xs">
                <span className="flex items-center gap-1 font-bold text-text-primary">
                  <span className="h-2 w-2 rounded-full" style={{ background: CHART_SERIES[n % CHART_SERIES.length] }} aria-hidden />
                  {providerLabel(r.provider, ar ? 'ar' : 'en')}
                </span>
                <span className="tnum min-w-0 truncate text-text-secondary">
                  {r.unconverted_days > 0 ? <Badge tone="warning">{tx(L.noRate)}</Badge> : <Money n={r.spent_usd} currency="USD" />}
                  {r.planned_usd !== null && <> / <Money n={r.planned_usd} currency="USD" /></>}
                  {share !== null && <bdi dir="ltr" className="ms-1.5 font-extrabold text-text-primary">{share}%</bdi>}
                </span>
              </span>
              <span className="h-2 w-full overflow-hidden rounded-full bg-surface-secondary" aria-hidden>
                <span className={`block h-full rounded-full ${over ? 'bg-danger' : (r.share_used ?? 0) >= 0.9 ? 'bg-warning' : 'bg-success'}`} style={{ width: `${Math.min(100, share ?? 0)}%` }} />
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** One line that keeps the card whole; the whole text is the tooltip on hover and opens in place on a click (and again to fold). */
function HistoryNote({ text }: { text: string }) {
  const [open, setOpen] = useState(false)

  return (
    <button
      type="button"
      onClick={() => setOpen((v) => !v)}
      title={text}
      aria-expanded={open}
      data-testid="history-note"
      className={`min-w-0 flex-1 cursor-pointer text-start text-text-secondary ${open ? 'whitespace-normal break-words' : 'truncate'}`}
    >
      {text}
    </button>
  )
}

/** بالأجل: the spend of each month, in riyals — what is invoiced from. The running month is marked; the file is one click. */
function InvoiceMonths({ data, ar }: { data: BudgetDetail; ar: boolean }) {
  const tx = (v: Lang) => (ar ? v.ar : v.en)
  const [failed, setFailed] = useState(false)

  return (
    <div className="flex min-w-0 flex-col gap-1.5" data-testid="budget-invoice-months">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-text-secondary">{tx(L.invoiceMonths)}</span>
        <button type="button" data-testid="invoice-export" className="text-xs font-semibold text-brand-600" onClick={() => void downloadBudgets('csv', { project_id: data.project_id, sheet: 'invoice' }).then((ok) => setFailed(!ok))}>
          {failed ? tx(L.exportFailed) : tx(L.export)}
        </button>
      </div>
      <ul className="flex flex-col gap-1">
        {[...data.invoice_months].reverse().map((m) => (
          <li key={m.month} data-testid={`invoice-month-${m.month}`} className="flex min-w-0 items-center gap-2 text-xs">
            <span className="tnum w-16 shrink-0 text-text-muted">{m.month}</span>
            <Badge tone={m.closed ? 'success' : 'neutral'}>{m.closed ? tx(L.monthClosed) : tx(L.monthRunning)}</Badge>
            {m.unconverted_days > 0 && <Badge tone="warning">{tx(L.noRate)}</Badge>}
            <span className="ms-auto text-sm font-extrabold text-text-primary"><Sar n={m.spent} ar={ar} /></span>
          </li>
        ))}
      </ul>
    </div>
  )
}
