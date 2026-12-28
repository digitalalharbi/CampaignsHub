import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { addTenantMember, reissueTenantInvitation, type PendingInvitation } from './api'
import { InvitationLink } from './CreateWorkspaceDialog'
import { Button } from '@/components/ui/Button'
import { Num } from '@/components/ui/Num'
import { toApiError } from '@/lib/api/client'
import { useReasonGate } from './ReasonedSave'
import { ReasonPicker } from './ReasonPicker'
import { roleWord, type RoleName } from './labels'
import { ChoiceSelect } from '@/components/ui/Select'

/**
 * ADMIN-FULL-CONTROL-001 — a person into this workspace with a role, and a fresh link for an invitation that went nowhere.
 *
 * An address that already has an account joins now; one that does not is invited and chooses their own password when they accept.
 * Nobody sees or sets a password here. Owners are not made here, and platform roles are not offered: an owner comes from a
 * confirmed role change on someone already in the workspace.
 */
const NEVER_OFFERED = ['tenant-owner', 'platform-admin', 'super-admin']

const inputClass = 'h-9 min-w-0 rounded-lg border border-border bg-surface px-3 text-sm text-text-primary outline-none focus-visible:ring-2 focus-visible:ring-brand-600'

const PEOPLE_REASONS = [
  { ar: 'طلب من مالك المساحة', en: 'Asked by the workspace owner' },
  { ar: 'دعم فني', en: 'Technical support' },
  { ar: 'عضو جديد في فريقهم', en: 'A new member of their team' },
]
const INVITE_REASONS = [
  { ar: 'الرابط انتهى', en: 'The link expired' },
  { ar: 'لم تصل الرسالة', en: 'The email did not arrive' },
  { ar: 'طلب من مالك المساحة', en: 'Asked by the workspace owner' },
]

export function AddTenantMember({ tenantId, roles, ar }: { tenantId: string; roles: Array<{ slug: string; name: string; label?: { ar: string; en: string } }>; ar: boolean }) {
  const client = useQueryClient()
  const offered = roles.filter((r) => !NEVER_OFFERED.includes(r.slug))
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('')
  const [reason, setReason] = useState('')

  const add = useMutation({
    mutationFn: () => addTenantMember(tenantId, { email: email.trim(), role, reason: reason.trim() }),
    onSuccess: () => {
      setEmail(''); setRole(''); setReason('')
      void client.invalidateQueries({ queryKey: ['admin', 'tenant', tenantId] })
    },
  })
  const gate = useReasonGate(reason)

  return (
    <section className="mt-5">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">{ar ? 'إضافة شخص' : 'Add a person'}</h3>
      <form data-testid="add-member-form" noValidate className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2" onSubmit={(e) => {
        e.preventDefault()
        gate.run(() => add.mutate(), [
          { when: !/^\S+@\S+\.\S+$/.test(email.trim()), message: ar ? 'اكتب بريدًا إلكترونيًا صحيحًا.' : 'Type a valid email address.' },
          { when: role === '', message: ar ? 'اختر الدور.' : 'Choose the role.' },
        ])
      }}>
        <input data-testid="add-member-email" type="email" required dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)}
          placeholder={ar ? 'البريد الإلكتروني' : 'Email'} aria-label={ar ? 'البريد الإلكتروني' : 'Email'} className={inputClass} />
        <ChoiceSelect data-testid="add-member-role" required value={role} onChange={(e) => setRole(e.target.value)} aria-label={ar ? 'الدور' : 'Role'} className={inputClass}>
          <option value="">{ar ? 'اختر الدور' : 'Choose a role'}</option>
          {offered.map((r) => <option key={r.slug} value={r.slug}>{r.label ? (ar ? r.label.ar : r.label.en) : r.name}</option>)}
        </ChoiceSelect>
        <div className="sm:col-span-2">
          <ReasonPicker value={reason} onChange={setReason} ar={ar} missing={gate.missing} testid="add-member-reason-pick" inputTestid="add-member-reason" ready={PEOPLE_REASONS} />
        </div>
        {gate.blocked && <p data-testid="add-member-blocked" className="text-xs font-semibold text-warning sm:col-span-2">{gate.blocked}</p>}
        <div className="sm:col-span-2">
          <Button data-testid="add-member-submit" type="submit" size="sm" variant="secondary" disabled={add.isPending}>
            {ar ? 'إضافة' : 'Add'}
          </Button>
        </div>
      </form>
      {add.isError && <p data-testid="add-member-error" className="mt-2 text-xs font-semibold text-danger">{toApiError(add.error).message}</p>}
      {add.data?.added && <p data-testid="add-member-added" className="mt-2 text-xs font-semibold text-[var(--positive-foreground)]">{ar ? 'تمت الإضافة إلى هذه المساحة.' : 'Added to this workspace.'}</p>}
      {add.data?.invitation && (
        <div data-testid="add-member-invited" className="mt-2">
          <p className="mb-1 text-xs text-text-secondary">{ar ? 'لا يوجد حساب بهذا البريد، فأُرسلت دعوة يختار فيها كلمة مروره بنفسه.' : 'No account uses this address, so an invitation was issued and they choose their own password.'}</p>
          <InvitationLink invitation={add.data.invitation} ar={ar} />
        </div>
      )}
    </section>
  )
}

