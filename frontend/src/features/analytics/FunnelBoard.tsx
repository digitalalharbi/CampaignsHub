import { ArrowRight, BadgeCheck, CreditCard, EyeOff, Eye, Funnel, Globe, MousePointerClick, ShoppingCart, TriangleAlert, type LucideIcon } from 'lucide-react'
import { StatCard } from '@/components/ui/StatCard'
import { ChartCard, ConversionFunnelChart, KpiSparkline, hasFunnel, type FunnelStageRow } from './charts'
import { funnelPreviousRate, funnelRateSeries, type FunnelDailyRow, type FunnelPreviousTotals } from './funnelStages'
import { moneyExact, num, percent } from './format'
import { funnelStageLabel } from './metricLabels'

/** The stage's own mark — a leak reads as «between these two steps», not as a sentence. */
const STAGE_ICON: Record<string, LucideIcon> = {
  impressions: Eye,
  clicks: MousePointerClick,
  landing_page_views: Globe,
  add_to_cart: ShoppingCart,
  checkout: CreditCard,
  purchases: BadgeCheck,
  conversions: BadgeCheck,
}
const iconOf = (stage: string | undefined): LucideIcon => STAGE_ICON[stage ?? ''] ?? Funnel

/**
 * FUNNEL-BOARD-001 (Owner 2026-12-18) — the conversion funnel as ONE board, drawn the same everywhere.
 *
 * The bars with their step rates and platform marks, beside the end-to-end rate, the biggest leak and the cost of each stage.
 * It used to exist only inside the interactive report; every other surface drew the bare bars alone. A surface now hands it
 * its stages and gets the whole reading. The layout follows the CARD's width (container query), so a narrow card stacks it.
 *
 * The rate is stated only between two REPORTED stages (a funnel whose top or bottom nobody sent states none), a stage nobody
 * reported is named, never zeroed, and the cost card exists only where a stage carries a cost.
 *
 * FUNNEL-TREND-001 (Owner 2026-12-19) — the end-to-end rate carries its own movement: a sparkline of the rate day by day and a
 * stock-style change against the previous window. BOTH come from the report's own data (`series`, `previous`) and appear only
 * where that data supports them: the days must add up to the figure beside them and the previous window must state both stages.
 * The side cards share the funnel's height, every stage name is the reader's language, and the leak is drawn, not described.
 */
