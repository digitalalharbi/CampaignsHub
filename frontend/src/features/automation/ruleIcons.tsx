import type { ReactNode } from 'react'
import { Bell, Gauge, Pause, Play, TrendingDown, TrendingUp, Zap } from 'lucide-react'

/** OPS-V2-AUTOMATION-BOARD-001 — the change a rule asks for, as one icon: the card's «إذن» block and the ready rules share it. */
export function actionIcon(type: string, size = 18): ReactNode {
  const p = { size, 'aria-hidden': true } as const
  if (type === 'pause') return <Pause {...p} />
  if (type === 'resume') return <Play {...p} />
  if (type === 'budget_decrease') return <TrendingDown {...p} />
  if (type === 'budget_increase') return <TrendingUp {...p} />
  if (type === 'notify') return <Bell {...p} />
  if (type === 'bid_adjust') return <Gauge {...p} />

  return <Zap {...p} />
}
