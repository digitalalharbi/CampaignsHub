import { useMemo, useState } from 'react'
import { PlatformDot } from '@/features/creatorNetwork/parts'
import { DELIVERABLE_STATE, deliverableType, labelOf } from './labels'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, ExternalLink } from 'lucide-react'
import { fetchCollaborations, updateDeliverable, type Collaboration, type Deliverable } from './api'
import { Button } from '@/components/ui/Button'
import { ErrorState, Skeleton } from '@/components/ui/States'
import { toApiError } from '@/lib/api/client'
import { useUi } from '@/stores/ui'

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
      </div>

      {error && (
        <p role="alert" className="mb-4 rounded-xl bg-[var(--negative-background)] px-4 py-3 text-sm text-danger">
          {error.message}
        </p>
      )}

      {shown.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border px-4 py-12 text-center text-sm text-text-muted">
          {onlyLate
            ? (ar ? 'لا شيء متأخر. ' : 'Nothing is late.')
            : (ar ? 'ما فيه محتوى مطلوب.' : 'Nothing is owed yet.')}
        </p>
      ) : (
        <div data-testid="deliverables" className="flex flex-col gap-2">
          {COLUMNS.filter((state) => shown.some((r) => r.status === state)).map((state) => {
            const look = labelOf(DELIVERABLE_STATE, state, ar)
            const mine = shown.filter((r) => r.status === state)

            return (
              <section key={state} className="flex min-w-0 flex-col gap-2 rounded-xl bg-surface-secondary p-2">
                <p className="flex items-center gap-2 text-xs font-bold">
                  <span className={`rounded-full px-2 py-0.5 ${look.tone}`}>{look.text}</span><span className="tnum text-text-primary">{mine.length}</span>
                </p>
                {/* A lane per state; its cards stretch to fill the row, so no column stands short beside another. */}
                <ul className="flex flex-wrap items-stretch gap-2">
                  {mine.map((row) => {
                    const next = canManage ? nextStep(row.status) : null
                    const who = row.collaboration.influencer?.name

                    return (
                      <li key={row.id} data-testid={`deliverable-${row.id}`} className={`flex min-w-0 flex-[1_1_200px] flex-col gap-1.5 rounded-lg border bg-surface p-2 ${row.is_overdue ? 'border-danger/50' : 'border-border'}`}>
                        <p className="flex items-center gap-1.5 text-xs font-bold text-text-primary">
                          {row.platform && <PlatformDot platform={row.platform} ar={ar} size={14} />}
                          {deliverableType(row.type, ar)}
                          {row.due_on && (
                            <span className={`tnum ms-auto inline-flex items-center gap-1 ${row.is_overdue ? 'text-danger' : 'font-normal text-text-muted'}`}>
                              {row.is_overdue && <AlertTriangle size={12} aria-label={ar ? 'متأخر' : 'Late'} />}<bdi dir="ltr">{row.due_on}</bdi>
                            </span>
                          )}
                        </p>
                        {who && <p className="truncate text-xs font-semibold text-text-secondary">{who}</p>}
                        <p className="truncate text-xs text-text-muted">{row.collaboration.title}{row.collaboration.client && ` · ${row.collaboration.client.name}`}</p>
                        {row.submitted_url && (
                          <a href={row.submitted_url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline">
                            <ExternalLink size={12} aria-hidden /> {ar ? 'المحتوى' : 'View'}
                          </a>
                        )}
                        {next !== null && (
                          <Button size="sm" variant="secondary" disabled={advance.isPending} onClick={() => advance.mutate({ row, status: next.key })}>
                            {ar ? next.ar : `Mark ${next.en.toLowerCase()}`}
                          </Button>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </section>
            )
          })}
        </div>
      )}
    </div>
  )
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
      <b className="tnum whitespace-nowrap text-xs text-text-primary">{ar ? 'المنشور' : 'Published'} <bdi dir="ltr">{published}/{rows.length}</bdi></b>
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
