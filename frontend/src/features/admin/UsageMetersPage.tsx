import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bot, Gauge, KeyRound, MessageSquareText, ShieldCheck, Wallet } from 'lucide-react'
import { fetchPlans, fetchUsageMeters, updateUsageMeter, type AdminUsageMeter } from './api'
import { ErrorState, Skeleton } from '@/components/ui/States'
import { toApiError } from '@/lib/api/client'
import { ReasonedSave } from './ReasonedSave'
import { useUi } from '@/stores/ui'
import { Num } from '@/components/ui/Num'
import { InfoTip } from '@/components/fit/InfoTip'
import { KpiMini, KpiStrip } from '@/components/fit/KpiMini'

/** The plans a monthly allowance can be set for — the current catalogue. */
const PLANS = ['solo', 'team', 'agency_2026'] as const

/**
 * `/admin/usage` — PRICING-USAGE-CREDITS-001: what is metered, who pays for it, its actual cost and allowances per plan.
 *
 * A meter funded by the customer's own key is shown but can never charge credits. A platform meter charges only after its actual
 * unit cost is entered and charging is switched on; until then usage is recorded and nothing is taken. Every save needs a reason.
 *
 * ADMIN-USAGE-002 (Owner 2026-12-28: «احتاج تطويرها كاملة جذرية لكل التصنيفات»): each meter is a card — who pays, whether it
 * charges, its cost, and the monthly allowance under each plan's own name (the codes «solo · team · agency» were the labels) —
 * with charging as one switch and the reason step on the card. The rules above are unchanged.
 */
export function UsageMetersPage() {
  const ar = useUi((s) => s.locale) === 'ar'
  const list = useQuery({ queryKey: ['admin', 'usage-meters'], queryFn: fetchUsageMeters })
  const plans = useQuery({ queryKey: ['admin', 'plans'], queryFn: fetchPlans })
  const names = Object.fromEntries((plans.data?.plans ?? []).map((p) => [p.code, (ar ? p.name_ar : null) ?? p.name]))
  const meters = list.data?.meters ?? []
  const charging = meters.filter((m) => m.charges).length
  const platform = meters.filter((m) => m.funded_by === 'platform').length

  return (
    <div data-testid="admin-usage" className="w-full">
      <header className="mb-4">
        <h1 className="flex items-center gap-2 font-heading text-3xl font-extrabold tracking-tight text-text-primary">
          {ar ? 'الاستخدام والرصيد' : 'Usage and credits'}
          <InfoTip testid="usage-tip" text={ar
            ? 'لا يُخصم شيء قبل إدخال التكلفة الفعلية وتفعيل الخصم، واستخدام مفتاح العميل لا يُخصم أبدًا. أرصدة المساحات تُعدَّل من نافذة كل مساحة.'
            : 'Nothing is charged before the actual cost is entered and charging is on; usage on a customer’s own key is never charged. Workspace balances are adjusted in each workspace’s window.'} />
        </h1>
      </header>
      {list.isPending && <Skeleton className="h-40" />}
      {list.isError && <ErrorState error={list.error} ar={ar} title={ar ? 'تعذّر تحميل العدّادات.' : 'Meters could not be loaded.'} onRetry={() => void list.refetch()} />}
      {list.data && (
        <>
          <KpiStrip cols={3} testid="usage-strip">
            <KpiMini icon={Gauge} tone="brand" label={ar ? 'ما يُقاس' : 'Metered'} value={<Num className="tnum">{meters.length}</Num>} />
            <KpiMini icon={ShieldCheck} tone="info" label={ar ? 'تدفعه المنصة' : 'Paid by the platform'} value={<Num className="tnum">{platform}</Num>} />
            <KpiMini icon={Wallet} tone={charging > 0 ? 'warning' : 'neutral'} label={ar ? 'يُخصم من الرصيد' : 'Charging credits'} value={<Num className="tnum">{charging}</Num>} />
          </KpiStrip>
          <ul className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 [&>*]:min-w-0 md:[&>*:last-child:nth-child(odd)]:col-span-2">
            {meters.map((m) => <MeterCard key={m.code} m={m} ar={ar} names={names} />)}
          </ul>
        </>
      )}
    </div>
  )
}

/** An allowance nobody set is empty, never the word «null». */
const allowance = (v: number | null | undefined) => (v === undefined || v === null ? '' : String(v))

const METER_REASONS = [
  { ar: 'تكلفة المزوّد تغيّرت', en: 'The provider’s cost changed' },
  { ar: 'حصة الخطة تغيّرت', en: 'The plan’s allowance changed' },
  { ar: 'بدء الخصم من الرصيد', en: 'Starting to charge credits' },
  { ar: 'تصحيح إعداد', en: 'Correcting a setting' },
]

const iconOf = (m: AdminUsageMeter) => (m.funded_by === 'customer' ? KeyRound : /sms|message/i.test(m.code) ? MessageSquareText : Bot)

