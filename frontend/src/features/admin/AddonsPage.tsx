import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Boxes, Clock, Sparkles, Store, Tag } from 'lucide-react'
import { fetchAddons, updateAddon, type AdminAddon } from './api'
import { ErrorState, Skeleton } from '@/components/ui/States'
import { toApiError } from '@/lib/api/client'
import { useUi } from '@/stores/ui'
import { Num } from '@/components/ui/Num'
import { InfoTip } from '@/components/fit/InfoTip'
import { KpiMini, KpiStrip } from '@/components/fit/KpiMini'
import { ReasonedSave } from './ReasonedSave'

/**
 * `/admin/addons` — PRICING-ADDONS-001: the add-ons catalogue, priced and opened for sale from here.
 *
 * ADMIN-ADDONS-002 (Owner 2026-12-28: «احتاج تطويرها كاملة جذرية لكل التصنيفات»): each add-on is a card that reads — what it is,
 * what it adds, its price, how many workspaces hold it and how many requests wait — with the price, «متاحة للبيع / قريبًا» as two
 * pressed choices (no list) and the reason step on the card. The rule is unchanged: nothing is sold without a price (the server
 * refuses it), and requests are approved in each workspace's own window.
 */
export function AddonsPage() {
  const ar = useUi((s) => s.locale) === 'ar'
  const list = useQuery({ queryKey: ['admin', 'addons'], queryFn: fetchAddons })
  const addons = list.data?.addons ?? []
  const onSale = addons.filter((a) => a.readiness === 'available' && a.price_monthly !== null).length
  const holders = addons.reduce((n, a) => n + a.active_workspaces, 0)
  const waiting = addons.reduce((n, a) => n + a.requests_waiting, 0)

  return (
    <div data-testid="admin-addons" className="w-full">
      <header className="mb-4">
        <h1 className="flex items-center gap-2 font-heading text-3xl font-extrabold tracking-tight text-text-primary">
          {ar ? 'الإضافات' : 'Add-ons'}
          <InfoTip testid="addons-tip" text={ar ? 'لا يُباع شيء بلا سعر، والطلبات تُعتمد من نافذة كل مساحة.' : 'Nothing is sold without a price; requests are approved in each workspace’s window.'} />
        </h1>
      </header>
      {list.isPending && <Skeleton className="h-40" />}
      {list.isError && <ErrorState error={list.error} ar={ar} title={ar ? 'تعذّر تحميل الإضافات.' : 'Add-ons could not be loaded.'} onRetry={() => void list.refetch()} />}
      {list.data && (
        <>
          <KpiStrip cols={3} testid="addons-strip">
            <KpiMini icon={Tag} tone="brand" label={ar ? 'تُباع الآن' : 'Selling now'} value={<Num className="tnum">{onSale} / {addons.length}</Num>} />
            <KpiMini icon={Store} tone="info" label={ar ? 'مساحات تملك إضافة' : 'Workspaces holding one'} value={<Num className="tnum">{holders}</Num>} />
            <KpiMini icon={Clock} tone={waiting > 0 ? 'warning' : 'neutral'} label={ar ? 'طلبات بانتظارك' : 'Requests waiting'} value={<Num className="tnum">{waiting}</Num>} />
          </KpiStrip>
          <ul className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 [&>*]:min-w-0 md:[&>*:last-child:nth-child(odd)]:col-span-2">
            {addons.map((a) => <AddonCard key={a.id} a={a} ar={ar} />)}
          </ul>
        </>
      )}
    </div>
  )
}

const ADDON_REASONS = [
  { ar: 'تسعير جديد', en: 'New pricing' },
  { ar: 'جاهزة للبيع', en: 'Ready to sell' },
  { ar: 'إيقاف مؤقت للبيع', en: 'Paused from sale' },
  { ar: 'تصحيح إعداد', en: 'Correcting a setting' },
]

/** The caps a capacity add-on raises, by the names the plans use. */
const GRANT_LABELS: Record<string, { ar: string; en: string }> = {
  projects: { ar: 'مشاريع', en: 'projects' },
  clients: { ar: 'عملاء', en: 'clients' },
  ad_accounts: { ar: 'حسابات إعلانية', en: 'ad accounts' },
  connections: { ar: 'حسابات إعلانية', en: 'ad accounts' },
  team_members: { ar: 'أعضاء فريق', en: 'team members' },
  reports_per_month: { ar: 'تقارير/شهر', en: 'reports/mo' },
}

const READINESS: Array<{ key: AdminAddon['readiness']; ar: string; en: string }> = [
  { key: 'available', ar: 'متاحة للبيع', en: 'On sale' },
  { key: 'coming_soon', ar: 'قريبًا', en: 'Coming soon' },
]

