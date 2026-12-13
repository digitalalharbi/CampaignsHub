import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { listProposals, type Proposal } from '@/features/agents/api'
import { violationText } from '@/features/agents/proposalCopy'
import { listFailedActions, type RuleActionRow } from '@/features/automation/api'
import { ProjectChooser } from '@/features/projects/ProjectChooser'
import { usePortalPath } from '@/app/portalPath'
import { PageIntro } from '@/components/ui/PageIntro'
import { Card } from '@/components/ui/Card'
import { EmptyState, Skeleton } from '@/components/ui/States'
import { toApiError } from '@/lib/api/client'
import { fmtDateTime } from '@/lib/datetime'
import { platformLabel } from '@/lib/platforms'
import { useProject } from '@/stores/project'
import { useUi } from '@/stores/ui'

/**
 * OPS-FAILED-QUEUE-001 — every change that did not happen on a platform, in one list.
 *
 * Reads the two records that already exist (the rules' action history and the approval requests); nothing is retried from
 * here — each row opens the page that owns it, where the same checks and approval apply.
 */
interface Row { key: string; at: string | null; provider: string; what: string; why: string; to: '/automation' | '/agents/approvals' }

const STOPPED = new Set(['failed', 'blocked'])

const fromProposal = (p: Proposal, ar: boolean): Row => ({
  key: `proposal-${p.id}`,
  at: p.executed_at ?? p.decided_at ?? p.created_at,
  provider: p.provider,
  what: p.target?.name ?? p.target_external_id,
  why: [p.decision_note, ...p.violations.map((v) => violationText(v, ar))].filter(Boolean).join(' · '),
  to: '/agents/approvals',
})

const fromRule = (a: RuleActionRow): Row => ({
  key: `rule-${a.id}`,
  at: a.at,
  provider: a.provider,
  what: a.target,
  why: [a.rule, a.note].filter(Boolean).join(' · '),
  to: '/automation',
})

export function FailedActionsPage() {
  const ar = useUi((s) => s.locale) === 'ar'
  const projectId = useProject((s) => s.currentProjectId)
  const title = ar ? 'ما تنفّذ' : 'Not done'
  const purpose = ar ? 'تغييرات ما وصلت للمنصة، وسببها.' : 'Changes that did not reach the platform, and why.'

  if (!projectId) return <div className="space-y-6"><PageIntro title={title} purpose={purpose} /><ProjectChooser purpose="recommendations" /></div>

  return <ProjectFailures key={projectId} projectId={projectId} ar={ar} title={title} purpose={purpose} />
}

function ProjectFailures({ projectId, ar, title, purpose }: { projectId: string; ar: boolean; title: string; purpose: string }) {
  const to = usePortalPath()
  const actions = useQuery({ queryKey: ['failed-actions', projectId, 'rules'], queryFn: () => listFailedActions(projectId), retry: false })
  const proposals = useQuery({ queryKey: ['failed-actions', projectId, 'proposals'], queryFn: () => listProposals(projectId), retry: false })
  const loading = actions.isLoading || proposals.isLoading
  const error = actions.error ?? proposals.error

  const rows: Row[] = [
    ...(actions.data?.actions ?? []).filter((a) => STOPPED.has(a.status)).map(fromRule),
    ...(proposals.data?.proposals ?? []).filter((p) => STOPPED.has(p.status)).map((p) => fromProposal(p, ar)),
  ].sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''))

  return (
    <div className="space-y-4" data-testid="failed-actions-page">
      <PageIntro title={title} purpose={purpose} />
      {loading && <Skeleton className="h-32" />}
      {/* A list that could not be read is said, never shown as «nothing failed». */}
      {error !== null && <p role="alert" className="text-sm text-danger">{toApiError(error).message}</p>}
      {!loading && error === null && rows.length === 0 && <EmptyState title={ar ? 'ما فيه شي متعثّر' : 'Nothing is stuck'} />}
      {rows.length > 0 && (
        <Card>
          <ul className="divide-y divide-border">
            {rows.map((r) => (
              <li key={r.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm" data-testid="failed-action">
                <span className="font-bold text-text-primary" dir="auto">{r.what}</span>
                <span className="text-xs text-text-muted">{platformLabel(r.provider, ar)}</span>
                {r.at !== null && <span className="tnum text-xs text-text-muted">{fmtDateTime(r.at)}</span>}
                <span className="min-w-0 basis-full break-words text-xs text-text-secondary">{r.why === '' ? (ar ? 'بدون سبب مسجّل' : 'No reason recorded') : r.why}</span>
                <Link to={to(r.to)} className="text-xs font-semibold text-brand-700 hover:underline">{ar ? 'افتح' : 'Open'}</Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  )
}
