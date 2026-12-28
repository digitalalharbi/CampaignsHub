import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, CalendarClock, CheckCircle2, Layers, MessageCircle } from 'lucide-react'
import {
  bulkPlanMigration, fetchPlanMigration, schedulePlanMigration, withdrawPlanMigration,
  type MigrationMetric, type MigrationWorkspace,
} from './api'
import { Button } from '@/components/ui/Button'
import { Num } from '@/components/ui/Num'
import { ErrorState, Skeleton } from '@/components/ui/States'
import { toApiError } from '@/lib/api/client'
import { fmtDate } from '@/lib/datetime'
import { useUi } from '@/stores/ui'
import { InfoTip } from '@/components/fit/InfoTip'
import { DetailPanel } from '@/components/fit/DetailPanel'
import { initialOf, toneOf } from '@/features/settings/access/people'
import { useReasonGate } from './ReasonedSave'
import { ReasonPicker } from './ReasonPicker'

const METRIC_LABELS: Record<MigrationMetric['metric'], { ar: string; en: string }> = {
  projects: { ar: 'المشاريع', en: 'Projects' },
  clients: { ar: 'العملاء', en: 'Clients' },
  team_members: { ar: 'المستخدمون', en: 'Users' },
  ad_accounts: { ar: 'الحسابات الإعلانية', en: 'Ad accounts' },
}

const MOVE_REASONS = [
  { ar: 'الانتقال إلى باقات 2026', en: 'Moving to the 2026 plans' },
  { ar: 'طلب من العميل', en: 'Requested by the customer' },
  { ar: 'الباقة لم تعد تُباع', en: 'The plan is no longer sold' },
  { ar: 'تصحيح إعداد', en: 'Correcting a setting' },
]

const WITHDRAW_REASONS = [
  { ar: 'العميل طلب البقاء', en: 'The customer asked to stay' },
  { ar: 'الباقة المقترحة لا تناسب', en: 'The suggested plan does not fit' },
  { ar: 'تصحيح إعداد', en: 'Correcting a setting' },
]

const QUERY = ['admin', 'plan-migration'] as const

type Filter = 'all' | 'ready' | 'scheduled' | 'conversation'

const stateOf = (r: MigrationWorkspace): Exclude<Filter, 'all'> => (r.scheduled ? 'scheduled' : r.suggested?.fits ? 'ready' : 'conversation')

/**
 * `/admin/plan-migration` — PRICING-MIGRATION-001: launch-catalogue subscribers, one card each, and what moving them would mean.
 *
 * Each card states usage against the suggested plan's caps, and both prices in their own currencies — never converted. A move is
 * typed back (the workspace's slug, or «MOVE n» for a batch), carries a reason, and is booked for the end of the period already paid
 * for. Nothing here charges anyone.
 *
 * ADMIN-MIGRATION-002 (Owner 2026-12-28: «احتاج تطويرها كاملة جذرية لكل التصنيفات»): the four counts are the filter, the workspaces
 * are cards two a row, the plan is chosen by pressing it (no list) in one window with a ready reason, and withdrawing asks its
 * reason the same way. The rules above are unchanged.
 */
