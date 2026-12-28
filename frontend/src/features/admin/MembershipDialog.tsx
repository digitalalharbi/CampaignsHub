import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { actOnMembership, type MembershipAction, type TenantPerson } from './api'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { toApiError } from '@/lib/api/client'
import { useReasonGate } from './ReasonedSave'
import { ReasonPicker } from './ReasonPicker'
import { ChoiceSelect } from '@/components/ui/Select'
import { Num } from '@/components/ui/Num'
import { membershipStateLabel, roleWord } from './labels'

/**
 * SUPERADMIN-MEMBERS-001 — one person's place in one workspace: their role here, a suspension here, or leaving here.
 *
 * Nothing done here reaches the person's other workspaces or deletes their account. The server keeps every workspace with one
 * active owner and records the reason in that workspace's audit trail.
 */
const MEMBER_REASONS = [
  { ar: 'طلب من مالك المساحة', en: 'Asked by the workspace owner' },
  { ar: 'غادر فريقهم', en: 'Left their team' },
  { ar: 'دعم فني', en: 'Technical support' },
]

export function MembershipDialog({ tenantId, person, roles, ar, onClose }: {
  tenantId: string
  person: TenantPerson
  roles: Array<{ slug: string; name: string; label?: { ar: string; en: string } }>
  ar: boolean
  onClose: () => void
}) {
  const client = useQueryClient()
  const suspended = person.status === 'suspended'
  const [action, setAction] = useState<MembershipAction>('change_role')
  const [role, setRole] = useState(person.roles?.[0] ?? roles[0]?.slug ?? '')
  const [reason, setReason] = useState('')
  const [confirmOwner, setConfirmOwner] = useState(false)

  // Nobody becomes accountable for a workspace as a side effect of a dropdown.
  const makingOwner = action === 'change_role' && role === 'tenant-owner' && !(person.roles ?? []).includes('tenant-owner')
  const gate = useReasonGate(reason)
  const act = useMutation({
    mutationFn: () => actOnMembership(tenantId, person.user_uuid ?? '', {
      action, role: action === 'change_role' ? role : undefined, reason: reason.trim(),
      ...(makingOwner ? { confirm_owner: confirmOwner } : {}),
    }),
    onSuccess: () => void client.invalidateQueries({ queryKey: ['admin', 'tenant', tenantId] }),
  })

  const choices: { key: MembershipAction; ar: string; en: string; hintAr: string; hintEn: string }[] = [
    { key: 'change_role', ar: 'تغيير الدور', en: 'Change role', hintAr: 'يستبدل دوره في هذه المساحة فقط.', hintEn: 'Replaces their role in this workspace only.' },
    suspended
      ? { key: 'reactivate', ar: 'إعادة التفعيل', en: 'Reactivate', hintAr: 'يعود وصوله إلى هذه المساحة.', hintEn: 'Their access to this workspace returns.' }
      : { key: 'suspend', ar: 'إيقاف العضوية', en: 'Suspend membership', hintAr: 'يتوقف وصوله إلى هذه المساحة؛ حسابه ومساحاته الأخرى كما هي.', hintEn: 'Access to this workspace stops; their account and other workspaces are untouched.' },
    { key: 'remove', ar: 'إزالة من المساحة', en: 'Remove from workspace', hintAr: 'يغادر هذه المساحة. لا يُحذف حسابه.', hintEn: 'Leaves this workspace. The account is not deleted.' },
  ]

  return (
    <Modal open onClose={onClose} title={ar ? `عضوية ${person.name ?? person.email ?? ''}` : `Membership of ${person.name ?? person.email ?? ''}`}>
      <form data-testid="membership-form" noValidate className="flex flex-col gap-3" onSubmit={(e) => {
        e.preventDefault()
        gate.run(() => act.mutate(), [
          { when: !person.user_uuid, message: ar ? 'هذا الشخص لا حساب له بعد.' : 'This person has no account yet.' },
          { when: action === 'change_role' && role === '', message: ar ? 'اختر الدور.' : 'Choose the role.' },
          { when: makingOwner && !confirmOwner, message: ar ? 'أكّد جعله مالكًا أولًا.' : 'Confirm making them an owner first.' },
        ])
      }}>
        <p data-testid="membership-who" className="text-xs text-text-muted">
          {person.email && <Num>{person.email}</Num>}
          <span aria-hidden> · </span>{(person.roles ?? []).map((r) => roleWord(r, roles, ar)).join('، ') || '—'}
          <span aria-hidden> · </span><span title={person.status}>{membershipStateLabel(person.status, ar)}</span>
        </p>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-xs font-semibold text-text-secondary">{ar ? 'الإجراء' : 'Action'}</legend>
          {choices.map((c) => (
            <label key={c.key} className="flex items-start gap-2 text-sm text-text-primary">
              <input data-testid={`membership-action-${c.key}`} type="radio" name="membership-action" className="mt-1"
                checked={action === c.key} onChange={() => { setAction(c.key); act.reset() }} />
              <span>
                <span className="font-semibold">{ar ? c.ar : c.en}</span>
                <span className="block text-xs text-text-muted">{ar ? c.hintAr : c.hintEn}</span>
              </span>
            </label>
          ))}
        </fieldset>
        {action === 'change_role' && (
          <label className="flex flex-col gap-1 text-xs font-semibold text-text-secondary">
            {ar ? 'الدور في هذه المساحة' : 'Role in this workspace'}
            <ChoiceSelect data-testid="membership-role" value={role} onChange={(e) => setRole(e.target.value)}
              className="h-10 min-w-0 rounded-lg border border-border bg-surface px-3 text-sm font-normal text-text-primary">
              {roles.filter((r) => !['platform-admin', 'super-admin'].includes(r.slug)).map((r) => <option key={r.slug} value={r.slug}>{r.label ? (ar ? r.label.ar : r.label.en) : r.name}</option>)}
            </ChoiceSelect>
          </label>
        )}
        {makingOwner && (
          <label className="flex items-start gap-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm font-semibold text-text-primary">
            <input data-testid="membership-confirm-owner" type="checkbox" className="mt-0.5" checked={confirmOwner} onChange={(e) => setConfirmOwner(e.target.checked)} />
            <span className="min-w-0">{ar ? 'أؤكد جعل هذا الشخص مالكًا لهذه المساحة، بكل صلاحياتها.' : 'I confirm making this person an owner of this workspace, with everything that gives them.'}</span>
          </label>
        )}
        <ReasonPicker value={reason} onChange={setReason} ar={ar} missing={gate.missing} testid="membership-reason-pick" inputTestid="membership-reason" ready={MEMBER_REASONS} />
        {gate.blocked && <p data-testid="membership-blocked" className="text-xs font-semibold text-warning">{gate.blocked}</p>}
        {act.isError && <p data-testid="membership-error" className="text-xs font-semibold text-danger">{toApiError(act.error).message}</p>}
        {act.data && (
          <p data-testid="membership-result" className="rounded-xl bg-surface-secondary p-3 text-xs font-semibold text-[var(--positive-foreground)]">
            {act.data.member.member
              ? `${ar ? 'تم. الأدوار:' : 'Done. Roles:'} ${act.data.member.roles.map((r) => roleWord(r, roles, ar)).join(ar ? '، ' : ', ') || '—'}${act.data.member.status ? ` · ${membershipStateLabel(act.data.member.status, ar)}` : ''}`
              : (ar ? 'تم. لم يعد عضوًا في هذه المساحة.' : 'Done. No longer a member of this workspace.')}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" size="sm" variant="secondary" onClick={onClose}>{ar ? 'إغلاق' : 'Close'}</Button>
          <Button data-testid="membership-submit" type="submit" size="sm" variant={action === 'remove' ? 'danger' : 'primary'}
            disabled={act.isPending}>
            {ar ? 'تنفيذ' : 'Apply'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
