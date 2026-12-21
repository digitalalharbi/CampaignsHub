import { useState, type ReactNode } from 'react'
import { FitCompactProvider, useFitCompact } from '@/components/fit/AgencyFit'
import { DetailPanel } from '@/components/fit/DetailPanel'
import { Link } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Target } from 'lucide-react'
import { usePortalPath } from '@/app/portalPath'
import { ProviderMark } from '@/components/ProviderMark'
import { Badge } from '@/components/ui/Badge'
import { Num } from '@/components/ui/Num'
import { MetricLineChart } from '@/features/analytics/charts'
import { lastNDays, useTimeseries } from '@/features/analytics/api'
import { moneyExact, num, percent, ratio } from '@/features/analytics/format'
import { FindingKpiTile as KpiTile, formatKpi, metricName as nameOf } from './FindingKpiTile'
import { providerLabel } from '@/features/campaigns/labels'
import type { ActionSeverity } from './actionCenter'
import { relativeChange, type Finding, type FindingFact, type FindingKpi, type FindingNature } from './findings'
import {
  actionLabel, evidenceLabel, factLabel, headline, impactBasis, impactLabel, natureLabel, severityLabel,
} from './findingCopy'

/**
 * RECOMMENDATIONS-VISUAL-001 — a finding a reader understands without reading a paragraph.
 *
 * FINDINGS-CARDS-001 (Owner, 2026-12-21: «ابي بكل النظام والاجزاء بنفس المنطق بشكل واضح») — the finding in the alert and rule
 * cards' logic: the head (how serious, what happened, about whom), then «ماذا حدث» drawn — the budget's spent share on a bar,
 * a figure before → now with how much it moved and two bars, or the facts the engine stated — an arrow, and «المطلوب» in the
 * finding's colour, then where the evidence lives. Everything else the finding carries (the other figures, the facts, the
 * trend, what it is costing) stays on the whole card the «التفاصيل» layer opens, and on the page below a fitted screen.
 */

/** The one figure the «ماذا حدث» box draws: the budget's share, the first measured figure, the facts — in that order. */
type Lead = { kind: 'consumption'; value: number } | { kind: 'kpi'; kpi: FindingKpi } | { kind: 'facts'; facts: FindingFact[] } | { kind: 'none' }

export function leadOf(f: Finding): Lead {
  if (f.consumption !== null) return { kind: 'consumption', value: f.consumption }
  const kpi = f.kpis.find((k) => k.current !== null)
  if (kpi) return { kind: 'kpi', kpi }
  if (f.facts.length > 0) return { kind: 'facts', facts: f.facts.slice(0, 2) }

  return { kind: 'none' }
}

/** «المطلوب» in the finding's colour: critical red, a warning amber, an opportunity green, the rest blue. */
export function requiredTone(f: Pick<Finding, 'severity' | 'nature'>): string {
  if (f.severity === 'critical') return 'bg-danger'
  if (f.severity === 'warning') return 'bg-warning'

  return f.nature === 'opportunity' ? 'bg-success' : 'bg-info'
}

