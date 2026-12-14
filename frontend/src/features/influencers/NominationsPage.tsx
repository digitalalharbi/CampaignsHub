import { useState } from 'react'
import { Funnel } from '@/features/creatorNetwork/figures'
import { Donut, Split } from './Overview'
import { withMark } from '@/lib/money/mark'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BadgeCheck, CalendarDays, Check, Clock, Loader2, Send, UserPlus, Users, X, type LucideIcon } from 'lucide-react'
import {
  convertNomination, decideNomination, fetchNominations, fetchRoster, proposeNomination,
  withdrawNomination, type Nomination,
} from './api'
import { Button } from '@/components/ui/Button'
import { toApiError } from '@/lib/api/client'
import { useAuth } from '@/stores/auth'
import { Avatar } from './Avatar'
import { SendToClient, SentLinks } from './ClientLinks'
import { compact } from './compact'
import { PickDay } from './PickDay'
import { PageIntro } from '@/components/ui/PageIntro'
import { useUi } from '@/stores/ui'
import { Num } from '@/components/ui/Num'
import { ChoiceSelect } from '@/components/ui/Select'

/**
 * The shortlist, and what was decided about it (INFL-003).
 *
 * The page exists because the decision was the missing artefact. A collaboration records what was
 * AGREED; nothing recorded what was asked and what came back — so a creator who was turned down left
 * no trace and got proposed again next quarter by somebody who had not been in the room.
 *
 * Rejections are therefore first-class here rather than filtered away, and each carries its reason.
 */
const COPY = {
  ar: {
    title: 'الترشيحات',
    subtitle: 'اقترح صانع محتوى لحملة، وسجّل القرار — بالقبول أو بالرفض مع سببه.',
    propose: 'ترشيح صانع محتوى',
    creator: 'صانع المحتوى', fee: 'الأتعاب المقترحة', why: 'سبب الترشيح',
    submit: 'إرسال الترشيح', cancel: 'إلغاء',
    empty: 'لا توجد ترشيحات بعد.',
    st_proposed: 'لم يُقرَّر', st_approved: 'معتمد', st_rejected: 'غير مناسب', st_withdrawn: 'مسحوب',
    approve: 'اعتمد', reject: 'غير مناسب', withdraw: 'إلغاء الترشيح',
    reject_reason: 'لماذا غير مناسب؟',
    confirm_reject: 'تأكيد',
    make_collab: 'ابدأ التعاون',
    collab_title: 'عنوان التعاون',
    decided: 'القرار', became: 'أصبح تعاونًا',
    followers: 'متابع',
    schedule: 'جدولة الموعد',
    all: 'الكل',
    reject_needs_reason: 'اكتب السبب.',
  },
  en: {
    title: 'Nominations',
    subtitle: 'Put a creator forward for a campaign, and record the answer — including a no, with its reason.',
    propose: 'Nominate a creator',
    creator: 'Creator', fee: 'Proposed fee', why: 'Why this creator',
    submit: 'Send the nomination', cancel: 'Cancel',
    empty: 'No nominations yet.',
    st_proposed: 'Awaiting a decision', st_approved: 'Approved', st_rejected: 'Rejected', st_withdrawn: 'Withdrawn',
    approve: 'Approve', reject: 'Reject', withdraw: 'Withdraw',
    reject_reason: 'Reason for rejecting (required)',
    confirm_reject: 'Confirm the rejection',
    make_collab: 'Create the collaboration',
    collab_title: 'Collaboration title',
    decided: 'Decision', became: 'Became a collaboration',
    followers: 'followers',
    schedule: 'Schedule a date',
    all: 'All',
    reject_needs_reason: 'A rejection needs a written reason.',
  },
}

type Copy = (typeof COPY)['en']

const STATUS_TONE: Record<Nomination['status'], string> = {
  proposed: 'bg-info/15 text-info',
  approved: 'bg-success/15 text-success',
  rejected: 'bg-[var(--negative-background)] text-danger',
  withdrawn: 'bg-surface-secondary text-text-muted',
}

