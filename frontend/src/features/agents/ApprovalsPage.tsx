import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Check, ChevronDown, Image as AdIcon, Layers, Megaphone, Pause, Pencil, Play, Settings2, ShieldCheck, Wallet, X, Search } from 'lucide-react'
import { ProviderMark } from '@/components/ProviderMark'
import { decideProposal, listProposals, type Proposal } from './api'
import { STATUS_WORDS, VERIFICATION_WORDS, decisionText, plainReason, readableDetails, splitReason, violationText } from './proposalCopy'
import { AutonomyCard } from './AutonomyCard'
import { BulkBar, SelectionChips } from './ApprovalsBulk'
import { MandateCard } from './MandateCard'
import { SpendCapsCard } from './SpendCapsCard'
import { RebalancePlansCard } from './RebalancePlansCard'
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

  const [selection, setSelection] = useState<{ project: string | null; ids: ReadonlySet<string> }>({ project: null, ids: new Set() })
  // OPS-V2-AGENTS-PERF-001 — «إنجاز الوكلاء» opens this page on its history (`?view=history`) or on what waits (`?view=pending`).
  const [params] = useSearchParams()
  const [filter, setFilter] = useState<'all' | 'pending' | 'history'>(() => {
    const v = params.get('view')

    return v === 'pending' || v === 'history' ? v : 'all'
  })
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const selected = selection.project === currentProjectId ? selection.ids : new Set<string>()
  const setSelected = (ids: ReadonlySet<string>) => setSelection({ project: currentProjectId, ids })
  const toggle = (id: string) => { const next = new Set(selected); if (!next.delete(id)) next.add(id); setSelected(next) }

  const title = ar ? 'طلبات الموافقة' : 'Approvals'
  const purpose = ar
    ? 'ما يريد الوكلاء تغييره في الحملات — لا يُنفَّذ شيء قبل موافقة شخص مخوَّل، وتُعاد فحص القواعد لحظة القرار.'
    : 'What agents want changed in campaigns — nothing runs before an authorised person approves, and the rules are checked again at the moment of decision.'

  if (!currentProjectId) {
    return (
      <div className="space-y-6">
        <PageIntro title={title} purpose={purpose} />
        <ProjectChooser purpose="recommendations" />
      </div>
    )
  }

  const all = query.data?.proposals ?? []
  const waiting = all.filter((r) => r.status === 'pending')
  /* The waiting ones lead; the rest keep the server's newest-first order. */
  const ordered = [...waiting, ...all.filter((r) => r.status !== 'pending')]
  const matching = ordered.filter((r) => (filter === 'all' || (filter === 'pending' ? r.status === 'pending' : r.status !== 'pending')) && [r.target?.name, r.target?.campaign, r.target?.ad_set, r.client, r.account, r.reason, r.target_external_id].some((v) => v?.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())))
  const filteredWaiting = matching.filter((r) => r.status === 'pending')
  const pages = Math.max(1, Math.ceil(matching.length / 6))
  const current = Math.min(page, pages - 1)
  const rows = matching.slice(current * 6, current * 6 + 6)
  const filters = [{ key: 'all', label: ar ? 'الكل' : 'All', count: all.length }, { key: 'pending', label: ar ? 'بانتظار القرار' : 'Waiting', count: waiting.length }, { key: 'history', label: ar ? 'السجل' : 'History', count: all.length - waiting.length }] as const
  const failure = decide.isError ? toApiError(decide.error).message : null

  return (
    <div className="min-w-0 space-y-2.5" data-testid="approvals-page">
      <PageIntro
        title={title}
        purpose={purpose}
        badges={waiting.length > 0 ? <Badge tone="warning">{ar ? `بانتظار القرار: ${waiting.length}` : `Waiting: ${waiting.length}`}</Badge> : undefined}
      />

      {all.length > 0 && (
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface p-2" data-testid="approvals-filters">
          <div className="flex flex-wrap gap-1" role="group" aria-label={ar ? 'حالة الطلب' : 'Request status'}>
            {filters.map((f) => <button key={f.key} type="button" data-testid={`approvals-filter-${f.key}`} aria-pressed={filter === f.key} onClick={() => { setFilter(f.key); setPage(0); setSelected(new Set()) }} className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${filter === f.key ? 'border-brand-500 bg-brand-primary-soft text-brand-700' : 'border-border text-text-secondary'}`}>{f.label}<span className="tnum">{f.count}</span></button>)}
          </div>
          <label className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-border px-2 sm:max-w-xs">
            <Search size={14} className="shrink-0 text-text-muted" />
            <input data-testid="approvals-search" aria-label={ar ? 'بحث في الطلبات' : 'Search requests'} placeholder={ar ? 'بحث في الطلبات' : 'Search requests'} value={search} onChange={(e) => { setSearch(e.target.value); setPage(0); setSelected(new Set()) }} className="h-8 min-w-0 flex-1 bg-transparent text-xs outline-none" />
          </label>
        </div>
      )}
      {canDecide && filteredWaiting.length > 1 && (
        <SelectionChips waiting={filteredWaiting} selected={selected} onSelect={(ids) => setSelected(new Set(ids))} ar={ar} />
      )}
      {query.data && all.length > 0 && matching.length === 0 && <p className="p-3 text-center text-xs text-text-muted">{ar ? 'لا طلبات مطابقة' : 'No matching requests'}</p>}

      {failure && <p role="alert" data-testid="approvals-error" className="rounded-xl bg-[var(--warning-background)] px-4 py-3 text-sm text-warning">{failure}</p>}

      {query.isLoading && <Skeleton className="h-40" />}
      {query.isError && <p className="text-sm text-danger">{ar ? 'تعذّر تحميل الطلبات.' : 'The requests could not be loaded.'}</p>}
      {query.data && all.length === 0 && (
        <EmptyState title={ar ? 'لا طلبات بعد' : 'Nothing has been requested yet'} description={ar ? 'عندما يقترح وكيل أو زميل تغييرًا يظهر هنا لاعتماده أو رفضه.' : 'When an agent or a colleague proposes a change it appears here to approve or reject.'} />
      )}

      {/*
        APPROVALS-THIN-QUEUE-001 — Owner 2026-12-09 08:52: one column, not two, smaller cards; 09:26: each card the page's full
        width, never a centred column. The requests sit on one track, waiting ones first; each card's node on the track is its
        platform, ringed in the colour of where it stands.
      */}
      <ul
        className="relative w-full space-y-1.5 ps-7 before:absolute before:inset-y-3 before:start-[11px] before:w-0.5 before:rounded-full before:bg-border"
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
              selectable={canDecide && filteredWaiting.length > 1}
              checked={selected.has(p.id)}
              onToggle={() => toggle(p.id)}
            />
          </li>
        ))}
      </ul>

      {pages > 1 && <div className="flex items-center justify-between gap-2 text-xs text-text-muted" data-testid="approvals-pager">
        <span className="tnum">{current * 6 + 1}–{Math.min((current + 1) * 6, matching.length)} / {matching.length}</span>
        <div className="flex gap-1">
          <button type="button" data-testid="approvals-prev" aria-label={ar ? 'السابق' : 'Previous'} disabled={current === 0} onClick={() => setPage(current - 1)} className="rounded-lg border border-border px-3 py-1.5 disabled:opacity-40">‹</button>
          <button type="button" data-testid="approvals-next" aria-label={ar ? 'التالي' : 'Next'} disabled={current >= pages - 1} onClick={() => setPage(current + 1)} className="rounded-lg border border-border px-3 py-1.5 disabled:opacity-40">›</button>
        </div>
      </div>}
      {canDecide && (
        <BulkBar key={currentProjectId} projectId={currentProjectId} selected={selected} rows={filteredWaiting} ar={ar} onClear={() => setSelected(new Set())} onSettled={() => void qc.invalidateQueries({ queryKey: ['agent-proposals'] })} />
      )}

      <details className="w-full rounded-2xl border border-border bg-surface" data-testid="approvals-autonomy">
        <summary className="flex cursor-pointer select-none items-center gap-2 px-4 py-3 text-sm font-bold text-text-primary">
          <ShieldCheck size={16} aria-hidden /> {ar ? 'التنفيذ التلقائي' : 'Automatic execution'}
        </summary>
        <div className="space-y-2 px-2 pb-2">
          <MandateCard projectId={currentProjectId} ar={ar} />
          <SpendCapsCard projectId={currentProjectId} ar={ar} />
          <RebalancePlansCard projectId={currentProjectId} ar={ar} />
          <AutonomyCard projectId={currentProjectId} ar={ar} />
        </div>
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

/** «القرار» in the change's colour: a stop is red, a start or a raise green, a cut amber; a closed request is grey. */
function decisionTone(p: Proposal): string {
  if (p.status === 'rejected' || p.status === 'expired') return 'bg-text-muted'
  if (p.status === 'failed' || p.status === 'blocked') return 'bg-danger'
  if (p.action === 'pause') return 'bg-danger'
  if (p.action === 'resume') return 'bg-success'
  if (p.action === 'set_daily_budget') {
    const after = p.payload?.daily_budget
    const before = p.current_daily_budget
    if (typeof after === 'number' && typeof before === 'number' && before > 0) return after < before ? 'bg-warning' : 'bg-success'
  }

  return 'bg-info'
}

/** The ring of a card's node on the track says where the request stands, before any word is read. */
const RING: Record<string, string> = {
  pending: 'border-warning', approved: 'border-brand-600', executing: 'border-brand-600', executed: 'border-success',
  failed: 'border-danger', blocked: 'border-danger', rejected: 'border-border', expired: 'border-border',
}

function ProposalCard({ proposal: p, ar, canDecide, pending, onDecide, selectable = false, checked = false, onToggle }: {
  proposal: Proposal
  ar: boolean
  canDecide: boolean
  pending: boolean
  onDecide: (decision: 'approve' | 'reject') => void
  selectable?: boolean
  checked?: boolean
  onToggle?: () => void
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
  const Arrow = ar ? ArrowLeft : ArrowRight

  return (
    <>
      <span
        aria-hidden
        className={`absolute -start-7 top-2 flex size-6 items-center justify-center rounded-full border-2 bg-surface ${RING[p.status] ?? 'border-border'}`}
      >
        <ProviderMark provider={p.provider} size={13} bare />
      </span>
      {/*
        APPROVALS-CARDS-001 (Owner, 2026-12-21: «ابي بكل النظام والاجزاء بنفس المنطق بشكل واضح») — the request in the alert and
        rule cards' logic, keeping APPROVALS-THIN-QUEUE-001's one column on the track: who and what at the head, then «لماذا»
        (the rule, the plain reason, its measurements) → «القرار» in the change's colour, then approve and reject under it.
      */}
      <article className="@container flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-surface px-3 py-2.5" data-testid={`proposal-${p.id}`}>
        <div className="min-w-0 space-y-0.5 text-[11px] leading-4">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="min-w-0 flex-1 truncate text-xs font-bold text-text-primary" dir="auto" title={[p.client, p.account].filter(Boolean).join(' · ')}>
              {p.client}{p.client && p.account ? ' · ' : ''}<span className="font-normal text-text-secondary">{p.account}</span>
            </span>
            {waiting && selectable && (
              <input type="checkbox" checked={checked} onChange={onToggle} data-testid={`proposal-${p.id}-select`} aria-label={ar ? 'تحديد هذا الطلب' : 'Select this request'} className="size-4 shrink-0 accent-[var(--brand-600)]" />
            )}
            {!waiting && <Badge tone={word.tone}>{ar ? word.ar : word.en}</Badge>}
            {p.status === 'executed' && p.verification && (
              <span data-testid={`proposal-${p.id}-verification`}>
                <Badge tone={VERIFICATION_WORDS[p.verification].tone}>{ar ? VERIFICATION_WORDS[p.verification].ar : VERIFICATION_WORDS[p.verification].en}</Badge>
              </span>
            )}
          </div>
          <p className="flex min-w-0 items-center gap-1 text-text-secondary" title={[name, where].filter(Boolean).join(' · ')}>
            <level.Icon size={11} aria-hidden className="shrink-0" />
            <span className="min-w-0 truncate"><bdi>{name}</bdi>{where && <span className="text-text-muted"> · <bdi>{where}</bdi></span>}</span>
          </p>
        </div>

        <div className="flex items-stretch gap-1.5 @lg:gap-2" data-testid={`proposal-${p.id}-sentence`}>
          <div className="flex min-w-0 flex-[5] flex-col justify-center gap-0.5 rounded-lg bg-surface-secondary px-2.5 py-1.5 text-[11px] leading-4">
            <span className="font-bold text-text-muted">{ar ? 'لماذا' : 'Why'}</span>
            {plain && <p className="line-clamp-2 text-xs font-bold text-text-primary" data-testid={`proposal-${p.id}-why`}>{plain}</p>}
            {why.rule && facts.length > 0 ? (
              <details className="group min-w-0 text-text-muted" data-testid={`proposal-${p.id}-details`}>
                <summary className="flex min-w-0 cursor-pointer select-none list-none items-center gap-1 [&::-webkit-details-marker]:hidden">
                  <span className="min-w-0 flex-1 truncate" dir="auto" title={why.rule} data-testid={`proposal-${p.id}-rule`}>{why.rule}</span>
                  <span className="shrink-0 font-semibold text-brand-700">{ar ? 'التفاصيل' : 'Details'}</span>
                  <ChevronDown size={12} aria-hidden className="shrink-0 transition group-open:rotate-180" />
                </summary>
                <ul className="mt-0.5 space-y-0.5 border-s-2 border-border ps-2">
                  {facts.map((d) => <li key={d} dir="auto">{d}</li>)}
                </ul>
              </details>
            ) : (
              <p className={`line-clamp-2 ${plain ? 'text-text-muted' : 'text-xs font-bold text-text-primary'}`} dir="auto" title={why.rule ?? p.reason} data-testid={`proposal-${p.id}-rule`}>{why.rule ?? p.reason}</p>
            )}
          </div>
          <span className="flex shrink-0 items-center justify-center text-text-muted" aria-hidden><Arrow size={16} strokeWidth={2.6} /></span>
          <div className={`flex min-w-0 flex-[4] items-center gap-2 rounded-lg px-2.5 py-1.5 text-white dark:text-slate-950 ${decisionTone(p)}`}>
            <span className="hidden size-8 shrink-0 items-center justify-center rounded-lg bg-white/20 @lg:flex"><ActionIcon size={15} aria-hidden /></span>
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-[11px] font-bold leading-4">{ar ? 'القرار' : 'Decision'}</span>
              <span className="line-clamp-3 text-xs font-bold leading-snug [overflow-wrap:anywhere]" data-testid={`proposal-${p.id}-decision`}>{decision}</span>
            </span>
          </div>
        </div>

        {p.violations.length > 0 && (
          <ul className="space-y-0.5 text-[11px] leading-4 text-danger" data-testid={`proposal-${p.id}-violations`}>
            {p.violations.map((v) => <li key={v}>{violationText(v, ar)}</li>)}
          </ul>
        )}

        {decides && (
          <div className="grid grid-cols-2 gap-1.5">
            <button type="button" disabled={pending} onClick={() => onDecide('approve')} data-testid={`proposal-${p.id}-approve`}
              className="flex h-10 w-full items-center justify-center gap-1 rounded-md bg-success sm:h-8 text-xs font-bold text-white hover:opacity-90 disabled:opacity-50">
              <Check size={14} aria-hidden /> {ar ? 'اعتماد' : 'Approve'}
            </button>
            <button type="button" disabled={pending} onClick={() => onDecide('reject')} data-testid={`proposal-${p.id}-reject`}
              className="flex h-10 w-full items-center justify-center gap-1 rounded-md border-[1.5px] border-danger sm:h-8 bg-surface text-xs font-bold text-danger hover:bg-danger-soft disabled:opacity-50">
              <X size={14} aria-hidden /> {ar ? 'رفض' : 'Reject'}
            </button>
          </div>
        )}
      </article>
    </>
  )
}
