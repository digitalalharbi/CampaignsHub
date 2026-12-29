import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil } from 'lucide-react'
import { fetchPlans, updatePlan, type PlatformPlan } from './api'
import { ErrorState, Skeleton } from '@/components/ui/States'
import { Switch } from '@/components/ui/Switch'
import { toApiError } from '@/lib/api/client'
import { Num } from '@/components/ui/Num'
import { days, months } from '@/lib/counted'
import { DetailPanel } from '@/components/fit/DetailPanel'
import { PillTabs } from '@/features/notifications/workspace/ui'
import { initialOf, toneOf } from '@/features/settings/access/people'
import { Button } from '@/components/ui/Button'
import { ReasonPicker } from './ReasonPicker'

/**
 * `/admin/billing` → plans — ADMIN-PLANS-002 (Owner 2026-12-28, «احتاج تطويرها كاملة جذرية لكل التصنيفات»).
 *
 * Read on Production 08:38 Riyadh: every plan was a wall of twenty unlabelled-looking inputs stacked in one long card, the plan's
 * own figures were the inputs themselves, and «حفظ» sat greyed until a reason box appeared and was filled — the same trap as the
 * workspace limits. Each plan is now a card that READS (price, offer, subscribers, caps, what it includes, where it is offered) with
 * the three availability switches on it, and «تعديل الشروط» opens one window in three parts with the reason step and a «حفظ» that
 * says what is missing. Nothing about what a change means moved: a price reaches new subscribers only; empty is unlimited, never 0.
 */

/** Only the boolean services; `support` is a tier name and a switch would turn «priority» into `true`. */
const FEATURE_LABELS: Record<string, { ar: string; en: string }> = {
  campaign_tracking: { ar: 'متابعة الحملات', en: 'Campaign tracking' },
  reports: { ar: 'التقارير', en: 'Reports' },
  ai_assist: { ar: 'المساعد الذكي', en: 'AI assist' },
  white_label: { ar: 'علامة بيضاء', en: 'White label' },
}

/** Exactly the five caps the backend counts and enforces (LAUNCH-LIMITS-001). Campaigns are not metered and are absent. */
const LIMIT_LABELS: Record<string, { ar: string; en: string }> = {
  projects: { ar: 'المشاريع', en: 'Projects' },
  clients: { ar: 'العملاء', en: 'Clients' },
  connections: { ar: 'الحسابات الإعلانية', en: 'Ad accounts' },
  team_members: { ar: 'أعضاء الفريق', en: 'Team members' },
  reports_per_month: { ar: 'تقارير/شهر', en: 'Reports/mo' },
}

const PLAN_REASONS = [
  { ar: 'تسعير جديد للمشتركين الجدد', en: 'New pricing for new subscribers' },
  { ar: 'عرض إطلاق مؤقت', en: 'Temporary launch offer' },
  { ar: 'توسيع حدود الخطة', en: 'Raising the plan’s caps' },
  { ar: 'إضافة ميزة للخطة', en: 'Adding a service to the plan' },
  { ar: 'تصحيح إعداد', en: 'Correcting a setting' },
]

const money = (amount: string, currency: string) => `${Number(amount).toLocaleString('en-US')} ${currency}`
const objectOf = (v: unknown) => (v && !Array.isArray(v) && typeof v === 'object' ? v as Record<string, unknown> : {})

/** Everything about a plan that is a commercial decision, sent whole: an intro price without its duration is not a state to reach. */
interface PlanTermsDraft {
  price_monthly: string
  price_annual: string | null
  trial_fee: string
  trial_days: number
  minimum_commitment_months: number
  limits: Record<string, number | null>
  features: Record<string, unknown>
}

