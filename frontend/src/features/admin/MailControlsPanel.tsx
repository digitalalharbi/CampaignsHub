import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BellOff, Loader2, Lock } from 'lucide-react'
import { fetchMailControls, saveMailControls, MAIL_GROUPS, type MailGroup } from './api'
import { Button } from '@/components/ui/Button'
import { Num } from '@/components/ui/Num'
import { InfoTip } from '@/components/fit/InfoTip'
import { toApiError } from '@/lib/api/client'
import { ReasonedSave } from './ReasonedSave'
import { useUi } from '@/stores/ui'
import { fmtDateTime } from '@/lib/datetime'

/**
 * The platform's email switches (MAIL-CONTROL-001, Owner 2026-12-01).
 *
 * One switch per group, read by the server at the one door every email passes, so an «off» here is off for every engine and every
 * workspace. Account and security emails are listed as locked: turning them off would lock people out.
 */

const COPY = {
  ar: {
    title: 'التحكم بالإيميلات',
    intro: 'أطفئ أي مجموعة فيتوقف إرسالها فوراً لكل المساحات. إيميلات الحساب والأمان تبقى تعمل دائماً.',
    groups: {
      alerts: ['التنبيهات', 'الأداء، الميزانية، الربط والمزامنة'],
      digests: ['الملخصات', 'اليومي والأسبوعي والشهري للأعضاء'],
      work: ['الطلبات والمهام', 'طلبات العملاء، التسليم، الموافقات'],
      client: ['إيميلات العملاء', 'ملخصات وتقارير تصل للعميل الخارجي'],
      billing: ['الاشتراك والفوترة', 'التجديد، الدفع، انتهاء الباقة'],
      platform: ['بريد المنصة', 'ما يصل لبريد المنصة: طلبات جديدة، حدود الصرف، تنبيهات التشغيل'],
    } as Record<MailGroup, [string, string]>,
    locked: ['الحساب والأمان', 'كلمة المرور، رموز الدخول، الدعوات، تنبيه دخول جديد'],
    on: 'يعمل', off: 'متوقف', always: 'دائماً',
    held: (n: number) => `أوقف ${n} خلال 7 أيام`,
    allOff: 'إيقاف الكل',
    allOn: 'تشغيل الكل',
    reason: 'السبب (يُحفظ في السجل)',
    save: 'حفظ',
    saved: 'تم الحفظ',
    audit: 'آخر التغييرات',
    who: (id: number | null) => `المسؤول ${id ?? '—'}`,
  },
  en: {
    title: 'Email control',
    intro: 'Turn a group off and it stops at once for every workspace. Account and security emails always leave.',
    groups: {
      alerts: ['Alerts', 'Performance, budgets, connections and sync'],
      digests: ['Digests', 'Daily, weekly and monthly for members'],
      work: ['Requests & tasks', 'Client requests, delivery, approvals'],
      client: ['Client emails', 'Summaries and reports to external clients'],
      billing: ['Subscription & billing', 'Renewal, payment, plan expiry'],
      platform: ['Platform mailbox', 'What reaches the platform mailbox: new requests, spend limits, ops alerts'],
    } as Record<MailGroup, [string, string]>,
    locked: ['Account & security', 'Password, sign-in codes, invitations, new sign-in warning'],
    on: 'On', off: 'Off', always: 'Always',
    held: (n: number) => `${n} stopped in 7 days`,
    allOff: 'Turn all off',
    allOn: 'Turn all on',
    reason: 'Why (kept in the record)',
    save: 'Save',
    saved: 'Saved',
    audit: 'Recent changes',
    who: (id: number | null) => `Admin ${id ?? '—'}`,
  },
} as const

type Draft = Record<MailGroup, boolean>

const MAIL_REASONS = [
  { ar: 'تقليل الإزعاج للعملاء', en: 'Less noise for customers' },
  { ar: 'خلل في الإرسال', en: 'A sending fault' },
  { ar: 'إعادة التشغيل بعد الإصلاح', en: 'Back on after the fix' },
]

