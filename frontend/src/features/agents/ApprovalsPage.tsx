import { OpsHubBar } from '@/features/ops/OpsHubBar'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { useState } from 'react'
import { Check, Image as AdIcon, Layers, Megaphone, Pause, Pencil, Play, Settings2, ShieldCheck, Wallet, X } from 'lucide-react'
import { ProviderMark } from '@/components/ProviderMark'
import { decideProposal, listProposals, type Proposal } from './api'
import { STATUS_WORDS, VERIFICATION_WORDS, actionText, plainReason, readableDetails, splitReason, violationText } from './proposalCopy'
import { AutonomyCard } from './AutonomyCard'
import { Badge } from '@/components/ui/Badge'
import { Modal } from '@/components/ui/Modal'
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

      <ul className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3" data-testid="approvals-list">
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
  const [open, setOpen] = useState(false)
  const word = STATUS_WORDS[p.status]
  const level = LEVEL[p.target_type] ?? LEVEL.campaign
  const ActionIcon = ACTION_ICON[p.action] ?? Settings2
  const t = p.target
  const waiting = p.status === 'pending'
  const why = splitReason(p.reason)
  const plain = plainReason(why.details, ar)
  const facts = readableDetails(why.details, ar)
  const name = t?.name ?? p.target_external_id
  const line = (text: string) => <p className="truncate text-xs text-text-secondary" dir="auto" title={text}>{text}</p>

  return (
    <article className="flex h-full min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-surface" data-testid={`proposal-${p.id}`}>
      <div aria-hidden className={`h-1 bg-current ${EDGE[p.status] ?? 'text-border'}`} />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 p-2.5">
        <div className="flex min-w-0 items-center gap-1.5 text-xs">
          <ProviderMark provider={p.provider} size={18} bare />
          <span className="min-w-0 flex-1 truncate font-bold text-text-primary" dir="auto" title={[p.client, p.account].filter(Boolean).join(' · ')}>
            {p.client}{p.client && p.account ? ' · ' : ''}<span className="font-normal text-text-secondary">{p.account}</span>
          </span>
          <Badge tone={word.tone}>{ar ? word.ar : word.en}</Badge>
          {p.status === 'executed' && p.verification && (
            <span data-testid={`proposal-${p.id}-verification`}>
              <Badge tone={VERIFICATION_WORDS[p.verification].tone}>{ar ? VERIFICATION_WORDS[p.verification].ar : VERIFICATION_WORDS[p.verification].en}</Badge>
            </span>
          )}
        </div>

        <p className="flex min-w-0 items-center gap-1.5 text-sm font-bold text-text-primary">
          <ActionIcon size={15} aria-hidden className="shrink-0" />
          <span className="min-w-0 truncate" title={actionText(p, ar)}>{actionText(p, ar)}</span>
        </p>
        <p className="flex min-w-0 items-center gap-1 text-xs text-text-secondary">
          <level.Icon size={13} aria-hidden className="shrink-0" />
          <span className="shrink-0 font-semibold">{ar ? level.ar : level.en}:</span>
          <span className="min-w-0 truncate" dir="auto" title={name}>{name}</span>
        </p>
        {t?.ad_set && line(`${ar ? 'المجموعة' : 'Group'}: ${t.ad_set}`)}
        {t?.campaign && line(`${ar ? 'الحملة' : 'Campaign'}: ${t.campaign}`)}

        {p.violations.length > 0 && (
          <ul className="space-y-0.5 text-[11px] text-danger" data-testid={`proposal-${p.id}-violations`}>
            {p.violations.map((v) => <li key={v}>{violationText(v, ar)}</li>)}
          </ul>
        )}

        <button type="button" onClick={() => setOpen(true)} data-testid={`proposal-${p.id}-open`}
          className="mt-auto h-9 w-full rounded-lg border border-border text-sm font-semibold text-text-primary hover:bg-surface-hover">
          {waiting && canDecide ? (ar ? 'التفاصيل والقرار' : 'Details and decision') : (ar ? 'التفاصيل' : 'Details')}
        </button>
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title={actionText(p, ar)}>
        <div className="space-y-3" data-testid={`proposal-${p.id}-modal`}>
          <p className="flex flex-wrap items-center gap-1.5 text-sm font-bold text-text-primary">
            <ProviderMark provider={p.provider} size={18} bare />
            <span dir="auto">{p.client}{p.client && p.account ? ' · ' : ''}{p.account}</span>
          </p>
          <div className="space-y-0.5 rounded-xl bg-surface-secondary p-3 text-sm">
            <p dir="auto"><span className="font-semibold">{ar ? level.ar : level.en}:</span> {name}</p>
            {t?.ad_set && <p dir="auto" className="text-text-secondary">{ar ? 'المجموعة' : 'Group'}: {t.ad_set}</p>}
            {t?.campaign && <p dir="auto" className="text-text-secondary">{ar ? 'الحملة' : 'Campaign'}: {t.campaign}</p>}
          </div>
          {why.rule ? (
            <div className="space-y-1">
              <p className="text-sm font-bold text-text-primary" dir="auto" data-testid={`proposal-${p.id}-rule`}>{why.rule}</p>
              {plain && <p className="text-sm text-text-primary" data-testid={`proposal-${p.id}-why`}>{plain}</p>}
              <ul className="space-y-0.5 text-xs text-text-secondary" data-testid={`proposal-${p.id}-details`}>
                {(facts.length > 0 ? facts : [why.details ?? '']).map((d) => <li key={d} dir="auto" className="break-words [overflow-wrap:anywhere]">{d}</li>)}
              </ul>
            </div>
          ) : (
            <p className="break-words text-sm text-text-primary [overflow-wrap:anywhere]" data-testid={`proposal-${p.id}-rule`}>{p.reason}</p>
          )}
          {waiting && canDecide && (
            <div className="grid grid-cols-2 gap-3 pt-1">
              <button type="button" disabled={pending} onClick={() => { onDecide('approve'); setOpen(false) }} data-testid={`proposal-${p.id}-approve`}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-success text-base font-bold text-white hover:opacity-90 disabled:opacity-50">
                <Check size={20} aria-hidden /> {ar ? 'اعتماد' : 'Approve'}
              </button>
              <button type="button" disabled={pending} onClick={() => { onDecide('reject'); setOpen(false) }} data-testid={`proposal-${p.id}-reject`}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border-2 border-danger bg-surface text-base font-bold text-danger hover:bg-danger-soft disabled:opacity-50">
                <X size={20} aria-hidden /> {ar ? 'رفض' : 'Reject'}
              </button>
            </div>
          )}
        </div>
      </Modal>
    </article>
  )
}