export function PlansTab({ ar }: { ar: boolean }) {
  const qc = useQueryClient()
  const plans = useQuery({ queryKey: ['admin', 'plans'], queryFn: fetchPlans })
  const [editing, setEditing] = useState<string | null>(null)
  /*
   * Three separate questions (LAUNCH-PRICING-001): ACTIVE — does the plan work at all; PUBLIC — is it offered at signup; SOLD BY
   * CONVERSATION — does it publish a price. Switching one never strands an existing subscriber.
   */
  const toggle = useMutation({
    mutationFn: ({ id, body }: { id: string; body: { is_active?: boolean; is_public?: boolean; contact_sales?: boolean } }) => updatePlan(id, body),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['admin'] }),
  })
  const reprice = useMutation({
    mutationFn: ({ id, terms, reason }: { id: string; terms: PlanTermsDraft; reason: string }) => updatePlan(id, { ...terms, reason }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['admin'] }); setEditing(null) },
  })

  if (plans.isPending) return <div className="grid gap-2 lg:grid-cols-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-48" />)}</div>
  if (plans.isError || !plans.data) {
    return <ErrorState error={plans.error} title={ar ? 'تعذّر تحميل الخطط.' : 'Plans could not be loaded.'} onRetry={() => void plans.refetch()} />
  }
  const open = plans.data.plans.find((p) => p.id === editing) ?? null

  return (
    <>
      {toggle.isError && <p role="alert" className="mb-3 rounded-xl bg-[var(--negative-background)] px-4 py-3 text-sm text-danger">{toApiError(toggle.error).message}</p>}
      {plans.data.plans.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border px-4 py-12 text-center text-sm text-text-muted">{ar ? 'لا خطط بعد.' : 'No plans yet.'}</p>
      ) : (
        <ul data-testid="plan-list" className="grid grid-cols-1 gap-3 lg:grid-cols-2 2xl:grid-cols-3">
          {plans.data.plans.map((p) => (
            <PlanCard key={p.id} plan={p} ar={ar} busy={toggle.isPending} onEdit={() => setEditing(p.id)}
              onToggle={(body) => toggle.mutate({ id: p.id, body })} />
          ))}
        </ul>
      )}
      {open && (
        <DetailPanel open variant="center" testid="plan-editor" onClose={() => setEditing(null)} closeLabel={ar ? 'إغلاق' : 'Close'}
          title={`${ar ? 'شروط' : 'Terms of'} ${(ar ? open.name_ar : null) ?? open.name}`}>
          <PlanTerms plan={open} ar={ar} saving={reprice.isPending} error={reprice.isError ? toApiError(reprice.error).message : null}
            onSave={(terms, reason) => reprice.mutate({ id: open.id, terms, reason })} />
        </DetailPanel>
      )}
    </>
  )
}