export function MailControlsPanel() {
  const ar = useUi((s) => s.locale) === 'ar'
  const c = COPY[ar ? 'ar' : 'en']
  const queryClient = useQueryClient()
  const key = ['admin', 'mail-controls']

  const overview = useQuery({ queryKey: key, queryFn: fetchMailControls })
  const saved = overview.data?.switches

  const [draft, setDraft] = useState<Draft | null>(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  useEffect(() => {
    if (!saved) return
    setDraft(Object.fromEntries(MAIL_GROUPS.map((g) => [g, saved[g]])) as Draft)
    setReason('')
  }, [saved])

  const save = useMutation({
    mutationFn: () => saveMailControls({ ...draft!, reason, expected_version: saved!.version }),
    onSuccess: (next) => {
      queryClient.setQueryData(key, next)
      setError(null)
      setDone(true)
    },
    onError: (e: unknown) => {
      const failure = toApiError(e)
      setError(Object.values(failure.errors ?? {}).flat()[0] ?? failure.message)
      void queryClient.invalidateQueries({ queryKey: key })
    },
  })

  if (overview.isError) {
    return <p data-testid="mail-controls-error" className="rounded-xl bg-[var(--negative-background)] px-4 py-3 text-sm text-danger">{toApiError(overview.error).message}</p>
  }
  if (!overview.data || !saved || !draft) {
    return <div className="flex justify-center p-6"><Loader2 className="animate-spin text-brand-600" /></div>
  }

  const changed = MAIL_GROUPS.some((g) => saved[g] !== draft[g])
  const setAll = (on: boolean) => { setDone(false); setDraft(Object.fromEntries(MAIL_GROUPS.map((g) => [g, on])) as Draft) }

  return (
    <section data-testid="mail-controls" className="flex flex-col gap-4 rounded-2xl border border-border bg-surface p-4 sm:p-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 font-heading text-lg font-extrabold text-text-primary"><BellOff size={18} />{c.title}<InfoTip text={c.intro} label={ar ? 'عن التحكم بالإيميلات' : 'About email control'} /></h2>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button data-testid="mail-controls-all-off" size="sm" variant="secondary" onClick={() => setAll(false)}>{c.allOff}</Button>
          <Button data-testid="mail-controls-all-on" size="sm" variant="secondary" onClick={() => setAll(true)}>{c.allOn}</Button>
        </div>
      </header>

      {/* ADMIN-EMAIL-BOARD-001 — two columns at every width above a phone; an odd last card takes the row. */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 [&>*]:min-w-0 sm:[&>*:last-child:nth-child(odd)]:col-span-2">
        <div data-testid="mail-group-account" className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-border bg-surface-secondary px-3 py-2.5">
          <div className="min-w-0">
            <p className="font-semibold text-text-primary">{c.locked[0]}</p>
            <p className="truncate text-xs text-text-secondary">{c.locked[1]}</p>
          </div>
          <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-text-secondary"><Lock size={13} />{c.always}</span>
        </div>
        {MAIL_GROUPS.map((group) => {
          const [title, hint] = c.groups[group]
          const on = draft[group]
          const held = overview.data.withheld_7d[group] ?? 0
          return (
            <label key={group} data-testid={`mail-group-${group}`} data-on={on} className="flex min-w-0 cursor-pointer items-center justify-between gap-3 rounded-xl border border-border px-3 py-2.5">
              <div className="min-w-0">
                <p className="font-semibold text-text-primary">{title}</p>
                <p className="truncate text-xs text-text-secondary">{hint}</p>
                {held > 0 && <p data-testid={`mail-held-${group}`} className="text-xs text-warning"><Num>{c.held(held)}</Num></p>}
              </div>
              <span className={`flex shrink-0 items-center gap-2 text-xs font-semibold ${on ? 'text-success' : 'text-danger'}`}>
                {on ? c.on : c.off}
                <input
                  type="checkbox" role="switch" data-testid={`mail-switch-${group}`} checked={on}
                  onChange={(e) => { setDone(false); setDraft({ ...draft, [group]: e.target.checked }) }}
                />
              </span>
            </label>
          )
        })}
      </div>

      {changed && (
        <ReasonedSave ar={ar} reason={reason} onReason={setReason} min={3} pending={save.isPending} onSave={() => save.mutate()}
          ready={MAIL_REASONS} label={c.save} reasonTestid="mail-controls-reason-pick" reasonInputTestid="mail-controls-reason" saveTestid="mail-controls-save" />
      )}
      {done && !changed && <p data-testid="mail-controls-saved" className="text-sm text-success">{c.saved}</p>}
      {error && <p data-testid="mail-controls-save-error" className="rounded-xl bg-[var(--negative-background)] px-3.5 py-2.5 text-sm text-danger">{error}</p>}

      {overview.data.changes.length > 0 && (
        <details className="text-xs text-text-secondary">
          <summary className="cursor-pointer font-semibold text-text-primary">{c.audit}</summary>
          <ol data-testid="mail-controls-audit" className="mt-2 flex flex-col gap-1">
            {overview.data.changes.map((entry, i) => (
              <li key={`${entry.at}-${i}`} className="flex flex-wrap gap-1.5">
                <Num>{fmtDateTime(entry.at)}</Num>
                <span className="font-semibold text-text-primary">{c.who(entry.user_id)}</span>
                <span>
                  {MAIL_GROUPS.filter((g) => entry.before?.[g] !== entry.after?.[g])
                    .map((g) => `${c.groups[g][0]}: ${entry.after?.[g] ? c.on : c.off}`).join('، ')}
                </span>
                {entry.reason && <span className="text-text-muted">— {entry.reason}</span>}
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  )
}
