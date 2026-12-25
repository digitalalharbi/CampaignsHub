import { useEffect, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Check, Eye, Link2, Mail, Plus, Send, Share2, X } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Skeleton } from '@/components/ui/States'
import { toApiError } from '@/lib/api/client'
import { Num } from '@/components/ui/Num'
import { reportMailOptions, sendReportMail, type ReportMailLink, type ReportMailResult } from './api'

/*
 * REPORT-MAIL-NOW-001 (Owner 2026-12-25 01:29) and REPORT-MAIL-SUMMARY-001 (Owner 2026-12-25 08:02 «القالب وفق العادة كملخصات …
 * نقر لفتح تقرير رابط … ليس بالضرورة يكون عضو بالنظام») — send a report by email now, once.
 *
 * The message is the summaries' layout for the report's period and objective, with one button that opens the link picked here. The
 * client's address is typed (the main use: someone outside the workspace, with no account, who receives the outputs only); team
 * members are pressed, never picked from a list. Each address then says what became of it.
 */

const REASON: Record<string, { ar: string; en: string }> = {
  internal_audience: { ar: 'تقرير داخلي — للفريق فقط', en: 'Internal report — team only' },
  no_delivery: { ar: 'ما فيه صرف ولا ظهور في فترة التقرير', en: 'No spend or impression in the report’s period' },
  unsubscribed: { ar: 'ألغى استلام هذه الرسائل', en: 'Unsubscribed from these messages' },
  suppressed: { ar: 'أوقف هذه الرسائل من تفضيلاته', en: 'Turned these messages off' },
  awaiting_credentials: { ar: 'البريد غير مُعدّ', en: 'Mail is not set up' },
  failed: { ar: 'تعذّر الإرسال', en: 'Could not be sent' },
}

const linkLabel = (l: ReportMailLink, ar: boolean): string => {
  const mode = l.mode === 'live' ? (ar ? 'رابط حي' : 'Live link') : (ar ? 'رابط ثابت' : 'Fixed link')
  return l.trace_mark ? `${mode} · ${l.trace_mark}` : mode
}

