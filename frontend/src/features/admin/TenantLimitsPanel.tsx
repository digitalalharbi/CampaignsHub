import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { fetchTenantLimits, setTenantLimit, type TenantLimit } from './api'
import { Button } from '@/components/ui/Button'
import { DateField } from '@/components/ui/DateField'
import { toApiError } from '@/lib/api/client'
import { Num } from '@/components/ui/Num'
import { fmtDay } from '@/lib/datetime'
import { ReasonPicker } from './ReasonPicker'

/**
 * SUPERADMIN-LIMITS-001 — this workspace's plan limits, in its tenant drawer.
 *
 * Each metric: what the plan allows, what is used, and what applies. A cap can be raised or lowered, lifted, or returned to the
 * plan, optionally until a date. The server enforces it on the same path as the plan's own cap; the plan and its price are not
 * changed. A reason is always required and goes to this workspace's audit trail.
 */
const LABELS: Record<string, { ar: string; en: string }> = {
  projects: { ar: 'المشاريع', en: 'Projects' },
  clients: { ar: 'العملاء', en: 'Clients' },
  team_members: { ar: 'أعضاء الفريق', en: 'Team members' },
  ad_accounts: { ar: 'الحسابات الإعلانية', en: 'Ad accounts' },
  connections: { ar: 'الاتصالات', en: 'Connections' },
  reports_per_month: { ar: 'التقارير شهريًا', en: 'Reports per month' },
}

const show = (n: number | null, ar: boolean) => (n === null ? (ar ? 'غير محدود' : 'Unlimited') : n.toLocaleString('en-US'))

