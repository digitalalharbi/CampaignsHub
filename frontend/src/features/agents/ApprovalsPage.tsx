import { OpsHubBar } from '@/features/ops/OpsHubBar'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Check, ChevronDown, Image as AdIcon, Layers, Megaphone, Pause, Pencil, Play, Settings2, ShieldCheck, Wallet, X } from 'lucide-react'
import { ProviderMark } from '@/components/ProviderMark'
import { decideProposal, listProposals, type Proposal } from './api'
import { STATUS_WORDS, VERIFICATION_WORDS, decisionText, plainReason, readableDetails, splitReason, violationText } from './proposalCopy'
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
  /* The waiting ones lead; the rest keep the server's newest-first order. */
  const ordered = [...waiting, ...all.filter((r) => r.status !== 'pending')]
  const rows = ordered
  const failure = decide.isError ? toApiError(decide.error).message : null

  return (
    <div className="space-y-4" data-testid="approvals-page">
      <PageIntro
        title={title}
        purpose={purpose}
        badges={waiting.length > 0 ? <Badge tone="warning">{ar ? `بانتظار القرار: ${waiting.length}` : `Waiting: ${waiting.length}`}</Badge> : undefined}
      />
      <OpsHubBar />

      {failure && <p role="alert" data-testid="approvals-error" className="rounded-xl bg-[var(--warning-background)] px-4 py-3 text-sm text-warning">{failure}</p>}

      {query.isLoading && <Skeleton className="h-40" />}
      {query.isError && <p className="text-sm text-danger">{ar ? 'تعذّر تحميل الطلبات.' : 'The requests could not be loaded.'}</p>}
      {query.data && all.length === 0 && (
        <EmptyState title={ar ? 'لا طلبات بعد' : 'Nothing has been requested yet'} description={ar ? 'عندما يقترح وكيل أو زميل تغييرًا يظهر هنا لاعتماده أو رفضه.' : 'When an agent or a colleague proposes a change it appears here to approve or reject.'} />
      )}

      {/*
        APPROVALS-THIN-QUEUE-001 — Owner 2026-12-09 08:52: one thin column, not two, smaller cards. The requests sit on one
        track, waiting ones first; each card's node on the track is its platform, ringed in the colour of where it stands.
      */}
      <ul
        className="relative mx-auto w-full max-w-[520px] space-y-2 ps-8 before:absolute before:inset-y-4 before:start-[13px] before:w-0.5 before:rounded-full before:bg-border"
        data-testid="approvals-list"
      >
        {rows.map((p) => (
          <li key={p.id} className="relative min-w-0">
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

      <details className="mx-auto w-full max-w-[520px] rounded-2xl border border-border bg-surface" data-testid="approvals-autonomy">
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

/** The ring of a card's node on the track says where the request stands, before any word is read. */
const RING: Record<string, string> = {
  pending: 'border-warning', approved: 'border-brand-600', executing: 'border-brand-600', executed: 'border-success',
  failed: 'border-danger', blocked: 'border-danger', rejected: 'border-border', expired: 'border-border',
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
  const facts = readableDetails(why.details, ar)
  const name = t?.name ?? p.target_external_id
  const decision = decisionText(p, ar)
  const where = [t?.ad_set ? `${ar ? 'المجموعة' : 'Group'}: ${t.ad_set}` : null, t?.campaign ? `${ar ? 'الحملة' : 'Campaign'}: ${t.campaign}` : null]
    .filter(Boolean).join(' · ')
  const decides = waiting && canDecide

  return (
    <>
      <span
        aria-hidden
        className={`absolute -start-8 top-2.5 flex size-[27px] items-center justify-center rounded-full border-2 bg-surface ${RING[p.status] ?? 'border-border'}`}
      >
        <ProviderMark provider={p.provider} size={15} bare />
      </span>
      <article className="flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-surface p-2.5 sm:flex-row" data-testid={`proposal-${p.id}`}>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex min-w-0 items-center gap-1.5 text-[11px]">
            <span className="min-w-0 flex-1 truncate font-bold text-text-secondary" dir="auto" title={[p.client, p.account].filter(Boolean).join(' · ')}>
              {p.client}{p.client && p.account ? ' · ' : ''}<span className="font-normal">{p.account}</span>
            </span>
            {!waiting && <Badge tone={word.tone}>{ar ? word.ar : word.en}</Badge>}
            {p.status === 'executed' && p.verification && (
              <span data-testid={`proposal-${p.id}-verification`}>
                <Badge tone={VERIFICATION_WORDS[p.verification].tone}>{ar ? VERIFICATION_WORDS[p.verification].ar : VERIFICATION_WORDS[p.verification].en}</Badge>
              </span>
            )}
          </div>

          <p className="flex min-w-0 items-start gap-1.5 text-[13px] font-bold leading-snug text-text-primary" data-testid={`proposal-${p.id}-decision`}>
            <ActionIcon size={14} aria-hidden className="mt-0.5 shrink-0" />
            <span className="min-w-0 break-words [overflow-wrap:anywhere]">{decision}</span>
          </p>
          {plain && <p className="truncate text-[11px] font-semibold text-text-primary" data-testid={`proposal-${p.id}-why`}>{plain}</p>}

          <p className="flex min-w-0 items-center gap-1 text-[11px] text-text-secondary">
            <level.Icon size={12} aria-hidden className="shrink-0" />
            <span className="min-w-0 truncate" dir="auto" title={name}>{name}</span>
          </p>
          {where && <p className="truncate text-[11px] text-text-muted" dir="auto" title={where}>{where}</p>}

          {why.rule && facts.length > 0 ? (
            <details className="group min-w-0 text-[11px] text-text-muted" data-testid={`proposal-${p.id}-details`}>
              <summary className="flex min-w-0 cursor-pointer select-none list-none items-center gap-1 [&::-webkit-details-marker]:hidden">
                <span className="min-w-0 flex-1 truncate" dir="auto" title={why.rule} data-testid={`proposal-${p.id}-rule`}>{why.rule}</span>
                <span className="shrink-0 font-semibold text-brand-700">{ar ? 'التفاصيل' : 'Details'}</span>
                <ChevronDown size={12} aria-hidden className="shrink-0 transition group-open:rotate-180" />
              </summary>
              <ul className="mt-1 space-y-0.5 border-s-2 border-border ps-2">
                {facts.map((d) => <li key={d} dir="auto">{d}</li>)}
              </ul>
            </details>
          ) : (
            <p className="line-clamp-2 text-[11px] text-text-muted" dir="auto" title={why.rule ?? p.reason} data-testid={`proposal-${p.id}-rule`}>{why.rule ?? p.reason}</p>
          )}

          {p.violations.length > 0 && (
            <ul className="space-y-0.5 text-[11px] text-danger" data-testid={`proposal-${p.id}-violations`}>
              {p.violations.map((v) => <li key={v}>{violationText(v, ar)}</li>)}
            </ul>
          )}
        </div>

        {decides && (
          <div className="grid shrink-0 grid-cols-2 gap-1.5 sm:flex sm:w-[84px] sm:flex-col sm:justify-center">
            <button type="button" disabled={pending} onClick={() => onDecide('approve')} data-testid={`proposal-${p.id}-approve`}
              className="flex h-9 w-full items-center justify-center gap-1 rounded-lg bg-success text-[13px] font-bold text-white hover:opacity-90 disabled:opacity-50">
              <Check size={16} aria-hidden /> {ar ? 'اعتماد' : 'Approve'}
            </button>
            <button type="button" disabled={pending} onClick={() => onDecide('reject')} data-testid={`proposal-${p.id}-reject`}
              className="flex h-9 w-full items-center justify-center gap-1 rounded-lg border-2 border-danger bg-surface text-[13px] font-bold text-danger hover:bg-danger-soft disabled:opacity-50">
              <X size={16} aria-hidden /> {ar ? 'رفض' : 'Reject'}
            </button>
          </div>
        )}
      </article>
    </>
  )
}
