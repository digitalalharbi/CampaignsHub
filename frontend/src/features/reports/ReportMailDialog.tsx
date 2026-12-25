import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Check, Mail, Plus, Send, Share2, X } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Skeleton } from '@/components/ui/States'
import { toApiError } from '@/lib/api/client'
import { Num } from '@/components/ui/Num'
import { reportMailOptions, sendReportMail, type ReportMailResult } from './api'

/*
 * REPORT-MAIL-NOW-001 (Owner 2026-12-25 01:29 «الارسال بالبريد يقول غير متاح») — send a report by email now. The people are pressed,
 * never picked from a list; an outside address is typed only where the platform allows it. Sent through the scheduled reports'
 * own mail path, so the message, its rules and its refusals are theirs; each address then says what became of it.
 */

const REASON: Record<string, { ar: string; en: string }> = {
  outside_recipient_off: { ar: 'الإرسال خارج الفريق موقوف', en: 'Sending outside the team is off' },
  outside_project_access: { ar: 'ما عنده وصول لهذا المشروع', en: 'No access to this project' },
  internal_audience: { ar: 'تقرير داخلي — للفريق فقط', en: 'Internal report — team only' },
  no_delivery: { ar: 'ما فيه صرف ولا ظهور في فترة التقرير', en: 'No spend or impression in the report’s period' },
  report_failed: { ar: 'التقرير ما اكتمل', en: 'The report did not complete' },
  could_not_compose: { ar: 'تعذّر تجهيز الرسالة', en: 'The message could not be prepared' },
}

export function ReportMailDialog({ projectId, report, ar, onClose, onShareLink }: {
  projectId: string
  report: { id: string; name: string; shareable: boolean }
  ar: boolean
  onClose: () => void
  /** The secure link instead, when mail is not ready. */
  onShareLink: () => void
}) {
  const options = useQuery({ queryKey: ['report-mail', projectId, report.id], queryFn: () => reportMailOptions(projectId, report.id), retry: false })
  const [chosen, setChosen] = useState<string[]>([])
  const [typed, setTyped] = useState('')
  const [extra, setExtra] = useState<string[]>([])
  const [subject, setSubject] = useState(report.name)
  const [results, setResults] = useState<ReportMailResult[] | null>(null)
  const send = useMutation({
    meta: { feedback: 'none' },
    mutationFn: () => sendReportMail(projectId, report.id, [...chosen, ...extra], subject.trim() || undefined),
    onSuccess: (d) => setResults(d.results),
  })
  const toggle = (email: string) => setChosen((c) => (c.includes(email) ? c.filter((x) => x !== email) : [...c, email]))
  const validTyped = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(typed.trim())
  const add = () => {
    const e = typed.trim().toLowerCase()
    if (!validTyped || extra.includes(e) || chosen.includes(e)) return
    setExtra((x) => [...x, e])
    setTyped('')
  }
  const count = chosen.length + extra.length
  const o = options.data

  const notReady = o !== undefined && !o.mail_ready

  return (
    <Modal
      open
      onClose={onClose}
      title={notReady ? (ar ? 'لم يُرسل التقرير' : 'The report was not sent') : (ar ? 'إرسال التقرير بالبريد' : 'Email the report')}
      footer={(
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>{results ? (ar ? 'تم' : 'Done') : (ar ? 'إغلاق' : 'Close')}</Button>
          {notReady && report.shareable && (
            <Button type="button" data-testid="report-send-notice-share" onClick={onShareLink}><Share2 size={15} /> {ar ? 'مشاركة رابط آمن' : 'Share a secure link'}</Button>
          )}
          {o?.mail_ready && !results && (
            <Button type="button" data-testid="report-mail-send" disabled={count === 0 || send.isPending} onClick={() => send.mutate()}>
              <Send size={15} aria-hidden /> {ar ? 'إرسال' : 'Send'} {count > 0 && <Num className="tnum">({count})</Num>}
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
          <div>
            <p className="mb-1.5 text-xs font-semibold text-text-secondary">{ar ? 'الفريق' : 'The team'}</p>
            {o.members.length === 0 ? <p className="text-sm text-text-muted">{ar ? 'ما فيه أحد من الفريق عنده هذا المشروع.' : 'Nobody on the team has this project.'}</p> : (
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
            )}
          </div>
          {o.outside_allowed ? (
            <div>
              <p className="mb-1.5 text-xs font-semibold text-text-secondary">{ar ? 'عنوان آخر' : 'Another address'}</p>
              <div className="flex gap-1.5">
                <input value={typed} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } }}
                  type="email" dir="ltr" placeholder="name@company.com" data-testid="report-mail-address"
                  className="h-10 min-w-0 flex-1 rounded-lg border border-border bg-surface px-3 text-sm text-text-primary" />
                <Button type="button" variant="secondary" disabled={!validTyped} onClick={add} data-testid="report-mail-add"><Plus size={15} aria-hidden /> {ar ? 'إضافة' : 'Add'}</Button>
              </div>
              {extra.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {extra.map((e) => (
                    <button key={e} type="button" onClick={() => setExtra((x) => x.filter((y) => y !== e))} data-tip={ar ? 'إزالة' : 'Remove'}
                      className="inline-flex items-center gap-1 rounded-full border border-brand-600 bg-brand-600/10 px-3 py-1 text-sm text-text-primary">
                      <Num>{e}</Num><X size={13} aria-hidden />
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-text-muted" data-testid="report-mail-team-only">{ar ? 'يوصل لأعضاء الفريق اللي عندهم المشروع؛ الإرسال لعناوين خارج الفريق موقوف من إعدادات المنصة — شارك الرابط بدلًا منه.' : 'It reaches team members who have the project; sending outside the team is off in the platform settings — share the link instead.'}</p>
          )}
          {!o.ready && <p className="text-xs text-warning">{ar ? 'التقرير ما اكتمل بعد — يُرسل أول ما يكتمل.' : 'The report is not complete yet — it is sent as soon as it is.'}</p>}
          {send.isError && <p role="alert" className="text-sm text-danger">{toApiError(send.error).message}</p>}
        </div>
      ) : (
        <p role="alert" className="text-sm text-danger">{toApiError(options.error).message || (ar ? 'تعذّر التحميل.' : 'Could not load.')}</p>
      )}
    </Modal>
  )
}