const STRIP: Record<Nomination['status'], string> = {
  proposed: 'bg-info', approved: 'bg-success', rejected: 'bg-danger', withdrawn: 'bg-border',
}

/** Nominated, approved, turned into work: each step is inside the one before, so the share between them means something. */
function pipeline(all: Nomination[], ar: boolean) {
  const nominated = all.filter((n) => n.status !== 'withdrawn').length
  const approved = all.filter((n) => n.status === 'approved').length
  const work = all.filter((n) => n.status === 'approved' && n.collaboration_id).length
  if (nominated === 0) return []
  const step = (key: string, label: string, value: number, before: number | null) => ({ key, label, value, share: before ? `${Math.round((value / before) * 100)}%` : null, width: Math.round((value / nominated) * 100) })

  return [
    step('nominated', ar ? 'مرشّحون' : 'Nominated', nominated, null),
    step('approved', ar ? 'معتمدون' : 'Approved', approved, nominated),
    step('work', ar ? 'صاروا تعاونًا' : 'Became work', work, approved),
  ]
}

const FILTERS: Array<{ value: '' | Nomination['status']; key: 'all' | 'st_proposed' | 'st_approved' | 'st_rejected'; Icon: LucideIcon; tone: string }> = [
  { value: '', key: 'all', Icon: Users, tone: 'bg-surface-secondary text-text-secondary' },
  { value: 'proposed', key: 'st_proposed', Icon: Clock, tone: 'bg-info/15 text-info' },
  { value: 'approved', key: 'st_approved', Icon: Check, tone: 'bg-success/15 text-success' },
  { value: 'rejected', key: 'st_rejected', Icon: X, tone: 'bg-danger/15 text-danger' },
]