export function FunnelBoard({
  stages,
  currency = '',
  ar = false,
  title,
  differLabel,
  compact = false,
  series,
  previous,
  since,
}: {
  stages: FunnelStageRow[]
  currency?: string
  ar?: boolean
  title?: string
  differLabel?: string
  /** A printed page with room for the bars alone (the frozen snapshot's summary page). */
  compact?: boolean
  /** The report's daily rows — the sparkline is drawn from them, and only if they add up to the funnel's own counts. */
  series?: ReadonlyArray<FunnelDailyRow> | null
  /** The previous window's totals, passed only where the two windows are comparable. */
  previous?: FunnelPreviousTotals | null
  /** What the change is measured against, in both languages. */
  since?: { ar?: string; en?: string }
}) {
  if (!hasFunnel(stages)) return null
  const T = (a: string, e: string) => (ar ? a : e)
  const name = (s: { stage?: string; label: string }) => funnelStageLabel(s.stage ?? '', s.label, ar)
  const withDrop = stages.map((s, i) => ({ ...s, i, drop: i > 0 && s.step_rate !== null && !s.exceeds_previous ? 1 - (s.step_rate ?? 0) : 0 }))
  const worst = withDrop.slice(1).sort((a, b) => (b.drop ?? 0) - (a.drop ?? 0))[0]
  const measured = stages.filter((s) => s.count !== null)
  const first = measured[0]
  const last = measured[measured.length - 1]
  const overall = measured.length > 1 && (first?.count ?? 0) > 0 ? (last!.count as number) / (first!.count as number) : null
  const unreported = stages.filter((s) => s.count === null)
  const costed = stages.filter((s) => s.cost_per != null).slice(-4)

  // A rate above 100% means the two ends are different definitions, not a conversion: no line and no movement is drawn for it.
  const nests = overall !== null && overall <= 1 && first?.stage !== undefined && last?.stage !== undefined
  const rates = nests ? funnelRateSeries(series, first!.stage, last!.stage, first!.count as number, last!.count as number) : []
  const priorRate = nests ? funnelPreviousRate(previous, first!.stage, last!.stage) : null
  const sinceText = ar ? since?.ar : since?.en
  const lostBefore = worst && (worst.drop ?? 0) > 0 ? stages[worst.i - 1] : undefined
  const LeakFrom = iconOf(lostBefore?.stage)
  const LeakTo = iconOf(worst?.stage)

  const notSent = unreported.length > 0 && (
    <div data-testid="funnel-not-sent" title={`${T('لم تُرسل:', 'Not sent:')} ${unreported.map(name).join(ar ? '، ' : ', ')}`} className="inline-flex w-fit items-center gap-1 rounded-full border border-border px-2 py-0.5 text-[11px] font-semibold text-text-muted">
      <EyeOff size={11} aria-hidden /><span className="tnum">{unreported.length}</span>
      <span className="sr-only">{T('لم تُرسل:', 'Not sent:')} {unreported.map(name).join(ar ? '، ' : ', ')}</span>
    </div>
  )

  return (
    <div className="@container" data-testid="funnel-board">
      <div className={compact ? 'grid gap-4' : 'grid items-stretch gap-4 @3xl:grid-cols-[1.6fr_1fr]'}>
        <ChartCard title={title ?? T('مراحل القمع', 'Funnel stages')}>
          <ConversionFunnelChart stages={stages} currency={currency} ar={ar} differLabel={differLabel} />
        </ChartCard>
        {!compact && <div className="grid min-w-0 gap-3 @lg:grid-cols-2 @3xl:flex @3xl:flex-col">
          <div data-testid="funnel-overall" className="min-w-0" title={overall !== null ? `${num(first!.count)} ${name(first!)} → ${num(last!.count)} ${name(last!)}` : undefined}>
            <StatCard
              lead
              testid="funnel-overall-card"
              label={T('معدل التحويل الكلي', 'Overall conversion rate')}
              value={<span dir="ltr">{overall !== null ? percent(overall, 2) : '—'}</span>}
              delta={priorRate !== null ? { metric: 'conversion_rate', current: overall, previous: priorRate, since: sinceText } : undefined}
              trailing={notSent || undefined}
              spark={rates.length >= 2 ? <div className="h-9" aria-hidden data-testid="funnel-overall-spark"><KpiSparkline points={rates} height={36} /></div> : undefined}
            />
            {notSent && <span className="sr-only">{T('لم تُرسل:', 'Not sent:')} {unreported.map(name).join(ar ? '، ' : ', ')}</span>}
          </div>
          {worst && (worst.drop ?? 0) > 0 && (
            <div className="flex min-w-0 flex-col justify-between gap-3 rounded-2xl border border-border bg-[var(--warning-background)] p-4 @3xl:flex-1" data-testid="funnel-leak">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-sm font-bold text-warning"><TriangleAlert size={15} aria-hidden />{T('أكبر تسرّب', 'Biggest leak')}</span>
                <span className="tnum text-2xl font-bold leading-none text-warning" dir="ltr" data-testid="funnel-leak-rate">{percent(worst.drop ?? 0, 0)}</span>
              </div>
              <div className="flex min-w-0 items-center gap-2 text-sm font-semibold text-text-primary" data-testid="funnel-leak-stages">
                {lostBefore && (
                  <>
                    <span className="flex min-w-0 items-center gap-1 text-text-secondary"><LeakFrom size={15} className="shrink-0" aria-hidden /><span className="truncate" title={name(lostBefore)}>{name(lostBefore)}</span></span>
                    <ArrowRight size={14} className="shrink-0 text-text-muted rtl:rotate-180" aria-hidden />
                  </>
                )}
                <span className="flex min-w-0 items-center gap-1"><LeakTo size={15} className="shrink-0" aria-hidden /><span className="truncate" title={name(worst)}>{name(worst)}</span></span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-surface-secondary" role="img" aria-label={`${T('تسرّب', 'Leak')} ${percent(worst.drop ?? 0, 0)}`} data-testid="funnel-leak-bar">
                <div className="h-full rounded-full bg-warning" style={{ width: `${Math.min(100, Math.max(4, (worst.drop ?? 0) * 100))}%` }} />
              </div>
              {worst.cost_per != null && <div className="tnum text-xs font-semibold text-text-secondary">{T('تكلفة', 'Cost')} <span dir="ltr">{moneyExact(worst.cost_per, currency)}</span></div>}
            </div>
          )}
          {costed.length > 0 && (
            <div className="flex min-w-0 flex-col gap-2 rounded-2xl border border-border bg-surface-secondary p-4 @lg:col-span-2 @3xl:col-span-1 @3xl:flex-1" data-testid="funnel-costs">
              <div className="text-sm font-bold text-text-primary">{T('تكلفة كل مرحلة', 'Cost per stage')}</div>
              <div className="grid flex-1 content-around gap-1 text-xs">
                {costed.map((s) => {
                  const Icon = iconOf(s.stage)
                  return (
                    <div key={s.label} className="flex items-center justify-between gap-2"><span className="flex min-w-0 items-center gap-1.5 text-text-secondary"><Icon size={13} className="shrink-0" aria-hidden /><span className="truncate" title={name(s)}>{name(s)}</span></span><span className="tnum font-semibold" dir="ltr">{moneyExact(s.cost_per, currency)}</span></div>
                  )
                })}
              </div>
            </div>
          )}
        </div>}
      </div>
    </div>
  )
}
