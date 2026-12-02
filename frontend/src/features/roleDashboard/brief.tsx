import { useQuery } from '@tanstack/react-query'
import { BriefBoard } from '@/features/notifications/BriefBoard'
import { getBrief } from '@/features/notifications/followupApi'
import { useCopy } from '@/features/notifications/centerCopy'
import { useFollowupTasks } from '@/features/notifications/useFollowupTasks'
import { useSectionAllowed } from '@/lib/accessSections'
import { useAgencyClient } from '@/stores/agencyClient'
import { useProject } from '@/stores/project'
import { scopeBrief } from './briefScope'
import { Panel } from './parts'
import { FinanceBrief } from './FinanceBrief'

/**
 * HOME-BRIEF-001 — Owner 2026-12-02 («ضيفها ضمن داشبورد إدارة المشاريع بالرئيسية»): the morning brief, drawn exactly as on
 * «المتابعة» (`BriefBoard`: tiles, the follow-up ring, budget gauges, days-late bars), on the project manager's Home.
 *
 * - It is the member's own latest brief (the server builds it from his own projects only, money only with `money.view`).
 * - Nothing to show — no brief yet, the plan has no brief, or the read failed — draws nothing: Home never carries an empty box.
 * - The heading opens «المتابعة» only for a member who may open that page; for the others the board is read-only.
 * - Each part follows the member's own permissions (`scopeBrief`); the finance Home keeps the budget parts only.
 */
export function HomeBrief({ portal, focus = 'all' }: { portal: 'agency' | 'app'; focus?: 'all' | 'money' }) {
  const c = useCopy()
  const allowed = useSectionAllowed()
  // HOME-BRIEF-SCOPE-001 — Owner 2026-12-03: the client and project chosen on Home narrow the brief too, as every other box.
  const clientId = useAgencyClient((st) => st.currentClientId)
  const projectId = useProject((st) => st.currentProjectId)
  const client = portal === 'agency' ? clientId : null
  const project = portal === 'agency' && client ? projectId : null
  const scopedTo = client !== null || project !== null
  const brief = useQuery({ queryKey: ['followup', 'brief', 'latest', client, project], queryFn: () => getBrief(undefined, { client, project }), retry: false, staleTime: 60_000 })
  const tasks = useFollowupTasks('open', focus === 'all')
  const raw = brief.data?.brief ?? null
  if (!raw) return null
  const to = `/${portal}/followup`
  const scoped = scopeBrief(raw, (path) => allowed(`/${portal}${path}`), focus)
  const s = scoped.brief.sections
  // Nothing left that this member may see: no box at all.
  if (s.tasks.count + s.budgets_ending.length + s.no_budget.length + s.recommendations + s.problems.length === 0) return null

  return (
    <Panel testId="dash-panel-brief" title={c('brief_title')} to={allowed(to) ? to : undefined}>
      {/* FINANCE-BRIEF-CLEAR-001 — finance reads what it must do, row by row, not the follow-up charts. */}
      {focus === 'money'
        ? <FinanceBrief brief={scoped.brief} portal={portal} />
        : <BriefBoard brief={scoped.brief} counts={scoped.status && !scopedTo ? tasks.data?.counts ?? null : null} />}
    </Panel>
  )
}