export function NominationsPage() {
  const locale = useUi((s) => s.locale)
  const c = COPY[locale]
  const canView = useAuth((s) => s.hasPermission('influencers.view'))
  const canManage = useAuth((s) => s.hasPermission('influencers.manage'))
  // Deciding is its own permission: proposing a creator and committing the agency to them are two
  // different acts, and the interface must not offer the second to somebody who only has the first.
  const canApprove = useAuth((s) => s.hasPermission('influencers.approve'))
  const qc = useQueryClient()

  const [filter, setFilter] = useState<'' | Nomination['status']>('')
  const [proposing, setProposing] = useState(false)
  const [picked, setPicked] = useState<string[] | null>(null)
  const ar = locale === 'ar'

  // Read whole and filtered here, so every chip can carry its own number.
  const nominations = useQuery({
    queryKey: ['influencer-nominations'],
    queryFn: () => fetchNominations(),
    enabled: canView,
  })
  const all = nominations.data ?? []
  const count = (status: '' | Nomination['status']) => (status === '' ? all.length : all.filter((n) => n.status === status).length)
  const rows = filter === '' ? all : all.filter((n) => n.status === filter)
  const toggle = (id: string) => setPicked((v) => (v ?? []).includes(id) ? (v ?? []).filter((x) => x !== id) : [...(v ?? []), id])

  const invalidate = () => qc.invalidateQueries({ queryKey: ['influencer-nominations'] })

  if (!canView) {
    return (
      <div className="p-6">
        <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-text-secondary">
          {locale === 'ar' ? 'لا تملك صلاحية عرض الترشيحات.' : 'You do not have permission to view nominations.'}
        </p>
      </div>
    )
  }

  return (
    <div data-testid="nominations-page" className="mx-auto flex w-full max-w-6xl flex-col gap-4 p-4 md:p-6">
      <PageIntro
        title={c.title}
        actions={(
          <>
            {canApprove && count('proposed') > 0 && (
              <Button size="sm" variant="secondary" data-testid="pick-for-client"
                onClick={() => setPicked(picked === null ? all.filter((n) => n.status === 'proposed').map((n) => n.id) : null)}>
                <Send size={14} className="me-1.5" />{ar ? 'أرسل للعميل' : 'Send to client'}
              </Button>
            )}
            {canManage && (
              <Button size="sm" onClick={() => setProposing((v) => !v)} data-testid="open-propose">
                <UserPlus size={15} className="me-1.5" /> {c.propose}
              </Button>
            )}
          </>
        )}
      />

      {canApprove && <SentLinks />}

      {all.length > 0 && (
        <Split>
          <Funnel title={ar ? 'القمع' : 'Funnel'} rows={pipeline(all, ar)} />
          <Donut title={ar ? 'القرارات' : 'Decisions'} rows={(['proposed', 'approved', 'rejected'] as const).map((status) => ({ name: c[`st_${status}`], value: count(status) }))} />
        </Split>
      )}

      {/* The counts ARE the filters: each figure is said once, and tapping it shows just those. */}
      <div className="grid grid-cols-4 gap-2">
        {FILTERS.map(({ value, key, Icon, tone }) => (
          <button
            key={value || 'all'}
            type="button"
            data-testid={`nomination-filter-${value || 'all'}`}
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
            className={`flex min-w-0 flex-col items-center gap-1 rounded-2xl border bg-surface px-1 py-2.5 ${filter === value ? 'border-brand-600' : 'border-border hover:border-brand-600'}`}
          >
            <span className={`grid h-9 w-9 place-items-center rounded-full ${tone}`}><Icon size={17} aria-hidden /></span>
            <b className="tnum text-lg leading-none text-text-primary">{count(value)}</b>
            <span className="w-full truncate text-xs text-text-muted">{c[key]}</span>
          </button>
        ))}
      </div>

      {proposing && canManage && <ProposeForm c={c} onDone={() => { setProposing(false); invalidate() }} />}

      {nominations.isPending ? (
        <div className="flex justify-center p-10"><Loader2 className="animate-spin text-brand-600" /></div>
      ) : nominations.isError ? (
        <p className="text-sm text-danger">{toApiError(nominations.error).message}</p>
      ) : rows.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-3xl border border-dashed border-border p-10">
          <UserPlus size={32} className="text-brand-600" aria-hidden />
          <p className="text-sm text-text-secondary">{c.empty}</p>
        </div>
      ) : (
        <ul className="grid grid-cols-1 items-start gap-2 sm:grid-cols-2 md:grid-cols-3">
          {rows.map((n) => (
            <NominationCard
              key={n.id}
              nomination={n}
              c={c}
              canManage={canManage}
              canApprove={canApprove}
              onChanged={invalidate}
              picked={picked !== null && n.status === 'proposed' ? picked.includes(n.id) : null}
              onPick={() => toggle(n.id)}
            />
          ))}
        </ul>
      )}

      {picked !== null && <SendToClient ids={picked} onClose={() => setPicked(null)} />}
    </div>
  )
}

function ProposeForm({ c, onDone }: { c: Copy; onDone: () => void }) {
  const [influencerId, setInfluencerId] = useState('')
  const [fee, setFee] = useState('')
  const [rationale, setRationale] = useState('')

  const roster = useQuery({ queryKey: ['influencer-roster', 'for-nomination'], queryFn: () => fetchRoster({}) })

  const propose = useMutation({
    mutationFn: () => proposeNomination({
      influencer_id: influencerId,
      proposed_fee: fee || null,
      currency: fee ? 'SAR' : null,
      rationale: rationale || null,
    }),
    onSuccess: onDone,
  })

  return (
    <form
      data-testid="propose-form"
      className="flex flex-col gap-3 rounded-2xl border border-brand-500 bg-surface p-4"
      onSubmit={(e) => { e.preventDefault(); propose.mutate() }}
    >
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-semibold text-text-secondary">{c.creator}</span>
        <ChoiceSelect
          data-testid="propose-creator"
          required
          value={influencerId}
          onChange={(e) => setInfluencerId(e.target.value)}
          className="h-11 rounded-xl border border-border bg-surface px-3 text-sm text-text-primary"
        >
          <option value="">—</option>
          {(roster.data?.influencers ?? []).map((i) => (
            <option key={i.id} value={i.id}>{i.name} {i.handle ? `(${i.handle})` : ''}</option>
          ))}
        </ChoiceSelect>
      </label>

      <label className="flex flex-col gap-1 text-sm">
        <span className="font-semibold text-text-secondary">{c.fee}</span>
        <input
          data-testid="propose-fee" inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)}
          className="h-11 rounded-xl border border-border bg-surface px-3 text-sm text-text-primary" dir="ltr"
        />
      </label>

      <label className="flex flex-col gap-1 text-sm">
        <span className="font-semibold text-text-secondary">{c.why}</span>
        <textarea
          data-testid="propose-rationale" rows={3} value={rationale} onChange={(e) => setRationale(e.target.value)}
          className="rounded-xl border border-border bg-surface p-3 text-sm text-text-primary"
        />
      </label>

      {propose.isError && <p className="text-sm text-danger">{toApiError(propose.error).message}</p>}

      <div className="flex gap-2">
        <Button type="submit" size="sm" loading={propose.isPending} data-testid="propose-submit">{c.submit}</Button>
        <Button type="button" size="sm" variant="secondary" onClick={onDone}>{c.cancel}</Button>
      </div>
    </form>
  )
}

