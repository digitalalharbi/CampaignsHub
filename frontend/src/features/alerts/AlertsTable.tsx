import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, CheckCircle2, Clock, Plus } from 'lucide-react'
import { ProviderMark } from '@/components/ProviderMark'
import { Pager } from '@/components/fit/Pager'
import { platformLabel } from '@/lib/platforms'
import { withMark } from '@/lib/money/mark'
import type { AlertEvent } from './api'
import { PRIORITY_TONE } from './decisionCopy'
import { alertCategory, alertCategoryLabel } from './alertTaxonomy'
import { basisWords, fmt, labelFor, numbersFor, requiredFor, sevLabel, type Copy } from './alertWords'

/**
 * ALERTS-ONE-PAGE-001 (Owner, 2026-12-21) — the alerts as a table, in the same logic as the rules: one row is one alert, and
 * every row says the same five things in the same place — how urgent, what happened (in the reader's language, its platform
 * named), where (project, platform, campaign), the figures, and ONE thing that is required — then the decision.
 *
 * Replaces the card list whose title and sentence were the engine's stored English. On a phone the table stacks one block per
 * row with its labels (`stack-rows`), never scrolling sideways. Ten rows a page.
 */
const PAGE = 10

const sevStripe: Record<AlertEvent['severity'], string> = { critical: 'border-s-danger', warning: 'border-s-warning', info: 'border-s-info' }
const sevTone: Record<AlertEvent['severity'], string> = {
  critical: 'bg-[var(--negative-background)] text-danger', warning: 'bg-[var(--warning-background)] text-warning', info: 'bg-[var(--info-background)] text-info',
}

