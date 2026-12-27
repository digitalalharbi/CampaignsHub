import { useState } from 'react'
import { FolderKanban, Info, Tag, Trash2 } from 'lucide-react'
import { initialOf, toneOf } from '@/features/settings/access/people'
import {
  useAssignableRecipients, useNotifRecipientActions, useNotifRecipients,
} from '../api'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { Select } from '@/components/ui/Select'
import { Skeleton } from '@/components/ui/States'
import { Alert } from '@/components/ui/Alert'
import { toApiError } from '@/lib/api/client'
import { useUi } from '@/stores/ui'
// The same words the preferences centre uses — one vocabulary, or a manager arranges «المزامنة»
// while the recipient's own screen calls it «التكاملات» (MAIL-011).
import { CATEGORY_LABELS, words } from '../messageLabels'


/**
 * Why an arrangement is doing nothing, in words a manager can act on.
 *
 * Never «غير مؤهل». The reason decides what they do next, and the three are different jobs: grant
 * access in the team screen, ask the person to turn the category back on, or fix the account.
 */
const REASONS: Record<string, { ar: string; en: string }> = {
  outside_their_access: {
    ar: 'لا يصل هذا العضو إلى هذا المشروع، لذلك لن تصله هذه الرسائل. امنحه الوصول من صفحة الفريق أولًا.',
    en: 'This member cannot reach this project, so these messages will not arrive. Grant them access from the team page first.',
  },
  switched_off_by_recipient: {
    ar: 'أوقف هذا العضو هذا النوع من رسائل البريد في إعداداته، ولا يمكن تجاوز ذلك من هنا.',
    en: 'This member has switched this kind of email off in their own settings, and that cannot be overridden here.',
  },
  no_email: { ar: 'لا يوجد بريد إلكتروني لهذا العضو.', en: 'This member has no email address.' },
  no_such_user: { ar: 'لم يعد هذا الحساب موجودًا.', en: 'This account no longer exists.' },
}

/**
 * Arranging who is told — MAIL-010.
 *
 * ## The sentence at the top is the feature
 *
 * Everything on this screen is a REQUEST, not a permission, and a manager who does not know that
 * will use it as one — adding a colleague to a client's alerts and assuming they now have access.
 * They do not: the server resolves every recipient against their own live access when the message is
 * sent. Saying so once, plainly, above the table is cheaper than the support conversation.
 *
 * ## Inert rows are shown as inert
 *
 * A row whose recipient has since been moved off the client stays in the list — the manager's intent
 * survives a temporary revocation — and is marked, with the reason. A list that looks correct and
 * mails nobody is worse than no list at all.
 */