export function FindingCard({ finding, projectId, ar, currency }: { finding: Finding; projectId: string; ar: boolean; currency: string | null }) {
  const portalTo = usePortalPath()
  const f = finding
  const locale = ar ? 'ar' : 'en'
  const compact = useFitCompact()
  const [more, setMore] = useState(false)
  const lead = leadOf(f)
  const Arrow = ar ? ArrowLeft : ArrowRight
  const title = headline(f.code, ar)
  const otherKpis = lead.kind === 'kpi' ? f.kpis.filter((k) => k !== lead.kpi) : f.kpis
  const otherFacts = lead.kind === 'facts' ? f.facts.filter((x) => !lead.facts.includes(x)) : f.facts

  const card = (
    <article
      data-testid={`finding-${f.id}`}
      data-severity={f.severity}
      data-nature={f.nature}
      className={`@container flex min-w-0 flex-col justify-between gap-2 rounded-2xl border border-border bg-surface ${compact ? 'h-full overflow-hidden p-3' : 'p-4'}`}
    >
      {/* The head: how serious and what happened on one line, then about whom and what kind — the alert card's two lines. */}
      <header className="flex min-w-0 flex-col gap-1">
        <div className="flex min-w-0 items-center gap-2">
          <Badge tone={SEVERITY_TONE[f.severity]} data-testid="finding-severity">{severityLabel(f.severity, ar)}</Badge>
          <h3 className="min-w-0 truncate text-sm font-bold text-text-primary" title={title}>{title}</h3>
        </div>
        <div className="flex min-w-0 items-center gap-2 text-xs text-text-secondary">
          {(f.subject.name || f.subject.platform) && (
            <span className="flex min-w-0 items-center gap-1.5" data-testid="finding-subject">
              {f.subject.platform && (
                <span className="inline-flex shrink-0" title={providerLabel(f.subject.platform, locale)}>
                  <ProviderMark provider={f.subject.platform} size={16} />
                  <span className="sr-only">{providerLabel(f.subject.platform, locale)}</span>
                </span>
              )}
              {f.subject.name && <span className="min-w-0 truncate font-semibold text-text-primary" title={f.subject.name}>{f.subject.name}</span>}
            </span>
          )}
          <span className={`shrink-0 font-semibold ${NATURE_TEXT[f.nature]}`} data-testid="finding-nature">{natureLabel(f.nature, ar)}</span>
        </div>
      </header>

      {/* «ماذا حدث → المطلوب», side by side at every width, as the rule card's «إذا → إذن». */}
      <div className="flex items-stretch gap-1.5 @lg:gap-2" data-testid="finding-sentence">
        <div className="flex min-h-16 min-w-0 flex-[5] flex-col justify-center gap-1 rounded-xl bg-surface-secondary px-2.5 py-2" data-testid="finding-what" data-lead={lead.kind}>
          <WhatHappened lead={lead} f={f} ar={ar} locale={locale} />
        </div>
        <span className="flex shrink-0 items-center justify-center text-text-muted" aria-hidden><Arrow size={18} strokeWidth={2.6} /></span>
        <div className={`flex min-h-16 min-w-0 flex-[4] items-center gap-2.5 rounded-xl px-2.5 py-2 text-white dark:text-slate-950 ${requiredTone(f)}`} data-testid="finding-required">
          <span className="hidden size-9 shrink-0 items-center justify-center rounded-xl bg-white/20 @lg:flex"><Target size={16} aria-hidden /></span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-xs font-bold leading-snug">{ar ? 'المطلوب' : 'Required'}</span>
            <span className={`${compact ? 'line-clamp-2' : 'line-clamp-3'} text-sm font-bold leading-tight`} data-testid="finding-action" title={actionLabel(f.action, ar)}>{actionLabel(f.action, ar)}</span>
          </span>
        </div>
      </div>

      {!compact && (otherKpis.length > 0 || otherFacts.length > 0 || f.trend || f.impact) && (
        <div className="flex flex-col gap-3">
          {otherKpis.length > 0 && (
            <dl className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-2" data-testid="finding-kpis">
              {otherKpis.map((k) => <KpiTile key={k.key} kpi={k} ar={ar} />)}
            </dl>
          )}
          {otherFacts.length > 0 && (
            <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs" data-testid="finding-facts">
              {otherFacts.map((fact) => (
                <div key={fact.key} className="flex min-w-0 gap-1">
                  <dt className="text-text-muted">{factLabel(fact.key, ar)}:</dt>
                  <dd className="min-w-0 truncate font-semibold text-text-primary">{factValue(fact, locale)}</dd>
                </div>
              ))}
            </dl>
          )}
          {f.trend && <FindingTrend projectId={projectId} trend={f.trend} ar={ar} currency={currency} />}
          {f.impact && (
            <div className="rounded-xl bg-surface-secondary px-3 py-2" data-testid="finding-impact">
              <p className="flex flex-wrap items-baseline gap-2 text-sm">
                <span className="text-text-secondary">{impactLabel(f.impact.kind, ar, f.impact.against)}</span>
                <span className="text-base font-extrabold text-text-primary"><Num>{moneyExact(f.impact.amount, f.impact.currency)}</Num></span>
              </p>
              <p className="text-[11px] text-text-muted">{impactBasis(f.impact.kind, ar, f.impact.against)}</p>
            </div>
          )}
        </div>
      )}

      <footer className="flex min-w-0 items-center justify-end gap-2">
        {compact && (
          <button type="button" onClick={() => setMore(true)} data-testid="finding-details" className="rounded-lg border border-border px-2.5 py-1 text-xs font-semibold text-text-secondary hover:bg-surface-hover">{ar ? 'التفاصيل' : 'Details'}</button>
        )}
        <Link to={portalTo(f.evidence.path)} data-testid="finding-evidence" className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-3 py-1 text-xs font-bold text-white hover:bg-brand-700">
          {evidenceLabel(f.evidence.target, ar)}
          <ArrowRight size={13} className="rtl:rotate-180" aria-hidden />
        </Link>
      </footer>
    </article>
  )

  /*
   * AF2 — on a fitted `/agency` page a finding is one fixed-height card; the whole card, every figure, fact, trend and impact,
   * is the layer «التفاصيل» opens — nothing about a finding is dropped.
   */
  if (!compact) return card

  return (
    <>
      {card}
      <DetailPanel open={more} onClose={() => setMore(false)} title={title} closeLabel={ar ? 'إغلاق' : 'Close'} testid={`finding-${f.id}-details`}>
        <FitCompactProvider value={false}>
          <FindingCard finding={f} projectId={projectId} ar={ar} currency={currency} />
        </FitCompactProvider>
      </DetailPanel>
    </>
  )
}