function NominationCard({
  nomination: n, c, canManage, canApprove, onChanged, picked, onPick,
}: {
  nomination: Nomination
  c: Copy
  canManage: boolean
  canApprove: boolean
  onChanged: () => void
  /** `null` while nobody is choosing what to send. */
  picked: boolean | null
  onPick: () => void
}) {
  const ar = useUi((s) => s.locale) === 'ar'
  const [rejecting, setRejecting] = useState(false)
  const [scheduling, setScheduling] = useState(false)
  const [note, setNote] = useState('')
  const [title, setTitle] = useState('')

  const decide = useMutation({
    mutationFn: (v: { decision: 'approved' | 'rejected'; note?: string; day?: string }) => v.day ? decideNomination(n.id, v.decision, v.note, v.day) : decideNomination(n.id, v.decision, v.note),
    onSuccess: () => { setRejecting(false); setScheduling(false); onChanged() },
  })
  const withdraw = useMutation({ mutationFn: () => withdrawNomination(n.id), onSuccess: onChanged })
  const convert = useMutation({ mutationFn: () => convertNomination(n.id, { title }), onSuccess: onChanged })

  const statusLabel = {
    proposed: c.st_proposed, approved: c.st_approved, rejected: c.st_rejected, withdrawn: c.st_withdrawn,
  }[n.status]
  const name = n.influencer?.name ?? '—'

  return (
    <li data-testid="nomination-card" data-status={n.status}
      className={`flex min-w-0 flex-col overflow-hidden rounded-3xl border bg-surface ${picked ? 'border-brand-600 ring-2 ring-brand-500' : 'border-border'}`}>
      <div aria-hidden className={`h-1.5 ${STRIP[n.status]}`} />
      <div className="flex flex-col gap-2 p-2.5">
        <div className="flex items-center gap-2">
          <Avatar name={name} platform={n.influencer?.primary_platform ?? null} size="sm" />
          <div className="min-w-0 flex-1">
            <p title={name} className="truncate font-heading text-sm font-extrabold text-text-primary">{name}</p>
            {n.influencer?.handle && <p className="truncate text-xs text-text-muted"><bdi dir="ltr">{n.influencer.handle}</bdi></p>}
          </div>
          {picked !== null && (
            <input type="checkbox" data-testid="pick-nomination" aria-label={name} checked={picked} onChange={onPick} className="h-5 w-5 accent-brand-600" />
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1 text-xs font-bold">
          <span className={`rounded-full px-2 py-0.5 ${STATUS_TONE[n.status]}`}>{statusLabel}</span>
          {n.influencer?.followers != null && (
            <span title={c.followers} className="tnum rounded-full bg-surface-secondary px-2.5 py-1 text-text-primary" dir="ltr">{compact(n.influencer.followers)}</span>
          )}
          {n.proposed_fee && (
            <span className="tnum rounded-full bg-brand-primary-soft px-2.5 py-1 text-brand-700"><Num>{withMark(n.proposed_fee, n.currency)}</Num></span>
          )}
          {n.scheduled_on && <span className="flex items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 text-success"><CalendarDays size={12} aria-hidden /><bdi className="tnum">{n.scheduled_on}</bdi></span>}
          {n.by_client && <span className="flex items-center gap-1 rounded-full bg-info/15 px-2.5 py-1 text-info"><BadgeCheck size={12} aria-hidden />{ar ? 'قرار العميل' : 'Client'}</span>}
        </div>

        {n.rationale && <p className="line-clamp-2 text-xs leading-relaxed text-text-secondary">{n.rationale}</p>}

        {/* A rejection is shown WITH its reason. Hiding it is what makes the same creator come back. */}
        {n.decision_note && (
          <p data-testid="decision-note" className="rounded-xl bg-surface-secondary p-3 text-xs text-text-secondary">
            <span className="font-semibold text-text-primary">{c.decided}: </span>{n.decision_note}
          </p>
        )}

        {n.collaboration_id && (
          <p className="flex items-center gap-1 text-xs font-semibold text-success"><Check size={13} aria-hidden />{c.became}</p>
        )}

        {n.status === 'proposed' && !scheduling && (
          <div className="flex flex-col gap-1.5">
            {canApprove && (
              <>
                <Button size="sm" data-testid="approve-nomination" loading={decide.isPending}
                  onClick={() => decide.mutate({ decision: 'approved' })}>
                  <Check size={14} className="me-1" /> {c.approve}
                </Button>
                <Button size="sm" variant="secondary" data-testid="schedule-nomination" onClick={() => setScheduling(true)}>
                  <CalendarDays size={14} className="me-1" /> {c.schedule}
                </Button>
                <Button size="sm" variant="secondary" data-testid="reject-nomination" onClick={() => setRejecting((v) => !v)}>
                  <X size={14} className="me-1" /> {c.reject}
                </Button>
              </>
            )}
            {canManage && (
              <button type="button" disabled={withdraw.isPending} onClick={() => withdraw.mutate()} className="py-1 text-xs font-semibold text-text-muted hover:text-danger">
                {c.withdraw}
              </button>
            )}
          </div>
        )}

        {scheduling && <PickDay ar={ar} busy={decide.isPending} onCancel={() => setScheduling(false)} onPick={(day) => decide.mutate({ decision: 'approved', day })} />}

        {rejecting && (
          <div className="flex flex-col gap-2">
            <textarea
              data-testid="reject-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)}
              placeholder={c.reject_reason}
              className="rounded-xl border border-border bg-surface p-3 text-sm text-text-primary"
            />
            {/* Said before the request is made, because the server refuses it either way — this is the
                explanation, not the enforcement. */}
            {note.trim() === '' && <p className="text-xs text-text-muted">{c.reject_needs_reason}</p>}
            <Button
              size="sm" variant="danger" data-testid="confirm-reject"
              disabled={note.trim() === ''} loading={decide.isPending}
              onClick={() => decide.mutate({ decision: 'rejected', note })}
            >
              {c.confirm_reject}
            </Button>
          </div>
        )}

        {/* Offered only where it is real: approved, and not already turned into work. */}
        {n.is_convertible && canManage && (
          <div className="flex flex-wrap items-end gap-2 border-t border-border pt-3">
            <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
              <span className="font-semibold text-text-secondary">{c.collab_title}</span>
              <input
                data-testid="collab-title" value={title} onChange={(e) => setTitle(e.target.value)}
                className="h-11 w-full rounded-xl border border-border bg-surface px-3 text-sm text-text-primary"
              />
            </label>
            <Button size="sm" data-testid="convert-nomination" disabled={title.trim() === ''} loading={convert.isPending}
              onClick={() => convert.mutate()}>
              {c.make_collab}
            </Button>
          </div>
        )}

        {decide.isError && <p className="text-sm text-danger">{toApiError(decide.error).message}</p>}
        {convert.isError && <p className="text-sm text-danger">{toApiError(convert.error).message}</p>}
      </div>
    </li>
  )
}
