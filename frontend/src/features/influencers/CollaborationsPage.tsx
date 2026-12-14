import { useState } from 'react'
import { Tiles } from '@/features/creatorNetwork/figures'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Banknote, CheckCircle2, ExternalLink, Handshake, Send } from 'lucide-react'
import { AdRights } from './AdRights'
import { fetchCollaborations, recordPaid, sendTerms, type Collaboration } from './api'
import { PipelineBar, Steps } from './Pipeline'
import { COLLABORATION_STATUS, DELIVERABLE_STATE, deliverableType, labelOf } from './labels'
import { PlatformDot } from '@/features/creatorNetwork/parts'
import { Button } from '@/components/ui/Button'
import { ErrorState, Skeleton } from '@/components/ui/States'
import { useUi } from '@/stores/ui'
import { withMark } from '@/lib/money/mark'

/**
 * `/influencers` — the agreements this operator can reach (INFL-001).
 *
 * Two things this page refuses to blur:
 *
 *   Progress is per deliverable. "Two of three posts are live, one is late" is the question everyone
 *   asks, and a single status on the agreement cannot answer it.
 *
 *   Cost is a separate permission. When the server withholds the creator's fee and the margin, they
 *   are ABSENT — this page shows nothing in their place rather than a zero or a dash that could be
 *   read as the real figure.
 */

const money = (amount: string | null, currency: string) =>
  amount === null ? null : withMark(Number(amount).toLocaleString('en-US'), currency)

export function CollaborationsPage() {
  const ar = useUi((s) => s.locale) === 'ar'
  const [stage, setStage] = useState<string>('')

  const query = useQuery({
    queryKey: ['influencers', 'collaborations', stage],
    queryFn: () => fetchCollaborations(stage || undefined),
    placeholderData: (previous) => previous,
  })

  if (query.isPending) {
    return <div className="grid gap-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-36" />)}</div>
  }

  if (query.isError || !query.data) {
    return (
      <ErrorState
        error={query.error}
        title={ar ? 'تعذّر تحميل التعاونات.' : 'Collaborations could not be loaded.'}
        onRetry={() => void query.refetch()}
      />
    )
  }

  const { collaborations, can_see_costs: canSeeCosts } = query.data

  return (
    <div className="w-full">
      <h1 className="mb-2 font-heading text-xl font-extrabold text-text-primary">{ar ? 'التعاونات' : 'Collaborations'}</h1>

      <PipelineBar ar={ar} counts={query.data.stages} chosen={stage} onChoose={setStage} />

      {collaborations.length > 0 && <div className="mb-2"><Tiles items={summary(collaborations, canSeeCosts, ar)} /></div>}

      {collaborations.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border px-4 py-12 text-center text-sm text-text-muted">
          {ar ? 'لا توجد تعاونات ضمن نطاقك بعد.' : 'No collaborations within your scope yet.'}
        </p>
      ) : (
        <ul data-testid="collaborations" className="flex flex-col gap-2">
          {collaborations.map((c) => (
            <CollaborationCard key={c.id} c={c} ar={ar} canSeeCosts={canSeeCosts} canManage={query.data?.can_manage ?? false} />
          ))}
        </ul>
      )}
    </div>
  )
}

/** What the listed agreements add up to. A total of one agreement would only repeat its card, so money is added from two up. */
function summary(list: Collaboration[], canSeeCosts: boolean, ar: boolean) {
  const sum = (key: 'agreed_fee' | 'influencer_fee' | 'margin') => {
    const known = list.filter((c) => c[key] !== null && c[key] !== undefined)

    return known.length === 0 ? null : known.reduce((total, c) => total + Number(c[key]), 0)
  }
  const items = [
    { key: 'count', label: ar ? 'الاتفاقات' : 'Agreements', value: String(list.length) },
    { key: 'published', label: ar ? 'المنشور من المطلوب' : 'Published of owed', value: `${list.reduce((t, c) => t + c.progress.published, 0)}/${list.reduce((t, c) => t + c.progress.total, 0)}` },
    { key: 'late', label: ar ? 'محتوى متأخر' : 'Late content', value: String(list.reduce((t, c) => t + c.progress.overdue, 0)) },
  ]
  // Two currencies are never added into one figure.
  if (list.length > 1 && new Set(list.map((c) => c.currency)).size === 1) {
    const money_: Array<[string, string, number | null]> = [['billed', ar ? 'إجمالي العقود' : 'Total billed', sum('agreed_fee')]]
    if (canSeeCosts) money_.push(['fees', ar ? 'إجمالي أجور المؤثرين' : 'Total creator fees', sum('influencer_fee')], ['margin_total', ar ? 'إجمالي الهامش' : 'Total margin', sum('margin')])
    money_.forEach(([key, label, value]) => { if (value !== null) items.push({ key, label, value: withMark(value.toLocaleString('en-US'), list[0].currency) }) })
  }

  return items
}

