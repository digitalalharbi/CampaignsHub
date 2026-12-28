import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { decideWorkspaceAddon, fetchAddons, fetchWorkspaceAddons, grantWorkspaceAddon } from './api'
import { Button } from '@/components/ui/Button'
import { toApiError } from '@/lib/api/client'
import { ChoiceSelect } from '@/components/ui/Select'
import { useReasonGate } from './ReasonedSave'
import { ReasonPicker } from './ReasonPicker'
import { Num } from '@/components/ui/Num'

/**
 * PRICING-ADDONS-001 — one workspace's add-ons, in its tenant drawer: approve or decline a request, cancel an active add-on, or
 * grant one outright. Every act needs a reason (asked once, here) and lands in the workspace's audit trail. Nothing is charged.
 */
const ADDON_ACTION_REASONS = [
  { ar: 'طلب من العميل', en: 'Requested by the customer' },
  { ar: 'اتفاق تجاري', en: 'Commercial agreement' },
  { ar: 'لم يعد مطلوبًا', en: 'No longer needed' },
]

export function TenantAddonsPanel({ tenantId, ar }: { tenantId: string; ar: boolean }) {
  const qc = useQueryClient()
  const key = ['admin', 'tenant-addons', tenantId]
  const held = useQuery({ queryKey: key, queryFn: () => fetchWorkspaceAddons(tenantId) })
  const catalogue = useQuery({ queryKey: ['admin', 'addons'], queryFn: fetchAddons })
  const [reason, setReason] = useState('')
  const [code, setCode] = useState('')
  // An add-on changes the workspace's effective caps: the limits and the seats in the same drawer must say so at once.
  const done = { onSuccess: (next: Awaited<ReturnType<typeof fetchWorkspaceAddons>>) => {
    qc.setQueryData(key, next); setReason('')
    void qc.invalidateQueries({ queryKey: ['admin', 'tenant-limits', tenantId] })
    void qc.invalidateQueries({ queryKey: ['admin', 'tenant-credits', tenantId] })
  } }
  const decide = useMutation({ mutationFn: ({ id, d }: { id: string; d: 'approve' | 'decline' | 'cancel' }) => decideWorkspaceAddon(id, d, reason.trim()), ...done })
  const grant = useMutation({ mutationFn: () => grantWorkspaceAddon(tenantId, code, 1, reason.trim()), ...done })
  const gate = useReasonGate(reason)
  const error = decide.error ?? grant.error

  return (
    <section data-testid="tenant-addons" className="mt-5">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">{ar ? 'الإضافات' : 'Add-ons'}</h3>
      <div className="mt-2">
        <ReasonPicker value={reason} onChange={setReason} ar={ar} missing={gate.missing} testid="tenant-addon-reason-pick" inputTestid="tenant-addon-reason" ready={ADDON_ACTION_REASONS} />
      </div>
      {gate.blocked && <p data-testid="tenant-addon-blocked" className="mt-1 text-xs font-semibold text-warning">{gate.blocked}</p>}
      {error && <p className="mt-1 text-xs font-semibold text-danger">{toApiError(error).message}</p>}
      <ul className="mt-2 grid gap-1.5">
        {(held.data?.addons ?? []).filter((t) => t.status === 'requested' || t.status === 'active').map((t) => (
          <li key={t.id} data-testid={`tenant-addon-${t.id}`} className="flex flex-wrap items-center gap-2 rounded-lg bg-surface-secondary px-3 py-2 text-xs">
            <span className="font-semibold text-text-primary">{(ar ? t.name_ar : t.name) ?? t.code} ×{t.quantity}</span>
            <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${t.status === 'active' ? 'bg-[var(--positive-background)] text-[var(--positive-foreground)]' : 'bg-info/15 text-info'}`}>
              {t.status === 'active' ? (ar ? 'مفعّلة' : 'Active') : (ar ? 'طلب بانتظار' : 'Requested')}
            </span>
            {t.unit_price && <Num className="tnum text-xs text-text-muted">{t.unit_price} {t.currency}</Num>}
            <span className="ms-auto flex gap-1">
              {t.status === 'requested' && <>
                <Button data-testid={`tenant-addon-approve-${t.id}`} size="sm" disabled={decide.isPending} onClick={() => gate.run(() => decide.mutate({ id: t.id, d: 'approve' }))}>{ar ? 'اعتماد' : 'Approve'}</Button>
                <Button size="sm" variant="secondary" disabled={decide.isPending} onClick={() => gate.run(() => decide.mutate({ id: t.id, d: 'decline' }))}>{ar ? 'رفض' : 'Decline'}</Button>
              </>}
              {t.status === 'active' && <Button size="sm" variant="secondary" disabled={decide.isPending} onClick={() => gate.run(() => decide.mutate({ id: t.id, d: 'cancel' }))}>{ar ? 'إلغاء' : 'Cancel'}</Button>}
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <ChoiceSelect data-testid="tenant-addon-grant-code" value={code} onChange={(e) => setCode(e.target.value)} className="h-9 rounded-lg border border-border bg-surface px-2 text-sm">
          <option value="">{ar ? 'منح إضافة…' : 'Grant an add-on…'}</option>
          {(catalogue.data?.addons ?? []).filter((a) => a.readiness === 'available').map((a) => <option key={a.code} value={a.code}>{ar ? a.name_ar : a.name}</option>)}
        </ChoiceSelect>
        <Button data-testid="tenant-addon-grant" size="sm" variant="secondary" disabled={grant.isPending} onClick={() => gate.run(() => grant.mutate(), [{ when: code === '', message: ar ? 'اختر الإضافة التي تمنحها.' : 'Choose the add-on to grant.' }])}>{ar ? 'منح' : 'Grant'}</Button>
      </div>
    </section>
  )
}
