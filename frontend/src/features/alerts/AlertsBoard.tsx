import { AlarmClock, BellRing, CheckCircle2, OctagonAlert } from 'lucide-react'
import { BoardBars, BoardRing, BoardTile, type BarRow } from '@/components/board/Board'
import { CHART_ROW, TILE_ROW, type BoardTone } from '@/components/board/boardTone'
import type { AlertEvent } from './api'
import { alertCategory, alertCategoryLabel, type AlertCategory } from './alertTaxonomy'

/**
 * ALERTS-BOARD-VISUAL-001 — Owner 2026-12-02 («طوّر بنفس الفكرة بالضبط … التنبيهات»): the alerts ledger drawn like the
 * morning brief, above the list it filters.
 *
 * - Four tiles from the ledger-wide counts (never the capped page): open, critical, snoozed, closed. Each is a button that
 *   switches the list below to its own queue (critical = open + critical), and shows which one is chosen.
 * - A ring of the whole ledger: closed / open / snoozed, the closed share in its middle.
 * - Open alerts by kind (budget, performance, data, follow-up) and by project, as bars — read from the alerts the page
 *   holds, which the server sends open first.
 * Nothing in a part → the part is not drawn. The tiles keep the `alert-summary-*` ids the page always had.
 */
const CAT_TONE: Record<AlertCategory, BoardTone> = { budget: 'warning', performance: 'danger', data: 'info', follow_up: 'info', other: 'muted' }

export type AlertsQueue = 'open' | 'critical' | 'snoozed' | 'resolved'

export function AlertsBoard({ summary, events, queue, onQueue, locale, projectOf }: {
  summary: { open: number; critical: number; snoozed: number; resolved: number }
  events: AlertEvent[]
  queue: AlertsQueue
  onQueue: (q: AlertsQueue) => void
  locale: 'ar' | 'en'
  projectOf: (e: AlertEvent) => string | null
}) {
  const ar = locale === 'ar'
  const open = events.filter((e) => e.status === 'open')
  const byKind = new Map<AlertCategory, number>()
  const byProject = new Map<string, { n: number; critical: boolean }>()
  for (const e of open) {
    const k = alertCategory(e.type)
    byKind.set(k, (byKind.get(k) ?? 0) + 1)
    const name = projectOf(e)
    if (name) {
      const row = byProject.get(name) ?? { n: 0, critical: false }
      byProject.set(name, { n: row.n + 1, critical: row.critical || e.severity === 'critical' })
    }
  }
  const kinds: BarRow[] = [...byKind].map(([k, n]) => ({ id: k, label: alertCategoryLabel(k, locale), value: n, tone: CAT_TONE[k] }))
  const projects: BarRow[] = [...byProject].map(([name, r]) => ({ id: name, label: name, value: r.n, tone: r.critical ? 'danger' : 'warning' }))

  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="alerts-board">
      <div className={TILE_ROW}>
        <BoardTile testId="alert-summary-open" label={ar ? 'مفتوحة' : 'Open'} n={summary.open} tone={summary.open > 0 ? 'danger' : 'success'} icon={<BellRing size={18} />}
          onClick={() => onQueue('open')} active={queue === 'open'} />
        <BoardTile testId="alert-summary-critical" label={ar ? 'حرجة' : 'Critical'} n={summary.critical} tone="danger" icon={<OctagonAlert size={18} />}
          onClick={() => onQueue('critical')} active={queue === 'critical'} />
        <BoardTile testId="alert-summary-snoozed" label={ar ? 'مؤجلة' : 'Snoozed'} n={summary.snoozed} tone="warning" icon={<AlarmClock size={18} />}
          onClick={() => onQueue('snoozed')} active={queue === 'snoozed'} />
        <BoardTile testId="alert-summary-resolved" label={ar ? 'مغلقة' : 'Closed'} n={summary.resolved} tone="success" icon={<CheckCircle2 size={18} />}
          onClick={() => onQueue('resolved')} active={queue === 'resolved'} />
      </div>
      <div className={CHART_ROW}>
        <BoardRing testId="alerts-ring" title={ar ? 'حالة التنبيهات' : 'Alert status'} centerLabel={ar ? 'مغلقة' : 'closed'} parts={[
          { key: 'resolved', label: ar ? 'مغلقة' : 'Closed', n: summary.resolved, tone: 'success' },
          { key: 'open', label: ar ? 'مفتوحة' : 'Open', n: summary.open, tone: 'danger' },
          { key: 'snoozed', label: ar ? 'مؤجلة' : 'Snoozed', n: summary.snoozed, tone: 'warning' },
        ]} />
        <BoardBars testId="alerts-by-kind" title={ar ? 'المفتوحة حسب النوع' : 'Open by kind'} rows={kinds} />
        <BoardBars testId="alerts-by-project" title={ar ? 'المفتوحة حسب المشروع' : 'Open by project'} rows={projects} />
      </div>
    </div>
  )
}