export function AlertsTable({ events, c, locale, resolvedQueue, projectLabel, focusId, onOpen, onResolve, onSnooze, onTask, tasked, busy }: {
  events: AlertEvent[]
  c: Copy
  locale: 'ar' | 'en'
  resolvedQueue: boolean
  projectLabel: (e: AlertEvent) => string
  focusId: string | null
  onOpen: (id: string) => void
  onResolve: (id: string) => void
  onSnooze: (id: string, minutes: number) => void
  onTask: (e: AlertEvent) => void
  tasked: Record<string, boolean>
  busy: boolean
}) {
  const ar = locale === 'ar'
  const [page, setPage] = useState(1)
  const pages = Math.max(1, Math.ceil(events.length / PAGE))
  const current = Math.min(page, pages)
  const shown = events.slice((current - 1) * PAGE, current * PAGE)
  const focusRef = useRef<HTMLTableRowElement | null>(null)
  useEffect(() => { setPage(1) }, [events.length])
  useEffect(() => { focusRef.current?.scrollIntoView?.({ block: 'center' }) }, [focusId])

  const th = 'px-3 py-2 text-start font-semibold'

  return (
    <div className="flex flex-col gap-2">
      <div className="overflow-hidden rounded-xl border border-border">
        <table className="stack-rows w-full table-fixed text-sm" data-testid="alerts-table">
          <colgroup>
            <col className="w-[84px]" /><col /><col className="w-[21%]" /><col className="w-[24%]" /><col className="w-[118px]" />
          </colgroup>
          <thead className="bg-surface-secondary text-xs text-text-secondary">
            <tr>
              <th className={th}>{c.col_priority}</th>
              <th className={th}>{c.col_alert}</th>
              <th className={th}>{c.col_numbers}</th>
              <th className={th}>{c.col_required}</th>
              <th className={th}><span className="sr-only">{c.col_decision}</span></th>
            </tr>
          </thead>
          <tbody>
            {shown.map((e) => {
              const focused = e.id === focusId
              const closed = resolvedQueue || e.status === 'resolved'
              const required = requiredFor(e, locale)
              const numbers = numbersFor(e, locale)
              const Arrow = ar ? ArrowLeft : ArrowRight

              return (
                <tr
                  key={e.id}
                  ref={focused ? focusRef : undefined}
                  data-testid={focused ? 'alert-event-focused' : `alert-row-${e.id}`}
                  data-row={e.id}
                  data-severity={e.severity}
                  data-focused={focused ? 'true' : undefined}
                  data-priority={e.priority ?? undefined}
                  className={`border-t border-s-4 border-border align-top first:border-t-0 ${sevStripe[e.severity]} ${focused ? 'bg-brand-500/5 ring-2 ring-inset ring-accent' : ''}`}
                >
                  <td data-label={c.col_priority} className="px-3 py-2.5">
                    <span className="flex flex-wrap items-center gap-1">
                      <span data-testid={`alert-priority-${e.id}`} title={sevLabel(e.severity, c)} aria-label={`${e.priority ?? ''} ${sevLabel(e.severity, c)}`.trim()}
                        className={`rounded-full px-2 py-0.5 text-xs font-extrabold ${e.priority ? PRIORITY_TONE[e.priority] : sevTone[e.severity]}`}>
                        {e.priority ?? sevLabel(e.severity, c)}
                      </span>
                      <span data-testid={`alert-severity-${e.id}`} className="sr-only">{sevLabel(e.severity, c)}</span>
                    </span>
                    <span data-testid={`alert-category-${e.id}`} data-category={alertCategory(e.type)} className="mt-1 block truncate text-[11px] font-semibold text-brand-600">
                      {alertCategoryLabel(alertCategory(e.type), locale)}
                    </span>
                  </td>

                  <td data-label={c.col_alert} className="min-w-0 px-3 py-2.5">
                    <p className="truncate font-semibold text-text-primary" title={labelFor(e, locale)} data-testid={`alert-title-${e.id}`}>{labelFor(e, locale)}</p>
                    {/* Where: the platform's own mark, the project, then the campaign — one quiet line, clipped, whole on hover. */}
                    <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-text-muted">
                      {(e.platforms ?? []).map((p) => (
                        <span key={p} title={platformLabel(p, ar)} className="inline-flex shrink-0 items-center"><ProviderMark provider={p} size={16} /></span>
                      ))}
                      <span data-testid={`alert-scope-${e.id}`} className="shrink-0 font-semibold text-text-secondary">{projectLabel(e)}</span>
                      {e.campaign_name && <span className="min-w-0 truncate" title={e.campaign_name}>· {e.campaign_name}</span>}
                    </p>
                    <p className="tnum text-[11px] text-text-muted" dir="auto">{c.triggered}: {fmt(e.last_triggered_at)}</p>
                  </td>

                  <td data-label={c.col_numbers} className="min-w-0 px-3 py-2.5">
                    {numbers ? <p className="tnum line-clamp-3 text-xs text-text-secondary" title={numbers}>{numbers}</p> : <ContextChips e={e} c={c} ar={ar} />}
                  </td>

                  <td data-label={c.col_required} className="min-w-0 px-3 py-2.5">
                    {required !== null && (
                      <p data-testid={`alert-action-${e.id}`} className="line-clamp-3 text-xs font-semibold text-brand-700" title={required}>
                        <Arrow size={12} className="me-1 inline shrink-0 align-[-2px]" aria-hidden />{required}
                      </p>
                    )}
                  </td>

                  <td data-label={c.col_decision} className="px-3 py-2.5">
                    <div className="flex flex-col items-stretch gap-1.5">
                      <button type="button" data-testid={`alert-details-${e.id}`} onClick={() => onOpen(e.id)}
                        className="w-full rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-brand-700">
                        {closed ? c.details : c.decide}
                      </button>
                      {!closed && (
                        <div className="flex items-center justify-between gap-1">
                          <IconAction label={c.resolve} testid={`alert-resolve-${e.id}`} onClick={() => onResolve(e.id)} tone="hover:border-success hover:text-success"><CheckCircle2 size={14} /></IconAction>
                          <SnoozeMenu c={c} id={e.id} onPick={(m) => onSnooze(e.id, m)} />
                          <IconAction label={tasked[e.id] ? c.task_created : c.create_task} testid={`alert-task-${e.id}`} onClick={() => onTask(e)} disabled={tasked[e.id] || busy}
                            tone="hover:border-brand-500 hover:text-brand-600"><Plus size={14} /></IconAction>
                        </div>
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <Pager page={current} pages={pages} onPage={setPage} total={events.length} ar={ar} testid="alerts-pager" hideWhenSingle compact />
    </div>
  )
}

function IconAction({ label, testid, onClick, tone, disabled = false, children }: { label: string; testid: string; onClick: () => void; tone: string; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" data-testid={testid} title={label} aria-label={label} disabled={disabled} onClick={onClick}
      className={`flex h-8 w-8 items-center justify-center rounded-lg border border-border text-text-secondary disabled:opacity-50 ${tone}`}>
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
        className="flex h-8 w-8 items-center justify-center rounded-lg border border-border text-text-secondary hover:border-warning hover:text-warning">
        <Clock size={14} />
      </button>
      {open && (
        <div className="absolute end-0 top-full z-20 mt-1 flex gap-1 rounded-lg border border-border bg-surface p-1">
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

/**
 * The figures an older event carries when the server sent no sentence for them (ALERTS-TRUTH-001): the money with its own
 * currency's mark, and — for a budget that cannot be compared to its spend — why there is no percentage.
 */
function ContextChips({ e, c, ar }: { e: AlertEvent; c: Copy; ar: boolean }) {
  const ctx = e.context ?? {}
  const chips: string[] = []
  const num = (v: unknown) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v)
  const unitCurrency = typeof ctx.budget_currency === 'string' ? ctx.budget_currency : null
  const withUnit = (v: unknown) => withMark(String(num(v)), unitCurrency)

  if ('spend' in ctx) chips.push(`${c.value}: ${withUnit(ctx.spend)}`)
  if ('ratio' in ctx) chips.push(`${c.value}: ${Math.round(Number(ctx.ratio) * 100)}%`)
  if ('budget' in ctx) chips.push(`${c.threshold}: ${withUnit(ctx.budget)}`)
  if (ctx.basis_class === 'unmeasurable' && typeof ctx.pacing_basis === 'string') chips.push(`${c.reason}: ${basisWords(ctx.pacing_basis, ar)}`)
  if ('roas_current' in ctx) chips.push(`ROAS: ${num(ctx.roas_current)} ← ${num(ctx.roas_previous)}`)
  if ('conversions' in ctx) chips.push(`${c.value}: ${num(ctx.conversions)}`)
  if ('expires_at' in ctx && ctx.expires_at) chips.push(`${c.threshold}: ${fmt(String(ctx.expires_at))}`)
  if (chips.length === 0) return <span className="text-xs text-text-muted">—</span>

  return (
    <div className="flex flex-wrap gap-1">
      {chips.map((ch) => <span key={ch} className="rounded-md bg-surface-hover px-1.5 py-0.5 text-[11px] tnum text-text-secondary">{ch}</span>)}
    </div>
  )
}
