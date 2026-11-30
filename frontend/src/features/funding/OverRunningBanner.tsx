import { AlertOctagon } from 'lucide-react'
import { ProviderMark } from '@/components/ProviderMark'
import type { BudgetRow } from './fundingApi'
import { L } from './labels'
import { Money } from './money'

/**
 * BUDGET-STRICT-ALERT-001 — the red band at the top of the board: every budget past its tolerance while its campaigns still
 * spend, as a chip with the negative figure and the platforms still delivering. Always shown while one exists; pressing a chip
 * opens that budget. Nothing to read but names, marks and numbers.
 */
export function OverRunningBanner({ rows, onOpen, ar }: { rows: BudgetRow[]; onOpen: (projectId: string) => void; ar: boolean }) {
  const hot = rows.filter((r) => r.over_running).sort((a, b) => (a.remaining ?? 0) - (b.remaining ?? 0))
  if (hot.length === 0) return null

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2 rounded-xl border border-danger bg-danger/10 px-3 py-2" role="alert" data-testid="over-running-banner">
      <span className="flex shrink-0 items-center gap-1.5 text-sm font-extrabold text-danger">
        <AlertOctagon className="h-5 w-5 animate-pulse" aria-hidden />
        {ar ? L.overRunning.ar : L.overRunning.en}
        <bdi dir="ltr" className="tnum">{hot.length}</bdi>
      </span>
      {hot.map((r) => (
        <button
          key={r.project_id}
          type="button"
          onClick={() => onOpen(r.project_id)}
          className="inline-flex min-w-0 items-center gap-1.5 rounded-lg bg-surface px-2 py-1 text-xs font-bold text-text-primary ring-1 ring-danger/40 hover:ring-danger"
          data-testid={`over-running-chip-${r.project_id}`}
        >
          <span className="max-w-[10rem] truncate">{r.client_name}</span>
          <Money n={r.remaining} currency="SAR" className="text-danger" />
          <span className="flex items-center gap-0.5">
            {Object.entries(r.delivering_platforms ?? {}).filter(([, on]) => on).map(([p]) => <ProviderMark key={p} provider={p} size={14} />)}
          </span>
        </button>
      ))}
    </div>
  )
}
