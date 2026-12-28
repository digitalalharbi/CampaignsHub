import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Boxes, CreditCard, Gauge, Info, ShieldCheck, Users } from 'lucide-react'
import { fetchTenant, reissueOwnerInvitation, type TenantPerson } from './api'
import { UserAccessDialog } from './UserAccessDialog'
import { MembershipDialog } from './MembershipDialog'
import { accountTypeLabel, planLabel } from './labels'
import { AccountGrantsPanel } from './AccountGrants'
import { TenantCapabilitiesPanel } from './TenantCapabilitiesPanel'
import { TenantLimitsPanel } from './TenantLimitsPanel'
import { TenantSectionsPanel } from './TenantSectionsPanel'
import { TenantSubscriptionPanel } from './TenantSubscriptionPanel'
import { AddTenantMember, PendingInvitations } from './TenantPeoplePanel'
import { TenantAddonsPanel } from './TenantAddonsPanel'
import { TenantCreditsPanel } from './TenantCreditsPanel'
import { InvitationLink } from './CreateWorkspaceDialog'
import { DetailPanel } from '@/components/fit/DetailPanel'
import { PillTabs } from '@/features/notifications/workspace/ui'
import { SYSTEM_ROLE_LABELS } from '@/features/settings/roleLabels'
import { initialOf, toneOf } from '@/features/settings/access/people'
import { Button } from '@/components/ui/Button'
import { ErrorState, Skeleton } from '@/components/ui/States'
import { Num } from '@/components/ui/Num'
import { toApiError } from '@/lib/api/client'

type Part = 'subscription' | 'people' | 'limits' | 'addons'

/**
 * ADMIN-WORKSPACES-002 — one workspace, run from the console, in four parts instead of one long window.
 *
 * The parts are the ones the owner reaches for: its plan and what it has been granted beyond it, who can get in, what it
 * may use and how much, and the add-ons and usage it pays for. Every panel is the one the console already had; nothing
 * here decides anything new. A person's access and membership open over the panel, as they did over the old drawer.
 */
