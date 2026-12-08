import { OpsHubBar } from '@/features/ops/OpsHubBar'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Ban, Check, CheckCheck, Hourglass, Image as AdIcon, Layers, Megaphone, Pause, Pencil, Play, Settings2, ShieldCheck, Wallet, X } from 'lucide-react'
import { BoardBars, BoardRing, BoardTile } from '@/components/board/Board'
import { CHART_ROW, TILE_ROW } from '@/components/board/boardTone'
import { platformLabel } from '@/lib/platforms'
import { ProviderMark } from '@/components/ProviderMark'
import { decideProposal, listProposals, type Proposal } from './api'
import { STATUS_WORDS, VERIFICATION_WORDS, actionText, plainReason, splitReason, violationText } from './proposalCopy'
import { AutonomyCard } from './AutonomyCard'
import { Badge } from '@/components/ui/Badge'
import { EmptyState, Skeleton } from '@/components/ui/States'
import { PageIntro } from '@/components/ui/PageIntro'
import { ProjectChooser } from '@/features/projects/ProjectChooser'
import { toApiError } from '@/lib/api/client'
import { usePortalPath } from '@/app/portalPath'
import { useAuth } from '@/stores/auth'
import { useProject } from '@/stores/project'
import { useUi } from '@/stores/ui'

/**
 * AGENTS-APPROVAL-GATEWAY-001 — «what an agent wants done», and who said yes.
 *
 * The queue shows every request with its reason, the rule that stopped it (if one did) and what happened
 * after a decision. The buttons only ASK: the server decides whether a change may go ahead, re-checks the
 * rules at that moment, and reports `blocked` when an action's platform is not enabled — so «approved»
 * is never shown for something that was not carried out.
 */