export function PlanMigrationPage() {
  const ar = useUi((s) => s.locale) === 'ar'
  const list = useQuery({ queryKey: QUERY, queryFn: fetchPlanMigration })
  const [selected, setSelected] = useState<string[]>([])
  const [filter, setFilter] = useState<Filter>('all')
  const [opened, setOpened] = useState<{ row: MigrationWorkspace; mode: 'schedule' | 'withdraw' } | null>(null)
  const rows = list.data?.workspaces ?? []
  const count = (f: Exclude<Filter, 'all'>) => rows.filter((r) => stateOf(r) === f).length
  const shown = filter === 'all' ? rows : rows.filter((r) => stateOf(r) === filter)

  const TILES: Array<{ key: Filter; ar: string; en: string; value: number; icon: typeof Layers; tone: string }> = [
    { key: 'all', ar: 'على باقات الإطلاق', en: 'On launch plans', value: rows.length, icon: Layers, tone: 'text-text-primary bg-surface-secondary' },
    { key: 'ready', ar: 'جاهزة للنقل', en: 'Ready to move', value: count('ready'), icon: CheckCircle2, tone: 'text-[var(--positive-foreground)] bg-[var(--positive-background)]' },
    { key: 'scheduled', ar: 'نقل مجدول', en: 'Move scheduled', value: count('scheduled'), icon: CalendarClock, tone: 'text-brand-500 bg-brand-500/15' },
    { key: 'conversation', ar: 'تحتاج محادثة', en: 'Need a conversation', value: count('conversation'), icon: MessageCircle, tone: 'text-warning bg-warning/15' },
  ]

  return (
    <div data-testid="admin-plan-migration" className="w-full">
      <header className="mb-4">
        <h1 className="flex items-center gap-2 font-heading text-3xl font-extrabold tracking-tight text-text-primary">
          {ar ? 'الانتقال إلى الباقات الجديدة' : 'Moving to the new plans'}
          <InfoTip testid="migration-tip" text={ar
            ? 'المشتركون على باقات الإطلاق يحتفظون بباقتهم وسعرها وعملتها. النقل قرار صريح لكل مساحة، يُسجَّل في السجل ويُطبَّق عند نهاية الفترة المدفوعة، بلا أي تحصيل.'
            : 'Launch-plan subscribers keep their plan, price and currency. A move is an explicit, audited decision per workspace that takes effect when the paid period ends — nothing is charged.'} />
        </h1>
      </header>

      {list.isPending && <Skeleton className="h-48" />}
      {list.isError && <ErrorState error={list.error} ar={ar} title={ar ? 'تعذّر تحميل المعاينة.' : 'The preview could not be loaded.'} onRetry={() => void list.refetch()} />}

      {list.data && (
        <>
          <div role="tablist" aria-label={ar ? 'تصفية' : 'Filter'} className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-4">
            {TILES.map((t) => {
              const on = filter === t.key
              const Icon = t.icon
              return (
                <button key={t.key} type="button" role="tab" aria-selected={on} data-testid={`migration-filter-${t.key}`} onClick={() => setFilter(t.key)}
                  className={`flex items-center gap-3 rounded-2xl border bg-surface px-3 py-2.5 text-start transition-colors ${on ? 'border-brand-gold ring-2 ring-brand-gold/30' : 'border-border hover:bg-surface-hover'}`}>
                  <span aria-hidden className={`flex size-9 shrink-0 items-center justify-center rounded-xl ${t.tone}`}><Icon size={17} /></span>
                  <span className="min-w-0">
                    <span className="block truncate text-xs text-text-muted">{ar ? t.ar : t.en}</span>
                    <Num className="tnum text-xl font-extrabold text-text-primary">{t.value}</Num>
                  </span>
                </button>
              )
            })}
          </div>

          {rows.length === 0 ? (
            <p data-testid="plan-migration-empty" className="rounded-xl border border-border bg-surface px-4 py-6 text-sm text-text-secondary">
              {ar ? 'لا توجد مساحة على باقات الإطلاق.' : 'No workspace is on a launch plan.'}
            </p>
          ) : (
            <>
              {selected.length > 0 && <BulkBar ids={selected} ar={ar} onDone={() => setSelected([])} />}
              <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 [&>*]:min-w-0 md:[&>*:last-child:nth-child(odd)]:col-span-2">
                {shown.map((r) => (
                  <MigrationCard
                    key={r.tenant_id}
                    row={r}
                    ar={ar}
                    selected={selected.includes(r.tenant_id)}
                    onSelect={(on) => setSelected((s) => (on ? [...s, r.tenant_id] : s.filter((id) => id !== r.tenant_id)))}
                    onOpen={(mode) => setOpened({ row: r, mode })}
                  />
                ))}
              </ul>
            </>
          )}
        </>
      )}

      {opened && (
        <DetailPanel open variant="center" testid="migration-window" onClose={() => setOpened(null)} closeLabel={ar ? 'إغلاق' : 'Close'}
          title={`${opened.mode === 'schedule' ? (ar ? 'نقل' : 'Move') : (ar ? 'سحب نقل' : 'Withdraw the move of')} ${opened.row.tenant_name}`}>
          {opened.mode === 'schedule'
            ? <ScheduleForm row={opened.row} plans={list.data?.catalogue.plans ?? []} ar={ar} onDone={() => setOpened(null)} />
            : <WithdrawForm row={opened.row} ar={ar} onDone={() => setOpened(null)} />}
        </DetailPanel>
      )}
    </div>
  )
}

function Price({ amount, currency, interval, ar }: { amount: string | null; currency: string | null; interval?: string | null; ar: boolean }) {
  if (amount === null) return <span className="text-text-muted">—</span>
  const per = interval === 'annual' ? (ar ? '/سنة' : '/yr') : (ar ? '/شهر' : '/mo')

  return <span className="tnum"><Num>{amount} {currency}</Num><span className="text-text-muted">{per}</span></span>
}

