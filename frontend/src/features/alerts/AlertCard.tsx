import { forwardRef, useState, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, Bell, CheckCircle2, Clock, Megaphone, Plug, Plus, Target, TrendingDown, TrendingUp, Users, Wallet } from 'lucide-react'
import { ProviderMark } from '@/components/ProviderMark'
import { Num } from '@/components/ui/Num'
import { platformLabel } from '@/lib/platforms'
import { withMark } from '@/lib/money/mark'
import { lastDays } from '@/features/automation/ruleIcons'
import type { AlertEvent } from './api'
import { PRIORITY_TONE } from './decisionCopy'
import { alertCategory, alertCategoryLabel, type AlertCategory } from './alertTaxonomy'
import { basisWords, fmt, labelFor, messageFor, sevLabel, type Copy } from './alertWords'
import { METRIC_WORD, alertFigure, figureText, requiredSteps, type AlertFigure } from './alertFigure'

/**
 * ALERTS-CARDS-001 (Owner, 2026-12-21) — one alert as a card, in the automation board's logic: «احتاج بنفس المنطق والرسوم
 * هذي الابداعية … اعطني شيء واضح كذا ابداعي». The rule card reads «إذا → إذن»; the alert card reads «ماذا حدث → المطلوب»:
 *
 *  - the head: how urgent (P1/P2/P3), what happened in the reader's words, then where (the platform's mark, the project, the kind,
 *    when it fired);
 *  - «ماذا حدث», drawn: a change as before → now with how much it moved and two bars, a budget as its spent share on a bar, or the
 *    facts the server said as chips — never a figure the server did not send;
 *  - an arrow, then «المطلوب» in the alert's colour: the first step big, the rest small;
 *  - the foot: the campaign, and the decision («قرار», close, snooze, task).
 *
 * Replaces the table row of ALERTS-ONE-PAGE-001; every id the row carried stays on the card.
 */
export interface AlertCardProps {
  e: AlertEvent
  c: Copy
  locale: 'ar' | 'en'
  closed: boolean
  focused: boolean
  projectLabel: string
  onOpen: () => void
  onResolve: () => void
  onSnooze: (minutes: number) => void
  onTask: () => void
  tasked: boolean
  busy: boolean
}

const REQUIRED_TONE: Record<AlertEvent['severity'], string> = { critical: 'bg-danger', warning: 'bg-warning', info: 'bg-info' }
const SEV_TONE: Record<AlertEvent['severity'], { text: string; soft: string; bar: string }> = {
  critical: { text: 'text-danger', soft: 'bg-danger-soft', bar: 'bg-danger' },
  warning: { text: 'text-warning', soft: 'bg-warning-soft', bar: 'bg-warning' },
  info: { text: 'text-info', soft: 'bg-info/10', bar: 'bg-info' },
}
const sevChip: Record<AlertEvent['severity'], string> = {
  critical: 'bg-[var(--negative-background)] text-danger', warning: 'bg-[var(--warning-background)] text-warning', info: 'bg-[var(--info-background)] text-info',
}

function categoryIcon(k: AlertCategory, figure: AlertFigure, size = 16): ReactNode {
  const p = { size, 'aria-hidden': true } as const
  if (k === 'budget') return <Wallet {...p} />
  if (k === 'data') return <Plug {...p} />
  if (k === 'follow_up') return <Users {...p} />
  if (k === 'performance') return figure.kind === 'change' && figure.now > figure.before ? <TrendingUp {...p} /> : <TrendingDown {...p} />

  return <Bell {...p} />
}

