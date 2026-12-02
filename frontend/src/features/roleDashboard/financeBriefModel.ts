import type { Brief } from '@/features/notifications/followupApi'
import { daysLate } from '@/features/notifications/briefDates'

/**
 * FINANCE-BRIEF-CLEAR-001 — Owner 2026-12-02 on the finance Home: «ما فهمت منه شيء … وش مطلوب وش تحتاج». The finance brief
 * is one list of what finance must do, one row per project, each row naming its action:
 * - `set`   — no budget recorded for the period → «سجّل ميزانية»;
 * - `renew` — the recorded budget runs out within days → «جدّد الميزانية».
 * The urgency is a number of days: late (`late` > 0, red) or left before it runs out (`left`, amber; 0 = today, red).
 * A project that is both is one row, its most urgent action first (set beats renew). Late first, then the fewest days left.
 */
export type FinanceAction = 'set' | 'renew'
export interface FinanceRow { projectId: string; name: string; action: FinanceAction; late: number; left: number | null; since: string | null; until: string | null }

export function financeRows(brief: Brief): FinanceRow[] {
  const s = brief.sections
  const rows = new Map<string, FinanceRow>()
  const put = (r: FinanceRow) => {
    const had = rows.get(r.projectId)
    if (!had) { rows.set(r.projectId, r); return }
    rows.set(r.projectId, {
      ...had,
      name: had.name || r.name,
      action: had.action === 'set' || r.action === 'set' ? 'set' : 'renew',
      late: Math.max(had.late, r.late),
      left: had.left ?? r.left,
      since: had.since ?? r.since,
      until: had.until ?? r.until,
    })
  }

  for (const t of s.tasks.items) {
    if ((t.kind !== 'set_budget' && t.kind !== 'renew_budget') || !t.project_id) continue
    put({ projectId: t.project_id, name: t.project_name ?? '', action: t.kind === 'set_budget' ? 'set' : 'renew', late: daysLate(t.due_on, brief.date), left: null, since: t.due_on, until: null })
  }
  for (const p of s.no_budget) put({ projectId: p.project_id, name: p.project_name, action: 'set', late: 0, left: null, since: null, until: null })
  for (const b of s.budgets_ending) put({ projectId: b.project_id, name: b.project_name, action: 'renew', late: 0, left: Math.max(0, b.days), since: null, until: b.until })

  const urgency = (r: FinanceRow) => (r.late > 0 ? 1000 + r.late : 100 - (r.left ?? 50))

  return [...rows.values()].sort((a, b) => urgency(b) - urgency(a))
}
