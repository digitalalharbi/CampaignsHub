import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarClock, Check, Eye, Info, Link2, Mail, Plus, Repeat, Send, Share2, X } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Skeleton } from '@/components/ui/States'
import { toApiError } from '@/lib/api/client'
import { Num } from '@/components/ui/Num'
import { dayMonth } from '@/features/notifications/briefDates'
import {
  createReportMailSchedule, deleteReportMailSchedule, reportMailOptions, sendReportMail,
  type ReportMailCadence, type ReportMailLink, type ReportMailResult, type ReportMailScheduleItem,
} from './api'

/*
 * REPORT-MAIL-NOW-001 (Owner 2026-12-25 01:29) and REPORT-MAIL-SUMMARY-001 (Owner 2026-12-25 08:02 «القالب وفق العادة كملخصات …
 * نقر لفتح تقرير رابط … ليس بالضرورة يكون عضو بالنظام») — send a report by email now, once.
 *
 * The message is the summaries' layout for the report's period and objective, with one button that opens the link picked here. The
 * client's address is typed (the main use: someone outside the workspace, with no account, who receives the outputs only); team
 * members are pressed, never picked from a list. Each address then says what became of it.
 *
 * REPORT-MAIL-SCHEDULE-001 («والجدولة كذلك») — the same message on a rhythm: every day (yesterday), every week on a chosen day (the
 * last 7 complete days) or every month (the last month), at 8 in the morning, with a button to a LIVE link that moves with it.
 */

const WEEKDAYS = {
  ar: ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'],
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
}

/** The weekday chips' short words, so the seven fit one row on a phone. */
const WEEKDAYS_SHORT = {
  ar: ['أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'],
  en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
}

const WHEN: Array<{ key: 'once' | ReportMailCadence; ar: string; en: string }> = [
  { key: 'once', ar: 'مرة الحين', en: 'Once, now' },
  { key: 'daily', ar: 'كل يوم', en: 'Every day' },
  { key: 'weekly', ar: 'كل أسبوع', en: 'Every week' },
  { key: 'monthly', ar: 'كل شهر', en: 'Every month' },
]

/** «كل أسبوع · الأحد» — a rhythm in words. */
const rhythmLabel = (cadence: ReportMailCadence, weekday: number | null, ar: boolean): string => {
  const word = WHEN.find((w) => w.key === cadence)
  const base = word ? (ar ? word.ar : word.en) : cadence
  return cadence === 'weekly' && weekday !== null ? `${base} · ${(ar ? WEEKDAYS.ar : WEEKDAYS.en)[weekday] ?? ''}` : base
}

/** What the rhythm sends and when, in one line. */
const rhythmNote = (cadence: ReportMailCadence, weekday: number, ar: boolean): string => {
  if (cadence === 'daily') return ar ? 'يوصل كل يوم 8 الصبح بأرقام أمس.' : 'Arrives every day at 8 am with yesterday’s figures.'
  if (cadence === 'weekly') {
    const day = (ar ? WEEKDAYS.ar : WEEKDAYS.en)[weekday]
    return ar ? `يوصل كل ${day} 8 الصبح بأرقام آخر 7 أيام كاملة.` : `Arrives every ${day} at 8 am with the last 7 complete days.`
  }
  return ar ? 'يوصل أول كل شهر 8 الصبح بأرقام الشهر الماضي.' : 'Arrives on the 1st of each month at 8 am with last month’s figures.'
}