export function PendingInvitations({ tenantId, invitations, roles = [], ar }: { tenantId: string; invitations: PendingInvitation[]; roles?: RoleName[]; ar: boolean }) {
  if (invitations.length === 0) return null

  return (
    <section data-testid="pending-invitations" className="mt-5">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">{ar ? 'دعوات لم تُقبل بعد' : 'Invitations not yet accepted'}</h3>
      <ul className="mt-2 grid gap-1.5">
        {invitations.map((i) => <InvitationRow key={i.id} tenantId={tenantId} invitation={i} roles={roles} ar={ar} />)}
      </ul>
    </section>
  )
}

function InvitationRow({ tenantId, invitation, roles, ar }: { tenantId: string; invitation: PendingInvitation; roles: RoleName[]; ar: boolean }) {
  const client = useQueryClient()
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const reissue = useMutation({
    mutationFn: () => reissueTenantInvitation(tenantId, invitation.id, reason.trim()),
    onSuccess: () => { setReason(''); setOpen(false); void client.invalidateQueries({ queryKey: ['admin', 'tenant', tenantId] }) },
  })
  const expired = invitation.expires_at !== null && new Date(invitation.expires_at).getTime() < Date.now()
  const gate = useReasonGate(reason)

  return (
    <li data-testid={`invitation-${invitation.id}`} className="flex min-w-0 flex-col gap-2 rounded-lg bg-surface-secondary px-3 py-2 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Num className="min-w-0 break-all text-text-primary">{invitation.email}</Num>
        <span className="flex flex-wrap items-center gap-2 text-xs text-text-secondary">
          <span data-testid={`invitation-role-${invitation.id}`} title={invitation.role}>{roleWord(invitation.role, roles, ar)}</span>
          {expired && <span className="rounded-full bg-warning/15 px-2 py-0.5 font-semibold text-warning">{ar ? 'منتهية' : 'Expired'}</span>}
          <button type="button" data-testid={`invitation-reissue-${invitation.id}`} onClick={() => setOpen(!open)}
            className="rounded-lg border border-border px-2 py-0.5 font-semibold text-text-secondary hover:text-text-primary">
            {ar ? 'إعادة إصدار الرابط' : 'Reissue link'}
          </button>
        </span>
      </div>
      {open && (
        <form noValidate className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); gate.run(() => reissue.mutate()) }}>
          <ReasonPicker value={reason} onChange={setReason} ar={ar} missing={gate.missing} testid="invitation-reason-pick" inputTestid="invitation-reason" ready={INVITE_REASONS} />
          <div><Button data-testid="invitation-reissue-submit" type="submit" size="sm" variant="secondary" disabled={reissue.isPending}>{ar ? 'تنفيذ' : 'Apply'}</Button></div>
        </form>
      )}
      {reissue.isError && <p className="text-xs font-semibold text-danger">{toApiError(reissue.error).message}</p>}
      {reissue.data?.invitation && <InvitationLink invitation={reissue.data.invitation} ar={ar} />}
    </li>
  )
}