export function ApprovalsPage() {
  const ar = useUi((s) => s.locale) === 'ar'
  const { currentProjectId } = useProject()
  const portalTo = usePortalPath()
  const qc = useQueryClient()
  const [filter, setFilter] = useState<'all' | 'waiting' | 'done' | 'stopped'>('all')
  const canDecide = useAuth((s) => s.hasPermission('campaigns.pause') || s.hasPermission('campaigns.budget.change'))

  const query = useQuery({
    queryKey: ['agent-proposals', currentProjectId],
    queryFn: () => listProposals(currentProjectId!),
    enabled: Boolean(currentProjectId),
    retry: false,
  })

  const decide = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'approve' | 'reject' }) => decideProposal(currentProjectId!, id, decision),
    onSettled: () => void qc.invalidateQueries({ queryKey: ['agent-proposals'] }),
  })

  const title = ar ? 'طلبات الموافقة' : 'Approvals'
  const purpose = ar
    ? 'ما يريد الوكلاء تغييره في الحملات — لا يُنفَّذ شيء قبل موافقة شخص مخوَّل، وتُعاد فحص القواعد لحظة القرار.'
    : 'What agents want changed in campaigns — nothing runs before an authorised person approves, and the rules are checked again at the moment of decision.'

  if (!currentProjectId) {
    return (
      <div className="space-y-6">
        <PageIntro title={title} purpose={purpose} />
        <OpsHubBar />
        <ProjectChooser purpose="recommendations" />
      </div>
    )
  }

  const all = query.data?.proposals ?? []
  const waiting = all.filter((r) => r.status === 'pending')
  const done = all.filter((r) => r.status === 'executed')
  const stopped = all.filter((r) => ['blocked', 'failed', 'rejected', 'expired'].includes(r.status))
  /* The waiting ones lead; the rest keep the server's newest-first order. */
  const ordered = [...waiting, ...all.filter((r) => r.status !== 'pending')]
  const rows = filter === 'all' ? ordered : filter === 'waiting' ? waiting : filter === 'done' ? done : stopped
  const byPlatform = Object.values(all.reduce<Record<string, { id: string; label: string; n: number }>>((acc, r) => {
    acc[r.provider] ??= { id: r.provider, label: platformLabel(r.provider, ar), n: 0 }
    acc[r.provider].n += 1
    return acc
  }, {})).sort((x, y) => y.n - x.n)
  const failure = decide.isError ? toApiError(decide.error).message : null

  return (
    <div className="space-y-4" data-testid="approvals-page">
      <PageIntro
        title={title}
        purpose={purpose}
        badges={waiting.length > 0 ? <Badge tone="warning">{ar ? `بانتظار القرار: ${waiting.length}` : `Waiting: ${waiting.length}`}</Badge> : undefined}
      />
      <OpsHubBar />

      {query.data && (
        <p className="flex items-center gap-2 text-xs text-text-secondary" data-testid="approvals-limits">
          <ShieldCheck size={14} aria-hidden />
          {ar
            ? `سقف الزيادة لمرة واحدة ${query.data.limits.max_increase_percent}% · ${query.data.limits.daily_budget_ceiling === null ? 'بلا سقف يومي مطلق' : `السقف اليومي ${query.data.limits.daily_budget_ceiling}`} · لا حذف أبدًا`
            : `Single raise capped at ${query.data.limits.max_increase_percent}% · ${query.data.limits.daily_budget_ceiling === null ? 'no absolute daily ceiling' : `daily ceiling ${query.data.limits.daily_budget_ceiling}`} · never a delete`}
        </p>
      )}

      {query.data && all.length > 0 && (
        <section aria-label={ar ? 'ملخص الطلبات' : 'Requests summary'} className="flex min-w-0 flex-col gap-3" data-testid="approvals-board">
          <div className={TILE_ROW} role="tablist" aria-label={ar ? 'تصفية الطلبات' : 'Filter requests'} data-testid="approvals-filters">
            <BoardTile testId="approvals-filter-waiting" label={ar ? 'بانتظار قرارك' : 'Waiting for you'} n={waiting.length} tone="warning" icon={<Hourglass size={18} />} active={filter === 'waiting'} onClick={() => setFilter(filter === 'waiting' ? 'all' : 'waiting')} />
            <BoardTile testId="approvals-filter-done" label={ar ? 'نُفّذت' : 'Executed'} n={done.length} tone="success" icon={<CheckCheck size={18} />} active={filter === 'done'} onClick={() => setFilter(filter === 'done' ? 'all' : 'done')} />
            <BoardTile testId="approvals-filter-stopped" label={ar ? 'موقوفة أو مرفوضة' : 'Stopped or rejected'} n={stopped.length} tone={stopped.length > 0 ? 'danger' : 'muted'} icon={<Ban size={18} />} active={filter === 'stopped'} onClick={() => setFilter(filter === 'stopped' ? 'all' : 'stopped')} />
          </div>
          <div className={CHART_ROW}>
            <BoardRing testId="approvals-ring" title={ar ? 'الطلبات' : 'Requests'} centerLabel={ar ? 'نُفّذت' : 'executed'} parts={[
              { key: 'done', label: ar ? 'نُفّذت' : 'Executed', n: done.length, tone: 'success' },
              { key: 'waiting', label: ar ? 'بانتظار' : 'Waiting', n: waiting.length, tone: 'warning' },
              { key: 'stopped', label: ar ? 'موقوفة' : 'Stopped', n: stopped.length, tone: 'danger' },
            ]} />
            <BoardBars testId="approvals-by-platform" title={ar ? 'حسب المنصة' : 'By platform'} rows={byPlatform.map((r) => ({ id: r.id, label: r.label, value: r.n, tone: 'info' as const }))} />
          </div>
        </section>
      )}

      {failure && <p role="alert" data-testid="approvals-error" className="rounded-xl bg-[var(--warning-background)] px-4 py-3 text-sm text-warning">{failure}</p>}

      {query.isLoading && <Skeleton className="h-40" />}
      {query.isError && <p className="text-sm text-danger">{ar ? 'تعذّر تحميل الطلبات.' : 'The requests could not be loaded.'}</p>}
      {query.data && all.length === 0 && (
        <EmptyState title={ar ? 'لا طلبات بعد' : 'Nothing has been requested yet'} description={ar ? 'عندما يقترح وكيل أو زميل تغييرًا يظهر هنا لاعتماده أو رفضه.' : 'When an agent or a colleague proposes a change it appears here to approve or reject.'} />
      )}

      <ul className="grid gap-3 lg:grid-cols-2" data-testid="approvals-list">
        {rows.map((p) => (
          <li key={p.id} className="min-w-0">
            <ProposalCard
              proposal={p}
              ar={ar}
              canDecide={canDecide}
              pending={decide.isPending}
              onDecide={(decision) => decide.mutate({ id: p.id, decision })}
            />
          </li>
        ))}
      </ul>

      <details className="rounded-2xl border border-border bg-surface" data-testid="approvals-autonomy">
        <summary className="flex cursor-pointer select-none items-center gap-2 px-4 py-3 text-sm font-bold text-text-primary">
          <ShieldCheck size={16} aria-hidden /> {ar ? 'التنفيذ التلقائي' : 'Automatic execution'}
        </summary>
        <div className="px-2 pb-2"><AutonomyCard projectId={currentProjectId} ar={ar} /></div>
      </details>

      <p className="text-xs text-text-muted">
        <Link to={portalTo('/recommendations')} className="font-semibold text-brand-700 hover:underline">{ar ? 'العودة إلى فرص التحسين' : 'Back to recommendations'}</Link>
      </p>
    </div>
  )
}

