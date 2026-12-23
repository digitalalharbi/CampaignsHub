import { useMemo, useState } from 'react'
import { PlatformDot } from '@/features/creatorNetwork/parts'
import type { CreatorCard } from '@/features/creatorNetwork/api'
import { ContentPopup, type Piece } from '@/features/creatorNetwork/ContentPopup'
import '@/features/creatorNetwork/network.css'
import { localStill } from '@/features/content/providerMedia'
import { compact } from './compact'
import { Cover } from './Cover'
import { DELIVERABLE_STATE, deliverableType, labelOf } from './labels'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Image as ImageIcon, Play } from 'lucide-react'
import { fetchCollaborations, updateDeliverable, type Collaboration, type Deliverable } from './api'
import { Button } from '@/components/ui/Button'
import { ErrorState, Skeleton } from '@/components/ui/States'
import { toApiError } from '@/lib/api/client'
import { useUi } from '@/stores/ui'
import { Num } from '@/components/ui/Num'

/**
 * `/influencers/deliverables` — what is owed, across every agreement (INFL-001).
 *
 * The collaborations page answers "how is this agreement going?"; this one answers the question that
 * cuts the other way — "what is late, right now, anywhere?" — which is invisible when the work is
 * only ever grouped under its own agreement.
 *
 * Overdue is computed on the server from the due date and the status together, so a published post
 * is never called late no matter when it went up.
 */

type Row = Deliverable & { collaboration: Collaboration }

const STATUS_FLOW: { key: string; ar: string; en: string }[] = [
  { key: 'submitted', ar: 'تم التسليم', en: 'Submitted' },
  { key: 'approved', ar: 'تم الاعتماد', en: 'Approved' },
  { key: 'published', ar: 'تم النشر', en: 'Published' },
]