/** The Riyadh calendar date of an instant, as «27 ديسمبر». */
const riyadhDay = (iso: string | null, ar: boolean): string =>
  iso ? dayMonth(new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Riyadh' }), ar) : ''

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
  const [when, setWhen] = useState<'once' | ReportMailCadence>('once')
  const [weekday, setWeekday] = useState(0)
  const [scheduled, setScheduled] = useState<ReportMailScheduleItem | null>(null)
  const qc = useQueryClient()
  const o = options.data
  const usable = (o?.links ?? []).filter((l) => l.available)
  // A rhythm sends a new period each time, so its button opens a LIVE link, which moves with it.
  const offered = when === 'once' ? usable : usable.filter((l) => l.mode === 'live')
  const chosenOk = linkId !== null && offered.some((l) => l.id === linkId)

  // The link the client already has comes first; otherwise the most viewed. The sender can press another.
  useEffect(() => {
    if (chosenOk || offered.length === 0) return
    const pick = offered.find((l) => l.with_client) ?? [...offered].sort((a, b) => b.views - a.views)[0]
    setLinkId(pick.id)
  }, [offered, chosenOk])

  const send = useMutation({
    meta: { feedback: 'none' },
    mutationFn: (recipients: string[]) => sendReportMail(projectId, report.id, recipients, linkId ?? '', subject.trim() || undefined),
    onSuccess: (d) => setResults(d.results),
  })
  const refresh = () => qc.invalidateQueries({ queryKey: ['report-mail', projectId, report.id] })
  const schedule = useMutation({
    meta: { feedback: 'none' },
    mutationFn: (to: string[]) => createReportMailSchedule(projectId, report.id, {
      recipients: to, share_id: linkId ?? '', cadence: when as ReportMailCadence, weekday: when === 'weekly' ? weekday : null, subject: subject.trim() || undefined,
    }),
    onSuccess: (d) => { setScheduled(d); void refresh() },
  })
  const stop = useMutation({ mutationFn: (id: string) => deleteReportMailSchedule(projectId, report.id, id), onSuccess: () => void refresh() })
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
  const done = results !== null || scheduled !== null
  const pending = send.isPending || schedule.isPending
  const submit = () => (when === 'once' ? send.mutate(recipients) : schedule.mutate(recipients))

  return (
    <Modal
      open
      onClose={onClose}
      title={notReady ? (ar ? 'لم يُرسل التقرير' : 'The report was not sent') : (ar ? 'إرسال التقرير بالبريد' : 'Email the report')}
      footer={(
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>{done ? (ar ? 'تم' : 'Done') : (ar ? 'إغلاق' : 'Close')}</Button>
          {(notReady || noLink) && report.shareable && (
            <Button type="button" data-testid="report-send-notice-share" onClick={onShareLink}>
              {noLink ? <Link2 size={15} aria-hidden /> : <Share2 size={15} aria-hidden />} {noLink ? (ar ? 'إنشاء رابط' : 'Create a link') : (ar ? 'مشاركة رابط آمن' : 'Share a secure link')}
            </Button>
          )}
          {o?.mail_ready && !noLink && !done && (
            <Button type="button" data-testid="report-mail-send" disabled={recipients.length === 0 || !chosenOk || pending} onClick={submit}>
              {when === 'once' ? <Send size={15} aria-hidden /> : <CalendarClock size={15} aria-hidden />} {when === 'once' ? (ar ? 'إرسال' : 'Send') : (ar ? 'جدولة' : 'Schedule')}
              {recipients.length > 0 && <> <Num className="tnum">({recipients.length})</Num></>}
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
      ) : scheduled ? (
        <div role="status" data-testid="report-mail-scheduled" className="flex flex-col gap-1.5 rounded-lg border border-success/40 bg-success/5 px-3 py-2.5 text-sm">
          <span className="inline-flex items-center gap-1.5 font-semibold text-text-primary"><Check size={15} aria-hidden className="text-success" /> {ar ? 'تمت الجدولة' : 'Scheduled'} · {rhythmLabel(scheduled.cadence, scheduled.weekday, ar)}</span>
          <span className="text-text-secondary">{ar ? 'أول إرسال' : 'First send'}: <Num>{riyadhDay(scheduled.next_run_at, ar)}</Num> {ar ? '8 الصبح' : '8 am'} · <Num className="tnum">{scheduled.recipients.length}</Num> {ar ? 'عنوان' : 'address(es)'}</span>
        </div>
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
        <div className="flex flex-col gap-2 sm:gap-3" data-testid="report-mail">
          <label className="flex flex-col gap-1 text-xs font-semibold text-text-secondary">
            {ar ? 'عنوان الرسالة' : 'Subject'}
            <input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={300} data-testid="report-mail-subject"
              className="h-10 rounded-lg border border-border bg-surface px-3 text-sm text-text-primary" />
          </label>

          {o.outside_allowed && (
            <div>
              <p className="mb-1 flex items-center gap-1 text-xs font-semibold text-text-secondary sm:mb-1.5">
                {ar ? 'بريد العميل أو أي جهة' : 'The client’s or anyone’s address'}
                <span data-tip={ar ? 'يوصله ملخص التقرير وزر يفتح الرابط — بدون حساب ولا دخول للنظام.' : 'They receive the report’s summary and a button to its link — no account, no access to the system.'}
                  tabIndex={0} aria-label={ar ? 'يوصله ملخص التقرير وزر يفتح الرابط — بدون حساب ولا دخول للنظام.' : 'They receive the report’s summary and a button to its link — no account, no access to the system.'}><Info size={12} aria-hidden className="text-text-muted" /></span>
              </p>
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
            </div>
          )}

          {o.members.length > 0 && (
            <div>
              <p className="mb-1 text-xs font-semibold text-text-secondary sm:mb-1.5">{ar ? 'الفريق' : 'The team'}</p>
              <div className="flex flex-wrap gap-1.5" data-testid="report-mail-members">
                {o.members.map((m) => {
                  const on = chosen.includes(m.email)
                  return (
                    <button key={m.id} type="button" aria-pressed={on} onClick={() => toggle(m.email)} data-testid={`report-mail-member-${m.email}`}
                      className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs sm:px-3 sm:py-1.5 sm:text-sm ${on ? 'border-brand-600 bg-brand-600/10 font-semibold text-text-primary' : 'border-border text-text-secondary hover:bg-surface-hover'}`}>
                      {on ? <Check size={14} aria-hidden className="shrink-0 text-brand-600" /> : <Mail size={14} aria-hidden className="shrink-0 text-text-muted" />}
                      <span className="truncate" data-tip={m.email}>{m.name}{m.is_self ? (ar ? ' (أنت)' : ' (you)') : ''}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          <div>
            <p className="mb-1 text-xs font-semibold text-text-secondary sm:mb-1.5">{ar ? 'متى يوصل؟' : 'When does it arrive?'}</p>
            <div className="grid grid-cols-4 gap-1.5" data-testid="report-mail-when">
              {WHEN.map((w) => (
                <button key={w.key} type="button" aria-pressed={when === w.key} onClick={() => setWhen(w.key)} data-testid={`report-mail-when-${w.key}`}
                  className={`inline-flex min-w-0 items-center justify-center gap-1 rounded-full border px-1.5 py-1 text-xs sm:gap-1.5 sm:py-1.5 sm:text-sm ${when === w.key ? 'border-brand-600 bg-brand-600/10 font-semibold text-text-primary' : 'border-border text-text-secondary hover:bg-surface-hover'}`}>
                  {w.key === 'once' ? <Send size={13} aria-hidden className="shrink-0" /> : <Repeat size={13} aria-hidden className="shrink-0" />}<span className="truncate">{ar ? w.ar : w.en}</span>
                </button>
              ))}
            </div>
            {when === 'weekly' && (
              <div className="mt-1.5 grid grid-cols-7 gap-1" data-testid="report-mail-weekday">
                {(ar ? WEEKDAYS_SHORT.ar : WEEKDAYS_SHORT.en).map((d, i) => (
                  <button key={d} type="button" aria-pressed={weekday === i} onClick={() => setWeekday(i)} data-testid={`report-mail-weekday-${i}`}
                    aria-label={(ar ? WEEKDAYS.ar : WEEKDAYS.en)[i]}
                    className={`min-w-0 truncate rounded-full border px-1 py-1 text-2xs sm:text-xs ${weekday === i ? 'border-brand-600 bg-brand-600/10 font-semibold text-text-primary' : 'border-border text-text-secondary hover:bg-surface-hover'}`}>
                    {d}
                  </button>
                ))}
              </div>
            )}
            {when !== 'once' && <p className="mt-1 text-xs text-text-muted" data-testid="report-mail-when-note">{rhythmNote(when, weekday, ar)}</p>}
          </div>

          <div>
            <p className="mb-1 text-xs font-semibold text-text-secondary sm:mb-1.5">{ar ? 'الرابط اللي يفتحه زر الرسالة' : 'The link the message’s button opens'}</p>
            {offered.length === 0 && (
              <p className="flex flex-wrap items-center gap-2 text-xs text-text-muted" data-testid="report-mail-no-live">
                {ar ? 'الجدولة تحتاج رابطًا حيًا يتحدث مع كل فترة.' : 'A rhythm needs a live link that moves with each period.'}
                {report.shareable && <button type="button" onClick={onShareLink} className="font-semibold text-brand-700 underline-offset-2 hover:underline">{ar ? 'إنشاء رابط حي' : 'Create a live link'}</button>}
              </p>
            )}
            <div className="flex flex-wrap gap-1.5" data-testid="report-mail-links">
              {offered.map((l) => {
                const on = linkId === l.id
                return (
                  <button key={l.id} type="button" aria-pressed={on} onClick={() => setLinkId(l.id)} data-testid={`report-mail-link-${l.id}`}
                    className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs sm:px-3 sm:py-1.5 sm:text-sm ${on ? 'border-brand-600 bg-brand-600/10 font-semibold text-text-primary' : 'border-border text-text-secondary hover:bg-surface-hover'}`}>
                    {on ? <Check size={14} aria-hidden className="shrink-0 text-brand-600" /> : <Link2 size={14} aria-hidden className="shrink-0 text-text-muted" />}
                    <span className="truncate">{linkLabel(l, ar)}</span>
                    {l.with_client && <span className="shrink-0 rounded-full bg-success/10 px-1.5 text-2xs font-bold text-success">{ar ? 'عند العميل' : 'With client'}</span>}
                    <span className="inline-flex shrink-0 items-center gap-0.5 text-xs text-text-muted"><Eye size={12} aria-hidden /><Num className="tnum">{l.views}</Num></span>
                  </button>
                )
              })}
            </div>
          </div>

          {(o.schedules ?? []).length > 0 && (
            <div data-testid="report-mail-schedules">
              <p className="mb-1 text-xs font-semibold text-text-secondary sm:mb-1.5">{ar ? 'يوصل حاليًا' : 'Sent on a rhythm now'}</p>
              <ul className="flex flex-col gap-1.5">
                {(o.schedules ?? []).map((sc) => (
                  <li key={sc.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-border px-3 py-2 text-sm" data-testid={`report-mail-schedule-${sc.id}`}>
                    <Repeat size={14} aria-hidden className="shrink-0 text-brand-600" />
                    <span className="font-semibold text-text-primary">{rhythmLabel(sc.cadence, sc.weekday, ar)}</span>
                    <span className="text-xs text-text-muted" data-tip={sc.recipients.join('، ')}><Num className="tnum">{sc.recipients.length}</Num> {ar ? 'عنوان' : 'address(es)'}</span>
                    {sc.active && sc.next_run_at && <span className="text-xs text-text-muted">{ar ? 'القادم' : 'Next'}: <Num>{riyadhDay(sc.next_run_at, ar)}</Num></span>}
                    {!sc.active && <span className="text-xs font-semibold text-warning">{ar ? 'متوقفة' : 'Stopped'}</span>}
                    <button type="button" onClick={() => stop.mutate(sc.id)} disabled={stop.isPending} data-testid={`report-mail-schedule-stop-${sc.id}`}
                      className="ms-auto rounded-full border border-border px-2.5 py-0.5 text-xs text-text-secondary hover:bg-surface-hover">{ar ? 'إيقاف' : 'Stop'}</button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {!o.outside_allowed && <p className="text-xs text-text-muted" data-testid="report-mail-team-only">{ar ? 'تقرير داخلي: يوصل لأعضاء الفريق اللي عندهم المشروع فقط.' : 'An internal report: it reaches team members who have the project only.'}</p>}
          {send.isError && <p role="alert" className="text-sm text-danger">{toApiError(send.error).message}</p>}
          {schedule.isError && <p role="alert" className="text-sm text-danger">{toApiError(schedule.error).message}</p>}
        </div>
      ) : (
        <p role="alert" className="text-sm text-danger">{toApiError(options.error).message || (ar ? 'تعذّر التحميل.' : 'Could not load.')}</p>
      )}
    </Modal>
  )
}