export function WorkspaceDetail({ id, onClose, ar }: { id: string; onClose: () => void; ar: boolean }) {
  const detail = useQuery({ queryKey: ['admin', 'tenant', id], queryFn: () => fetchTenant(id) })
  const [part, setPart] = useState<Part>('subscription')
  const [managing, setManaging] = useState<TenantPerson | null>(null)
  const [member, setMember] = useState<TenantPerson | null>(null)

  if (managing) return <UserAccessDialog person={managing} ar={ar} onClose={() => setManaging(null)} />
  if (member) return <MembershipDialog tenantId={id} person={member} roles={detail.data?.available_roles ?? []} ar={ar} onClose={() => setMember(null)} />

  const t = detail.data?.tenant
  const people = detail.data?.people ?? []

  return (
    <DetailPanel open onClose={onClose} variant="center" testid="workspace-detail" closeLabel={ar ? 'إغلاق' : 'Close'}
      title={t?.name ?? (ar ? 'المساحة' : 'Workspace')}>
      {detail.isPending && <Skeleton className="h-40" />}
      {detail.isError && (
        <ErrorState error={detail.error} ar={ar} title={ar ? 'تعذّر تحميل المساحة.' : 'The workspace could not be loaded.'} onRetry={() => void detail.refetch()} />
      )}
      {t && (
        <div className="flex flex-col gap-3">
          <dl data-testid="workspace-facts" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Fact label={ar ? 'الحالة' : 'Status'} value={t.status === 'suspended' ? (ar ? 'موقوفة' : 'Suspended') : t.status === 'active' ? (ar ? 'نشطة' : 'Active') : t.status} />
            <Fact label={ar ? 'النوع' : 'Account type'} value={accountTypeLabel(t.account_type ?? 'unset', ar)} />
            <Fact label={ar ? 'الخطة' : 'Plan'} value={planLabel(t.subscription_plan ?? 'none', ar)} />
            <Fact label={ar ? 'مساحات العملاء' : 'Client workspaces'} value={(detail.data?.client_workspaces ?? 0).toLocaleString('en-US')} />
          </dl>

          {t.is_default_portal && (
            <p className="flex items-start gap-2 rounded-xl border border-info/30 bg-info/10 px-3 py-2 text-xs text-text-primary">
              <Info size={14} className="mt-0.5 shrink-0 text-info" aria-hidden />
              {ar ? 'هذه المساحة تخدم بوابة الطلبات العامة — إيقافها يوقف استقبال الطلبات للجميع.' : 'This workspace serves public request intake — suspending it stops the form for everyone.'}
            </p>
          )}

          <PillTabs<Part> testid="workspace-parts" label={ar ? 'أجزاء المساحة' : 'Workspace parts'} active={part} onChange={setPart} items={[
            { key: 'subscription', label: ar ? 'الاشتراك والمنح' : 'Plan & grants', icon: CreditCard },
            { key: 'people', label: ar ? 'من يدخل' : 'Who gets in', icon: Users, count: people.length },
            { key: 'limits', label: ar ? 'الحدود والخصائص' : 'Limits & features', icon: Gauge },
            { key: 'addons', label: ar ? 'الإضافات والاستخدام' : 'Add-ons & usage', icon: Boxes },
          ]} />

          <div data-testid={`workspace-part-${part}`}>
            {part === 'subscription' && (
              <>
                {/* ADMIN-FULL-CONTROL-001 — the plan and subscription state, with no money moving. */}
                <TenantSubscriptionPanel tenantId={id} ar={ar} />
                {/* GRANT-001 — what this account has beyond its plan, and who gave it. */}
                <AccountGrantsPanel tenantId={id} ar={ar} />
              </>
            )}
            {part === 'people' && (
              <>
                {people.length === 0 ? (
                  <p className="text-sm text-text-muted">{ar ? 'لا أحد. هذه المساحة لا يمكن الوصول إليها.' : 'Nobody. This workspace is unreachable.'}</p>
                ) : (
                  <ul data-testid="workspace-people" className="divide-y divide-border overflow-hidden rounded-xl border border-border">
                    {people.map((p) => <PersonRow key={`${p.user_id}-${p.portal}`} p={p} ar={ar} roles={detail.data?.available_roles ?? []} onMember={() => setMember(p)} onAccess={() => setManaging(p)} />)}
                  </ul>
                )}
                {/* ADMIN-FULL-CONTROL-001 — a person in with a role, and who has been asked and has not answered. */}
                <AddTenantMember tenantId={id} roles={detail.data?.available_roles ?? []} ar={ar} />
                <PendingInvitations tenantId={id} invitations={detail.data?.pending_invitations ?? []} ar={ar} />
                {/* SUPERADMIN-WORKSPACE-001 — a fresh one-time owner link; the previous one stops working. */}
                <ReissueOwnerInvitation tenantId={id} ar={ar} />
              </>
            )}
            {part === 'limits' && (
              <>
                {/* SUPERADMIN-LIMITS-001 — this workspace's own caps over its plan's. */}
                <TenantLimitsPanel tenantId={id} ar={ar} />
                {/* SUPERADMIN-FEATURES-001 — this workspace's own switch per capability. */}
                <TenantCapabilitiesPanel tenantId={id} ar={ar} />
                {/* WORKSPACE-SECTIONS-OFF-001 — the sections everyone in this workspace sees, closed or open as one. */}
                <TenantSectionsPanel tenantId={id} ar={ar} />
              </>
            )}
            {part === 'addons' && (
              <>
                {/* PRICING-ADDONS-001 — requests to approve, add-ons to cancel or grant. */}
                <TenantAddonsPanel tenantId={id} ar={ar} />
                {/* PRICING-USAGE-CREDITS-001 — this month's metered usage, the usage balance and hand adjustments. */}
                <TenantCreditsPanel tenantId={id} ar={ar} />
              </>
            )}
          </div>
        </div>
      )}
    </DetailPanel>
  )
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-border bg-surface-secondary/50 px-3 py-2">
      <dt className="truncate text-2xs font-semibold text-text-muted">{label}</dt>
      <dd className="truncate text-sm font-bold text-text-primary">{value}</dd>
    </div>
  )
}

/** One person who can get in: who, which portal and roles, their state, and the two things that can be done about them. */
/** ADMIN-WORKSPACES-003 — the portal a person enters, in words; the panel printed «agency». */
const PORTALS: Record<string, { ar: string; en: string }> = {
  agency: { ar: 'الوكالة', en: 'Agency' },
  app: { ar: 'المعلن', en: 'Advertiser' },
  portal: { ar: 'بوابة العميل', en: 'Client portal' },
  client_portal: { ar: 'بوابة العميل', en: 'Client portal' },
  influencers: { ar: 'المؤثرون', en: 'Influencers' },
  admin: { ar: 'إدارة المنصة', en: 'Platform console' },
}

type RoleName = { slug: string; name: string; label?: { ar: string; en: string } }