function MigrationCard({ row, ar, selected, onSelect, onOpen }: {
  row: MigrationWorkspace
  ar: boolean
  selected: boolean
  onSelect: (on: boolean) => void
  onOpen: (mode: 'schedule' | 'withdraw') => void
}) {
  const Arrow = ar ? ArrowLeft : ArrowRight
  const s = row.suggested
  const selectable = row.scheduled === null && s?.fits === true

  return (
    <li data-testid={`migration-row-${row.tenant_slug}`} className={`flex flex-col gap-3 rounded-2xl border bg-surface p-4 ${selected ? 'border-brand-gold/60' : 'border-border'}`}>
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          data-testid={`migration-select-${row.tenant_slug}`}
          aria-label={ar ? `تحديد ${row.tenant_name}` : `Select ${row.tenant_name}`}
          disabled={!selectable}
          checked={selected}
          onChange={(e) => onSelect(e.target.checked)}
          className="mt-3 size-4 accent-brand-600"
        />
        <span aria-hidden className={`flex size-10 shrink-0 items-center justify-center rounded-xl text-sm font-extrabold ${toneOf(row.tenant_slug)}`}>{initialOf(row.tenant_name)}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold text-text-primary" title={row.tenant_name}>{row.tenant_name}</p>
          <p className="truncate text-[11px] text-text-muted">
            <Num>{row.tenant_slug}</Num> · {ar ? 'تنتهي الفترة' : 'period ends'} <Num>{fmtDate(row.current_period_end)}</Num>
          </p>
        </div>
        <StatusPill row={row} ar={ar} />
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-surface-secondary px-3 py-2 text-xs">
        <span className="min-w-0 text-text-secondary">
          <span className="block truncate font-semibold text-text-primary">{row.from.plan_name}</span>
          <Price amount={row.from.amount} currency={row.from.currency} interval={row.from.interval} ar={ar} />
        </span>
        <Arrow size={16} className="shrink-0 text-brand-gold" aria-hidden />
        {s ? (
          <span className="min-w-0 text-text-secondary">
            <span className="block truncate font-semibold text-text-primary">{s.plan_name}</span>
            <Price amount={s.amount} currency={s.currency} interval={s.interval} ar={ar} />
          </span>
        ) : (
          <span className="font-semibold text-warning">{ar ? 'لا باقة معروضة تكفي — Enterprise' : 'No plan on sale fits — Enterprise'}</span>
        )}
      </div>

      {s && (
        <ul className="flex flex-wrap gap-1.5" aria-label={ar ? 'الاستخدام مقابل الحدود الجديدة' : 'Usage against the new limits'}>
          {s.metrics.map((m) => {
            const share = m.new_limit ? Math.min(100, Math.round((m.usage / m.new_limit) * 100)) : 0
            return (
              <li key={m.metric} data-testid={`migration-metric-${row.tenant_slug}-${m.metric}`}
                className={`flex min-w-[7rem] flex-1 flex-col gap-1 rounded-lg px-2 py-1 text-[11px] ${m.fits ? 'bg-surface-secondary text-text-secondary' : 'bg-danger/10 font-semibold text-danger'}`}>
                <span className="flex items-baseline justify-between gap-1">
                  <span className="truncate">{ar ? METRIC_LABELS[m.metric].ar : METRIC_LABELS[m.metric].en}</span>
                  <Num className="tnum font-bold">{m.usage} / {m.new_limit ?? '∞'}</Num>
                </span>
                <span className="h-1 overflow-hidden rounded-full bg-surface" aria-hidden>
                  <span className={`block h-full rounded-full ${m.fits ? 'bg-brand-500' : 'bg-danger'}`} style={{ width: `${m.new_limit ? share : 0}%` }} />
                </span>
              </li>
            )
          })}
        </ul>
      )}

      <div className="mt-auto flex justify-end border-t border-border pt-3">
        {row.scheduled ? (
          <Button size="sm" variant="secondary" data-testid={`migration-withdraw-open-${row.tenant_slug}`} onClick={() => onOpen('withdraw')}>
            {ar ? 'سحب النقل' : 'Withdraw move'}
          </Button>
        ) : (
          <Button size="sm" variant="secondary" data-testid={`migration-open-${row.tenant_slug}`} onClick={() => onOpen('schedule')}>
            <CalendarClock size={13} aria-hidden /> {ar ? 'جدولة النقل' : 'Schedule move'}
          </Button>
        )}
      </div>
    </li>
  )
}

