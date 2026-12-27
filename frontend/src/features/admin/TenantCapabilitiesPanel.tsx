import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { fetchTenantCapabilities, setTenantCapability, type TenantCapability } from './api'
import { toApiError } from '@/lib/api/client'
import { Button } from '@/components/ui/Button'
import { ReasonPicker } from './ReasonPicker'

type Choice = 'inherit' | 'on' | 'off'

const CHOICES: Array<{ key: Choice; ar: string; en: string }> = [
  { key: 'inherit', ar: 'حسب الخطة', en: 'By plan' },
  { key: 'on', ar: 'مفعّلة', en: 'On' },
  { key: 'off', ar: 'موقوفة', en: 'Off' },
]

const current = (c: TenantCapability): Choice => (c.tenant_switch === null ? 'inherit' : c.tenant_switch ? 'on' : 'off')

/**
 * SUPERADMIN-FEATURES-001 — one workspace's own switch for each capability: inherit its plan, force on, or force off.
 * The same switch the workspace's settings write, enforced by the server; every change needs a reason.
 *
 * ADMIN-CONTROL-SAVE-001 (Owner 2026-12-28): each feature by its name with three pressed choices instead of a list per row, and the
 * reason asked for on the row itself with the usual reasons one press away — the earlier prompt was a second step nobody saw coming.
 * «مفعّلة» on a feature outside the plan gives it to this workspace (the server records a grant with the same reason).
 */
export function TenantCapabilitiesPanel({ tenantId, ar }: { tenantId: string; ar: boolean }) {
  const qc = useQueryClient()
  const list = useQuery({ queryKey: ['admin', 'tenant-capabilities', tenantId], queryFn: () => fetchTenantCapabilities(tenantId) })
  const [pending, setPending] = useState<{ module: string; choice: Choice } | null>(null)
  const [reason, setReason] = useState('')
  const [tried, setTried] = useState(false)
  const change = useMutation({
    mutationFn: ({ module, choice, why }: { module: string; choice: Choice; why: string }) =>
      setTenantCapability(tenantId, module, choice === 'on' ? true : choice === 'off' ? false : null, why),
    onSuccess: (next) => {
      qc.setQueryData(['admin', 'tenant-capabilities', tenantId], next)
      setPending(null)
      setReason('')
      setTried(false)
    },
  })

  const pick = (c: TenantCapability, choice: Choice) => {
    setTried(false)
    setPending(choice === current(c) ? null : { module: c.module, choice })
  }
  const save = () => {
    setTried(true)
    if (pending && reason.trim().length >= 5) change.mutate({ module: pending.module, choice: pending.choice, why: reason.trim() })
  }

  return (
    <section data-testid="tenant-capabilities" className="mt-5">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">{ar ? 'الخصائص' : 'Features'}</h3>
      {change.isError && <p className="mt-1 text-xs font-semibold text-danger">{toApiError(change.error).message}</p>}
      <ul className="mt-2 grid gap-1.5">
        {(list.data?.capabilities ?? []).map((c) => {
          const name = c.label ? (ar ? c.label.ar : c.label.en) : c.module
          const chosen = pending?.module === c.module ? pending.choice : current(c)
          return (
            <li key={c.module} data-testid={`tenant-feature-${c.module}`} data-enabled={c.enabled}
              className={`rounded-lg px-3 py-2 text-xs ${pending?.module === c.module ? 'border border-brand-gold/60 bg-surface' : 'bg-surface-secondary'}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0">
                  <span className="font-semibold text-text-primary" title={c.module}>{name}</span>
                  <span className={`ms-2 text-[11px] ${c.enabled ? 'text-[var(--positive-foreground)]' : 'text-text-muted'}`}>
                    {c.enabled ? (ar ? 'تعمل الآن' : 'working now') : (ar ? 'لا تعمل الآن' : 'not working now')}
                    {!c.entitled && (ar ? ' · خارج الخطة — «مفعّلة» تمنحها لهذه المساحة' : ' · outside the plan — «On» gives it to this workspace')}
                  </span>
                </span>
                <span role="radiogroup" aria-label={name} data-testid={`tenant-feature-switch-${c.module}`} className="flex flex-wrap gap-1">
                  {CHOICES.map((x) => {
                    const on = chosen === x.key
                    const tone = x.key === 'on' ? 'border-[var(--positive-foreground)] bg-[var(--positive-background)] text-[var(--positive-foreground)]'
                      : x.key === 'off' ? 'border-danger bg-danger/10 text-danger' : 'border-brand-gold bg-brand-gold/15 text-brand-gold'
                    return (
                      <button key={x.key} type="button" role="radio" aria-checked={on} data-testid={`tenant-feature-${c.module}-${x.key}`}
                        disabled={change.isPending} onClick={() => pick(c, x.key)}
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors disabled:opacity-40 ${on ? tone : 'border-border text-text-secondary hover:bg-surface-hover'}`}>
                        {ar ? x.ar : x.en}
                      </button>
                    )
                  })}
                </span>
              </div>
              {pending?.module === c.module && (
                <div className="mt-2 flex flex-col gap-2">
                  <ReasonPicker value={reason} onChange={setReason} ar={ar} missing={tried && reason.trim().length < 5} testid="feature-reason" />
                  <div className="flex justify-end gap-2">
                    <Button type="button" size="sm" variant="secondary" onClick={() => { setPending(null); setTried(false) }}>{ar ? 'إلغاء' : 'Cancel'}</Button>
                    <Button type="button" size="sm" data-testid="feature-save" disabled={change.isPending} onClick={save}>{ar ? 'حفظ' : 'Save'}</Button>
                  </div>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