function MeterCard({ m, ar, names }: { m: AdminUsageMeter; ar: boolean; names: Record<string, string> }) {
  const qc = useQueryClient()
  const ownKey = m.funded_by === 'customer'
  const [cost, setCost] = useState(m.unit_cost ?? '')
  const [charges, setCharges] = useState(m.charges_credits)
  const [included, setIncluded] = useState<Record<string, string>>(() => Object.fromEntries(PLANS.map((p) => [p, allowance(m.included_per_plan[p])])))
  const [reason, setReason] = useState('')
  const save = useMutation({
    mutationFn: (sent: string) => updateUsageMeter(m.code, {
      ...(ownKey ? {} : { unit_cost: cost === '' ? null : Number(cost), charges_credits: charges }),
      included_per_plan: Object.fromEntries(PLANS.map((p) => [p, included[p] === '' ? null : Number(included[p])])),
      reason: sent,
    }),
    /* A reason chosen while the last save was still in flight is the next save's: clear only the one that was sent (ADMIN-SAVE-RACE-001). */
    onSuccess: (_d, sent) => { setReason((r) => (r.trim() === sent ? '' : r)); void qc.invalidateQueries({ queryKey: ['admin', 'usage-meters'] }) },
  })
  const changed = (!ownKey && (cost !== (m.unit_cost ?? '') || charges !== m.charges_credits))
    || PLANS.some((p) => included[p] !== allowance(m.included_per_plan[p]))
  const Icon = iconOf(m)
  const name = ar ? m.name_ar : m.name

  return (
    <li data-testid={`admin-meter-${m.code}`} className={`flex flex-col gap-3 rounded-2xl border bg-surface p-4 ${changed ? 'border-brand-gold/60' : 'border-border'}`}>
      <div className="flex items-start gap-3">
        <span aria-hidden className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${ownKey ? 'bg-info/15 text-info' : 'bg-brand-500/15 text-brand-500'}`}>
          <Icon size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-text-primary"><span className="line-clamp-2" title={name}>{name}</span></p>
          <p className="mt-1 flex flex-wrap gap-1.5">
            <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${ownKey ? 'bg-info/15 text-info' : 'bg-surface-secondary text-text-secondary'}`}>
              {ownKey ? (ar ? 'على مفتاح العميل — لا يُخصم أبدًا' : "Customer's own key — never charged") : (ar ? 'تدفعه المنصة' : 'Paid by the platform')}
            </span>
            <span data-testid={`admin-meter-state-${m.code}`} className={`rounded-full px-2 py-0.5 text-xs font-semibold ${m.charges ? 'bg-warning/15 text-warning' : 'bg-surface-secondary text-text-muted'}`}>
              {m.charges ? (ar ? 'يُخصم من الرصيد' : 'Charges credits') : (ar ? 'يُسجَّل فقط' : 'Recorded only')}
            </span>
          </p>
        </div>
      </div>

      {!ownKey && (
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-text-secondary">
            {ar ? 'التكلفة الفعلية' : 'Actual cost'}
            <input data-testid={`admin-meter-cost-${m.code}`} inputMode="decimal" dir="ltr" value={cost} onChange={(e) => setCost(e.target.value.replace(/[^\d.]/g, ''))}
              placeholder={ar ? 'بلا تكلفة' : 'No cost'} className="h-9 w-24 rounded-lg border border-border bg-surface px-2 text-sm text-text-primary" />
            <span className="text-text-muted">{m.currency} / {m.unit}</span>
          </label>
          <button type="button" role="switch" aria-checked={charges} data-testid={`admin-meter-charges-${m.code}`} onClick={() => setCharges(!charges)}
            disabled={save.isPending}
            className={`ms-auto rounded-full border px-3 py-1 text-xs font-semibold transition-colors disabled:opacity-40 ${charges ? 'border-warning bg-warning/15 text-warning' : 'border-border text-text-secondary hover:bg-surface-hover'}`}>
            {charges ? (ar ? 'يُخصم من الرصيد' : 'Charging credits') : (ar ? 'تفعيل الخصم من الرصيد' : 'Charge credits')}
          </button>
        </div>
      )}

      <div>
        <p className="mb-1.5 text-xs font-semibold text-text-muted">{ar ? 'الحصة الشهرية لكل خطة' : 'Monthly allowance per plan'}</p>
        <div className="grid grid-cols-3 gap-2">
          {PLANS.map((p) => (
            <label key={p} className="flex min-w-0 flex-col gap-1 rounded-lg bg-surface-secondary px-2 py-1.5">
              <span className="truncate text-xs text-text-secondary" title={names[p] ?? p}>{names[p] ?? p}</span>
              <input data-testid={`admin-meter-included-${m.code}-${p}`} inputMode="numeric" dir="ltr" value={included[p]}
                onChange={(e) => setIncluded({ ...included, [p]: e.target.value.replace(/\D/g, '') })}
                aria-label={ar ? `الحصة الشهرية — ${names[p] ?? p}` : `Monthly allowance — ${names[p] ?? p}`} placeholder="—"
                className="h-8 w-full rounded-md border border-border bg-surface px-2 text-sm font-semibold text-text-primary" />
            </label>
          ))}
        </div>
      </div>

      <div className="mt-auto">
        <ReasonedSave ar={ar} reason={reason} onReason={setReason} changed={changed} showReason="when-changed" pending={save.isPending}
          error={save.isError ? toApiError(save.error).message : null} onSave={() => save.mutate(reason.trim())} ready={METER_REASONS}
          reasonTestid={`admin-meter-reason-${m.code}-pick`} reasonInputTestid={`admin-meter-reason-${m.code}`} saveTestid={`admin-meter-save-${m.code}`} />
      </div>
    </li>
  )
}
