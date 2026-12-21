import { AlarmClock, BellRing, CheckCircle2, OctagonAlert } from 'lucide-react'
import { BoardRing, BoardTile } from '@/components/board/Board'
import { BOARD_TONE, CHART_ROW, TILE_ROW } from '@/components/board/boardTone'
import { ProviderMark } from '@/components/ProviderMark'
import { platformLabel } from '@/lib/platforms'
import type { AlertEvent } from './api'

/**
 * ALERTS-BOARD-VISUAL-001 — the ledger drawn: four tiles that switch the list below to their queue, the status ring, and the open
 * alerts by project and by platform.
 *
 * ALERTS-ONE-PAGE-001 (Owner, 2026-12-21) — the board IS the filter. The project bars are pressed choices (a radio group): one
 * press narrows the whole page to that project (in the request, so the counts follow), «كل المشاريع» or a second press brings
 * every project back. The bars are read from the account-wide ledger, so a narrowed page can switch straight to another project.
 * The platform bars carry the platform's own mark. Nothing in a part → the part is not drawn. The tiles keep their
 * `alert-summary-*` ids.
 */
export type AlertsQueue = 'open' | 'critical' | 'snoozed' | 'resolved'

export interface ProjectRow { id: string; name: string; open: number; critical: boolean }

export function AlertsBoard({ summary, events, queue, onQueue, locale, projects, project, onProject }: {
  summary: { open: number; critical: number; snoozed: number; resolved: number }
  /** The rows of the scope being read — the platforms come from these. */
  events: AlertEvent[]
  queue: AlertsQueue
  onQueue: (q: AlertsQueue) => void
  locale: 'ar' | 'en'
  /** The open alerts of each project, over the account-wide ledger. */
  projects: ProjectRow[]
  project: string
  onProject: (id: string) => void
}) {
  const ar = locale === 'ar'
  const byPlatform = new Map<string, number>()
  for (const e of events) {
    if (e.status !== 'open') continue
    for (const p of e.platforms ?? []) byPlatform.set(p, (byPlatform.get(p) ?? 0) + 1)
  }
  const platforms = [...byPlatform].sort((a, b) => b[1] - a[1]).slice(0, 6)
  const maxPlatform = platforms[0]?.[1] ?? 0
  const rows = projects.filter((p) => p.open > 0).sort((a, b) => b.open - a.open)
  const openAll = rows.reduce((n, p) => n + p.open, 0)
  const shownRows = rows.slice(0, 5)
  // The project chosen stays a choice on the board even when it has no open alert left.
  const chosen = project !== 'all' && !shownRows.some((p) => p.id === project) ? projects.find((p) => p.id === project) : undefined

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

        {(rows.length > 0 || project !== 'all') && (
          <section className="min-w-0 rounded-2xl border border-border bg-surface p-4" data-testid="alerts-by-project">
            <h3 className="mb-3 text-sm font-bold text-text-primary">{ar ? 'المفتوحة حسب المشروع' : 'Open by project'}</h3>
            <div role="radiogroup" aria-label={ar ? 'المشروع' : 'Project'} data-testid="alerts-project" className="flex flex-col gap-1.5">
              <ProjectBar id="all" label={ar ? 'كل المشاريع' : 'All projects'} n={openAll} max={openAll} on={project === 'all'} tone="muted" onPick={onProject} />
              {[...shownRows, ...(chosen ? [chosen] : [])].map((p) => (
                <ProjectBar key={p.id} id={p.id} label={p.name} n={p.open} max={openAll || 1} on={project === p.id} tone={p.critical ? 'danger' : 'warning'}
                  onPick={(id) => onProject(project === id ? 'all' : id)} />
              ))}
            </div>
          </section>
        )}

        {platforms.length > 0 && (
          <section className="min-w-0 rounded-2xl border border-border bg-surface p-4" data-testid="alerts-by-platform">
            <h3 className="mb-3 text-sm font-bold text-text-primary">{ar ? 'المفتوحة حسب المنصة' : 'Open by platform'}</h3>
            <ul className="flex flex-col gap-2.5">
              {platforms.map(([p, n]) => (
                <li key={p} className="flex items-center gap-2" data-testid={`alerts-platform-${p}`}>
                  <ProviderMark provider={p} size={18} />
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-semibold text-text-primary">{platformLabel(p, ar)}</span>
                      <b className="tnum text-danger">{n}</b>
                    </span>
                    <span className="h-2 rounded-full bg-surface-secondary">
                      <span className="block h-2 rounded-full bg-danger" style={{ width: `${Math.max(6, Math.round((100 * n) / (maxPlatform || 1)))}%` }} />
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  )
}

/** One project as a pressed choice: its name, its open alerts, and a bar against every project's. */
function ProjectBar({ id, label, n, max, on, tone, onPick }: { id: string; label: string; n: number; max: number; on: boolean; tone: 'danger' | 'warning' | 'muted'; onPick: (id: string) => void }) {
  const t = BOARD_TONE[tone]

  return (
    <button type="button" role="radio" aria-checked={on} data-value={id} title={label} onClick={() => onPick(id)}
      className={`flex w-full flex-col gap-1 rounded-lg px-2 py-1 text-start transition-colors ${on ? 'bg-brand-500/10 ring-1 ring-brand-500' : 'hover:bg-surface-hover'}`}>
      <span className="flex w-full items-center justify-between gap-2 text-xs">
        <span className={`truncate ${on ? 'font-bold text-text-primary' : 'font-semibold text-text-primary'}`}>{label}</span>
        <b className={`tnum shrink-0 ${t.text}`}>{n}</b>
      </span>
      <span className="h-2 w-full rounded-full bg-surface-secondary">
        <span className={`block h-2 rounded-full ${t.bar}`} style={{ width: `${max > 0 ? Math.max(6, Math.round((100 * n) / max)) : 0}%` }} />
      </span>
    </button>
  )
}