/** The «ماذا حدث» box's body, by the lead figure — never a figure the engine did not state. */
function WhatHappened({ lead, f, ar, locale }: { lead: Lead; f: Finding; ar: boolean; locale: 'ar' | 'en' }) {
  if (lead.kind === 'consumption') {
    const pct = lead.value
    const bar = pct >= 1 ? 'bg-danger' : pct >= 0.8 ? 'bg-warning' : 'bg-brand-600'

    return (
      <span className="flex min-w-0 flex-col gap-1" data-testid="finding-consumption">
        <span className="line-clamp-1 text-xs font-bold text-text-muted">{ar ? 'صُرف من الميزانية' : 'Of the budget spent'}</span>
        <Num className={`text-xl font-bold leading-tight ${pct >= 1 ? 'text-danger' : 'text-text-primary'}`}>{percent(pct, 0)}</Num>
        <span className="h-1.5 overflow-hidden rounded-full bg-border" aria-hidden>
          <span className={`block h-full rounded-full ${bar}`} style={{ width: `${Math.min(100, Math.max(4, pct * 100))}%` }} />
        </span>
      </span>
    )
  }

  if (lead.kind === 'kpi') return <LeadKpi k={lead.kpi} ar={ar} />

  if (lead.kind === 'facts') {
    return (
      <>
        <span className="line-clamp-1 text-xs font-bold text-text-muted">{ar ? 'ماذا حدث' : 'What happened'}</span>
        <span className="flex min-w-0 flex-wrap gap-1" data-testid="finding-facts-lead">
          {lead.facts.map((fact) => (
            <span key={fact.key} className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-xs">
              <span className="shrink-0 text-text-muted">{factLabel(fact.key, ar)}</span>
              <span className="min-w-0 truncate font-bold text-text-primary">{factValue(fact, locale)}</span>
            </span>
          ))}
        </span>
      </>
    )
  }

  return (
    <>
      <span className="line-clamp-1 text-xs font-bold text-text-muted">{ar ? 'ماذا حدث' : 'What happened'}</span>
      <span className="line-clamp-2 text-sm font-bold text-text-primary">{natureLabel(f.nature, ar)}</span>
    </>
  )
}