export function DeliverablesPage() {
  const ar = useUi((s) => s.locale) === 'ar'
  const qc = useQueryClient()
  const [onlyLate, setOnlyLate] = useState(false)
  const [state, setState] = useState('')
  const [platform, setPlatform] = useState('')
  const [open, setOpen] = useState<number | null>(null)

  const query = useQuery({
    queryKey: ['influencers', 'collaborations', ''],
    queryFn: () => fetchCollaborations(),
  })

  const advance = useMutation({
    mutationFn: ({ row, status }: { row: Row; status: string }) =>
      updateDeliverable(row.collaboration.id, row.id, { status }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['influencers', 'collaborations'] }),
  })

  const rows = useMemo<Row[]>(() => {
    const all = (query.data?.collaborations ?? []).flatMap((c) =>
      c.deliverables.map((d) => ({ ...d, collaboration: c })),
    )

    // Late first, then by due date. Anything undated sorts last — it cannot be late, and putting it
    // among dated work would make the top of the list look busier than it is.
    return all.sort((a, b) => {
      if (a.is_overdue !== b.is_overdue) return a.is_overdue ? -1 : 1
      if (a.due_on === null) return 1
      if (b.due_on === null) return -1

      return a.due_on.localeCompare(b.due_on)
    })
  }, [query.data])

  const shown = onlyLate ? rows.filter((r) => r.is_overdue) : rows
  const listed = shown.filter((r) => (state === '' || r.status === state) && (platform === '' || r.platform === platform))
  const playable = listed.filter((r) => r.submitted_url)
  const states = COLUMNS.filter((x) => rows.some((r) => r.status === x))
  const platforms = [...new Set(rows.map((r) => r.platform).filter((x): x is string => !!x))]
  const lateCount = rows.filter((r) => r.is_overdue).length
  const error = advance.isError ? toApiError(advance.error) : null

  if (query.isPending) {
    return <div className="grid gap-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-16" />)}</div>
  }

  if (query.isError || !query.data) {
    return (
      <ErrorState
        error={query.error}
        title={ar ? 'تعذّر تحميل المحتوى.' : 'Deliverables could not be loaded.'}
        onRetry={() => void query.refetch()}
      />
    )
  }

  const canManage = query.data.can_manage

  return (
    <div className="w-full">
      <h1 className="mb-2 font-heading text-xl font-extrabold text-text-primary">{ar ? 'المحتوى' : 'Deliverables'}</h1>

      {rows.length > 0 && <Flow rows={rows} ar={ar} />}

      <div className="mb-2 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setOnlyLate(false)}
          aria-pressed={!onlyLate}
          className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${!onlyLate ? 'bg-brand-primary-soft text-brand-700' : 'text-text-secondary hover:bg-surface-hover'}`}
        >
          {ar ? 'الكل' : 'All'} <span className="tnum" dir="ltr">({rows.length})</span>
        </button>
        <button
          type="button"
          data-testid="filter-overdue"
          onClick={() => setOnlyLate(true)}
          aria-pressed={onlyLate}
          className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${onlyLate ? 'bg-warning/15 text-warning' : 'text-text-secondary hover:bg-surface-hover'}`}
        >
          {ar ? 'المتأخر' : 'Overdue'} <span className="tnum" dir="ltr">({lateCount})</span>
        </button>
        {states.map((x) => (
          <button key={x} type="button" data-testid={`filter-${x}`} aria-pressed={state === x} onClick={() => setState(state === x ? '' : x)}
            className={`rounded-full border px-3 py-1 text-xs font-semibold ${state === x ? 'border-brand-600 bg-brand-primary-soft text-brand-700' : 'border-border text-text-secondary'}`}>{labelOf(DELIVERABLE_STATE, x, ar).text}</button>
        ))}
        {platforms.length > 1 && platforms.map((x) => (
          <button key={x} type="button" aria-pressed={platform === x} onClick={() => setPlatform(platform === x ? '' : x)}
            className={`grid h-8 w-10 place-items-center rounded-lg border ${platform === x ? 'border-brand-600' : 'border-border'}`}><PlatformDot platform={x} ar={ar} size={15} /></button>
        ))}
      </div>

      {error && (
        <p role="alert" className="mb-4 rounded-xl bg-[var(--negative-background)] px-4 py-3 text-sm text-danger">
          {error.message}
        </p>
      )}

      {listed.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border px-4 py-12 text-center text-sm text-text-muted">
          {onlyLate
            ? (ar ? 'لا شيء متأخر. ' : 'Nothing is late.')
            : (ar ? 'ما فيه محتوى مطلوب.' : 'Nothing is owed yet.')}
        </p>
      ) : (
        <ul data-testid="deliverables" className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-5">
          {listed.map((row) => {
            const next = canManage ? nextStep(row.status) : null
            const look = labelOf(DELIVERABLE_STATE, row.status, ar)
            const still = localStill(row.thumbnail_url ?? null)
            const who = row.collaboration.influencer?.name
            const main = row.figures?.views ?? row.figures?.impressions
            const openAt = playable.findIndex((r) => r.id === row.id)

            return (
              <li key={row.id} data-testid={`deliverable-${row.id}`} className={`flex min-w-0 flex-col gap-2 rounded-xl border bg-surface p-2 ${row.is_overdue ? 'border-danger/50' : 'border-border'}`}>
                <span className="relative block aspect-[4/5] w-full overflow-hidden rounded-lg bg-surface-secondary">
                  <Cover still={still} embed={row.embed}>
                    <span className="absolute inset-0 grid place-content-center justify-items-center gap-2 px-2 text-center text-text-muted">
                      {row.platform ? <PlatformDot platform={row.platform} ar={ar} size={30} /> : <ImageIcon size={28} aria-hidden />}
                      <span className="text-xs font-bold">{deliverableType(row.type, ar)}</span>
                      <span className="text-xs">{row.submitted_url ? (ar ? 'المنصة ما تعطي غلاف' : 'No cover from the platform') : (ar ? 'بانتظار الفيديو' : 'Awaiting the video')}</span>
                    </span>
                  </Cover>
                  <span className={`absolute start-1.5 top-1.5 rounded-full bg-surface px-2 py-0.5 text-xs font-bold ${look.tone.split(' ').pop()}`}>{look.text}</span>
                  {openAt >= 0 && (
                    <button type="button" data-testid={`open-${row.id}`} aria-label={ar ? 'عرض المحتوى' : 'View content'} onClick={() => setOpen(openAt)} className={`absolute inset-0 grid p-2 ${still || row.embed ? 'place-items-center' : 'place-items-end'}`}>
                      <span aria-hidden className="grid h-10 w-10 place-items-center rounded-full bg-black/55 text-white"><Play size={17} /></span>
                    </button>
                  )}
                </span>
                <p className="truncate text-xs font-bold text-text-primary">{row.collaboration.title}</p>
                <p className="flex min-w-0 items-center gap-1.5 text-xs text-text-muted">
                  {row.platform && <PlatformDot platform={row.platform} ar={ar} size={13} />}
                  <span className="truncate">{who ?? deliverableType(row.type, ar)}</span>
                </p>
                <dl className="grid grid-cols-2 gap-1.5 text-center">
                  <div className="rounded-lg bg-surface-secondary p-1.5">
                    <dt className="truncate text-xs font-semibold text-text-muted">{row.is_overdue ? (ar ? 'متأخر' : 'Late') : (ar ? 'الموعد' : 'Due')}</dt>
                    <dd className={`tnum truncate text-xs font-bold ${row.is_overdue ? 'text-danger' : 'text-text-primary'}`}><Num>{row.due_on ?? '—'}</Num></dd>
                  </div>
                  <div className="rounded-lg bg-surface-secondary p-1.5">
                    <dt className="truncate text-xs font-semibold text-text-muted">{row.figures?.views != null || main == null ? (ar ? 'المشاهدات' : 'Views') : (ar ? 'الظهور' : 'Impressions')}</dt>
                    <dd className="tnum truncate text-xs font-bold text-text-primary">{main == null ? '—' : <Num>{compact(main)}</Num>}</dd>
                  </div>
                </dl>
                {next !== null && (
                  <Button size="sm" variant="secondary" className="mt-auto" disabled={advance.isPending} onClick={() => advance.mutate({ row, status: next.key })}>
                    {ar ? next.ar : `Mark ${next.en.toLowerCase()}`}
                  </Button>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {open !== null && playable[open] && (
        <ContentPopup
          pieces={playable.map(asPiece)} at={open} all={[]} ar={ar} canManage={false} onMove={setOpen} onClose={() => setOpen(null)}
          creator={whoIs(playable[open])}
        />
      )}
    </div>
  )
}

/** A piece of owed work, as the content popup reads any other piece. */
function asPiece(row: Row): Piece {
  return {
    id: row.id, provider: row.platform, embed: row.embed ?? null, thumbnail: row.thumbnail_url ?? null, url: row.submitted_url,
    title: row.collaboration.title, brand: row.collaboration.client?.name ?? null, ad: false, published_at: row.published_at, stats: row.figures ?? {},
  }
}

/** Only what the popup says about a person here: their name and handle. */
function whoIs(row: Row): CreatorCard {
  const person = row.collaboration.influencer

  return {
    id: person?.id ?? row.id, name: person?.name ?? '—', handle: person?.handle ?? null, country: null, categories: [], avatar_url: null, platforms: [],
    partnership: null, followers: null, views_28d: null, returning_rate: null, stills: [], source: 'manual', updated_at: null, email: null, phone: null,
  }
}

/** Where all the owed work is, as one bar: each state takes its share of the width. */
function Flow({ rows, ar }: { rows: Row[]; ar: boolean }) {
  const parts = COLUMNS.map((state) => ({ state, n: rows.filter((r) => r.status === state).length })).filter((p) => p.n > 0)
  const published = rows.filter((r) => r.status === 'published').length

  return (
    <div data-testid="content-flow" className="mb-2 flex items-center gap-3 rounded-xl border border-border bg-surface p-2">
      <div className="flex h-3 flex-1 gap-0.5 overflow-hidden rounded-full">
        {parts.map((p) => <span key={p.state} title={`${labelOf(DELIVERABLE_STATE, p.state, ar).text} ${p.n}`} className={BAR[p.state]} style={{ flexGrow: p.n }} />)}
      </div>
      <b className="tnum whitespace-nowrap text-xs text-text-primary">{ar ? 'المنشور' : 'Published'} <Num>{published}/{rows.length}</Num></b>
    </div>
  )
}

const COLUMNS = ['pending', 'submitted', 'rejected', 'approved', 'published', 'cancelled']

const BAR: Record<string, string> = { pending: 'bg-warning', submitted: 'bg-info', rejected: 'bg-danger', approved: 'bg-success', published: 'bg-brand-600', cancelled: 'bg-border' }

/** The next honest step, or null when there is nothing left to advance to. */
function nextStep(status: string): { key: string; ar: string; en: string } | null {
  const index = STATUS_FLOW.findIndex((s) => s.key === status)

  if (status === 'pending') return STATUS_FLOW[0]
  if (index === -1 || index === STATUS_FLOW.length - 1) return null

  return STATUS_FLOW[index + 1]
}