/**
 * Where the agreement stands with the creator, and the one action that moves it (INFL-002).
 *
 * Deliberately states the BLOCKING reason rather than hiding the button. "Send terms" greyed out
 * with no explanation sends an operator hunting through the roster for what is missing; naming it —
 * no portal access, or no creator fee set — is the difference between a dead control and an
 * instruction. `can_send_terms` is the server's own answer, so the button and the endpoint cannot
 * disagree about whether it is allowed.
 */
function AgreementStrip({ c, ar }: { c: Collaboration; ar: boolean }) {
  const queryClient = useQueryClient()
  /*
   * Defaulted rather than assumed present. A browser holding the new bundle can talk to an older
   * backend for the length of a deploy, and reading `.decision` off an absent block threw — which
   * took down the ENTIRE list, not just this strip. Fail-closed: no offer, and no button.
   */
  const a = c.agreement ?? {
    offered_at: null, decision: null, responded_at: null,
    decline_reason: null, creator_has_access: false, can_send_terms: false,
  }

  const send = useMutation({ meta: { feedback: 'none' },
    mutationFn: () => sendTerms(c.id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['influencers', 'collaborations'] }),
  })

  if (a.decision === 'accepted') {
    return (
      <p data-testid="agreement-state" className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-success">
        <CheckCircle2 size={14} aria-hidden />
        {ar ? 'قبل المؤثر الشروط' : 'The creator accepted the terms'}
      </p>
    )
  }

  if (a.decision === 'declined') {
    return (
      <p data-testid="agreement-state" className="mt-3 text-xs font-semibold text-danger">
        {ar ? 'اعتذر المؤثر' : 'The creator declined'}
        {/* The reason they gave, in their own words — it is the whole value of a decline. */}
        {a.decline_reason && <span dir="auto" className="ms-1.5 font-normal text-text-secondary">— {a.decline_reason}</span>}
      </p>
    )
  }

  if (a.offered_at !== null) {
    return (
      <p data-testid="agreement-state" className="mt-3 text-xs font-semibold text-warning">
        {ar ? 'أُرسلت الشروط — بانتظار رد المؤثر' : 'Terms sent — awaiting the creator'}
      </p>
    )
  }

  return (
    <div data-testid="agreement-state" className="mt-3 flex flex-wrap items-center gap-2">
      <Button
        size="sm"
        variant="secondary"
        disabled={!a.can_send_terms || send.isPending}
        onClick={() => send.mutate()}
      >
        <Send size={13} aria-hidden />
        {ar ? 'أرسل الشروط للمؤثر' : 'Send terms to the creator'}
      </Button>
      {!a.can_send_terms && (
        <span className="text-xs text-text-muted">
          {!a.creator_has_access
            ? ar ? 'امنح المؤثر وصولًا إلى بوابته أولًا.' : 'Give the creator portal access first.'
            : ar ? 'حدّد أجر المؤثر أولًا.' : 'Set what the creator is paid first.'}
        </span>
      )}
      {send.isError && (
        <span role="alert" className="text-xs font-semibold text-danger">
          {ar ? 'تعذّر إرسال الشروط.' : 'The terms could not be sent.'}
        </span>
      )}
    </div>
  )
}

/** Records that the creator was paid. It says so on screen: nothing is sent from here. */
function PaidButton({ c, ar }: { c: Collaboration; ar: boolean }) {
  const client = useQueryClient()
  const paid = c.stage === 'paid'
  const save = useMutation({
    mutationFn: () => recordPaid(c.id, !paid),
    onSuccess: () => void client.invalidateQueries({ queryKey: ['influencers', 'collaborations'] }),
  })

  return (
    <div className="mt-2">
      <Button size="sm" variant={paid ? 'ghost' : 'secondary'} disabled={save.isPending} onClick={() => save.mutate()} data-testid={`paid-${c.id}`}>
        <Banknote size={13} aria-hidden />
        {paid ? (ar ? 'إلغاء تسجيل الدفع' : 'Undo paid') : (ar ? 'سجّل أنه دُفع' : 'Record as paid')}
      </Button>
      {save.isError && <p role="alert" className="mt-1 text-xs text-danger">{ar ? 'تعذّر الحفظ.' : 'Could not be saved.'}</p>}
    </div>
  )
}

