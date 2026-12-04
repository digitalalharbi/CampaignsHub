import type { LevelPlan, Objective, Platform, Range } from './engine'

/**
 * BUDGET-PLANNER-ONE-TABLE-001 — two goals read as ONE table, one row per platform.
 *
 * Every goal buys impressions and clicks from its budget, so those columns are shared and summed across the goals.
 * Only a goal whose result is something else — orders, leads, installs, followers — adds a column of its own; awareness,
 * traffic and the offline branches path are impressions and clicks and add none.
 */

/** A goal whose outcome is not already the impressions or clicks column. */
export function needsResultColumn(o: Objective): boolean {
  return o !== 'awareness' && o !== 'traffic' && o !== 'branches'
}

export interface GoalColumn {
  objective: Objective
  /** This goal's own spend, so its cost per result is never diluted by the other goal's money. */
  budget: number
  results: Range
}

export interface CombinedRow {
  platform: Platform
  budget: number
  impressions: number
  clicks: number
  /** Per result goal, in the order of `columns`: that platform's own spend on the goal and its expected result. */
  cells: { budget: number; results: Range }[]
}

export interface Combined {
  rows: CombinedRow[]
  columns: GoalColumn[]
  budget: number
  impressions: number
  clicks: number
}

export function combineGoals(entries: { objective: Objective; plan: LevelPlan }[]): Combined {
  const order: Platform[] = []
  for (const e of entries) for (const r of e.plan.platforms) if (!order.includes(r.platform)) order.push(r.platform)
  const resultGoals = entries.filter((e) => needsResultColumn(e.objective))
  const rows: CombinedRow[] = order.map((platform) => {
    let budget = 0
    let impressions = 0
    let clicks = 0
    for (const e of entries) {
      const r = e.plan.platforms.find((x) => x.platform === platform)
      if (!r) continue
      budget += r.budget
      impressions += r.impressions
      clicks += r.clicks
    }
    const cells = resultGoals.map((e) => {
      const r = e.plan.platforms.find((x) => x.platform === platform)
      return { budget: r?.budget ?? 0, results: r?.results ?? { low: 0, base: 0, high: 0 } }
    })
    return { platform, budget, impressions, clicks, cells }
  })
  return {
    rows,
    columns: resultGoals.map((e) => ({ objective: e.objective, budget: e.plan.budget, results: e.plan.results })),
    budget: rows.reduce((x, r) => x + r.budget, 0),
    impressions: rows.reduce((x, r) => x + r.impressions, 0),
    clicks: rows.reduce((x, r) => x + r.clicks, 0),
  }
}