const LEVEL = {
  campaign: { Icon: Megaphone, ar: 'حملة', en: 'Campaign' },
  ad_set: { Icon: Layers, ar: 'مجموعة', en: 'Ad group' },
  ad: { Icon: AdIcon, ar: 'إعلان', en: 'Ad' },
} as const

const ACTION_ICON: Record<string, typeof Pause> = { pause: Pause, resume: Play, set_daily_budget: Wallet, rename: Pencil }

/** The colour of a card's edge says where the request stands, before any word is read. */
const EDGE: Record<string, string> = {
  pending: 'text-warning', approved: 'text-brand-600', executing: 'text-brand-600', executed: 'text-success',
  failed: 'text-danger', blocked: 'text-danger', rejected: 'text-text-muted', expired: 'text-text-muted',
}

function ProposalCard({ proposal: p, ar, canDecide, pending, onDecide }: {
  proposal: Proposal
  ar: boolean
  canDecide: boolean
  pending: boolean
  onDecide: (decision: 'approve' | 'reject') => void
}) {
  const word = STATUS_WORDS[p.status]
  const level = LEVEL[p.target_type] ?? LEVEL.campaign
  const ActionIcon = ACTION_ICON[p.action] ?? Settings2
  const t = p.target
  const waiting = p.status === 'pending'
  const why = splitReason(p.reason)
  const plain = plainReason(why.details, ar)

  return (
    <article className="min-w-0 overflow-hidden rounded-2xl border border-border bg-surface" data-testid={`proposal-${p.id}`}>
      <div aria-hidden className={`h-1.5 bg-current ${EDGE[p.status] ?? 'text-border'}`} />
      <div className="min-w-0 space-y-3 p-4">
        {/* who and where: client, ad account, platform */}
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <ProviderMark provider={p.provider} size={22} bare />
          {p.client && <span className="min-w-0 break-words font-bold text-text-primary [overflow-wrap:anywhere]" dir="auto">{p.client}</span>}
          {p.client && p.account && <span aria-hidden className="text-text-muted">·</span>}
          {p.account && <span className="min-w-0 break-words text-text-secondary [overflow-wrap:anywhere]" dir="auto" title={ar ? 'الحساب الإعلاني' : 'Ad account'}>{p.account}</span>}
          <span className="ms-auto flex items-center gap-1.5">
            <Badge tone={word.tone}>{ar ? word.ar : word.en}</Badge>
            {p.status === 'executed' && p.verification && (
              <span data-testid={`proposal-${p.id}-verification`}>
                <Badge tone={VERIFICATION_WORDS[p.verification].tone}>{ar ? VERIFICATION_WORDS[p.verification].ar : VERIFICATION_WORDS[p.verification].en}</Badge>
              </span>
            )}
          </span>
        </div>

        {/* the action, then what it is applied to */}
        <div className="rounded-xl bg-surface-secondary p-3 text-center">
          <p className="flex items-center justify-center gap-2 text-lg font-bold text-text-primary">
            <ActionIcon size={20} aria-hidden className="shrink-0" />
            <span className="break-words [overflow-wrap:anywhere]">{actionText(p, ar)}</span>
          </p>
          <p className="mt-1 flex items-center justify-center gap-1.5 text-sm text-text-secondary">
            <level.Icon size={16} aria-hidden className="shrink-0" />
            <span className="font-semibold">{ar ? level.ar : level.en}:</span>
            <span className="min-w-0 break-words [overflow-wrap:anywhere]" dir="auto" title={t?.name ?? p.target_external_id}>{t?.name ?? p.target_external_id}</span>
          </p>
          {(t?.campaign || t?.ad_set) && (
            <p className="mt-0.5 break-words text-xs text-text-muted [overflow-wrap:anywhere]" dir="auto">
              {t.campaign ? `${ar ? 'الحملة' : 'Campaign'}: ${t.campaign}` : ''}{t.campaign && t.ad_set ? ' · ' : ''}{t.ad_set ? `${ar ? 'المجموعة' : 'Group'}: ${t.ad_set}` : ''}
            </p>
          )}
        </div>

        {/* why, in one plain line; the rule's measurements wait in a closed section */}
        {why.rule ? (
          <div className="space-y-1 text-center text-sm">
            {plain && <p className="font-bold text-text-primary" data-testid={`proposal-${p.id}-why`}>{plain}</p>}
            <p className="break-words text-text-secondary [overflow-wrap:anywhere]" dir="auto">{ar ? 'القاعدة' : 'Rule'}: {why.rule}</p>
            <details className="text-xs text-text-muted" data-testid={`proposal-${p.id}-details`}>
              <summary className="cursor-pointer select-none font-semibold">{ar ? 'التفاصيل' : 'Details'}</summary>
              <p className="mt-1 break-words [overflow-wrap:anywhere]" dir="ltr">{why.details}</p>
            </details>
          </div>
        ) : (
          <p className="break-words text-center text-sm text-text-secondary [overflow-wrap:anywhere]">{p.reason}</p>
        )}

        {p.violations.length > 0 && (
          <ul className="space-y-1 text-center text-xs text-danger" data-testid={`proposal-${p.id}-violations`}>
            {p.violations.map((v) => <li key={v}>{violationText(v, ar)}</li>)}
          </ul>
        )}

        {waiting && canDecide && (
          <div className="grid grid-cols-2 gap-3 pt-1">
            <button type="button" disabled={pending} onClick={() => onDecide('approve')} data-testid={`proposal-${p.id}-approve`}
              className="flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-success px-3 py-3 text-lg font-bold text-white hover:opacity-90 disabled:opacity-50">
              <Check size={24} aria-hidden /> {ar ? 'اعتماد' : 'Approve'}
            </button>
            <button type="button" disabled={pending} onClick={() => onDecide('reject')} data-testid={`proposal-${p.id}-reject`}
              className="flex min-h-14 w-full items-center justify-center gap-2 rounded-xl border-2 border-danger bg-surface px-3 py-3 text-lg font-bold text-danger hover:bg-danger-soft disabled:opacity-50">
              <X size={24} aria-hidden /> {ar ? 'رفض' : 'Reject'}
            </button>
          </div>
        )}
      </div>
    </article>
  )
}