function PlanCard({ plan: p, ar, busy, onEdit, onToggle }: {
  plan: PlatformPlan; ar: boolean; busy: boolean; onEdit: () => void
  onToggle: (body: { is_active?: boolean; is_public?: boolean; contact_sales?: boolean }) => void
}) {
  const name = (ar ? p.name_ar : null) ?? p.name
  const limits = objectOf(p.limits)
  const features = objectOf(p.features)
  const share = p.subscribers.total > 0 ? Math.round((p.subscribers.active / p.subscribers.total) * 100) : 0

  return (
    <li data-testid={`plan-${p.code}`} className={`flex flex-col gap-3 rounded-2xl border bg-surface p-4 ${p.is_active ? 'border-border' : 'border-dashed border-border opacity-80'}`}>
      <div className="flex items-start gap-3">
        <span aria-hidden className={`flex size-10 shrink-0 items-center justify-center rounded-xl text-sm font-extrabold ${toneOf(p.code)}`}>{initialOf(name)}</span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-1.5 text-sm font-bold text-text-primary">
            <span className="truncate" title={`${name} · ${p.code}`}>{name}</span>
            {!p.is_active && <span className="rounded-full bg-surface-secondary px-2 py-0.5 text-[11px] font-semibold text-text-muted">{ar ? 'موقوفة' : 'Inactive'}</span>}
            {p.is_active && !p.is_public && <span className="rounded-full bg-surface-secondary px-2 py-0.5 text-[11px] font-semibold text-text-muted">{ar ? 'غير معروضة' : 'Not offered'}</span>}
            {p.contact_sales && <span className="rounded-full bg-brand-gold/15 px-2 py-0.5 text-[11px] font-semibold text-brand-gold">{ar ? 'بالتواصل' : 'By conversation'}</span>}
          </p>
          <Num className="text-[11px] text-text-muted">{p.currency}</Num>
        </div>
        <Button size="sm" variant="secondary" data-testid={`plan-edit-${p.code}`} onClick={onEdit}>
          <Pencil size={13} aria-hidden /> {ar ? 'تعديل الشروط' : 'Edit terms'}
        </Button>
      </div>

      <div className="flex flex-wrap items-end gap-x-4 gap-y-1">
        <p>
          <Num className="tnum text-xl font-bold text-text-primary">{p.contact_sales ? (ar ? 'بالتواصل' : 'Ask us') : money(p.price_monthly, p.currency)}</Num>
          {!p.contact_sales && <span className="ms-1 text-xs text-text-muted">/{ar ? 'شهر' : 'mo'}</span>}
        </p>
        <p className="text-xs text-text-secondary">
          {p.price_annual === null ? (ar ? 'لا يُباع سنويًا' : 'Not sold yearly') : <Num>{money(p.price_annual, p.currency)} / {ar ? 'سنة' : 'yr'}</Num>}
        </p>
        {p.trial_days > 0 && (
          <span className="rounded-full bg-brand-gold/15 px-2 py-0.5 text-[11px] font-semibold text-brand-gold">
            <Num>{ar ? `عرض ${days(p.trial_days, 'ar')} بـ ${money(p.trial_fee, p.currency)}` : `${p.trial_days}-day offer at ${money(p.trial_fee, p.currency)}`}</Num>
          </span>
        )}
        {p.minimum_commitment_months > 0 && (
          <span className="rounded-full bg-surface-secondary px-2 py-0.5 text-[11px] font-semibold text-text-secondary">
            <Num>{ar ? `التزام ${months(p.minimum_commitment_months, 'ar')}` : `${p.minimum_commitment_months}-month commitment`}</Num>
          </span>
        )}
      </div>

      {/* Active against the total: 40 cancelled subscribers is not 40 customers. */}
      <div>
        <p className="flex items-baseline justify-between text-xs text-text-secondary">
          {/* TIME-COUNTED-001 — the label first, so no adjective has to agree with the figure («2 مشترك نشط»). */}
          <Num className="tnum">{ar ? `المشتركون النشطون: ${p.subscribers.active} من ${p.subscribers.total}` : `${p.subscribers.active} active of ${p.subscribers.total}`}</Num>
          <Num className="tnum text-text-muted">{share}%</Num>
        </p>
        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-secondary" aria-hidden>
          <div className="h-full rounded-full bg-brand-500" style={{ width: `${share}%` }} />
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5" data-testid={`plan-caps-${p.code}`}>
        {Object.entries(LIMIT_LABELS).map(([key, l]) => (
          <span key={key} className="inline-flex items-center gap-1 rounded-md bg-surface-secondary px-2 py-0.5 text-[11px] text-text-secondary">
            {ar ? l.ar : l.en}
            <Num className="tnum font-bold text-text-primary">{typeof limits[key] === 'number' ? String(limits[key]) : (ar ? 'بلا حدود' : '∞')}</Num>
          </span>
        ))}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {Object.entries(FEATURE_LABELS).map(([key, l]) => {
          const on = features[key] === true
          return (
            <span key={key} className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${on ? 'bg-[var(--positive-background)] text-[var(--positive-foreground)]' : 'bg-surface-secondary text-text-muted line-through'}`}>
              {ar ? l.ar : l.en}
            </span>
          )
        })}
      </div>

      <div className="mt-auto flex flex-wrap gap-x-4 gap-y-1.5 border-t border-border pt-3">
        <Switch id={`plan-active-${p.code}`} checked={p.is_active} disabled={busy} onCheckedChange={(next) => onToggle({ is_active: next })} label={ar ? 'مفعّلة' : 'Active'} />
        <Switch id={`plan-public-${p.code}`} checked={p.is_public} disabled={busy} onCheckedChange={(next) => onToggle({ is_public: next })} label={ar ? 'معروضة في التسجيل' : 'Offered at signup'} />
        <Switch id={`plan-contact-${p.code}`} checked={p.contact_sales} disabled={busy} onCheckedChange={(next) => onToggle({ contact_sales: next })} label={ar ? 'بالتواصل مع المبيعات' : 'Sold by conversation'} />
      </div>
    </li>
  )
}

type Part = 'price' | 'caps' | 'services'

/**
 * A plan's commercial terms in one window — the price and the offer, the caps, the services — then the reason. Empty annual is
 * «not sold yearly» and an empty cap is «unlimited», both null, never 0. «حفظ» is always pressable: with nothing changed or no
 * reason it says which, instead of staying grey with no word.
 */
function PlanTerms({ plan, ar, saving, error, onSave }: {
  plan: PlatformPlan; ar: boolean; saving: boolean; error: string | null
  onSave: (terms: PlanTermsDraft, reason: string) => void
}) {
  const current = objectOf(plan.features)
  const currentLimits = objectOf(plan.limits)
  const limitText = (key: string) => (typeof currentLimits[key] === 'number' ? String(currentLimits[key]) : '')

  const [part, setPart] = useState<Part>('price')
  const [monthly, setMonthly] = useState(plan.price_monthly)
  const [annual, setAnnual] = useState(plan.price_annual ?? '')
  const [introFee, setIntroFee] = useState(plan.trial_fee ?? '0.00')
  const [introDays, setIntroDays] = useState(String(plan.trial_days ?? 0))
  const [commitment, setCommitment] = useState(String(plan.minimum_commitment_months ?? 0))
  const [limits, setLimits] = useState<Record<string, string>>(() => Object.fromEntries(Object.keys(LIMIT_LABELS).map((k) => [k, limitText(k)])))
  const [features, setFeatures] = useState<Record<string, boolean>>(() => Object.fromEntries(Object.keys(FEATURE_LABELS).map((k) => [k, current[k] === true])))
  const [reason, setReason] = useState('')
  const [tried, setTried] = useState(false)

  const changed = monthly !== plan.price_monthly
    || annual !== (plan.price_annual ?? '')
    || introFee !== (plan.trial_fee ?? '0.00')
    || introDays !== String(plan.trial_days ?? 0)
    || commitment !== String(plan.minimum_commitment_months ?? 0)
    || Object.keys(FEATURE_LABELS).some((k) => features[k] !== (current[k] === true))
    || Object.keys(LIMIT_LABELS).some((k) => (limits[k] ?? '') !== limitText(k))
  const reasonOk = reason.trim().length >= 5

  const save = () => {
    setTried(true)
    if (!changed || !reasonOk) return
    onSave({
      price_monthly: monthly.trim(),
      price_annual: annual.trim() === '' ? null : annual.trim(),
      trial_fee: introFee.trim() === '' ? '0' : introFee.trim(),
      trial_days: Number(introDays.trim() === '' ? 0 : introDays.trim()),
      minimum_commitment_months: Number(commitment.trim() === '' ? 0 : commitment.trim()),
      limits: Object.fromEntries(Object.keys(LIMIT_LABELS).map((k) => [k, (limits[k] ?? '').trim() === '' ? null : Number((limits[k] ?? '').trim())])),
      features: { ...current, ...features },
    }, reason.trim())
  }

  const field = 'h-9 w-28 rounded-lg border border-border bg-surface px-2.5 text-sm tabular-nums text-text-primary outline-none focus:border-brand-gold'
  const label = 'flex flex-col gap-1 text-[11px] font-semibold text-text-muted'
  const chip = (on: boolean) => `rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${on ? 'border-brand-gold bg-brand-gold/15 text-brand-gold' : 'border-border text-text-secondary hover:bg-surface-hover'}`

  return (
    <div data-testid={`plan-prices-${plan.code}`} className="flex flex-col gap-4">
      <PillTabs<Part> size="sm" testid="plan-parts" label={ar ? 'أجزاء الشروط' : 'Parts of the terms'} active={part} onChange={setPart} items={[
        { key: 'price', label: ar ? 'السعر والعرض' : 'Price & offer' },
        { key: 'caps', label: ar ? 'الحدود' : 'Caps' },
        { key: 'services', label: ar ? 'المزايا' : 'Services' },
      ]} />

      {/* Every part stays mounted so a change in one is not lost on switching to another; the hidden ones are only hidden. */}
      <div hidden={part !== 'price'} className="flex flex-wrap items-end gap-3">
        <label className={label}>{ar ? 'شهري' : 'Monthly'}
          <input data-testid={`plan-price-monthly-${plan.code}`} className={field} dir="ltr" inputMode="decimal" value={monthly} onChange={(e) => setMonthly(e.target.value)} />
        </label>
        <label className={label}>{ar ? 'سنوي' : 'Annual'}
          <input data-testid={`plan-price-annual-${plan.code}`} className={field} dir="ltr" inputMode="decimal" placeholder={ar ? 'لا يُباع' : 'Not sold'} value={annual} onChange={(e) => setAnnual(e.target.value)} />
        </label>
        <button type="button" data-testid={`plan-annual-off-${plan.code}`} aria-pressed={annual === ''} onClick={() => setAnnual(annual === '' ? (plan.price_annual ?? '') : '')} className={chip(annual === '')}>
          {ar ? 'لا يُباع سنويًا' : 'Not sold yearly'}
        </button>
        <label className={label}>{ar ? 'سعر تمهيدي' : 'Intro price'}
          <input data-testid={`plan-intro-fee-${plan.code}`} className={field} dir="ltr" inputMode="decimal" value={introFee} onChange={(e) => setIntroFee(e.target.value)} />
        </label>
        <label className={label}>{ar ? 'مدته (يوم)' : 'Intro days'}
          <input data-testid={`plan-intro-days-${plan.code}`} className={field} dir="ltr" inputMode="numeric" value={introDays} onChange={(e) => setIntroDays(e.target.value)} />
        </label>
        <label className={label}>{ar ? 'التزام (شهر)' : 'Commitment (mo)'}
          <input data-testid={`plan-commitment-${plan.code}`} className={field} dir="ltr" inputMode="numeric" value={commitment} onChange={(e) => setCommitment(e.target.value)} />
        </label>
        <p className="w-full text-xs text-text-muted">{ar ? 'السعر الجديد للمشتركين الجدد فقط؛ كل اشتراك قائم يبقى على سعره.' : 'A new price reaches new subscribers only; every existing subscription keeps its own.'}</p>
      </div>

      <ul hidden={part !== 'caps'} className="grid gap-2 sm:grid-cols-2">
        {Object.entries(LIMIT_LABELS).map(([key, l]) => {
          const value = limits[key] ?? ''
          const set = (next: string) => setLimits((all) => ({ ...all, [key]: next }))
          return (
            <li key={key} className="flex flex-wrap items-center gap-1.5 rounded-xl bg-surface-secondary px-3 py-2">
              <span className="min-w-0 flex-1 text-xs font-semibold text-text-primary">{ar ? l.ar : l.en}</span>
              <button type="button" aria-label={ar ? 'أنقص' : 'Less'} onClick={() => set(String(Math.max(0, (Number(value) || 0) - 1)))}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-border font-bold text-text-secondary hover:bg-surface-hover">−</button>
              <input data-testid={`plan-limit-${plan.code}-${key}`} className="h-8 w-20 rounded-lg border border-border bg-surface px-2 text-center text-sm font-bold" dir="ltr" inputMode="numeric"
                placeholder={ar ? 'بلا حدود' : 'Unlimited'} value={value} onChange={(e) => set(e.target.value.replace(/\D/g, ''))} />
              <button type="button" aria-label={ar ? 'زد' : 'More'} onClick={() => set(String((Number(value) || 0) + 1))}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-border font-bold text-text-secondary hover:bg-surface-hover">+</button>
              <button type="button" aria-pressed={value === ''} onClick={() => set('')} className={chip(value === '')}>{ar ? 'بلا حدود' : 'Unlimited'}</button>
            </li>
          )
        })}
      </ul>

      <div hidden={part !== 'services'} className="flex flex-wrap gap-2">
        {Object.entries(FEATURE_LABELS).map(([key, l]) => (
          <label key={key} className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold ${features[key] ? 'border-[var(--positive-foreground)] bg-[var(--positive-background)] text-[var(--positive-foreground)]' : 'border-border text-text-secondary'}`}>
            <input type="checkbox" data-testid={`plan-feature-${plan.code}-${key}`} checked={features[key] ?? false}
              onChange={(e) => setFeatures((f) => ({ ...f, [key]: e.target.checked }))} className="h-3.5 w-3.5 accent-brand-600" />
            {ar ? l.ar : l.en}
          </label>
        ))}
      </div>

      <ReasonPicker value={reason} onChange={setReason} ar={ar} missing={tried && changed && !reasonOk} testid={`plan-reason-${plan.code}`} ready={PLAN_REASONS} />
      {tried && !changed && <p data-testid={`plan-nochange-${plan.code}`} className="text-xs font-semibold text-warning">{ar ? 'لا تغيير لحفظه بعد.' : 'Nothing has changed yet.'}</p>}
      {error && <p role="alert" className="text-xs font-semibold text-danger">{error}</p>}
      <div className="flex justify-end">
        <Button data-testid={`plan-save-${plan.code}`} size="sm" disabled={saving} onClick={save}>{ar ? 'حفظ' : 'Save'}</Button>
      </div>
    </div>
  )
}
