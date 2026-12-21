import type { ReactNode } from 'react'
import { Bell, Plug, TrendingDown, TrendingUp, Users, Wallet } from 'lucide-react'
import type { AlertCategory } from './alertTaxonomy'
import type { AlertFigure } from './alertFigure'

/** ALERTS-CARDS-001 — an alert's kind as one icon, shared by the alert cards and the alert-rule cards. */
export function categoryIcon(k: AlertCategory, figure: AlertFigure | null = null, size = 16): ReactNode {
  const p = { size, 'aria-hidden': true } as const
  if (k === 'budget') return <Wallet {...p} />
  if (k === 'data') return <Plug {...p} />
  if (k === 'follow_up') return <Users {...p} />
  if (k === 'performance') return figure?.kind === 'change' && figure.now > figure.before ? <TrendingUp {...p} /> : <TrendingDown {...p} />

  return <Bell {...p} />
}
