import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, CircleDashed, Clock, Lock, ShieldCheck } from 'lucide-react'
import { getReviewChecklists, setReviewRequirement, type ReviewChecklist, type ReviewItem, type ReviewStatus } from './reviewApi'
import { Skeleton } from '@/components/ui/States'
import { useUi } from '@/stores/ui'
import { QueryFailure } from '@/components/ui/QueryFailure'
import { ChoiceSelect } from '@/components/ui/Select'
import { InfoTip } from '@/components/fit/InfoTip'
import { KpiMini, KpiStrip } from '@/components/fit/KpiMini'
import { Num } from '@/components/ui/Num'
import { ProviderMark } from '@/components/ProviderMark'

/**
 * REVIEW-001 — eight checklists, one per platform, because there are eight different reviews.
 *
 * ## Why not one list with eight columns
 *
 * Google approves the consent screen and the developer token on separate tracks. Meta wants business
 * verification of the legal entity. TikTok whitelists advertiser ids in sandbox, so an app can pass
 * every internal test and reach nothing in production. Snapchat hangs ad accounts off an
 * organisation. A shared checklist would be wrong in both directions at once — silent about the
 * requirement that actually blocks each one, and demanding things that do not apply.
 *
 * ## Why some rows cannot be ticked
 *
 * The rows this application can answer itself are answered, and shown with their value. Letting an
 * operator mark the redirect URI «approved» by hand would produce a checklist that disagrees with
 * itself the moment the page reloads — and, worse, one that says a submission is ready when the URL
 * it will actually send is still HTTP.
 */

const STATUS_ORDER: ReviewStatus[] = ['missing', 'ready', 'submitted', 'approved']

function statusTone(status: ReviewStatus): string {
  return {
    missing: 'bg-[var(--danger-background)] text-danger',
    ready: 'bg-surface-secondary text-text-secondary',
    submitted: 'bg-[var(--warning-background)] text-text-secondary',
    approved: 'bg-[var(--success-background)] text-success',
  }[status]
}

function StatusIcon({ status }: { status: ReviewStatus }) {
  if (status === 'approved') return <ShieldCheck size={14} />
  if (status === 'submitted') return <Clock size={14} />
  if (status === 'ready') return <Check size={14} />
  return <CircleDashed size={14} />
}

