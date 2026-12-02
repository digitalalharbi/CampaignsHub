import type { Brief, TaskKind } from '@/features/notifications/followupApi'

/**
 * HOME-BRIEF-001 — the brief on Home follows the member's own permissions (Owner 2026-12-02: «لكن وفق صلاحياتهم»).
 *
 * The server already builds each person's brief from his own projects only, and money only with `money.view`. On top of
 * that, Home draws a part only when the member may open the page that part leads to (DASH-BY-PERMISSION-001): budgets →
 * «الميزانيات», recommendations → approvals, data problems → integrations, external messages → workspace settings, and a
 * task only when the page of its kind is open to him. The follow-up ring counts every kind, so it shows only to a member who
 * may open «المتابعة».
 *
 * `money` (the finance Home) keeps the budget parts only — budgets nearing their end, projects with no budget and the budget
 * follow-ups — whoever is looking (FINANCE-HOME-SCOPE-001: the finance page shows finance only).
 */
const KIND_PAGE: Record<TaskKind, string> = {
  renew_budget: '/budgets',
  set_budget: '/budgets',
  relink_platform: '/integrations',
  review_held_message: '/settings/workspace',
  decide_recommendation: '/agents/approvals',
}
const MONEY_KINDS: readonly TaskKind[] = ['renew_budget', 'set_budget']

export function scopeBrief(brief: Brief, may: (path: string) => boolean, focus: 'all' | 'money'): { brief: Brief; status: boolean } {
  const s = brief.sections
  const money = focus === 'money'
  const budgets = may('/budgets')
  const items = s.tasks.items.filter((t) => may(KIND_PAGE[t.kind] ?? '/followup') && (!money || MONEY_KINDS.includes(t.kind)))
  const allTasks = items.length === s.tasks.items.length && s.tasks.count >= items.length

  return {
    brief: {
      ...brief,
      sections: {
        tasks: { count: allTasks ? s.tasks.count : items.length, items },
        budgets_ending: budgets ? s.budgets_ending : [],
        no_budget: budgets ? s.no_budget : [],
        recommendations: !money && may('/agents/approvals') ? s.recommendations : 0,
        problems: !money && may('/integrations') ? s.problems : [],
        external_yesterday: !money && may('/settings/workspace') ? s.external_yesterday : { sent: 0, held: 0, unsubscribed: 0 },
      },
    },
    status: !money && may('/followup'),
  }
}
