import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Gift, ShieldCheck, Undo2 } from 'lucide-react'
import { createGrant, fetchGrants, revokeGrant, type AccountGrant, type GrantKind } from './api'
import { Button } from '@/components/ui/Button'
import { ErrorState, Skeleton } from '@/components/ui/States'
import { toApiError } from '@/lib/api/client'
import { Num } from '@/components/ui/Num'
import { ReasonPicker } from './ReasonPicker'
import { useReasonGate } from './ReasonedSave'
import { fmtDay } from '@/lib/datetime'
import { grantableLabel, planLabel } from './labels'

/**
 * GRANT-001, from the console — giving one account something its plan does not include.
 *
 * The panel is deliberately small and deliberately awkward in one respect: nothing can be granted
 * without a reason typed by the person granting it. That is not a validation nicety. A concession
 * nobody can explain is one nobody dares revoke, and the accounts that quietly keep an exception
 * forever are the ones whose reason was never written down.
 *
 * Revoked grants stay on screen, greyed. They are the record of what this account used to have and
 * who took it back, and hiding them would make that unanswerable a month later.
 */

const KIND_LABEL: Record<GrantKind, { ar: string; en: string }> = {
  section: { ar: 'صلاحية إضافية', en: 'Extra capability' },
  module: { ar: 'خدمة إضافية', en: 'Extra service' },
  plan: { ar: 'اشتراك مجاني', en: 'Complimentary plan' },
  full_access: { ar: 'وصول كامل', en: 'Full access' },
}

const REVOKE_REASONS = [
  { ar: 'انتهت التجربة', en: 'The trial ended' },
  { ar: 'لم يُجدَّد الاتفاق', en: 'The agreement was not renewed' },
  { ar: 'مُنحت بالخطأ', en: 'Granted by mistake' },
]

