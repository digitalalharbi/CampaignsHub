import type { ReactNode } from 'react'
import {
  Activity, Bell, CalendarClock, Gauge, Hash, MousePointerClick, Pause, Percent, Play, ShoppingCart, Target, TrendingDown, TrendingUp, Wallet, Zap,
} from 'lucide-react'
import { days } from '@/lib/counted'
import type { Catalog, RuleCondition } from './api'
import { OP } from './ruleCopy'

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

/** The change's colour, so «أوقف» reads red and «ارفع» reads green before a word is read. */
export function actionTone(type: string): string {
  if (type === 'pause') return 'bg-danger'
  if (type === 'budget_decrease') return 'bg-warning'
  if (type === 'budget_increase' || type === 'resume') return 'bg-success'

  return 'bg-info'
}

export function metricIcon(catalog: Catalog | undefined, key: string, size = 16): ReactNode {
  const p = { size, 'aria-hidden': true } as const
  if (/spend|budget/.test(key)) return <Wallet {...p} />
  if (/roas|change/.test(key)) return <TrendingUp {...p} />
  if (/ctr|click|cpc/.test(key)) return <MousePointerClick {...p} />
  if (/cpa|cost_per|result/.test(key)) return <Target {...p} />
  if (/conversion|purchase|order/.test(key)) return <ShoppingCart {...p} />
  const kind = catalog?.metrics.find((m) => m.key === key)?.kind
  if (kind === 'percent') return <Percent {...p} />
  if (kind === 'days') return <CalendarClock {...p} />
  if (kind === 'status') return <Activity {...p} />

  return <Hash {...p} />
}

/** «آخر يوم», «آخر 7 أيام» — the window a condition reads. */
export function lastDays(n: number, ar: boolean): string {
  if (n === 1) return ar ? 'آخر يوم' : 'last day'

  return ar ? `آخر ${days(n, 'ar')}` : `last ${days(n, 'en')}`
}

/** «> 500», «≥ 90%», «< 3×» — the bound as the rule states it, in the metric's own unit. */
export function bound(catalog: Catalog | undefined, c: RuleCondition, ar: boolean): string {
  const kind = catalog?.metrics.find((m) => m.key === c.metric)?.kind
  const v = typeof c.value === 'number' ? c.value : Number.isFinite(Number(c.value)) ? Number(c.value) : c.value
  const shown = kind === 'percent' ? `${v}%` : kind === 'ratio' ? `${v}×` : kind === 'days' && typeof v === 'number' ? days(v, ar ? 'ar' : 'en') : String(v)

  return `${OP[c.operator] ?? c.operator} ${shown}`
}

/** «وشرط آخر» · «وشرطان آخران» · «و3 شروط أخرى» — the Arabic dual is a word, never «و2». */
export function moreWords(more: number, ar: boolean): string {
  if (!ar) return more === 1 ? 'and one more condition' : `and ${more} more conditions`
  if (more === 1) return 'وشرط آخر'
  if (more === 2) return 'وشرطان آخران'

  return more <= 10 ? `و${more} شروط أخرى` : `و${more} شرطًا آخر`
}
