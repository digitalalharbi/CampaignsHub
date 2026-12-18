import { TriangleAlert } from 'lucide-react'
import { EyeOff } from 'lucide-react'
import { StatCard } from '@/components/ui/StatCard'
import { ChartCard, ConversionFunnelChart, hasFunnel, type FunnelStageRow } from './charts'
import { moneyExact, num, percent } from './format'

/**
 * FUNNEL-BOARD-001 (Owner 2026-12-18) — the conversion funnel as ONE board, drawn the same everywhere.
 *
 * The bars with their step rates and platform marks, beside the end-to-end rate, the biggest leak and the cost of each stage.
 * It used to exist only inside the interactive report; every other surface drew the bare bars alone. A surface now hands it
 * its stages and gets the whole reading. The layout follows the CARD's width (container query), so a narrow card stacks it.
 *
 * The rate is stated only between two REPORTED stages (a funnel whose top or bottom nobody sent states none), a stage nobody
 * reported is named, never zeroed, and the cost card exists only where a stage carries a cost.
 */
export function FunnelBoard({ stages, currency = '', ar = false, title, differLabel, compact = false }: { stages: FunnelStageRow[]; currency?: string; ar?: boolean; title?: string; differLabel?: string; /** A printed page with room for the bars alone (the frozen snapshot's summary page). */ compact?: boolean }) {
  if (!hasFunnel(stages)) return null
  const T = (a: string, e: string) => (ar ? a : e)
  const withDrop = stages.map((s, i) => ({ ...s, drop: i > 0 && s.step_rate !== null && !s.exceeds_previous ? 1 - (s.step_rate ?? 0) : 0 }))
  const worst = withDrop.slice(1).sort((a, b) => (b.drop ?? 0) - (a.drop ?? 0))[0]
  const measured = stages.filter((s) => s.count !== null)
  const first = measured[0]
  const last = measured[measured.length - 1]
  const overall = measured.length > 1 && (first?.count ?? 0) > 0 ? (last!.count as number) / (first!.count as number) : null
  const unreported = stages.filter((s) => s.count === null)
  const costed = stages.filter((s) => s.cost_per != null).slice(-4)

  return (
    <div className="@container" data-testid="funnel-board">
      <div className={compact ? 'grid gap-4' : 'grid gap-4 @3xl:grid-cols-[1.6fr_1fr]'}>
        <ChartCard title={title ?? T('مراحل القمع', 'Funnel stages')}>
          <ConversionFunnelChart stages={stages} currency={currency} ar={ar} differLabel={differLabel} />
        </ChartCard>
        {!compact && <div className="grid content-start gap-3 @lg:grid-cols-2 @3xl:grid-cols-1">
          <div data-testid="funnel-overall" className="flex flex-col gap-2" title={overall !== null ? `${num(first!.count)} ${first!.label} → ${num(last!.count)} ${last!.label}` : undefined}>
            <StatCard
              lead
              label={T('معدل التحويل الكلي', 'Overall conversion rate')}
              value={<span dir="ltr">{overall !== null ? percent(overall, 2) : '—'}</span>}
            />
            {unreported.length > 0 && (
              <div data-testid="funnel-not-sent" title={`${T('لم تُرسل:', 'Not sent:')} ${unreported.map((s) => s.label).join(ar ? '، ' : ', ')}`} className="inline-flex w-fit items-center gap-1 rounded-full border border-border px-2 py-0.5 text-[11px] font-semibold text-text-muted">
                <EyeOff size={11} aria-hidden /><span className="tnum">{unreported.length}</span>
                <span className="sr-only">{T('لم تُرسل:', 'Not sent:')} {unreported.map((s) => s.label).join(ar ? '، ' : ', ')}</span>
              </div>
            )}
          </div>
          {worst && (worst.drop ?? 0) > 0 && (
            <div className="rounded-2xl border border-border bg-[var(--warning-background)] p-4" data-testid="funnel-leak">
              <div className="mb-1 flex items-center gap-1.5 text-sm font-bold text-warning"><TriangleAlert size={15} aria-hidden /> {T('أكبر تسرّب', 'Biggest leak')}</div>
              <div className="font-semibold text-text-primary">{worst.label}</div>
              <div className="tnum mt-0.5 text-sm text-text-secondary">
                {T('تسرّب', 'Leak')} <span dir="ltr">{percent(worst.drop ?? 0, 0)}</span>
                {worst.cost_per != null && <> · {T('تكلفة', 'Cost')} <span dir="ltr">{moneyExact(worst.cost_per, currency)}</span></>}
              </div>
            </div>
          )}
          {costed.length > 0 && (
            <div className="rounded-2xl border border-border bg-surface-secondary p-4 @lg:col-span-2 @3xl:col-span-1" data-testid="funnel-costs">
              <div className="mb-1 text-sm font-bold text-text-primary">{T('تكلفة كل مرحلة', 'Cost per stage')}</div>
              <div className="space-y-1 text-xs">
                {costed.map((s) => (
                  <div key={s.label} className="flex justify-between gap-2"><span className="text-text-secondary">{s.label}</span><span className="tnum font-semibold" dir="ltr">{moneyExact(s.cost_per, currency)}</span></div>
                ))}
              </div>
            </div>
          )}
        </div>}
      </div>
    </div>
  )
}