export function AccountGrantsPanel({ tenantId, ar }: { tenantId: string; ar: boolean }) {
  const qc = useQueryClient()
  const grants = useQuery({ queryKey: ['admin', 'grants', tenantId], queryFn: () => fetchGrants(tenantId) })

  const [kind, setKind] = useState<GrantKind>('section')
  const [value, setValue] = useState('')
  const [reason, setReason] = useState('')
  const [tried, setTried] = useState(false)

  const refresh = () => void qc.invalidateQueries({ queryKey: ['admin'] })

  const grant = useMutation({
    mutationFn: (sent: { kind: GrantKind; value: string; reason: string }) => createGrant(tenantId, {
      kind: sent.kind,
      // `full_access` names nothing in particular, and sending a stale value from another kind's
      // dropdown would record an exception for something the owner did not choose.
      value: sent.kind === 'full_access' ? undefined : sent.value,
      reason: sent.reason,
    }),
    // ADMIN-SAVE-RACE-001 — the answer clears only what it sent, never what was typed after the press.
    onSuccess: (_d, sent) => {
      setReason((r) => (r === sent.reason ? '' : r))
      setValue((v) => (v === sent.value ? '' : v))
      setTried(false)
      refresh()
    },
  })

  const revoke = useMutation({
    mutationFn: ({ id, why }: { id: string; why: string }) => revokeGrant(tenantId, id, why),
    onSuccess: refresh,
  })

  const error = grant.isError ? toApiError(grant.error) : revoke.isError ? toApiError(revoke.error) : null

  if (grants.isPending) return <Skeleton className="mt-2 h-24" />
  if (grants.isError || !grants.data) {
    return (
      <ErrorState
        error={grants.error}
        title={ar ? 'تعذّر تحميل المنح.' : 'Grants could not be loaded.'}
        onRetry={() => void grants.refetch()}
      />
    )
  }

  const options = kind === 'section' ? grants.data.catalogue.sections
    : kind === 'module' ? grants.data.catalogue.modules
      : kind === 'plan' ? grants.data.catalogue.plans
        : []

  const canGrant = reason.trim().length >= 5 && (kind === 'full_access' || value !== '')
  const chip = (on: boolean) => `rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${on ? 'border-brand-600 bg-brand-600 text-white' : 'border-border bg-surface text-text-secondary hover:bg-surface-hover hover:text-text-primary'}`

  return (
    <section data-testid="account-grants" className="mt-5">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
        {ar ? 'منح واستثناءات' : 'Grants and exceptions'}
      </h3>
      <p className="mt-1 text-xs text-text-muted">
        {ar
          ? 'تُضاف المنحة فوق ما تتيحه الباقة ولا تنقص منه أبدًا، وتسري داخل بوابات هذا الحساب فقط. كل منحة وإلغاء يُسجَّل بالمنفّذ والسبب والتاريخ.'
          : 'A grant is added on top of what the plan already allows and never subtracts from it, and applies only inside this account’s own portals. Every grant and revocation is recorded with the actor, the reason and the date.'}
      </p>

      {error && (
        <p role="alert" className="mt-2 rounded-xl bg-[var(--negative-background)] px-3.5 py-2.5 text-xs text-danger">
          {error.message}
        </p>
      )}

      {/*
        ADMIN-CONTROL-SAVE-001 — every choice is a pressed chip by its name (the form offered two lists and printed section keys), the
        usual reasons are one press away, and «منح» is pressable: without a choice or a reason it says which is missing.
      */}
      <div className="mt-3 flex flex-col gap-3 rounded-xl border border-brand-gold/40 bg-surface-secondary p-3">
        <div className="flex flex-col gap-1.5">
          <span className="text-[11px] font-semibold text-text-muted">{ar ? 'النوع' : 'Kind'}</span>
          <div role="radiogroup" aria-label={ar ? 'النوع' : 'Kind'} data-testid="grant-kind" className="flex flex-wrap gap-1.5">
            {(Object.keys(KIND_LABEL) as GrantKind[]).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={kind === k} data-testid={`grant-kind-${k}`}
                onClick={() => { setKind(k); setValue(''); setTried(false) }} className={chip(kind === k)}>
                {KIND_LABEL[k][ar ? 'ar' : 'en']}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-[11px] font-semibold text-text-muted">{ar ? 'ماذا' : 'What'}</span>
          {kind === 'full_access' ? (
            <p className="text-xs text-text-secondary">
              {ar
                ? 'كل ما تتيحه بوابات هذا الحساب — ولا شيء من بوابة أخرى.'
                : 'Everything this account’s own portals offer — and nothing from any other.'}
            </p>
          ) : (
            <div role="radiogroup" aria-label={ar ? 'ماذا' : 'What'} data-testid="grant-value" className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
              {options.map((o) => (
                <button key={o} type="button" role="radio" aria-checked={value === o} data-testid={`grant-value-${o}`}
                  onClick={() => setValue(value === o ? '' : o)} className={chip(value === o)}>
                  {kind === 'plan' ? planLabel(o, ar) : grantableLabel(o, ar)}
                </button>
              ))}
            </div>
          )}
          {tried && kind !== 'full_access' && value === '' && (
            <span data-testid="grant-value-missing" className="text-xs font-semibold text-danger">{ar ? 'اختر ما يُمنح' : 'Choose what to grant'}</span>
          )}
        </div>

        <ReasonPicker value={reason} onChange={setReason} ar={ar} missing={tried && reason.trim().length < 5} testid="grant-reason" />

        <div>
          <Button size="sm" data-testid="grant-submit" loading={grant.isPending}
            onClick={() => { setTried(true); if (canGrant) grant.mutate({ kind, value, reason }) }}>
            <Gift size={14} /> {ar ? 'منح' : 'Grant'}
          </Button>
        </div>
      </div>

      {grants.data.grants.length === 0 ? (
        <p className="mt-3 text-xs text-text-muted">
          {ar ? 'لا منح على هذا الحساب.' : 'This account has no grants.'}
        </p>
      ) : (
        <ul data-testid="grant-list" className="mt-3 grid gap-1.5">
          {grants.data.grants.map((g) => (
            <GrantRow key={g.id} grant={g} ar={ar} busy={revoke.isPending} onRevoke={(why) => revoke.mutate({ id: g.id, why })} />
          ))}
        </ul>
      )}
    </section>
  )
}

function GrantRow({ grant, ar, busy, onRevoke }: {
  grant: AccountGrant
  ar: boolean
  busy: boolean
  onRevoke: (reason: string) => void
}) {
  const [asking, setAsking] = useState(false)
  const [why, setWhy] = useState('')
  const revokeGate = useReasonGate(why, 3)

  const label = KIND_LABEL[grant.kind][ar ? 'ar' : 'en']
  const when = fmtDay(grant.granted_at)

  return (
    <li
      data-testid={`grant-${grant.id}`}
      data-in-force={grant.in_force}
      className={`rounded-lg border px-3 py-2 text-xs ${grant.in_force ? 'border-border bg-surface' : 'border-dashed border-border bg-surface-secondary opacity-70'}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0">
          <span className="font-semibold text-text-primary">{label}</span>
          {grant.value && <Num className="ms-2 text-text-secondary">{grant.value}</Num>}
          <Num className="ms-2 tabular-nums text-text-muted">{when}</Num>
          {!grant.in_force && (
            <span className="ms-2 rounded-full bg-surface px-2 py-0.5 text-[11px] font-semibold text-text-muted">
              {ar ? 'مُلغاة' : 'Revoked'}
            </span>
          )}
        </span>

        {grant.in_force && !asking && (
          <Button size="sm" variant="secondary" onClick={() => setAsking(true)}>
            <Undo2 size={13} /> {ar ? 'إلغاء المنحة' : 'Revoke'}
          </Button>
        )}
      </div>

      <p className="mt-1 text-xs text-text-muted">{grant.reason}</p>
      {grant.revoked_reason && (
        <p className="mt-0.5 flex items-center gap-1.5 text-xs text-text-muted">
          <ShieldCheck size={12} aria-hidden /> {grant.revoked_reason}
        </p>
      )}

      {/* A revocation states its own reason. It is a different decision from the grant, and inheriting
          the grant's reason would record "given because X" as the explanation for taking it away. */}
      {/* Closed the moment the grant stops being in force — the row survives as a record, but its
          revoke box would be a control with nothing left to do. */}
      {asking && grant.in_force && (
        <div className="mt-2 flex flex-col gap-2">
          <ReasonPicker value={why} onChange={setWhy} ar={ar} missing={revokeGate.missing} min={3} testid={`grant-revoke-reason-${grant.id}-pick`}
            inputTestid={`grant-revoke-reason-${grant.id}`} ready={REVOKE_REASONS} />
          <div className="flex flex-wrap gap-2">
          <Button
            size="sm" data-testid={`grant-revoke-${grant.id}`}
            disabled={busy}
            onClick={() => revokeGate.run(() => onRevoke(why.trim()))}
          >
            {ar ? 'تأكيد' : 'Confirm'}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => { setAsking(false); setWhy('') }}>
            {ar ? 'تراجع' : 'Cancel'}
          </Button>
          </div>
        </div>
      )}
    </li>
  )
}