function CollaborationCard({ c, ar, canSeeCosts, canManage }: { c: Collaboration; ar: boolean; canSeeCosts: boolean; canManage: boolean }) {
  const status = labelOf(COLLABORATION_STATUS, c.status, ar)
  const name = c.influencer?.name ?? (ar ? 'مؤثر محذوف' : 'Removed creator')

  return (
    <li data-testid={`collaboration-${c.id}`} className="flex min-w-0 flex-wrap gap-3 rounded-xl border border-border bg-surface p-3 [&>div]:min-w-0 [&>div]:flex-[1_1_230px]">
      <div>
      <div className="flex items-start gap-2.5">
        <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface-secondary font-bold text-text-primary">
          {c.influencer ? name.trim().slice(0, 1) : <Handshake size={16} />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-heading text-sm font-bold text-text-primary">{name}</p>
          {c.influencer?.handle && <p className="truncate text-xs text-text-muted"><span dir="ltr">@{c.influencer.handle}</span></p>}
        </div>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold ${status.tone}`}>{status.text}</span>
      </div>
      <p className="mt-2 text-sm font-semibold text-text-primary">{c.title}</p>
      {c.client && <p className="truncate text-xs text-text-muted">{c.client.name}</p>}

      {c.stage && c.stage !== 'closed' && <Steps stage={c.stage} ar={ar} />}

      <AgreementStrip c={c} ar={ar} />
      </div>

      <div>
      <div className="flex flex-wrap gap-2 text-xs">
        <Figure label={ar ? 'قيمة العقد للعميل' : 'Billed to the client'} value={money(c.agreed_fee, c.currency)} ar={ar} />
        {/* Absent, not zeroed: a placeholder here could be mistaken for the real figure. */}
        {canSeeCosts && (
          <>
            <Figure label={ar ? 'أجر المؤثر' : 'Paid to the creator'} value={money(c.influencer_fee ?? null, c.currency)} ar={ar} />
            <Figure label={ar ? 'هامش الوكالة' : 'Agency margin'} value={money(c.margin ?? null, c.currency)} ar={ar} />
          </>
        )}
      </div>

      {canManage && canSeeCosts && (c.stage === 'published' || c.stage === 'paid') && <PaidButton c={c} ar={ar} />}

      <AdRights c={c} ar={ar} canManage={canManage} />
      </div>

      <div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-text-primary">{ar ? 'المحتوى' : 'Deliverables'}</span>
          {c.progress.total === 0 ? (
            <span className="text-text-muted">{ar ? 'لم تُحدَّد بعد' : 'None defined yet'}</span>
          ) : (
            <>
              <span data-testid="progress-published" className="inline-flex items-center gap-1 text-success">
                <CheckCircle2 size={14} aria-hidden />
                <span className="tnum" dir="ltr">{c.progress.published}/{c.progress.total}</span>
                <span className="text-text-secondary">{ar ? 'منشور' : 'published'}</span>
              </span>
              {c.progress.overdue > 0 && (
                <span data-testid="progress-overdue" className="inline-flex items-center gap-1 font-semibold text-warning">
                  <AlertTriangle size={14} aria-hidden />
                  <span className="tnum" dir="ltr">{c.progress.overdue}</span>
                  {ar ? 'متأخر' : 'overdue'}
                </span>
              )}
            </>
          )}
        </div>

        {c.deliverables.length > 0 && (
          <ul className="mt-2 flex flex-col divide-y divide-border">
            {c.deliverables.map((d) => {
              const state = labelOf(DELIVERABLE_STATE, d.status, ar)

              return (
                <li key={d.id} className="flex items-center gap-2 py-1.5 text-xs">
                  {d.platform && <PlatformDot platform={d.platform} ar={ar} size={18} />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold text-text-primary">{deliverableType(d.type, ar)}</span>
                    {d.due_on && <span className={`tnum ${d.is_overdue ? 'font-semibold text-warning' : 'text-text-muted'}`} dir="ltr">{d.due_on}</span>}
                  </span>
                  {d.submitted_url && (
                    <a href={d.submitted_url} target="_blank" rel="noreferrer noopener" title={ar ? 'المحتوى' : 'View'} className="shrink-0 text-brand-600">
                      <ExternalLink size={14} aria-hidden />
                      <span className="sr-only">{ar ? 'المحتوى' : 'View'}</span>
                    </a>
                  )}
                  <span className={`shrink-0 rounded-full px-2 py-0.5 font-semibold ${state.tone}`}>{state.text}</span>
                </li>
              )
            })}
          </ul>
        )}
      </div>

    </li>
  )
}

function Figure({ label, value, ar }: { label: string; value: string | null; ar: boolean }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col rounded-lg bg-surface-secondary px-2 py-1.5">
      <span className="text-xs text-text-muted">{label}</span>
      <span className="tnum font-bold text-text-primary">
        {value !== null ? <span dir="ltr">{value}</span> : <span className="font-normal text-text-muted">{ar ? 'غير محدّد' : 'Not set'}</span>}
      </span>
    </span>
  )
}
