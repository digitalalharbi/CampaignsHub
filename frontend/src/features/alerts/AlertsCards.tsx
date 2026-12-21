import { useEffect, useRef, useState } from 'react'
import { Pager } from '@/components/fit/Pager'
import type { AlertEvent } from './api'
import { AlertCard } from './AlertCard'
import type { Copy } from './alertWords'

/**
 * ALERTS-CARDS-001 (Owner, 2026-12-21) — the alerts as cards in two columns, as the automation board draws its rules: one card
 * is one alert, «ماذا حدث → المطلوب» in the same place on every card. An odd last card takes the whole row, so no row ends in an
 * empty cell. Ten a page. Supersedes the table of ALERTS-ONE-PAGE-001.
 */
const PAGE = 10

export function AlertsCards({ events, c, locale, resolvedQueue, projectLabel, focusId, onOpen, onResolve, onSnooze, onTask, tasked, busy }: {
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
  const focusRef = useRef<HTMLElement | null>(null)
  useEffect(() => { setPage(1) }, [events.length])
  useEffect(() => { focusRef.current?.scrollIntoView?.({ block: 'center' }) }, [focusId])

  return (
    <div className="flex flex-col gap-3">
      <div className="grid auto-rows-fr grid-cols-1 gap-3 lg:grid-cols-2 lg:[&>*:last-child:nth-child(odd)]:col-span-2" data-testid="alerts-cards">
        {shown.map((e) => {
          const focused = e.id === focusId
          return (
            <AlertCard
              key={e.id}
              ref={focused ? focusRef : undefined}
              e={e}
              c={c}
              locale={locale}
              closed={resolvedQueue || e.status === 'resolved'}
              focused={focused}
              projectLabel={projectLabel(e)}
              onOpen={() => onOpen(e.id)}
              onResolve={() => onResolve(e.id)}
              onSnooze={(m) => onSnooze(e.id, m)}
              onTask={() => onTask(e)}
              tasked={tasked[e.id] ?? false}
              busy={busy}
            />
          )
        })}
      </div>
      <Pager page={current} pages={pages} onPage={setPage} total={events.length} ar={ar} testid="alerts-pager" hideWhenSingle compact />
    </div>
  )
}
