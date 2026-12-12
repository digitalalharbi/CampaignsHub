import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Gauge } from 'lucide-react'
import { getSpendCaps, liftSpendCap, setSpendCap, type BudgetGuardReading, type SpendCapRow, type SpendCapsState } from './api'
import { withMark } from '@/lib/money/mark'
import { PLATFORM_ORDER } from '@/lib/platforms'
import { Badge } from '@/components/ui/Badge'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { ProviderMark } from '@/components/ProviderMark'
import { toApiError } from '@/lib/api/client'
import { useAuth } from '@/stores/auth'

const PLATFORMS: readonly string[] = PLATFORM_ORDER
const CURRENCIES = ['SAR', 'USD']

function Chip({ on, onClick, children, testId }: { on: boolean; onClick: () => void; children: React.ReactNode; testId?: string }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} data-testid={testId}
      className={`rounded-full border px-2.5 py-1 text-xs font-semibold transition ${on ? 'border-brand-600 bg-brand-600 text-white' : 'border-border bg-surface text-text-secondary hover:border-brand-600'}`}>
      {children}
    </button>
  )
}

const num = (v: string | number | null | undefined) => (v == null || v === '' ? null : Number(v))

/** How close a cap is to being used up: a ring-free bar, the figure beside it. */
function CapRow({ cap, ar, canManage, onLift, busy }: { cap: SpendCapRow; ar: boolean; canManage: boolean; onLift: () => void; busy: boolean }) {
  const amount = num(cap.amount) ?? 0
  const used = num(cap.used)
  const pct = used != null && amount > 0 ? Math.min(100, Math.round((used / amount) * 100)) : null
  const where = cap.scope === 'project' ? (ar ? 'المشروع' : 'Project')
    : cap.scope === 'platform' ? null
      : cap.scope === 'account' ? (ar ? 'حساب' : 'Account') : (ar ? 'حملة' : 'Campaign')
  return (
    <li className="space-y-1 rounded-lg border border-border p-2" data-testid={`spend-cap-${cap.id}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-xs font-bold text-text-primary">
          {cap.provider && <ProviderMark provider={cap.provider} size={16} />}
          {where}
          <Badge tone="info">{cap.kind === 'daily' ? (ar ? 'يومي' : 'Daily') : (ar ? 'إجمالي' : 'Lifetime')}</Badge>
        </span>
        <span className="text-xs text-text-secondary" dir="ltr">
          {used != null ? `${used.toLocaleString('en')} / ` : ''}{withMark(amount.toLocaleString('en'), cap.currency)}
        </span>
      </div>
      {pct != null && (
        <div className="h-1.5 overflow-hidden rounded-full bg-surface-secondary" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <div className={`h-full ${pct >= 90 ? 'bg-danger' : 'bg-brand-600'}`} style={{ width: `${pct}%` }} />
        </div>
      )}
      {canManage && (
        <button type="button" disabled={busy} onClick={onLift} data-testid={`spend-cap-lift-${cap.id}`} className="text-xs font-semibold text-danger hover:underline">
          {ar ? 'رفع السقف' : 'Lift cap'}
        </button>
      )}
    </li>
  )
}

/** BUDGET-GUARD-001 — the approved budget in four small figures: what is left, kept back, already committed, and what is still free to commit. */
function GuardStrip({ guard, ar }: { guard: BudgetGuardReading; ar: boolean }) {
  if (guard.state === 'no_ceiling') {
    return <p className="text-xs text-text-secondary" data-testid="budget-guard-none">{ar ? 'لا توجد ميزانية معتمدة لقياس الحماية عليها.' : 'No approved budget to measure against.'}</p>
  }
  const cur = guard.currency ?? 'SAR'
  const items: { key: string; label: string; value: number | undefined; tone?: 'danger' }[] = [
    { key: 'remaining', label: ar ? 'المتبقي' : 'Remaining', value: guard.remaining },
    { key: 'reserve', label: ar ? 'هامش الأمان' : 'Reserve', value: guard.safety_reserve },
    { key: 'committed', label: ar ? 'ملتزم به' : 'Committed', value: guard.committed },
    { key: 'unrecorded', label: ar ? 'لم يُسجَّل بعد' : 'Not recorded yet', value: guard.unrecorded },
    { key: 'available', label: ar ? 'المتاح للالتزام' : 'Available', value: guard.available, tone: (guard.available ?? 0) < 0 ? 'danger' : undefined },
  ]
  return (
    <div className="space-y-1.5" data-testid="budget-guard">
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
        {items.map((i) => (
          <div key={i.key} className="rounded-lg border border-border p-2" data-testid={`budget-guard-${i.key}`}>
            <p className="text-[11px] text-text-secondary">{i.label}</p>
            <p className={`text-sm font-bold ${i.tone === 'danger' ? 'text-danger' : 'text-text-primary'}`} dir="ltr">
              {i.value == null ? '—' : withMark(i.value.toLocaleString('en'), cur)}
            </p>
          </div>
        ))}
      </div>
      {guard.state === 'currency_unreadable' && <p className="text-xs text-danger" role="alert">{ar ? 'تعذّر تحويل عملة إحدى الحملات؛ لن يُسمح برفع الميزانيات حتى يتوفر سعر الصرف.' : 'A campaign currency has no exchange rate; raises are held until one exists.'}</p>}
    </div>
  )
}

/**
 * SPEND-CAPS-UI-017 — the owner's ceilings, drawn. The server refuses any raise that would pass an active cap; this card only
 * lists, sets (project or platform scope) and lifts them through SPEND-CAPS-013's routes. Account and campaign caps already set
 * (for example from the conversation) are listed and can be lifted here.
 */
export function SpendCapsCard({ projectId, ar }: { projectId: string; ar: boolean }) {
  const qc = useQueryClient()
  const canManage = useAuth((s) => s.hasPermission)('ai.manage')
  const state = useQuery({ queryKey: ['agent-spend-caps', projectId], queryFn: () => getSpendCaps(projectId), retry: false })
  const [scope, setScope] = useState<'project' | 'platform'>('project')
  const [kind, setKind] = useState<'daily' | 'lifetime'>('daily')
  const [provider, setProvider] = useState('meta')
  const [currency, setCurrency] = useState('SAR')
  const [amount, setAmount] = useState('')
  const done = (data: SpendCapsState) => qc.setQueryData(['agent-spend-caps', projectId], data)
  const amountNumber = Number(amount)
  const valid = Number.isFinite(amountNumber) && amountNumber > 0
  const save = useMutation({
    mutationFn: () => setSpendCap(projectId, { scope, kind, amount: amountNumber, currency, ...(scope === 'platform' ? { provider } : {}) }),
    onSuccess: (data) => { done(data); setAmount('') },
  })
  const lift = useMutation({ mutationFn: (id: string) => liftSpendCap(projectId, id), onSuccess: done })

  if (!state.data) return null
  const caps = state.data.caps

  return (
    <Card className="space-y-3" data-testid="agent-spend-caps">
      <p className="flex items-center gap-1 text-sm font-bold text-text-primary"><Gauge size={14} aria-hidden />{ar ? 'سقوف الصرف' : 'Spend caps'}</p>
      {state.data.budget_guard && <GuardStrip guard={state.data.budget_guard} ar={ar} />}
      {caps.length > 0 && (
        <ul className="space-y-1.5" data-testid="spend-caps-list">
          {caps.map((c) => <CapRow key={c.id} cap={c} ar={ar} canManage={canManage} busy={lift.isPending} onLift={() => lift.mutate(c.id)} />)}
        </ul>
      )}
      {canManage && (
        <div className="space-y-2" data-testid="spend-caps-form">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={ar ? 'النطاق' : 'Scope'}>
            <Chip on={scope === 'project'} onClick={() => setScope('project')} testId="cap-scope-project">{ar ? 'المشروع' : 'Project'}</Chip>
            <Chip on={scope === 'platform'} onClick={() => setScope('platform')} testId="cap-scope-platform">{ar ? 'منصة' : 'Platform'}</Chip>
            <Chip on={kind === 'daily'} onClick={() => setKind('daily')} testId="cap-kind-daily">{ar ? 'يومي' : 'Daily'}</Chip>
            <Chip on={kind === 'lifetime'} onClick={() => setKind('lifetime')} testId="cap-kind-lifetime">{ar ? 'إجمالي' : 'Lifetime'}</Chip>
            {CURRENCIES.map((c) => <Chip key={c} on={currency === c} onClick={() => setCurrency(c)} testId={`cap-currency-${c}`}>{c}</Chip>)}
          </div>
          {scope === 'platform' && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={ar ? 'المنصة' : 'Platform'}>
              {PLATFORMS.map((p) => <Chip key={p} on={provider === p} onClick={() => setProvider(p)} testId={`cap-provider-${p}`}><ProviderMark provider={p} size={14} bare /></Chip>)}
            </div>
          )}
          <div className="flex items-center gap-2">
            <Input type="number" inputMode="decimal" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} aria-label={ar ? 'المبلغ' : 'Amount'} data-testid="cap-amount" className="max-w-[10rem]" dir="ltr" />
            <button type="button" disabled={!valid || save.isPending} onClick={() => save.mutate()} data-testid="cap-save"
              className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40">
              {ar ? 'تثبيت السقف' : 'Set cap'}
            </button>
          </div>
        </div>
      )}
      {(save.isError || lift.isError) && <p role="alert" className="text-xs text-danger">{toApiError(save.error ?? lift.error).message}</p>}
    </Card>
  )
}