/** The workspace's own name for a role (its label, or the product's name for a ready-made one); the slug only when nothing else is known. */
function roleWord(slug: string, roles: RoleName[], ar: boolean): string {
  const role = roles.find((r) => r.slug === slug)
  if (role?.label) return ar ? role.label.ar : role.label.en
  const preset = SYSTEM_ROLE_LABELS[slug]
  if (preset) return ar ? preset.ar : preset.en

  return role?.name ?? slug
}

function PersonRow({ p, ar, roles, onMember, onAccess }: { p: TenantPerson; ar: boolean; roles: RoleName[]; onMember: () => void; onAccess: () => void }) {
  const name = p.name ?? p.email ?? '—'
  const portal = PORTALS[p.portal] ? (ar ? PORTALS[p.portal].ar : PORTALS[p.portal].en) : p.portal
  const held = (p.roles && p.roles.length > 0 ? p.roles : [p.role]).filter(Boolean).map((slug) => roleWord(String(slug), roles, ar))

  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2 text-xs">
      <span aria-hidden className={`flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-extrabold ${toneOf(p.email ?? name)}`}>{initialOf(name)}</span>
      <span className="min-w-0 flex-1 basis-40">
        <span className="block truncate text-sm font-bold text-text-primary" dir="auto">{name}</span>
        {p.email && <Num className="block truncate text-text-muted">{p.email}</Num>}
      </span>
      <span className="flex flex-wrap items-center gap-1.5">
        <span className="rounded-full bg-surface-secondary px-2 py-0.5 font-semibold text-text-secondary" title={p.portal}>{portal}</span>
        <span className="text-text-secondary">{held.join('، ')}</span>
        {p.mfa_enabled && <span title={ar ? 'التحقق بخطوتين مفعّل' : 'Two-step on'} className="inline-flex text-success"><ShieldCheck size={14} aria-label={ar ? 'التحقق بخطوتين مفعّل' : 'Two-step on'} /></span>}
        {p.status !== 'active' && <span className="rounded-full bg-warning/15 px-2 py-0.5 font-semibold text-warning">{p.status}</span>}
        {p.disabled && <span data-testid={`person-disabled-${p.user_uuid}`} className="rounded-full bg-warning/15 px-2 py-0.5 font-semibold text-warning">{ar ? 'حساب موقوف' : 'Account deactivated'}</span>}
      </span>
      <span className="ms-auto flex items-center gap-1.5">
        {p.user_uuid && !p.is_platform_admin && (
          <button type="button" data-testid={`membership-${p.user_uuid}`} onClick={onMember}
            className="rounded-lg border border-border px-2 py-1 font-semibold text-text-secondary hover:bg-surface-hover hover:text-text-primary">
            {ar ? 'العضوية' : 'Membership'}
          </button>
        )}
        {p.user_uuid && (
          <button type="button" data-testid={`user-access-${p.user_uuid}`} onClick={onAccess}
            className="rounded-lg border border-border px-2 py-1 font-semibold text-text-secondary hover:bg-surface-hover hover:text-text-primary">
            {ar ? 'إدارة الوصول' : 'Manage access'}
          </button>
        )}
      </span>
    </li>
  )
}

function ReissueOwnerInvitation({ tenantId, ar }: { tenantId: string; ar: boolean }) {
  const [email, setEmail] = useState('')
  const reissue = useMutation({ mutationFn: () => reissueOwnerInvitation(tenantId, email.trim()) })

  return (
    <section className="mt-4">
      <h3 className="text-xs font-semibold text-text-muted">{ar ? 'دعوة المالك' : 'Owner invitation'}</h3>
      <form data-testid="reissue-owner-form" className="mt-2 flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); reissue.mutate() }}>
        <input data-testid="reissue-owner-email" type="email" required dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)}
          placeholder={ar ? 'بريد المالك' : 'Owner email'} aria-label={ar ? 'بريد المالك' : 'Owner email'}
          className="h-9 min-w-0 flex-1 rounded-lg border border-border bg-surface px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-brand-600" />
        <Button data-testid="reissue-owner-submit" type="submit" size="sm" variant="secondary" disabled={reissue.isPending}>
          {ar ? 'إعادة إصدار الرابط' : 'Reissue link'}
        </Button>
      </form>
      {reissue.isError && <p className="mt-2 text-xs font-semibold text-danger">{toApiError(reissue.error).message}</p>}
      {reissue.data?.owner_has_access && <p className="mt-2 text-xs text-text-secondary">{ar ? 'المالك لديه وصول بالفعل؛ لم يُصدر رابط.' : 'The owner already has access; no link was issued.'}</p>}
      {reissue.data?.invitation && <div className="mt-2"><InvitationLink invitation={reissue.data.invitation} ar={ar} /></div>}
    </section>
  )
}