function StatusPill({ row, ar }: { row: MigrationWorkspace; ar: boolean }) {
  if (row.scheduled) {
    return (
      <span data-testid={`migration-status-${row.tenant_slug}`} className="inline-flex shrink-0 items-center gap-1 rounded-full bg-brand-600/10 px-2 py-0.5 text-[11px] font-semibold text-brand-600">
        <CalendarClock size={12} aria-hidden /> {ar ? 'مجدول إلى' : 'Moving to'} {row.scheduled.plan_name} · <Num>{fmtDate(row.scheduled.effective_at)}</Num>
      </span>
    )
  }
  if (row.suggested?.fits) {
    return (
      <span data-testid={`migration-status-${row.tenant_slug}`} className="inline-flex shrink-0 items-center gap-1 rounded-full bg-success/10 px-2 py-0.5 text-[11px] font-semibold text-success">
        <CheckCircle2 size={12} aria-hidden /> {ar ? 'جاهزة' : 'Ready'}
      </span>
    )
  }

  return (
    <span data-testid={`migration-status-${row.tenant_slug}`} className="inline-flex shrink-0 items-center gap-1 rounded-full bg-warning/10 px-2 py-0.5 text-[11px] font-semibold text-warning">
      <MessageCircle size={12} aria-hidden /> {ar ? 'تحتاج محادثة' : 'Needs a conversation'}
    </span>
  )
}

