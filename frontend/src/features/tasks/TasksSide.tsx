import { CheckCircle2 } from 'lucide-react'
import { BoardBars, BoardRing, type RingPart } from '@/components/board/Board'
import type { BoardTone } from '@/components/board/boardTone'
import { Num } from '@/components/ui/Num'
import type { TaskBoardData } from './api'

/** The source words the cards use (TaskOrigin), so the ring and the cards say the same thing. */
const SOURCE: Record<string, { ar: string; en: string; tone: BoardTone }> = {
  alert: { ar: 'من التنبيهات', en: 'From alerts', tone: 'warning' },
  delivery: { ar: 'من التسليم', en: 'From delivery', tone: 'blue' },
  // TASKS-SOURCE-WORDS-001 — the server counts a task by its own `meta.source`; a weekly pack writes `delivery_pack`.
  delivery_pack: { ar: 'من التسليم', en: 'From delivery', tone: 'blue' },
  funding: { ar: 'من الميزانيات', en: 'From budgets', tone: 'warning' },
  agents: { ar: 'من الوكلاء', en: 'From the agents', tone: 'info' },
  requests: { ar: 'من طلب', en: 'From a request', tone: 'success' },
  rule: { ar: 'من قاعدة', en: 'From a rule', tone: 'info' },
  request: { ar: 'من طلب', en: 'From a request', tone: 'success' },
  manual: { ar: 'يدوية', en: 'Manual', tone: 'muted' },
}

/**
 * OPS-V2-TASKS-SIDE-001 — the side board of the approved tasks design («تصور مركز العمليات», «بسيط ومتوازن»): where the open
 * tasks came from, how many each person holds, and what was closed today. Beside the cards on a wide screen (xl), under them as
 * one band below that, so no part stretches across the page with empty space around it. Counted by the server over the page's
 * filters (`meta.board`); an older server sends none and nothing is drawn.
 */
export function TasksSide({ board, ar }: { board: TaskBoardData; ar: boolean }) {
  const parts: RingPart[] = Object.entries(board.sources).map(([kind, n]) => {
    const s = SOURCE[kind]

    // A source this page has no words for reads «من النظام», never its code.
    return { key: kind, label: s ? (ar ? s.ar : s.en) : (ar ? 'من النظام' : 'From the system'), n, tone: s?.tone ?? 'info' }
  })
  const first = parts[0]

  return (
    <aside aria-label={ar ? 'ملخص المهام' : 'Tasks summary'} className="@container min-w-0" data-testid="tasks-side">
      <div className="grid gap-3 @2xl:grid-cols-3">
        {first && (
          <BoardRing testId="tasks-side-sources" title={ar ? 'مصدر المهام المفتوحة' : 'Where the open tasks came from'}
            centerLabel={first.label} parts={parts} />
        )}
        <BoardBars testId="tasks-side-owners" title={ar ? 'لكل مسؤول' : 'Per person'} rows={board.owners.map((o) => ({
          id: String(o.id ?? 'none'),
          label: o.name ?? (ar ? 'بلا مسؤول' : 'Unassigned'),
          value: o.n,
          tone: o.id === null ? 'muted' : 'info',
        }))} />
        <section data-testid="tasks-side-closed" className="flex min-w-0 flex-col gap-2 rounded-2xl border border-border bg-surface p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-text-primary">{ar ? 'أُغلقت اليوم' : 'Closed today'}</h3>
            <Num className={`tnum text-2xl font-bold ${board.closed_today.n > 0 ? 'text-success' : 'text-text-muted'}`}>{board.closed_today.n}</Num>
          </div>
          <ul className="flex flex-col gap-1.5">
            {board.closed_today.items.map((x) => (
              <li key={x.id} className="flex min-h-9 min-w-0 items-center gap-2 rounded-lg bg-success-soft px-2.5 text-xs font-semibold" data-testid={`tasks-side-closed-${x.id}`}>
                <CheckCircle2 size={13} aria-hidden className="shrink-0 text-success" />
                <span className="min-w-0 flex-1 truncate text-text-primary" title={x.title} dir="auto">{x.title}</span>
                {x.holder && <span className="max-w-[40%] shrink-0 truncate text-success" title={x.holder}>{x.holder}</span>}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </aside>
  )
}