export const AlertCard = forwardRef<HTMLElement, AlertCardProps>(function AlertCard(
  { e, c, locale, closed, focused, projectLabel, onOpen, onResolve, onSnooze, onTask, tasked, busy }, ref,
) {
  const ar = locale === 'ar'
  const kind = alertCategory(e.type)
  const figure = alertFigure(e, locale)
  const required = requiredSteps(e, locale)
  const tone = SEV_TONE[e.severity]
  const Arrow = ar ? ArrowLeft : ArrowRight
  const title = labelFor(e, locale)
  const metric = figure.kind === 'change' && figure.metric ? METRIC_WORD[figure.metric] : undefined
  const whatLabel = figure.kind === 'budget'
    ? (ar ? METRIC_WORD.budget_used?.ar : METRIC_WORD.budget_used?.en)
    : metric ? (ar ? metric.ar : metric.en) : (ar ? 'ماذا حدث' : 'What happened')
  const period = figure.kind === 'change' && figure.windowDays ? lastDays(figure.windowDays, ar) : null

  return (
    <article
      ref={ref}
      data-testid={focused ? 'alert-event-focused' : `alert-row-${e.id}`}
      data-row={e.id}
      data-severity={e.severity}
      data-focused={focused ? 'true' : undefined}
      data-priority={e.priority ?? undefined}
      className={`@container flex min-w-0 flex-col justify-between gap-3 rounded-2xl border bg-surface p-4 ${focused ? 'border-accent ring-2 ring-accent' : 'border-border'} ${closed ? 'opacity-75' : ''}`}
    >
      {/* The head: how urgent and what happened on one line, then where — the same two lines as the rule card's name and scope. */}
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <span data-testid={`alert-priority-${e.id}`} title={sevLabel(e.severity, c)} aria-label={`${e.priority ?? ''} ${sevLabel(e.severity, c)}`.trim()}
            className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-extrabold ${e.priority ? PRIORITY_TONE[e.priority] : sevChip[e.severity]}`}>
            {e.priority ?? sevLabel(e.severity, c)}
          </span>
          <span data-testid={`alert-severity-${e.id}`} className="sr-only">{sevLabel(e.severity, c)}</span>
          <h3 className="min-w-0 truncate text-base font-bold text-text-primary" title={title} data-testid={`alert-title-${e.id}`}>{title}</h3>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-text-muted">
          {(e.platforms ?? []).length > 0 && (
            <span className="flex shrink-0 items-center gap-1">
              {(e.platforms ?? []).map((p) => <span key={p} title={platformLabel(p, ar)} className="inline-flex"><ProviderMark provider={p} size={18} /></span>)}
            </span>
          )}
          <span data-testid={`alert-scope-${e.id}`} className="min-w-0 max-w-full truncate rounded-full bg-surface-secondary px-2 py-0.5 font-semibold text-text-secondary" title={projectLabel}>{projectLabel}</span>
          <span data-testid={`alert-category-${e.id}`} data-category={kind} className="shrink-0 font-semibold text-brand-600">{alertCategoryLabel(kind, locale)}</span>
          <span className="tnum shrink-0" title={c.triggered}><Num>{fmt(e.last_triggered_at)}</Num></span>
          {e.status === 'snoozed' && e.snoozed_until && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-warning-soft px-2 py-0.5 font-semibold text-warning">
              <Clock size={11} aria-hidden /><Num>{fmt(e.snoozed_until)}</Num>
            </span>
          )}
        </div>
      </div>

      {/* «ماذا حدث → المطلوب», side by side at every width, as the rule card's «إذا → إذن». */}
      <div className="flex items-stretch gap-1.5 @lg:gap-2" data-testid={`alert-sentence-${e.id}`}>
        <div className={`flex min-h-20 min-w-0 flex-[5] items-center gap-2.5 rounded-xl bg-surface-secondary px-2.5 py-2 @lg:px-3`} data-testid={`alert-what-${e.id}`} data-figure={figure.kind}>
          <span className={`hidden size-9 shrink-0 items-center justify-center rounded-xl ${tone.soft} ${tone.text} @lg:flex`}>{categoryIcon(kind, figure)}</span>
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="line-clamp-1 text-xs font-bold text-text-muted">{whatLabel}{period ? ` · ${period}` : ''}</span>
            <WhatHappened figure={figure} e={e} c={c} ar={ar} tone={tone} />
          </span>
        </div>
        <span className="flex shrink-0 items-center justify-center text-text-muted" aria-hidden>
          <Arrow size={18} strokeWidth={2.6} />
        </span>
        <div data-testid={`alert-action-${e.id}`} title={required ? [required.first, required.rest].filter(Boolean).join(' · ') : undefined}
          className={`flex min-h-20 min-w-0 flex-[4] items-center gap-2.5 rounded-xl px-2.5 py-2 text-white dark:text-slate-950 @lg:px-3 ${closed ? 'bg-text-muted' : REQUIRED_TONE[e.severity]}`}>
          <span className="hidden size-9 shrink-0 items-center justify-center rounded-xl bg-white/20 @lg:flex"><Target size={16} aria-hidden /></span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-xs font-bold leading-snug">{closed ? c.resolved : c.col_required}</span>
            <span className="line-clamp-2 text-sm font-bold leading-tight">{required?.first ?? (ar ? 'راجع التفاصيل' : 'Open the details')}</span>
            {required?.rest && <span className="line-clamp-2 text-xs font-semibold leading-snug opacity-90">{required.rest}</span>}
          </span>
        </div>
      </div>

      {/* The foot, two groups that wrap as wholes: the campaign, then the decision. */}
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-xs text-text-secondary">
          {e.campaign_name && (
            <>
              <Megaphone size={13} aria-hidden className="shrink-0 text-text-muted" />
              <span className="min-w-0 truncate" title={e.campaign_name} data-testid={`alert-campaign-${e.id}`}>{e.campaign_name}</span>
            </>
          )}
        </span>
        <span className="ms-auto flex shrink-0 items-center gap-1" data-testid={`alert-decide-${e.id}`}>
          <button type="button" data-testid={`alert-details-${e.id}`} onClick={onOpen}
            className="inline-flex h-8 items-center rounded-lg bg-brand-600 px-3.5 text-xs font-bold text-white hover:bg-brand-700">
            {closed ? c.details : c.decide}
          </button>
          {!closed && (
            <>
              <IconAction label={c.resolve} testid={`alert-resolve-${e.id}`} onClick={onResolve} tone="hover:text-success"><CheckCircle2 size={15} /></IconAction>
              <SnoozeMenu c={c} id={e.id} onPick={onSnooze} />
              <IconAction label={tasked ? c.task_created : c.create_task} testid={`alert-task-${e.id}`} onClick={onTask} disabled={tasked || busy} tone="hover:text-brand-600"><Plus size={15} /></IconAction>
            </>
          )}
        </span>
      </div>
    </article>
  )
})

/** The «ماذا حدث» box's body, by what the server sent. */
function WhatHappened({ figure, e, c, ar, tone }: { figure: AlertFigure; e: AlertEvent; c: Copy; ar: boolean; tone: { text: string; soft: string; bar: string } }) {
  if (figure.kind === 'change') {
    const max = Math.max(Math.abs(figure.before), Math.abs(figure.now)) || 1
    const h = (v: number) => `${Math.max(12, Math.round((100 * Math.abs(v)) / max))}%`

    return (
      <span className="flex min-w-0 items-end justify-between gap-2" data-testid={`alert-change-${e.id}`}>
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
            <Num className="text-xl font-bold leading-tight text-text-primary">{figureText(figure.now, figure.metric)}</Num>
            {figure.delta !== null && (
              <span className={`rounded-full px-1.5 py-0.5 text-xs font-bold ${tone.soft} ${tone.text}`} data-testid={`alert-delta-${e.id}`}>
                <Num>{`${figure.delta > 0 ? '+' : figure.delta < 0 ? '−' : ''}${Math.abs(figure.delta)}%`}</Num>
              </span>
            )}
          </span>
          <span className="text-xs font-semibold text-text-secondary">
            {ar ? 'قبل' : 'Before'} <Num>{figureText(figure.before, figure.metric)}</Num>
            {figure.threshold && <> · {ar ? 'الحد' : 'Limit'} <Num>{figure.threshold}</Num></>}
          </span>
        </span>
        {/* Before and now as two bars — the change seen before it is read. */}
        <span className="flex h-11 shrink-0 items-end gap-1" role="img" aria-label={`${ar ? 'قبل' : 'Before'} ${figureText(figure.before, figure.metric)} · ${ar ? 'الآن' : 'Now'} ${figureText(figure.now, figure.metric)}`}>
          <span className="w-2.5 rounded-sm bg-border-strong" style={{ height: h(figure.before) }} />
          <span className={`w-2.5 rounded-sm ${tone.bar}`} style={{ height: h(figure.now) }} />
        </span>
      </span>
    )
  }

  if (figure.kind === 'budget') {
    const pct = Math.round(figure.ratio * 100)
    const fill = Math.min(100, Math.max(4, pct))
    const over = figure.ratio > 1
    const amount = (v: number) => withMark(Number.isInteger(v) ? String(v) : v.toFixed(2), figure.currency)

    return (
      <span className="flex min-w-0 flex-col gap-1" data-testid={`alert-budget-${e.id}`}>
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
          <Num className={`text-xl font-bold leading-tight ${over ? 'text-danger' : 'text-text-primary'}`}>{`${pct}%`}</Num>
          {figure.said
            ? <span className="line-clamp-1 text-xs font-semibold text-text-secondary" dir="auto" title={figure.said}>{figure.said}</span>
            : <span className="text-xs font-semibold text-text-secondary"><Num>{amount(figure.spend)}</Num> / <Num>{amount(figure.budget)}</Num></span>}
        </span>
        <span className="h-1.5 w-full overflow-hidden rounded-full bg-surface" role="img" aria-label={`${pct}%`}>
          <span className={`block h-1.5 rounded-full ${over ? 'bg-danger' : tone.bar}`} style={{ width: `${fill}%` }} />
        </span>
      </span>
    )
  }

  if (figure.kind === 'facts') {
    const [head, ...rest] = figure.facts

    return (
      <span className="flex min-w-0 flex-col gap-1" data-testid={`alert-facts-${e.id}`}>
        <span className="line-clamp-2 text-sm font-bold leading-snug text-text-primary" dir="auto">{head}</span>
        {rest.length > 0 && (
          <span className="flex min-w-0 flex-wrap gap-1">
            {rest.slice(0, 3).map((f) => <span key={f} className="max-w-full truncate rounded-md bg-surface px-1.5 py-0.5 text-[11px] font-semibold text-text-secondary" title={f} dir="auto">{f}</span>)}
          </span>
        )}
      </span>
    )
  }

  return <ContextFacts e={e} c={c} ar={ar} />
}

/**
 * The figures an older event carries when the server sent no sentence for them (ALERTS-TRUTH-001): the money with its own
 * currency's mark, and — for a budget that cannot be compared to its spend — why there is no percentage. Else its sentence.
 */
function ContextFacts({ e, c, ar }: { e: AlertEvent; c: Copy; ar: boolean }) {
  const ctx = e.context ?? {}
  const chips: string[] = []
  const round = (v: unknown) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v)
  const unitCurrency = typeof ctx.budget_currency === 'string' ? ctx.budget_currency : null
  const withUnit = (v: unknown) => withMark(String(round(v)), unitCurrency)

  if ('spend' in ctx) chips.push(`${c.value}: ${withUnit(ctx.spend)}`)
  if ('budget' in ctx) chips.push(`${c.threshold}: ${withUnit(ctx.budget)}`)
  if (ctx.basis_class === 'unmeasurable' && typeof ctx.pacing_basis === 'string') chips.push(`${c.reason}: ${basisWords(ctx.pacing_basis, ar)}`)
  if ('conversions' in ctx) chips.push(`${c.value}: ${round(ctx.conversions)}`)
  if ('expires_at' in ctx && ctx.expires_at) chips.push(`${c.threshold}: ${fmt(String(ctx.expires_at))}`)
  if (chips.length === 0) return <span className="line-clamp-2 text-sm font-semibold leading-snug text-text-primary">{messageFor(e, ar ? 'ar' : 'en')}</span>

  return (
    <span className="flex min-w-0 flex-wrap gap-1" data-testid={`alert-context-${e.id}`}>
      {chips.map((ch) => <span key={ch} className="tnum max-w-full truncate rounded-md bg-surface px-1.5 py-0.5 text-[11px] font-semibold text-text-secondary" title={ch}>{ch}</span>)}
    </span>
  )
}

function IconAction({ label, testid, onClick, tone, disabled = false, children }: { label: string; testid: string; onClick: () => void; tone: string; disabled?: boolean; children: ReactNode }) {
  return (
    <button type="button" data-testid={testid} title={label} aria-label={label} disabled={disabled} onClick={onClick}
      className={`flex size-8 items-center justify-center rounded-lg text-text-secondary hover:bg-surface-hover disabled:opacity-50 ${tone}`}>
      {children}
    </button>
  )
}

/** Snooze as three pressed choices under the clock, never a list. */
function SnoozeMenu({ c, id, onPick }: { c: Copy; id: string; onPick: (m: number) => void }) {
  const [open, setOpen] = useState(false)
  const opts = [{ m: 60, label: c.minutes_60 }, { m: 240, label: c.minutes_240 }, { m: 1440, label: c.minutes_1440 }]

  return (
    <div className="relative">
      <button type="button" data-testid={`alert-snooze-${id}`} title={c.snooze} aria-label={c.snooze} aria-expanded={open} onClick={() => setOpen((v) => !v)}
        className="flex size-8 items-center justify-center rounded-lg text-text-secondary hover:bg-surface-hover hover:text-warning">
        <Clock size={15} />
      </button>
      {open && (
        <div className="absolute bottom-full end-0 z-20 mb-1 flex gap-1 rounded-lg border border-border bg-surface p-1">
          {opts.map((o) => (
            <button key={o.m} type="button" onClick={() => { setOpen(false); onPick(o.m) }}
              className="whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-semibold text-text-secondary hover:bg-surface-hover hover:text-text-primary">
              {o.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