export function NotificationRecipients() {
  const ar = useUi((u) => u.locale) === 'ar'
  const { data, isLoading } = useNotifRecipients()
  const { data: assignable } = useAssignableRecipients()
  const actions = useNotifRecipientActions()

  const [userId, setUserId] = useState('')
  const [projectId, setProjectId] = useState('')
  const [category, setCategory] = useState('')

  const error = actions.add.isError ? toApiError(actions.add.error) : null

  if (isLoading) return <div className="space-y-3"><Skeleton className="h-10" /><Skeleton className="h-48" /></div>

  const rows = data?.recipients ?? []
  const people = assignable?.people ?? []
  const projects = assignable?.projects ?? []

  /*
   * The project list narrows to the chosen person.
   *
   * The server refuses a project the recipient cannot reach, and a picker that offers the choice
   * anyway is one that teaches people to expect a refusal. `project_ids` already carries the overlap
   * of the actor's reach and theirs.
   */
  const chosen = people.find((p) => String(p.user_id) === userId)
  const offerable = chosen ? projects.filter((p) => chosen.project_ids.includes(p.id)) : projects

  const submit = async () => {
    if (userId === '') return
    await actions.add.mutateAsync({
      user_id: Number(userId),
      project_id: projectId === '' ? null : projectId,
      category: category === '' ? null : category,
    })
    setProjectId(''); setCategory('')
  }

  const label = (c: string) => words(CATEGORY_LABELS, c, ar)

  return (
    /* The handle an acceptance test needs to ask whether this surface reaches a reader at all. */
    <div data-testid="notification-recipients" className="rounded-2xl border border-border bg-surface p-4 sm:p-5">
      {/* SETTINGS-NOTIF-TEAM-001 — the request-not-permission sentence stays, behind the ⓘ beside the title. */}
      <h2 className="flex items-center gap-1.5 text-lg font-bold text-text-primary">
        {ar ? 'من يصله التنبيه' : 'Who receives alerts'}
        <span role="img" tabIndex={0} data-testid="recipients-note" className="inline-flex cursor-help text-text-muted hover:text-text-primary"
          aria-label={ar ? 'هنا تحدد من في فريقك يصله تنبيه عن مشروع معيّن. هذا ترتيب للإشعارات وليس منحًا للصلاحيات: لا يصل أي عضو إلى بيانات مشروع لا يملك صلاحية الاطلاع عليه، حتى لو أُضيف هنا. يشمل هذا الترتيب التنبيهات الفورية؛ أما ملخص المشاريع وتقرير كل مشروع فيبقى اختيار كل عضو من إعداداته.' : 'This is where you choose who on your team is told about a project. It arranges notifications and does not grant access: nobody receives figures for a project they cannot already see, even if they are added here. It covers immediate alerts; the daily and weekly summaries stay each person’s own choice, in their settings.'}
          title={ar ? 'هنا تحدد من في فريقك يصله تنبيه عن مشروع معيّن. هذا ترتيب للإشعارات وليس منحًا للصلاحيات: لا يصل أي عضو إلى بيانات مشروع لا يملك صلاحية الاطلاع عليه، حتى لو أُضيف هنا. يشمل هذا الترتيب التنبيهات الفورية؛ أما ملخص المشاريع وتقرير كل مشروع فيبقى اختيار كل عضو من إعداداته.' : 'This is where you choose who on your team is told about a project. It arranges notifications and does not grant access: nobody receives figures for a project they cannot already see, even if they are added here. It covers immediate alerts; the daily and weekly summaries stay each person’s own choice, in their settings.'}>
          <Info size={15} aria-hidden />
        </span>
      </h2>

      <div className="mt-3 grid gap-3 sm:grid-cols-4">
        <Field label={ar ? 'العضو' : 'Member'} htmlFor="rec-user">
          <Select
            id="rec-user" value={userId} onChange={(e) => { setUserId(e.target.value); setProjectId('') }}
            options={[
              { value: '', label: ar ? 'اختر عضوًا' : 'Choose a member' },
              ...people.map((p) => ({ value: String(p.user_id), label: `${p.name} — ${p.email}` })),
            ]}
          />
        </Field>
        <Field label={ar ? 'المشروع' : 'Project'} htmlFor="rec-project">
          <Select
            id="rec-project" value={projectId} onChange={(e) => setProjectId(e.target.value)}
            options={[
              { value: '', label: ar ? 'كل ما يصل إليه' : 'Everything they can see' },
              // Qualified by client: three clients each have a «Q3 Launch», and an unqualified
              // list offers the same words three times.
              ...offerable.map((p) => ({ value: p.id, label: p.client_name ? `${p.client_name} · ${p.name}` : p.name })),
            ]}
          />
        </Field>
        <Field label={ar ? 'النوع' : 'Kind'} htmlFor="rec-category">
          <Select
            id="rec-category" value={category} onChange={(e) => setCategory(e.target.value)}
            options={[
              { value: '', label: ar ? 'كل الأنواع' : 'Every kind' },
              ...(data?.available_categories ?? []).map((c) => ({ value: c, label: label(c) })),
            ]}
          />
        </Field>
        <div className="flex items-end">
          <Button onClick={submit} disabled={userId === '' || actions.add.isPending} className="w-full">
            {actions.add.isPending ? (ar ? 'جارٍ الإضافة…' : 'Adding…') : (ar ? 'إضافة' : 'Add')}
          </Button>
        </div>
      </div>

      {error && (
        <div className="mt-4">
          <Alert severity="danger" title={error.message} />
        </div>
      )}

      {rows.length === 0 ? (
        <p className="mt-4 rounded-xl bg-surface-secondary px-4 py-5 text-center text-sm text-text-secondary">
          {ar
            ? 'لا يوجد ترتيب بعد. يتلقى كل عضو ما اشترك فيه بنفسه من صفحة إشعاراته.'
            : 'Nothing arranged yet. Each member still receives whatever they subscribed to themselves.'}
        </p>
      ) : (
        <ul data-testid="recipients-list" className="mt-4 divide-y divide-border rounded-xl border border-border">
          {rows.map((r) => (
            <li key={r.id} data-testid={`recipient-row-${r.id}`} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2 sm:flex-nowrap">
              <span aria-hidden className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ${toneOf(r.name ?? r.email ?? '?')}`}>{initialOf(r.name ?? r.email ?? '?')}</span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span dir="auto" className="truncate text-sm font-semibold text-text-primary" title={r.name ?? undefined}>{r.name}</span>
                <span dir="ltr" className="truncate text-start text-xs text-text-muted" title={r.email ?? undefined}>{r.email}</span>
              </span>
              <span className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs">
                <span className="inline-flex min-w-0 items-center gap-1 rounded-full bg-surface-secondary px-2 py-0.5 text-text-secondary">
                  <FolderKanban size={12} className="shrink-0" aria-hidden />
                  <span dir="auto" className="truncate">{r.project_name ?? (ar ? 'كل ما يصل إليه' : 'Everything they can see')}</span>
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-surface-secondary px-2 py-0.5 text-text-secondary">
                  <Tag size={12} className="shrink-0" aria-hidden />
                  {r.category === null ? (ar ? 'كل الأنواع' : 'Every kind') : label(r.category)}
                </span>
                {r.status.eligible ? (
                  <span className="rounded-full bg-success-soft px-2 py-0.5 font-semibold text-success">{ar ? 'يستقبل' : 'Receiving'}</span>
                ) : (
                  <span className="rounded-full bg-warning-soft px-2 py-0.5 font-semibold text-warning"
                    title={r.status.reason && REASONS[r.status.reason] ? (ar ? REASONS[r.status.reason].ar : REASONS[r.status.reason].en) : (r.status.reason ?? undefined)}>
                    {ar ? 'لا يستقبل' : 'Not receiving'}
                  </span>
                )}
              </span>
              <button
                type="button"
                onClick={() => actions.remove.mutate(r.id)}
                aria-label={ar ? `إزالة ${r.name}` : `Remove ${r.name}`}
                className="shrink-0 rounded-lg p-2 text-text-muted hover:bg-surface-hover hover:text-danger"
              >
                <Trash2 size={16} />
              </button>
              {!r.status.eligible && r.status.reason && (
                <p className="basis-full text-xs leading-6 text-text-secondary">
                  {REASONS[r.status.reason] ? (ar ? REASONS[r.status.reason].ar : REASONS[r.status.reason].en) : r.status.reason}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
