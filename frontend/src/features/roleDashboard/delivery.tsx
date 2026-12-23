import { useState } from 'react'
import { Link } from 'react-router-dom'
import { LiveChip, LiveDot, PlatformMarks, rowPlatforms } from '@/features/funding/BudgetBoard'
import { Num } from '@/components/ui/Num'
import type { DashboardUnit, DeliveryReason, DeliveryRow } from './api'
import { Panel, useFmt } from './parts'

/**
 * DELIVERY-STATE-001 + DELIVERY-ALL-ROLES-001 — Owner 2026-11-21: who is running and who stopped, merged with the budget.
 * DELIVERY-TABLE-001 (Owner, same day: «مثل جدول الميزانيات») — a table: one header row (العميل · المشروع · الحالة ·
 * المنصات · الإنفاق · المتبقي) and one bordered row per PROJECT under it (PROJECT-IS-THE-UNIT-001), in the budgets table's look. Each platform's
 * mark: green ring = running, grey = stopped. Every role sees the state; the money only with the money key
 * (the server sends it null otherwise). No row → no card.
 *
 * ORDER-DESC-001 — Owner 2026-12-02: «الفعالة فوق والواقفة تحت، الأكثر إنفاق فوق والأقل تحت». Running rows first, the most spent
 * today first (then the most spent in the budget); stopped rows under them, the most spent first. Before this a stopped row with
 * budget left came first and the list was cut at ten, so a running client (1kcoffee) fell off the board.
 */
/** DELIVERY-RULE-7D-001 — the one reason under a stopped row, in a few words. Running says nothing more. */
const REASON: Record<Exclude<DeliveryReason, 'running'>, { ar: string; en: string }> = {
  no_spend: { ar: 'لا إنفاق اليوم ولا أمس', en: 'No spend today or yesterday' },
  no_sync: { ar: 'البيانات لا تصل', en: 'Data not arriving' },
  budget_spent: { ar: 'انتهت الميزانية', en: 'Budget ran out' },
}

/** RUNNING-BEATS-BUDGET-001 — running while the recorded budget is used up (remaining at or under zero). */
function spendingPastBudget(u: DeliveryRow): boolean {
  return u.delivering && u.remaining !== null && u.remaining !== undefined && u.remaining <= 0
}

/** ORDER-DESC-001 — running first, most spent today first (then most spent); stopped after, most spent first; name last. */
function deliveryOrder(a: DeliveryRow, b: DeliveryRow): number {
  if (a.delivering !== b.delivering) return a.delivering ? -1 : 1
  if (a.delivering) {
    const t = (b.today_spend ?? 0) - (a.today_spend ?? 0)
    if (t !== 0) return t
  }
  return (b.spent ?? 0) - (a.spent ?? 0) || a.name.localeCompare(b.name)
}

/** Rows drawn before the reader asks for the rest. */
const SHOWN = 10

