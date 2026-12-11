import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api/client'
import { listTasks } from '@/features/tasks/api'

/**
 * NAV-ATTENTION-001 (Owner 2026-12-11) — the rail says what waits on a person, not only where things are.
 *
 * Two live counts the product already keeps, drawn on the entries that open them: open alerts («التنبيهات», red when one is
 * critical) and the caller's late tasks («المهام»). A group that is collapsed, and the 64px strip, carry the sum of what
 * is inside so nothing waiting is ever hidden by folding the rail. Nothing is invented: a count that cannot be read draws
 * nothing, and the rail is exactly what it was without them.
 */
export type BadgeTone = 'danger' | 'warn'
export interface NavBadge { count: number; tone: BadgeTone }
export type NavBadges = Readonly<Record<string, NavBadge>>

const NavBadgesContext = createContext<NavBadges>({})

export const useNavBadge = (path: string): NavBadge | null => useContext(NavBadgesContext)[path.split('?')[0]] ?? null

/** The sum and the strongest tone over some destinations — a collapsed group's single badge. */
export function sumBadges(paths: readonly string[], badges: NavBadges): NavBadge | null {
  let count = 0
  let tone: BadgeTone = 'warn'
  for (const p of paths) {
    const b = badges[p.split('?')[0]]
    if (!b) continue
    count += b.count
    if (b.tone === 'danger') tone = 'danger'
  }

  return count > 0 ? { count, tone } : null
}

export const useNavBadges = (): NavBadges => useContext(NavBadgesContext)

const POLL = 60_000

interface AlertCounts { open?: number; open_critical?: number }

/**
 * Reads the two counts and offers them under a portal's addresses.
 *
 * `base` is the portal's own prefix — `/agency` (the default) or `/app`. Both portals open the same alerts and tasks
 * engines, so the advertiser's rail says what waits exactly as the agency's does (NAV-ATTENTION-APP-001).
 */
export function AgencyNavBadges({ children, base = '/agency' }: { children: ReactNode; base?: '/agency' | '/app' }) {
  const alerts = useQuery({
    queryKey: ['nav-badges', 'alerts'],
    queryFn: async () => {
      const res = await api.get('/alerts/events', { params: { status: 'open', per_page: 1 } })
      return ((res.data?.meta as { counts?: AlertCounts } | undefined)?.counts ?? {}) as AlertCounts
    },
    refetchInterval: POLL,
    retry: false,
    staleTime: 30_000,
  })
  const tasks = useQuery({
    queryKey: ['nav-badges', 'tasks'],
    queryFn: () => listTasks({ mine: true, perPage: 1 }),
    refetchInterval: POLL,
    retry: false,
    staleTime: 30_000,
  })

  const value = useMemo<NavBadges>(() => {
    const out: Record<string, NavBadge> = {}
    const open = Number(alerts.data?.open ?? 0)
    if (open > 0) out[`${base}/alerts`] = { count: open, tone: Number(alerts.data?.open_critical ?? 0) > 0 ? 'danger' : 'warn' }
    const overdue = Number(tasks.data?.counts?.overdue ?? 0)
    if (overdue > 0) out[`${base}/tasks`] = { count: overdue, tone: 'danger' }

    return out
  }, [alerts.data, tasks.data, base])

  return <NavBadgesContext.Provider value={value}>{children}</NavBadgesContext.Provider>
}

/** One badge, drawn the same wherever it appears. `dot` is the strip's: no room for digits, so a mark. */
export function BadgePill({ badge, dot = false, testId }: { badge: NavBadge; dot?: boolean; testId?: string }) {
  const tone = badge.tone === 'danger' ? 'bg-danger text-white' : 'bg-warning text-black'
  if (dot) return <span data-testid={testId} aria-hidden className={`absolute end-1 top-1 h-2.5 w-2.5 rounded-full ${tone}`} />

  return (
    <span data-testid={testId} aria-hidden title={String(badge.count)} className={`tnum ms-auto min-w-[1.25rem] rounded-full px-1.5 text-center text-xs font-bold leading-5 ${tone}`}>
      {badge.count > 99 ? '99+' : badge.count}
    </span>
  )
}