export function TenantLimitsPanel({ tenantId, ar }: { tenantId: string; ar: boolean }) {
  const query = useQuery({ queryKey: ['admin', 'tenant-limits', tenantId], queryFn: () => fetchTenantLimits(tenantId) })
  const [editing, setEditing] = useState<string | null>(null)

  return (
    <section data-testid="tenant-limits" className="mt-5">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">{ar ? 'حدود الخطة' : 'Plan limits'}</h3>
      {query.isError && <p className="mt-2 text-xs text-danger">{toApiError(query.error).message}</p>}
      {query.data && (
        <ul className="mt-2 grid gap-1.5">
          {query.data.limits.map((l) => (
            <li key={l.metric} data-testid={`limit-${l.metric}`} className="rounded-lg bg-surface-secondary px-3 py-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-text-primary">{ar ? LABELS[l.metric]?.ar ?? l.metric : LABELS[l.metric]?.en ?? l.metric}</span>
                <Num className="tnum text-text-secondary">{l.usage.toLocaleString('en-US')} / {show(l.effective_limit, ar)}</Num>
                {l.override
                  ? <span className="rounded-full bg-brand-gold/15 px-2 py-0.5 text-[11px] font-semibold text-brand-gold">
                      {ar ? `مخصص · الخطة ${show(l.plan_limit, ar)}` : `Override · plan ${show(l.plan_limit, ar)}`}
                      {l.override.expires_at && ` · ${ar ? 'حتى' : 'until'} ${fmtDay(l.override.expires_at)}`}
                    </span>
                  : <span className="text-[11px] text-text-muted">{ar ? 'حسب الخطة' : 'From the plan'}</span>}
                {l.lapsed && <span className="text-[11px] text-warning">{ar ? 'انتهى التخصيص' : 'Override lapsed'}</span>}
                <button type="button" data-testid={`limit-edit-${l.metric}`} onClick={() => setEditing(editing === l.metric ? null : l.metric)}
                  className="ms-auto rounded-lg border border-border px-2 py-0.5 text-xs font-semibold text-text-secondary hover:text-text-primary">
                  {ar ? 'تعديل' : 'Change'}
                </button>
              </div>
              {editing === l.metric && <LimitForm tenantId={tenantId} limit={l} ar={ar} onDone={() => setEditing(null)} />}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function LimitForm({ tenantId, limit, ar, onDone }: { tenantId: string; limit: TenantLimit; ar: boolean; onDone: () => void }) {
  const qc = useQueryClient()
  const [mode, setMode] = useState<'cap' | 'unlimited' | 'inherit'>(limit.override ? (limit.override.limit === null ? 'unlimited' : 'cap') : 'cap')
  const [value, setValue] = useState(String(limit.override?.limit ?? limit.plan_limit ?? limit.usage ?? 0))
  const [until, setUntil] = useState('')
  const [reason, setReason] = useState('')
  const [tried, setTried] = useState(false)
  const save = useMutation({
    mutationFn: () => setTenantLimit(tenantId, limit.metric, {
      mode, limit: mode === 'cap' ? Number(value) : undefined, expires_at: mode !== 'inherit' && until ? until : null, reason: reason.trim(),
    }),
    // The seats line in the credits panel shows the ad-account cap, so it refreshes with the limits.
    onSuccess: (next) => { qc.setQueryData(['admin', 'tenant-limits', tenantId], next); void qc.invalidateQueries({ queryKey: ['admin', 'tenant-credits', tenantId] }); onDone() },
  })
  const reasonOk = reason.trim().length >= 5
  const numberOk = mode !== 'cap' || /^\d+$/.test(value)
  const step = (by: number) => setValue((v) => String(Math.max(0, (Number(v) || 0) + by)))
  const below = mode === 'cap' && /^\d+$/.test(value) && Number(value) < limit.usage

  /*
   * ADMIN-CONTROL-SAVE-001 — «حفظ» is always pressable: a press without a reason says what is missing rather than the button staying
   * grey with no word, which is what the Owner read as «لا يعمل الحفظ».
   */
  const submit = () => {
    setTried(true)
    if (reasonOk && numberOk) save.mutate()
  }

  const chip = (on: boolean) => `rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${on ? 'border-brand-600 bg-brand-600 text-white' : 'border-border text-text-secondary hover:bg-surface-hover hover:text-text-primary'}`

  return (
    <form data-testid={`limit-form-${limit.metric}`} className="mt-2 flex flex-col gap-3 rounded-lg border border-brand-gold/50 bg-surface p-3" onSubmit={(e) => { e.preventDefault(); submit() }}>
      <div className="flex flex-wrap items-center gap-1.5">
        {(['cap', 'unlimited', 'inherit'] as const).map((m) => (
          <button key={m} type="button" data-testid={`limit-mode-${m}`} aria-pressed={mode === m} onClick={() => setMode(m)} className={chip(mode === m)}>
            {m === 'cap' ? (ar ? 'رقم محدد' : 'A number') : m === 'unlimited' ? (ar ? 'غير محدود' : 'Unlimited') : (ar ? 'العودة للخطة' : 'Back to the plan')}
          </button>
        ))}
      </div>
      {mode === 'cap' && (
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" data-testid="limit-down" onClick={() => step(-1)} aria-label={ar ? 'أنقص واحدًا' : 'One less'}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-border text-lg font-bold text-text-secondary hover:bg-surface-hover">−</button>
          <input data-testid="limit-value" inputMode="numeric" dir="ltr" value={value} onChange={(e) => setValue(e.target.value.replace(/\D/g, ''))}
            aria-label={ar ? 'الحد' : 'Limit'} className="h-9 w-24 rounded-lg border border-border bg-surface px-2 text-center text-sm font-bold" />
          <button type="button" data-testid="limit-up" onClick={() => step(1)} aria-label={ar ? 'زد واحدًا' : 'One more'}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-border text-lg font-bold text-text-secondary hover:bg-surface-hover">+</button>
          {[5, 10, 50].map((n) => (
            <button key={n} type="button" data-testid={`limit-plus-${n}`} onClick={() => step(n)}
              className="rounded-full border border-brand-gold/60 px-3 py-1 text-xs font-bold text-brand-gold hover:bg-brand-gold/10"><Num>+{n}</Num></button>
          ))}
          <span className="text-xs text-text-muted"><Num>{ar ? `الخطة ${show(limit.plan_limit, ar)} · المستخدم ${limit.usage}` : `Plan ${show(limit.plan_limit, ar)} · used ${limit.usage}`}</Num></span>
        </div>
      )}
      {below && (
        <p data-testid="limit-below-usage" className="text-xs font-semibold text-warning">
          {ar ? 'الحد أقل من المستخدم الآن: لن يُحذف شيء، لكن لن تُضاف عناصر جديدة حتى ينزل الاستخدام تحته.' : 'Below what is used now: nothing is removed, but nothing new can be added until usage falls under it.'}
        </p>
      )}
      {mode !== 'inherit' && (
        <label className="flex w-full max-w-56 flex-col gap-1 text-xs text-text-secondary">
          {ar ? 'حتى تاريخ (اختياري)' : 'Until (optional)'}
          <DateField value={until} onChange={setUntil} />
        </label>
      )}
      <ReasonPicker value={reason} onChange={setReason} ar={ar} missing={tried && !reasonOk} testid="limit-reason" />
      {tried && reasonOk && !numberOk && (
        <p data-testid="limit-number-missing" className="text-xs font-semibold text-danger">{ar ? 'اكتب الحد رقمًا (0 أو أكثر).' : 'Type the limit as a number (0 or more).'}</p>
      )}
      {save.isError && <p className="text-xs font-semibold text-danger">{toApiError(save.error).message}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="secondary" onClick={onDone}>{ar ? 'إلغاء' : 'Cancel'}</Button>
        <Button data-testid="limit-save" type="submit" size="sm" disabled={save.isPending}>{ar ? 'حفظ' : 'Save'}</Button>
      </div>
    </form>
  )
}