export function DeliveryPanel({ rows: given, units, portal, className = '' }: { rows?: DeliveryRow[]; units?: DashboardUnit[]; portal: 'agency' | 'app'; money?: boolean; className?: string }) {
  const f = useFmt()
  const ar = f.ar
  const [all, setAll] = useState(false)
  const read: DeliveryRow[] = given ?? (units ?? []).filter((u) => u.delivering !== undefined).map((u) => ({
    id: u.id, kind: u.kind, name: u.name, client: u.client, delivering: !!u.delivering, delivering_platforms: u.delivering_platforms ?? {},
    reason: u.delivering ? 'running' : undefined,
    budget: u.budget, spent: u.spent, remaining: u.remaining, ratio: u.ratio, currency: u.currency,
  }))
  if (read.length === 0) return null
  const idleWithMoney = (u: DeliveryRow) => !u.delivering && (u.remaining ?? 0) > 0
  const rows = [...read].sort(deliveryOrder).slice(0, all ? undefined : SHOWN)
  const on = read.filter((u) => u.delivering).length
  const off = read.length - on
  const money = read.some((u) => u.budget !== null || u.remaining !== null)
  // The same columns for the header and every row, so they line up as one table.
  // Static strings so the stylesheet carries them; every row renders every cell (an empty one as «—») so nothing slides
  // under the wrong heading (DELIVERY-TABLE-002 — Owner 2026-11-21: a client with no platform shifted its row left).
  const cols = money ? 'sm:grid-cols-[minmax(0,1.5fr)_8rem_minmax(0,1fr)_minmax(5.5rem,auto)_minmax(0,1.2fr)_minmax(5.5rem,auto)]' : 'sm:grid-cols-[minmax(0,1.6fr)_8rem_minmax(0,1.2fr)]'
  /*
   * DELIVERY-ROW-BUDGETS-001 — Owner 2026-11-29: a row opens the budgets board, never the client's page (a project manager has
   * no client page, so the click fell back to the home page). A row naming one project opens that project's budget drawer.
   */
  const projectOf = (u: DeliveryRow): string | null => {
    if (u.kind === 'project') return u.id
    const own = (units ?? []).find((x) => x.id === u.id)?.projects ?? []
    return own.length === 1 ? own[0]!.id : null
  }
  const path = (u: DeliveryRow) => {
    const project = projectOf(u)
    return project ? `/${portal}/budgets?project=${encodeURIComponent(project)}` : `/${portal}/budgets`
  }

  return (
    <Panel title={ar ? 'الحملات: شغّالة ولا واقفة' : 'Running or stopped'} to={`/${portal}/budgets`} testId="dash-panel-delivery" className={className}>
      <div className="flex flex-wrap items-center gap-1.5 pb-1" data-testid="dash-delivery-counts">
        <span className="inline-flex items-center gap-1.5 rounded-[var(--radius-pill)] bg-success/10 px-2 py-0.5 text-xs font-bold text-success" data-testid="dash-delivery-on">
          <LiveDot on ar={ar} /> {ar ? 'شغّالة' : 'Running'} <Num>{f.count(on)}</Num>
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-[var(--radius-pill)] bg-surface-secondary px-2 py-0.5 text-xs font-bold text-text-secondary" data-testid="dash-delivery-off">
          <LiveDot on={false} ar={ar} /> {ar ? 'واقفة' : 'Stopped'} <Num>{f.count(off)}</Num>
        </span>
      </div>
      {/* DELIVERY-TABLE-001 — Owner 2026-11-21: «مثل جدول الميزانيات»: one header row, the clients under it, one per line. */}
      <div className="min-w-0" data-testid="dash-delivery">
        <div className={`hidden min-w-0 items-center gap-x-3 px-2.5 pb-1 leading-none sm:grid ${cols}`} data-testid="dash-delivery-header">
          {[
            [ar ? 'المشروع' : 'Project', ''],
            [ar ? 'الحالة' : 'Status', ''],
            [ar ? 'المنصات' : 'Platforms', ''],
            ...(money ? [[ar ? 'إنفاق اليوم' : 'Today', ''], [ar ? 'الإنفاق' : 'Spend', ''], [ar ? 'المتبقي' : 'Remaining', 'text-end']] : []),
          ].map(([h, c]) => <span key={h} className={`truncate text-xs font-bold text-text-muted ${c}`}>{h}</span>)}
        </div>
        <ul className="space-y-1">
          {rows.map((u) => {
            const ratio = u.ratio === null ? null : Math.min(1, u.ratio)
            const tone = u.ratio === null ? '' : u.ratio >= 1 ? 'bg-danger' : u.ratio >= 0.85 ? 'bg-warning' : u.delivering ? 'bg-success' : 'bg-border-strong'
            return (
              <li key={u.id} className="min-w-0">
                <Link
                  to={path(u)}
                  data-testid={`dash-delivery-${u.id}`}
                  data-on={u.delivering ? 'true' : 'false'}
                  className={`grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-[10px] border border-border bg-surface px-2.5 py-1.5 text-xs transition hover:border-border-strong ${cols}`}
                >
                  <span className="flex min-w-0 flex-col leading-tight">
                    <span className={`truncate text-sm font-bold ${u.delivering ? 'text-text-primary' : 'text-text-secondary'}`} title={u.name}>{u.name}</span>
                    {portal === 'agency' && u.client && <span className="truncate text-xs text-text-muted" title={u.client} data-testid={`dash-delivery-client-${u.id}`}>{ar ? 'العميل: ' : 'Client: '}{u.client}</span>}
                  </span>
                  <span className="flex flex-col items-end gap-0.5 justify-self-end sm:items-start sm:justify-self-start">
                    <LiveChip on={u.delivering} ar={ar} />
                    {spendingPastBudget(u) && (
                      /* RUNNING-BEATS-BUDGET-001 — running with the recorded budget used up: an overspend, said plainly beside «شغّالة». */
                      <span className="text-xs font-bold text-danger" data-testid={`dash-delivery-over-${u.id}`}>
                        {ar ? 'خلصت الميزانية والصرف مستمر' : 'Budget used up, still spending'}
                      </span>
                    )}
                    {u.reason && u.reason !== 'running' && (
                      <span className={`text-xs font-bold ${u.reason === 'no_spend' ? 'text-text-muted' : 'text-warning'}`} data-testid={`dash-delivery-reason-${u.id}`} data-reason={u.reason}>
                        {ar ? REASON[u.reason].ar : REASON[u.reason].en}
                      </span>
                    )}
                  </span>
                  <span className="min-w-0" data-testid={`dash-delivery-platforms-cell-${u.id}`}>
                    {Object.keys(u.delivering_platforms).length > 0
                      ? <PlatformMarks platforms={rowPlatforms({ by_platform: [], delivering_platforms: u.delivering_platforms })} ar={ar} testId={`dash-delivery-platforms-${u.id}`} size={16} />
                      : <span className="text-text-muted">—</span>}
                  </span>
                  {money && (
                    /* DELIVERY-TODAY-001 — today's spend so far, with the time it was last refreshed. */
                    <span
                      className="whitespace-nowrap font-bold text-text-primary"
                      data-testid={`dash-delivery-today-${u.id}`}
                      title={u.today_as_of ? `${ar ? 'آخر تحديث' : 'Updated'} ${new Date(u.today_as_of).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Riyadh' })}` : undefined}
                    >
                      {u.today_spend === null || u.today_spend === undefined ? <span className="text-text-muted">—</span> : <Num>{f.money(u.today_spend, u.currency)}</Num>}
                      {/* TODAY-SO-FAR-001 — today's figure is «so far», not the day: the time of the last refresh is written under it. */}
                      {u.today_spend !== null && u.today_spend !== undefined && u.today_as_of && (
                        <span className="block text-xs font-normal text-text-muted" data-testid={`dash-delivery-today-asof-${u.id}`}>
                          {ar ? 'حتى ' : 'to '}<bdi dir="ltr">{new Date(u.today_as_of).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Riyadh' })}</bdi>
                        </span>
                      )}
                    </span>
                  )}
                  {money && (
                    <span className="flex min-w-0 items-center gap-1.5" title={ratio === null ? undefined : `${ar ? 'صُرف' : 'Spent'} ${Math.round((u.ratio ?? 0) * 100)}%`}>
                      {ratio !== null ? (
                        <>
                          <span className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-surface-secondary" aria-hidden>
                            <span className={`block h-full rounded-full ${tone}`} style={{ width: `${Math.round(ratio * 100)}%` }} />
                          </span>
                          <bdi dir="ltr" className="tnum shrink-0 font-bold text-text-secondary">{Math.round((u.ratio ?? 0) * 100)}%</bdi>
                        </>
                      ) : <span className="text-text-muted">—</span>}
                    </span>
                  )}
                  {money && (
                    <span
                      className={`justify-self-end whitespace-nowrap rounded-[var(--radius-pill)] px-1.5 py-0.5 text-sm font-bold ${idleWithMoney(u) ? 'bg-[var(--warning-background)] text-warning' : 'text-text-primary'}`}
                      title={idleWithMoney(u) ? (ar ? 'واقفة ولها ميزانية متبقية' : 'Stopped with budget left') : (ar ? 'المتبقي' : 'Remaining')}
                      data-testid={idleWithMoney(u) ? `dash-delivery-left-${u.id}` : undefined}
                    >
                      {u.remaining === null ? '—' : <Num>{f.money(u.remaining, u.currency)}</Num>}
                    </span>
                  )}
                </Link>
              </li>
            )
          })}
        </ul>
      </div>
      {read.length > SHOWN && (
        <button type="button" aria-expanded={all} onClick={() => setAll((v) => !v)} data-testid="dash-delivery-more" className="mt-1 w-full rounded-[10px] border border-dashed border-border py-1.5 text-xs font-bold text-text-secondary hover:bg-surface-hover">
          {all ? (ar ? 'عرض أقل' : 'Show less') : <>{ar ? 'عرض كل المشاريع' : 'Show every project'} +<Num>{f.count(read.length - SHOWN)}</Num></>}
        </button>
      )}
    </Panel>
  )
}