function ScheduleForm({ row, plans, ar, onDone }: { row: MigrationWorkspace; plans: { code: string; name: string }[]; ar: boolean; onDone: () => void }) {
  const qc = useQueryClient()
  const [plan, setPlan] = useState(row.suggested?.plan ?? plans[0]?.code ?? '')
  const [reason, setReason] = useState('')
  const [confirm, setConfirm] = useState('')
  const save = useMutation({
    mutationFn: () => schedulePlanMigration(row.tenant_id, { plan_code: plan, reason: reason.trim(), confirm: confirm.trim() }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: QUERY }); onDone() },
  })
  const gate = useReasonGate(reason)

  return (
    <div data-testid={`migration-form-${row.tenant_slug}`} className="flex flex-col gap-3">
      <div>
        <p className="mb-1.5 text-xs font-semibold text-text-secondary">{ar ? 'الباقة الجديدة' : 'New plan'}</p>
        <div role="radiogroup" aria-label={ar ? 'الباقة' : 'Plan'} data-testid={`migration-plan-${row.tenant_slug}`} className="flex flex-wrap gap-1.5">
          {plans.map((p) => {
            const on = plan === p.code
            return (
              <button key={p.code} type="button" role="radio" aria-checked={on} data-testid={`migration-plan-${row.tenant_slug}-${p.code}`} onClick={() => setPlan(p.code)}
                className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${on ? 'border-brand-gold bg-brand-gold/15 text-brand-gold' : 'border-border text-text-secondary hover:bg-surface-hover'}`}>
                {p.name}{row.suggested?.plan === p.code && <span className="ms-1 text-[10px] opacity-80">{ar ? '· المقترحة' : '· suggested'}</span>}
              </button>
            )
          })}
        </div>
      </div>
      <ReasonPicker value={reason} onChange={setReason} ar={ar} ready={MOVE_REASONS} missing={gate.missing}
        testid={`migration-reason-pick-${row.tenant_slug}`} inputTestid={`migration-reason-${row.tenant_slug}`} />
      <label className="grid gap-1 text-xs text-text-secondary">
        <span>{ar ? <>اكتب <Num className="font-mono font-semibold text-text-primary">{row.tenant_slug}</Num> للتأكيد</> : <>Type <span className="font-mono font-semibold text-text-primary">{row.tenant_slug}</span> to confirm</>}</span>
        <input data-testid={`migration-confirm-${row.tenant_slug}`} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" dir="ltr"
          className="h-9 min-w-0 rounded-lg border border-border bg-surface px-2 font-mono text-sm text-text-primary" />
      </label>
      {(gate.missing || gate.blocked) && (
        <p data-testid={`migration-blocked-${row.tenant_slug}`} className="text-xs font-semibold text-warning">{gate.missing ? (ar ? 'اختر سببًا أو اكتبه (5 أحرف على الأقل).' : 'Choose or type a reason (at least 5 characters).') : gate.blocked}</p>
      )}
      {save.isError && <p role="alert" className="text-xs font-semibold text-danger">{toApiError(save.error).message}</p>}
      <div className="flex justify-end">
        <Button size="sm" data-testid={`migration-submit-${row.tenant_slug}`} loading={save.isPending} disabled={save.isPending} onClick={() => gate.run(() => save.mutate(), [
          { when: plan === '', message: ar ? 'اختر الباقة.' : 'Choose the plan.' },
          { when: confirm.trim() !== row.tenant_slug, message: ar ? `اكتب ${row.tenant_slug} في خانة التأكيد.` : `Type ${row.tenant_slug} in the confirmation box.` },
        ])}>
          {ar ? 'جدولة عند نهاية الفترة' : 'Schedule for period end'}
        </Button>
      </div>
    </div>
  )
}

function WithdrawForm({ row, ar, onDone }: { row: MigrationWorkspace; ar: boolean; onDone: () => void }) {
  const qc = useQueryClient()
  const [reason, setReason] = useState('')
  const withdraw = useMutation({
    mutationFn: () => withdrawPlanMigration(row.tenant_id, reason.trim()),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: QUERY }); onDone() },
  })
  const gate = useReasonGate(reason)

  return (
    <div className="flex flex-col gap-3">
      <ReasonPicker value={reason} onChange={setReason} ar={ar} ready={WITHDRAW_REASONS} missing={gate.missing}
        testid={`migration-withdraw-pick-${row.tenant_slug}`} inputTestid={`migration-withdraw-reason-${row.tenant_slug}`} />
      {gate.missing && <p data-testid={`migration-withdraw-blocked-${row.tenant_slug}`} className="text-xs font-semibold text-warning">{ar ? 'اختر سببًا أو اكتبه (5 أحرف على الأقل).' : 'Choose or type a reason (at least 5 characters).'}</p>}
      {withdraw.isError && <p role="alert" className="text-xs font-semibold text-danger">{toApiError(withdraw.error).message}</p>}
      <div className="flex justify-end">
        <Button size="sm" variant="danger" data-testid={`migration-withdraw-${row.tenant_slug}`} loading={withdraw.isPending} disabled={withdraw.isPending} onClick={() => gate.run(() => withdraw.mutate())}>
          {ar ? 'سحب النقل' : 'Withdraw move'}
        </Button>
      </div>
    </div>
  )
}

function BulkBar({ ids, ar, onDone }: { ids: string[]; ar: boolean; onDone: () => void }) {
  const qc = useQueryClient()
  const [reason, setReason] = useState('')
  const [confirm, setConfirm] = useState('')
  const phrase = `MOVE ${ids.length}`
  const gate = useReasonGate(reason)
  const run = useMutation({
    mutationFn: () => bulkPlanMigration({ tenant_ids: ids, reason: reason.trim(), confirm: confirm.trim() }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: QUERY }); setReason(''); setConfirm(''); onDone() },
  })

  return (
    <div data-testid="migration-bulk" className="sticky top-2 z-10 mb-3 flex flex-col gap-2 rounded-2xl border border-brand-gold/50 bg-surface p-4">
      <p className="text-sm font-semibold text-text-primary">
        {ar ? <>محدد: <Num>{ids.length}</Num> — كل مساحة إلى الباقة المقترحة لها</> : <><Num>{ids.length}</Num> selected — each onto its suggested plan</>}
      </p>
      <ReasonPicker value={reason} onChange={setReason} ar={ar} ready={MOVE_REASONS} missing={gate.missing} testid="migration-bulk-pick" inputTestid="migration-bulk-reason" />
      <div className="flex flex-wrap items-center justify-end gap-2">
        <input data-testid="migration-bulk-confirm" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder={phrase} autoComplete="off" dir="ltr"
          aria-label={ar ? `اكتب ${phrase} للتأكيد` : `Type ${phrase} to confirm`} className="h-9 w-32 rounded-lg border border-border bg-surface px-2 font-mono text-sm" />
        <Button size="sm" data-testid="migration-bulk-submit" loading={run.isPending} disabled={run.isPending} onClick={() => gate.run(() => run.mutate(), [
          { when: confirm.trim() !== phrase, message: ar ? `اكتب ${phrase} في خانة التأكيد.` : `Type ${phrase} in the confirmation box.` },
        ])}>
          {ar ? 'جدولة المحدد' : 'Schedule selected'}
        </Button>
      </div>
      {(gate.missing || gate.blocked) && <p data-testid="migration-bulk-blocked" className="text-xs font-semibold text-warning">{gate.missing ? (ar ? 'اختر سببًا أو اكتبه (5 أحرف على الأقل).' : 'Choose or type a reason (at least 5 characters).') : gate.blocked}</p>}
      {run.isError && <p role="alert" className="text-xs font-semibold text-danger">{toApiError(run.error).message}</p>}
    </div>
  )
}