export function ProviderReviewPage() {
  const { locale } = useUi()
  const ar = locale === 'ar'
  const qc = useQueryClient()
  const [openProvider, setOpenProvider] = useState<string | null>(null)

  const query = useQuery({ queryKey: ['admin', 'provider-review'], queryFn: getReviewChecklists })

  const update = useMutation({
    mutationFn: (v: { provider: string; requirement: string; status: ReviewStatus }) =>
      setReviewRequirement(v.provider, v.requirement, { status: v.status }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'provider-review'] }),
  })

  const label = (s: ReviewStatus) => ({
    missing: ar ? 'ناقص' : 'Missing',
    ready: ar ? 'جاهز' : 'Ready',
    submitted: ar ? 'قُدِّم' : 'Submitted',
    approved: ar ? 'معتمد' : 'Approved',
  }[s])

  if (query.isLoading) return <div className="space-y-3"><Skeleton className="h-20" /><Skeleton className="h-64" /></div>
  if (query.isError) {
    return <QueryFailure error={query.error} ar={ar} testId="provider-review-failure" onRetry={() => void query.refetch()}
      fallbackTitle={ar ? 'تعذّر تحميل قوائم المراجعة.' : 'The review checklists could not be loaded.'} />
  }

  const providers = query.data?.providers ?? []

  const renderItem = (checklist: ReviewChecklist, item: ReviewItem) => (
    <li key={item.key} data-testid={`review-${checklist.provider}-${item.key}`} className="rounded-xl border border-border bg-surface p-3.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-text-primary">
            {ar ? item.label_ar : item.label_en}
            {/*
              A padlock rather than a disabled control: this row is a FACT the system already knows,
              not a task somebody forgot to complete.
            */}
            {!item.editable && <Lock size={12} className="text-text-muted" aria-label={ar ? 'يحدده النظام' : 'Determined by the system'} />}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-text-secondary">{ar ? item.why_ar : item.why_en}</p>

          {item.value && (
            <code className="text-start mt-2 block overflow-x-auto rounded-lg bg-surface-secondary px-2.5 py-1.5 text-xs text-text-primary" dir="ltr">
              {item.value}
            </code>
          )}
          {(ar ? item.detail_ar : item.detail_en) && (
            <p className="mt-1.5 text-xs font-semibold text-danger">{ar ? item.detail_ar : item.detail_en}</p>
          )}
        </div>

        {item.editable ? (
          <ChoiceSelect
            data-testid={`review-${checklist.provider}-${item.key}-status`}
            value={item.status}
            disabled={update.isPending} onChange={(e) => update.mutate({ provider: checklist.provider, requirement: item.key, status: e.target.value as ReviewStatus })}
            className="h-9 shrink-0 rounded-lg border border-border bg-surface px-2 text-xs font-semibold text-text-primary"
          >
            {STATUS_ORDER.map((s) => <option key={s} value={s}>{label(s)}</option>)}
          </ChoiceSelect>
        ) : (
          <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${statusTone(item.status)}`}>
            <StatusIcon status={item.status} /> {label(item.status)}
          </span>
        )}
      </div>
    </li>
  )

  const totals = providers.reduce((t, c) => ({
    total: t.total + c.summary.total,
    missing: t.missing + c.summary.missing,
    approved: t.approved + c.summary.approved,
    complete: t.complete + (c.summary.missing === 0 ? 1 : 0),
  }), { total: 0, missing: 0, approved: 0, complete: 0 })

  return (
    <div className="space-y-4">
      <h1 className="flex items-center gap-2 font-heading text-3xl font-extrabold tracking-tight text-text-primary">
        {ar ? 'جاهزية مراجعة المزوّدين' : 'Provider review readiness'}
        <InfoTip label={ar ? 'عن الصفحة' : 'About this page'} text={ar
          ? 'لكل منصة متطلباتها الخاصة. ما يستطيع النظام تحديده محدَّد هنا ولا يُعدَّل يدويًا؛ وما يحدث داخل لوحة المزوّد تسجّله بنفسك.'
          : 'Each platform has its own requirements. What the system can determine is shown and cannot be edited by hand; what happens inside the provider’s console, you record yourself.'} />
      </h1>

      {/* ADMIN-PROVIDER-REVIEW-BOARD-001 — the whole picture first, then one card per platform with its progress. */}
      <KpiStrip cols={4} testid="review-strip">
        <KpiMini icon={ShieldCheck} tone="brand" label={ar ? 'المنصات' : 'Platforms'} value={<Num className="tnum">{providers.length}</Num>} />
        <KpiMini icon={Check} tone="success" label={ar ? 'مكتملة للتقديم' : 'Ready to submit'} value={<Num className="tnum">{totals.complete}</Num>} />
        <KpiMini icon={CircleDashed} tone={totals.missing > 0 ? 'warning' : 'neutral'} label={ar ? 'متطلبات ناقصة' : 'Missing items'} value={<Num className="tnum">{totals.missing} / {totals.total}</Num>} />
        <KpiMini icon={Clock} tone="info" label={ar ? 'معتمد' : 'Approved'} value={<Num className="tnum">{totals.approved}</Num>} />
      </KpiStrip>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 [&>*]:min-w-0 md:[&>*:last-child:nth-child(odd)]:col-span-2">
        {providers.map((c) => {
          const open = openProvider === c.provider
          const name = ar ? c.label_ar : c.label
          const done = c.summary.total === 0 ? 100 : Math.round(((c.summary.total - c.summary.missing) / c.summary.total) * 100)
          return (
            <section key={c.provider} data-testid={`review-provider-${c.provider}`} className={`rounded-2xl border border-border bg-surface ${open ? 'md:col-span-2' : ''}`}>
              <button
                type="button"
                onClick={() => setOpenProvider(open ? null : c.provider)}
                aria-expanded={open}
                className="flex w-full items-center gap-3 p-4 text-start"
              >
                <ProviderMark provider={c.provider} size={36} />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate font-heading text-sm font-extrabold text-text-primary" title={name}>{name}</span>
                    {/* The one number an operator wants at a glance. */}
                    <span
                      data-testid={`review-${c.provider}-summary`}
                      className={`rounded-full px-2 py-0.5 text-xs font-semibold ${c.summary.missing > 0 ? statusTone('missing') : statusTone('ready')}`}
                    >
                      {c.summary.missing > 0
                        ? (ar ? `ناقص ${c.summary.missing} من ${c.summary.total}` : `${c.summary.missing} of ${c.summary.total} missing`)
                        : (ar ? 'مكتمل للتقديم' : 'Ready to submit')}
                    </span>
                    {c.summary.approved > 0 && (
                      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${statusTone('approved')}`}>
                        {ar ? `معتمد ${c.summary.approved}` : `${c.summary.approved} approved`}
                      </span>
                    )}
                  </span>
                  <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-surface-secondary" aria-hidden>
                    <span className={`block h-full rounded-full ${done === 100 ? 'bg-success' : 'bg-brand-gold'}`} style={{ width: `${done}%` }} />
                  </span>
                </span>
                <span className="shrink-0 text-xs font-semibold text-text-muted">{open ? (ar ? 'إخفاء' : 'Hide') : (ar ? 'عرض' : 'Show')}</span>
              </button>

              {open && <ul className="space-y-2 border-t border-border p-4">{c.items.map((i) => renderItem(c, i))}</ul>}
            </section>
          )
        })}
      </div>
    </div>
  )
}