/** A figure before → now: the figure big, how much it moved coloured by what is good for it, and the two as bars. */
function LeadKpi({ k, ar }: { k: FindingKpi; ar: boolean }): ReactNode {
  const change = relativeChange(k)
  const better = change === null || change === 0 ? null : (change > 0) === k.higherIsBetter
  const max = Math.max(Math.abs(k.before ?? 0), Math.abs(k.current ?? 0)) || 1
  const h = (v: number) => `${Math.max(12, Math.round((100 * Math.abs(v)) / max))}%`

  return (
    <span className="flex min-w-0 items-end justify-between gap-2" data-testid={`kpi-${k.key}`}>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="line-clamp-1 text-xs font-bold text-text-muted">{nameOf(k.key, ar)}</span>
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
          <span data-testid="kpi-current"><Num className="text-xl font-bold leading-tight text-text-primary">{formatKpi(k, k.current)}</Num></span>
          {change !== null && change !== 0 && (
            <span className={`rounded-full px-1.5 py-0.5 text-xs font-bold ${better ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger'}`} data-testid="kpi-change">
              <Num>{`${change > 0 ? '+' : '−'}${percent(Math.abs(change), 0)}`}</Num>
            </span>
          )}
        </span>
        {k.before !== null && (
          <span className="text-xs font-semibold text-text-secondary" data-testid="kpi-before">{ar ? 'قبل' : 'Before'} <Num>{formatKpi(k, k.before)}</Num></span>
        )}
      </span>
      {k.before !== null && k.current !== null && (
        <span className="flex h-11 shrink-0 items-end gap-1" aria-hidden>
          <span className="w-2.5 rounded-sm bg-border-strong" style={{ height: h(k.before) }} />
          <span className={`w-2.5 rounded-sm ${better === false ? 'bg-danger' : better ? 'bg-success' : 'bg-brand-600'}`} style={{ height: h(k.current) }} />
        </span>
      )}
    </span>
  )
}

function factValue(fact: FindingFact, locale: 'ar' | 'en'): ReactNode {
  if (fact.key === 'provider') return providerLabel(String(fact.value), locale)
  if (fact.key === 'pace' && typeof fact.value === 'number') return <Num>{ratio(fact.value)}</Num>
  if (typeof fact.value === 'number') return <Num>{num(fact.value)}</Num>

  return <Num>{fact.value}</Num>
}

/**
 * The campaign's own daily series for the metric the finding is about, from the SAME timeseries
 * endpoint Analytics draws. Nothing is drawn when fewer than two days carry a figure — a line through
 * one point is a claim about a trend nobody saw.
 */
function FindingTrend({ projectId, trend, ar, currency }: { projectId: string; trend: NonNullable<Finding['trend']>; ar: boolean; currency: string | null }) {
  const range = lastNDays(14)
  const series = useTimeseries(projectId, range, { campaign: [trend.campaignId] })
  const rows = series.data ?? []
  const values = rows.filter((r) => typeof (r as unknown as Record<string, unknown>)[trend.metric] === 'number')

  if (series.isLoading) {
    return <div className="h-28 animate-pulse rounded-xl bg-surface-secondary" data-testid="finding-trend-loading" />
  }
  if (values.length < 2) return null

  return (
    <div className="min-w-0" data-testid="finding-trend">
      <p className="mb-1 text-[11px] text-text-muted">{ar ? 'آخر 14 يومًا' : 'Last 14 days'}</p>
      <MetricLineChart
        data={rows as unknown as Array<Record<string, unknown>>}
        height={120}
        currency={currency ?? ''}
        series={[{ key: trend.metric, name: nameOf(trend.metric, ar), kind: trend.kind === 'count' ? 'num' : trend.kind === 'money' ? 'money' : trend.kind }]}
      />
    </div>
  )
}

const SEVERITY_TONE: Record<ActionSeverity, 'danger' | 'warning' | 'info'> = {
  critical: 'danger',
  warning: 'warning',
  info: 'info',
}

const NATURE_TEXT: Record<FindingNature, string> = {
  problem: 'text-danger',
  opportunity: 'text-success',
  risk: 'text-warning',
  tracking: 'text-text-muted',
}
