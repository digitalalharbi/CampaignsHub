import { useState } from 'react'
import { withMark } from '@/lib/money/mark'
import { useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarDays, Check, Loader2, PartyPopper, Users, X } from 'lucide-react'
import { answerPublicNomination, fetchPublicNominations, type PublicNominee } from './api'
import { Avatar } from './Avatar'
import { compact } from './compact'
import { PickDay } from './PickDay'
import { toApiError } from '@/lib/api/client'
import { useUi } from '@/stores/ui'
import { Num } from '@/components/ui/Num'

/**
 * INFLUENCER-APPROVAL-LINK-001 — `/ok/:code`, read by a client with no account and no workspace around it.
 * One creator at a time, two large answers, and a summary when there is nothing left to answer.
 */
export function PublicNominationPage() {
  const { code = '' } = useParams()
  const ar = useUi((s) => s.locale) === 'ar'
  const qc = useQueryClient()
  const key = ['public-nominations', code]
  const page = useQuery({ queryKey: key, queryFn: () => fetchPublicNominations(code), retry: false })
  const [rejecting, setRejecting] = useState(false)
  const [note, setNote] = useState('')
  const [scheduling, setScheduling] = useState(false)

  const answer = useMutation({
    mutationFn: (v: { id: string; decision: 'approved' | 'rejected'; note?: string; day?: string }) => answerPublicNomination(code, v.id, v.decision, v.note, v.day),
    onSuccess: (updated) => {
      qc.setQueryData(key, (old: typeof page.data) => old && { ...old, creators: old.creators.map((c) => (c.id === updated.id ? updated : c)) })
      setRejecting(false)
      setScheduling(false)
      setNote('')
    },
  })

  const creators = page.data?.creators ?? []
  const current = creators.find((c) => c.status === 'proposed')

  return (
    <main dir={ar ? 'rtl' : 'ltr'} data-testid="public-nominations" className="flex min-h-screen flex-col items-center gap-4 bg-background px-4 py-6">
      {page.isPending ? (
        <Loader2 className="mt-24 animate-spin text-brand-600" aria-label={ar ? 'جاري التحميل' : 'Loading'} />
      ) : page.isError ? (
        <p role="alert" className="mt-24 max-w-sm text-center text-sm text-text-secondary">{ar ? 'هذا الرابط مغلق أو انتهت مدته.' : 'This link is closed or has expired.'}</p>
      ) : (
        <>
          <h1 className="text-center font-heading text-xl font-extrabold text-text-primary">{page.data.title}</h1>
          <ol aria-label={ar ? 'التقدم' : 'Progress'} className="flex w-full max-w-sm gap-1">
            {creators.map((c) => (
              <li key={c.id} className={`h-1.5 flex-1 rounded-full ${c.status === 'approved' ? 'bg-success' : c.status === 'rejected' ? 'bg-danger' : c.id === current?.id ? 'bg-brand-600' : 'bg-border'}`} />
            ))}
          </ol>

          {current ? (
            <>
              <Ticket key={current.id} creator={current} />
              {scheduling ? (
                <div className="w-full max-w-sm"><PickDay ar={ar} busy={answer.isPending} onCancel={() => setScheduling(false)} onPick={(day) => answer.mutate({ id: current.id, decision: 'approved', day })} /></div>
              ) : rejecting ? (
                <form className="flex w-full max-w-sm flex-col gap-2" onSubmit={(e) => { e.preventDefault(); answer.mutate({ id: current.id, decision: 'rejected', note: note.trim() }) }}>
                  <div className="flex flex-wrap justify-center gap-1.5">
                    {(ar ? ['الجمهور غير مناسب', 'السعر مرتفع', 'الأسلوب لا يناسبنا'] : ['Wrong audience', 'Too expensive', 'Not our style']).map((why) => (
                      <button key={why} type="button" aria-pressed={note === why} onClick={() => setNote(why)}
                        className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${note === why ? 'border-brand-600 text-brand-600' : 'border-border text-text-secondary'}`}>{why}</button>
                    ))}
                  </div>
                  <textarea aria-label={ar ? 'السبب' : 'Reason'} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder={ar ? 'السبب' : 'Reason'}
                    className="rounded-xl border border-border bg-surface p-3 text-sm text-text-primary" />
                  <div className="flex gap-2">
                    <button type="submit" data-testid="public-confirm-reject" disabled={note.trim() === '' || answer.isPending} className="flex-1 rounded-full bg-danger py-3 text-sm font-bold text-white disabled:opacity-50">{ar ? 'تأكيد' : 'Confirm'}</button>
                    <button type="button" onClick={() => setRejecting(false)} className="rounded-full border border-border px-5 text-sm font-semibold text-text-secondary">{ar ? 'رجوع' : 'Back'}</button>
                  </div>
                </form>
              ) : (
                <div className="flex w-full max-w-sm flex-col gap-2">
                  <button type="button" data-testid="public-approve" disabled={answer.isPending} onClick={() => answer.mutate({ id: current.id, decision: 'approved' })}
                    className="flex items-center justify-center gap-2 rounded-full bg-success py-3.5 text-base font-bold text-white transition-transform active:scale-95 disabled:opacity-50 motion-reduce:transition-none"><Check size={20} aria-hidden />{ar ? 'اعتمد' : 'Approve'}</button>
                  <button type="button" data-testid="public-schedule" disabled={answer.isPending} onClick={() => setScheduling(true)}
                    className="flex items-center justify-center gap-2 rounded-full border-2 border-brand-600 py-3 text-base font-bold text-brand-600 disabled:opacity-50"><CalendarDays size={20} aria-hidden />{ar ? 'جدولة الموعد' : 'Schedule a date'}</button>
                  <button type="button" data-testid="public-reject" disabled={answer.isPending} onClick={() => setRejecting(true)}
                    className="flex items-center justify-center gap-2 rounded-full border-2 border-danger py-3 text-base font-bold text-danger disabled:opacity-50"><X size={20} aria-hidden />{ar ? 'غير مناسب' : 'Not suitable'}</button>
                </div>
              )}
              {answer.isError && <p role="alert" className="text-sm text-danger">{toApiError(answer.error).message}</p>}
            </>
          ) : (
            <Summary creators={creators} ar={ar} />
          )}
        </>
      )}
    </main>
  )
}

function Ticket({ creator: c }: { creator: PublicNominee }) {
  return (
    <article data-testid="public-creator" className="w-full max-w-sm overflow-hidden rounded-3xl border border-border bg-surface text-center">
      <div aria-hidden className="h-20 bg-gradient-to-br from-brand-600 to-info" />
      <div className="-mt-14 flex flex-col items-center gap-2 px-5 pb-6">
        <Avatar name={c.name ?? '?'} platform={c.platform} size="lg" />
        <h2 className="font-heading text-2xl font-extrabold text-text-primary">{c.name}</h2>
        {c.handle && <p dir="ltr" className="text-sm text-text-muted">{c.handle}</p>}
        <div className="flex flex-wrap justify-center gap-2">
          {c.followers !== null && <span className="flex items-center gap-1 rounded-full bg-surface-secondary px-3 py-1.5 text-sm font-bold text-text-primary"><Users size={14} aria-hidden /><bdi className="tnum">{compact(c.followers)}</bdi></span>}
          {c.fee !== null && <Num className="tnum rounded-full bg-brand-primary-soft px-3 py-1.5 text-sm font-bold text-brand-700">{withMark(Number(c.fee).toLocaleString('en-US'), c.currency)}</Num>}
        </div>
        {c.why && <p className="text-sm leading-relaxed text-text-secondary">{c.why}</p>}
      </div>
    </article>
  )
}

function Summary({ creators, ar }: { creators: PublicNominee[]; ar: boolean }) {
  return (
    <section data-testid="public-summary" className="flex w-full max-w-sm flex-col items-center gap-3">
      <PartyPopper size={40} className="text-brand-600" aria-hidden />
      <p className="font-heading text-lg font-extrabold text-text-primary">{ar ? 'وصلنا ردّكم، شكرًا' : 'We have your answers, thank you'}</p>
      <ul className="w-full">
        {creators.map((c) => (
          <li key={c.id} className="flex items-center gap-3 border-b border-border py-2 last:border-0">
            <Avatar name={c.name ?? '?'} platform={c.platform} />
            <span className="min-w-0 flex-1 truncate text-sm font-bold text-text-primary">{c.name}</span>
            {c.scheduled_on && <bdi className="tnum flex items-center gap-1 text-xs font-bold text-brand-600"><CalendarDays size={13} aria-hidden />{c.scheduled_on}</bdi>}
            {c.status === 'approved' ? <Check className="text-success" aria-label={ar ? 'معتمد' : 'Approved'} /> : <X className="text-danger" aria-label={ar ? 'غير مناسب' : 'Not suitable'} />}
          </li>
        ))}
      </ul>
    </section>
  )
}