function AddonCard({ a, ar }: { a: AdminAddon; ar: boolean }) {
  const qc = useQueryClient()
  const [price, setPrice] = useState(a.price_monthly ?? '')
  const [readiness, setReadiness] = useState(a.readiness)
  const [reason, setReason] = useState('')
  const save = useMutation({
    mutationFn: (sent: string) => updateAddon(a.id, { price_monthly: price === '' ? null : Number(price), readiness, reason: sent }),
    /* A reason chosen while the last save was still in flight is the next save's: clear only the one that was sent (ADMIN-SAVE-RACE-001). */
    onSuccess: (_d, sent) => { setReason((r) => (r.trim() === sent ? '' : r)); void qc.invalidateQueries({ queryKey: ['admin', 'addons'] }) },
  })
  const changed = price !== (a.price_monthly ?? '') || readiness !== a.readiness
  const grants = Object.entries(a.grants?.limits ?? {})
  const Icon = a.kind === 'capacity' ? Boxes : Sparkles
  const name = ar ? a.name_ar : a.name
  const selling = a.readiness === 'available' && a.price_monthly !== null

  return (
    <li data-testid={`admin-addon-${a.code}`} className={`flex flex-col gap-3 rounded-2xl border bg-surface p-4 ${changed ? 'border-brand-gold/60' : 'border-border'}`}>
      <div className="flex items-start gap-3">
        <span aria-hidden className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${a.kind === 'capacity' ? 'bg-brand-500/15 text-brand-500' : 'bg-brand-gold/15 text-brand-gold'}`}>
          <Icon size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-1.5 text-sm font-bold text-text-primary">
            <span className="truncate" title={name}>{name}</span>
            <span className="rounded-full bg-surface-secondary px-2 py-0.5 text-xs font-semibold text-text-muted">{a.kind === 'capacity' ? (ar ? 'سعة' : 'Capacity') : (ar ? 'ميزة' : 'Feature')}</span>
            {selling
              ? <span className="rounded-full bg-[var(--positive-background)] px-2 py-0.5 text-xs font-semibold text-[var(--positive-foreground)]">{ar ? 'تُباع الآن' : 'Selling'}</span>
              : <span className="rounded-full bg-brand-gold/15 px-2 py-0.5 text-xs font-semibold text-brand-gold">{ar ? 'غير معروضة' : 'Not offered'}</span>}
          </p>
          <Num className="text-xs text-text-muted">{a.code}</Num>
        </div>
        <p className="shrink-0 text-end">
          <Num className="tnum text-xl font-bold text-text-primary">{a.price_monthly === null ? (ar ? 'بلا سعر' : 'No price') : `${Number(a.price_monthly).toLocaleString('en-US')} ${a.currency}`}</Num>
          {a.price_monthly !== null && <span className="ms-1 text-xs text-text-muted">/{ar ? 'شهر' : 'mo'}</span>}
        </p>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {grants.length > 0
          ? grants.map(([key, n]) => (
              <span key={key} className="inline-flex items-center gap-1 rounded-md bg-surface-secondary px-2 py-0.5 text-xs text-text-secondary">
                <Num className="tnum font-bold text-text-primary">+{n}</Num> {GRANT_LABELS[key] ? (ar ? GRANT_LABELS[key].ar : GRANT_LABELS[key].en) : key}
              </span>
            ))
          : <span className="rounded-md bg-surface-secondary px-2 py-0.5 text-xs text-text-secondary">{ar ? 'تفتح خاصية في المساحة' : 'Opens a feature in the workspace'}</span>}
        <span className="inline-flex items-center gap-1 rounded-md bg-surface-secondary px-2 py-0.5 text-xs text-text-secondary">
          <Store size={11} aria-hidden /> <Num className="tnum font-bold text-text-primary">{a.active_workspaces}</Num> {ar ? 'مساحة' : 'workspaces'}
        </span>
        {a.requests_waiting > 0 && (
          <span className="inline-flex items-center gap-1 rounded-md bg-warning/15 px-2 py-0.5 text-xs font-semibold text-warning">
            <Clock size={11} aria-hidden /> <Num className="tnum">{a.requests_waiting}</Num> {ar ? 'طلب بانتظارك' : 'waiting'}
          </span>
        )}
      </div>

      <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-border pt-3">
        <label className="flex items-center gap-1.5 text-xs text-text-secondary">
          {ar ? 'السعر الشهري' : 'Monthly price'}
          <input data-testid={`admin-addon-price-${a.code}`} inputMode="decimal" dir="ltr" value={price} onChange={(e) => setPrice(e.target.value.replace(/[^\d.]/g, ''))}
            placeholder={ar ? 'بلا سعر' : 'No price'} className="h-9 w-24 rounded-lg border border-border bg-surface px-2 text-sm text-text-primary" />
          <span className="text-text-muted">{a.currency}</span>
        </label>
        <span role="radiogroup" aria-label={ar ? 'البيع' : 'Sale'} data-testid={`admin-addon-readiness-${a.code}`} className="ms-auto flex gap-1">
          {READINESS.map((r) => {
            const on = readiness === r.key
            return (
              <button key={r.key} type="button" role="radio" aria-checked={on} data-testid={`admin-addon-readiness-${a.code}-${r.key}`}
                disabled={save.isPending} onClick={() => setReadiness(r.key)}
                className={`rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors disabled:opacity-40 ${on
                  ? (r.key === 'available' ? 'border-[var(--positive-foreground)] bg-[var(--positive-background)] text-[var(--positive-foreground)]' : 'border-brand-gold bg-brand-gold/15 text-brand-gold')
                  : 'border-border text-text-secondary hover:bg-surface-hover'}`}>
                {ar ? r.ar : r.en}
              </button>
            )
          })}
        </span>
      </div>
      <ReasonedSave ar={ar} reason={reason} onReason={setReason} changed={changed} showReason="when-changed" pending={save.isPending}
        error={save.isError ? toApiError(save.error).message : null} onSave={() => save.mutate(reason.trim())} ready={ADDON_REASONS}
        reasonTestid={`admin-addon-reason-${a.code}-pick`} reasonInputTestid={`admin-addon-reason-${a.code}`} saveTestid={`admin-addon-save-${a.code}`} />
    </li>
  )
}