export function ReportMailDialog({ projectId, report, ar, onClose, onShareLink }: {
  projectId: string
  report: { id: string; name: string; shareable: boolean }
  ar: boolean
  onClose: () => void
  /** The report's links manager: to create the link the message opens, or to share instead when mail is not ready. */
  onShareLink: () => void
}) {
  const options = useQuery({ queryKey: ['report-mail', projectId, report.id], queryFn: () => reportMailOptions(projectId, report.id), retry: false })
  const [chosen, setChosen] = useState<string[]>([])
  const [typed, setTyped] = useState('')
  const [extra, setExtra] = useState<string[]>([])
  const [subject, setSubject] = useState(report.name)
  const [linkId, setLinkId] = useState<string | null>(null)
  const [results, setResults] = useState<ReportMailResult[] | null>(null)
  const o = options.data
  const usable = (o?.links ?? []).filter((l) => l.available)

  // The link the client already has comes first; otherwise the most viewed. The sender can press another.
  useEffect(() => {
    if (linkId !== null || usable.length === 0) return
    const pick = usable.find((l) => l.with_client) ?? [...usable].sort((a, b) => b.views - a.views)[0]
    setLinkId(pick.id)
  }, [usable, linkId])

  const send = useMutation({
    meta: { feedback: 'none' },
    mutationFn: (recipients: string[]) => sendReportMail(projectId, report.id, recipients, linkId ?? '', subject.trim() || undefined),
    onSuccess: (d) => setResults(d.results),
  })
  const toggle = (email: string) => setChosen((c) => (c.includes(email) ? c.filter((x) => x !== email) : [...c, email]))
  const typedEmail = typed.trim().toLowerCase()
  const validTyped = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(typedEmail)
  const add = () => {
    if (!validTyped || extra.includes(typedEmail) || chosen.includes(typedEmail)) return
    setExtra((x) => [...x, typedEmail])
    setTyped('')
  }
  // An address still in the box is sent too: nobody should lose the client's address for not pressing «إضافة».
  const inBox = validTyped && !extra.includes(typedEmail) && !chosen.includes(typedEmail) ? [typedEmail] : []
  const recipients = [...extra, ...inBox, ...chosen]
  const notReady = o !== undefined && !o.mail_ready
  const noLink = o !== undefined && o.mail_ready && usable.length === 0

  return (
    <Modal
      open
      onClose={onClose}
      title={notReady ? (ar ? 'لم يُرسل التقرير' : 'The report was not sent') : (ar ? 'إرسال التقرير بالبريد' : 'Email the report')}
      footer={(
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>{results ? (ar ? 'تم' : 'Done') : (ar ? 'إغلاق' : 'Close')}</Button>
          {(notReady || noLink) && report.shareable && (
            <Button type="button" data-testid="report-send-notice-share" onClick={onShareLink}>
              {noLink ? <Link2 size={15} aria-hidden /> : <Share2 size={15} aria-hidden />} {noLink ? (ar ? 'إنشاء رابط' : 'Create a link') : (ar ? 'مشاركة رابط آمن' : 'Share a secure link')}
            </Button>
          )}
          {o?.mail_ready && !noLink && !results && (
            <Button type="button" data-testid="report-mail-send" disabled={recipients.length === 0 || linkId === null || send.isPending} onClick={() => send.mutate(recipients)}>
              <Send size={15} aria-hidden /> {ar ? 'إرسال' : 'Send'}{recipients.length > 0 && <> <Num className="tnum">({recipients.length})</Num></>}
            </Button>
          )}
        </div>
      )}
    >
      {options.isLoading ? <Skeleton className="h-32 w-full" /> : notReady ? (
        <p role="status" data-testid="report-send-notice" className="text-sm text-text-secondary">
          {ar
            ? `لم يُرسل «${report.name}»: البريد غير مُعدّ في هذه المساحة، ولم يصل شيء إلى أي مستلم. ${report.shareable ? 'يمكنك مشاركة رابط آمن أو تصدير الملف بدلًا من ذلك.' : 'يمكنك تصدير الملف بدلًا من ذلك.'}`
            : `“${report.name}” was not sent: mail is not set up in this workspace, and nothing reached any recipient. ${report.shareable ? 'You can share a secure link or export the file instead.' : 'You can export the file instead.'}`}
        </p>
      ) : noLink ? (
        <p role="status" data-testid="report-mail-no-link" className="text-sm text-text-secondary">
          {ar ? 'الرسالة تفتح رابط التقرير، وما له رابط فعّال الحين. أنشئ رابطًا ثم أرسله.' : 'The message opens the report’s link, and it has no active link yet. Create one, then send it.'}
        </p>
      ) : results ? (
        <ul className="flex flex-col gap-1.5" data-testid="report-mail-results">
          {results.map((r) => (
            <li key={r.email} data-state={r.state} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm">
              {r.state === 'sending' ? <Check size={15} aria-hidden className="shrink-0 text-success" /> : <X size={15} aria-hidden className="shrink-0 text-danger" />}
              <Num className="min-w-0 flex-1 truncate">{r.email}</Num>
              <span className={`shrink-0 text-xs font-semibold ${r.state === 'sending' ? 'text-success' : 'text-danger'}`}>
                {r.state === 'sending' ? (ar ? 'في الطريق' : 'On its way') : (ar ? REASON[r.reason ?? '']?.ar : REASON[r.reason ?? '']?.en) ?? (ar ? 'تعذّر الإرسال' : 'Not sent')}
              </span>
            </li>
          ))}
        </ul>
      ) : o ? (
        <div className="flex flex-col gap-3" data-testid="report-mail">
          <label className="flex flex-col gap-1 text-xs font-semibold text-text-secondary">
            {ar ? 'عنوان الرسالة' : 'Subject'}
            <input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={300} data-testid="report-mail-subject"
              className="h-10 rounded-lg border border-border bg-surface px-3 text-sm text-text-primary" />
          </label>

          {o.outside_allowed && (
            <div>
              <p className="mb-1.5 text-xs font-semibold text-text-secondary">{ar ? 'بريد العميل أو أي جهة' : 'The client’s or anyone’s address'}</p>
              <div className="flex gap-1.5">
                <input value={typed} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } }}
                  type="email" dir="ltr" placeholder="name@company.com" data-testid="report-mail-address"
                  className="h-10 min-w-0 flex-1 rounded-lg border border-border bg-surface px-3 text-sm text-text-primary" />
                <Button type="button" variant="secondary" disabled={!validTyped} onClick={add} data-testid="report-mail-add"><Plus size={15} aria-hidden /> {ar ? 'إضافة' : 'Add'}</Button>
              </div>
              {extra.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1.5" data-testid="report-mail-extra">
                  {extra.map((e) => (
                    <button key={e} type="button" onClick={() => setExtra((x) => x.filter((y) => y !== e))} data-tip={ar ? 'إزالة' : 'Remove'}
                      className="inline-flex max-w-full items-center gap-1 rounded-full border border-brand-600 bg-brand-600/10 px-3 py-1 text-sm text-text-primary">
                      <Num className="truncate">{e}</Num><X size={13} aria-hidden className="shrink-0" />
                    </button>
                  ))}
                </div>
              )}
              <p className="mt-1 text-xs text-text-muted">{ar ? 'يوصله ملخص التقرير وزر يفتح الرابط — بدون حساب ولا دخول للنظام.' : 'They receive the report’s summary and a button to its link — no account, no access to the system.'}</p>
            </div>
          )}

          {o.members.length > 0 && (
            <div>
              <p className="mb-1.5 text-xs font-semibold text-text-secondary">{ar ? 'الفريق' : 'The team'}</p>
              <div className="flex flex-wrap gap-1.5" data-testid="report-mail-members">
                {o.members.map((m) => {
                  const on = chosen.includes(m.email)
                  return (
                    <button key={m.id} type="button" aria-pressed={on} onClick={() => toggle(m.email)} data-testid={`report-mail-member-${m.email}`}
                      className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm ${on ? 'border-brand-600 bg-brand-600/10 font-semibold text-text-primary' : 'border-border text-text-secondary hover:bg-surface-hover'}`}>
                      {on ? <Check size={14} aria-hidden className="shrink-0 text-brand-600" /> : <Mail size={14} aria-hidden className="shrink-0 text-text-muted" />}
                      <span className="truncate" data-tip={m.email}>{m.name}{m.is_self ? (ar ? ' (أنت)' : ' (you)') : ''}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          <div>
            <p className="mb-1.5 text-xs font-semibold text-text-secondary">{ar ? 'الرابط اللي يفتحه زر الرسالة' : 'The link the message’s button opens'}</p>
            <div className="flex flex-wrap gap-1.5" data-testid="report-mail-links">
              {usable.map((l) => {
                const on = linkId === l.id
                return (
                  <button key={l.id} type="button" aria-pressed={on} onClick={() => setLinkId(l.id)} data-testid={`report-mail-link-${l.id}`}
                    className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm ${on ? 'border-brand-600 bg-brand-600/10 font-semibold text-text-primary' : 'border-border text-text-secondary hover:bg-surface-hover'}`}>
                    {on ? <Check size={14} aria-hidden className="shrink-0 text-brand-600" /> : <Link2 size={14} aria-hidden className="shrink-0 text-text-muted" />}
                    <span className="truncate">{linkLabel(l, ar)}</span>
                    {l.with_client && <span className="shrink-0 rounded-full bg-success/10 px-1.5 text-2xs font-bold text-success">{ar ? 'عند العميل' : 'With client'}</span>}
                    <span className="inline-flex shrink-0 items-center gap-0.5 text-xs text-text-muted"><Eye size={12} aria-hidden /><Num className="tnum">{l.views}</Num></span>
                  </button>
                )
              })}
            </div>
          </div>

          {!o.outside_allowed && <p className="text-xs text-text-muted" data-testid="report-mail-team-only">{ar ? 'تقرير داخلي: يوصل لأعضاء الفريق اللي عندهم المشروع فقط.' : 'An internal report: it reaches team members who have the project only.'}</p>}
          {send.isError && <p role="alert" className="text-sm text-danger">{toApiError(send.error).message}</p>}
        </div>
      ) : (
        <p role="alert" className="text-sm text-danger">{toApiError(options.error).message || (ar ? 'تعذّر التحميل.' : 'Could not load.')}</p>
      )}
    </Modal>
  )
}
