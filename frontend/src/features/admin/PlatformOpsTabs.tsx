import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  AlarmClock, BarChart3, Bot, CalendarClock, CircleAlert, CircleCheck, CircleSlash, Clock, Cpu, Database,
  Eye, HardDrive, KeyRound, Layers, ListChecks, Lock, Plug, RefreshCw, Server, ShieldCheck, Trash2, Wallet,
  Zap, type LucideIcon,
} from 'lucide-react'
import { fetchIntegrations, fetchPermissions, fetchScheduledWork, fetchStatus, type ScheduledWorkRow } from './api'
import { ErrorState, Skeleton } from '@/components/ui/States'
import { useUi } from '@/stores/ui'
import { days as countedDays, hours as countedHours, minutes as countedMinutes } from '@/lib/counted'
import { Num } from '@/components/ui/Num'
import { KpiMini, KpiStrip, type KpiTone } from '@/components/fit/KpiMini'
import { InfoTip } from '@/components/fit/InfoTip'
import { ProviderMark } from '@/components/ProviderMark'
import { providerLabel } from '@/features/campaigns/labels'
import { PillTabs } from '@/features/notifications/workspace/ui'
import { MetaDiagnosisPanel } from './MetaDiagnosisPanel'
import { permissionArea, permissionWords } from './permissionWords'
import { AREA_WORDS, cadenceWords, commandArea, commandName, type ScheduledArea } from './scheduledWords'

/**
 * The read surfaces of ADMIN-003, mounted as tabs on `/admin/settings` rather than given rail entries of their own.
 *
 * ADMIN-SETTINGS-BOARDS-001 (Owner 2026-12-28, «طورها كاملة جذرية لكل التصنيفات»): each is a board in the console's own
 * style — a strip of counts, cards in two even columns, and every code (a permission key, a provider key, a service
 * state, a command signature) said in words, with the code one hover away for whoever reads it.
 */

const GRID = 'grid grid-cols-1 gap-3 md:grid-cols-2 [&>*]:min-w-0 md:[&>*:last-child:nth-child(odd)]:col-span-2'
const CHIP: Record<KpiTone, string> = {
  brand: 'bg-brand-primary-soft text-brand-600',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
  info: 'bg-[var(--info-background)] text-info',
  neutral: 'bg-surface-secondary text-text-secondary',
}

/** The permission catalogue. Read-only, and it says why rather than leaving a missing button unexplained. */
export function PermissionsTab() {
  const ar = useUi((s) => s.locale) === 'ar'
  const query = useQuery({ queryKey: ['admin', 'permissions'], queryFn: fetchPermissions })
  const [only, setOnly] = useState<'all' | 'unused'>('all')

  if (query.isPending) return <div className="grid gap-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-24" />)}</div>
  if (query.isError || !query.data) {
    return <ErrorState error={query.error} ar={ar} title={ar ? 'تعذّر تحميل الصلاحيات.' : 'Permissions could not be loaded.'} onRetry={() => void query.refetch()} />
  }

  const d = query.data
  const unused = d.groups.reduce((n, g) => n + g.permissions.filter((p) => p.granted_by_roles === 0).length, 0)
  const groups = only === 'all'
    ? d.groups
    : d.groups.map((g) => ({ ...g, permissions: g.permissions.filter((p) => p.granted_by_roles === 0) })).filter((g) => g.permissions.length > 0)

  return (
    <div className="flex flex-col gap-4" data-testid="permissions-board">
      <KpiStrip testid="permissions-strip" cols={4}>
        <KpiMini icon={KeyRound} tone="brand" label={ar ? 'صلاحية' : 'Permissions'} value={d.total} testid="permissions-total" />
        <KpiMini icon={Layers} tone="info" label={ar ? 'مجالًا' : 'Areas'} value={d.groups.length} testid="permissions-areas" />
        <KpiMini icon={ShieldCheck} tone="success" label={ar ? 'دورًا يستخدمها' : 'Roles using them'} value={d.roles} testid="permissions-roles" />
        <KpiMini icon={CircleSlash} tone={unused > 0 ? 'warning' : 'neutral'} label={ar ? 'لا يمنحها أي دور' : 'Granted by no role'} value={unused} testid="permissions-unused" />
      </KpiStrip>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <PillTabs size="sm" testid="permissions-filter" label={ar ? 'عرض الصلاحيات' : 'Show permissions'} active={only} onChange={setOnly}
          items={[
            { key: 'all', label: ar ? 'الكل' : 'All', count: d.total },
            { key: 'unused', label: ar ? 'لا يمنحها أي دور' : 'Granted by no role', count: unused },
          ]} />
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-text-muted">
          <Lock size={13} aria-hidden />
          {ar ? 'للقراءة فقط' : 'Read only'}
          <InfoTip testid="permissions-readonly"
            label={ar ? 'لماذا لا تُعدَّل الصلاحيات من هنا' : 'Why permissions are not edited here'}
            text={ar
              ? 'الصلاحيات معرّفة في النظام نفسه، وصلاحية تُنشأ من الشاشة لا تمنح شيئًا. ما يجمعها هو الأدوار، ولكل مساحة عمل شاشة أدوارها.'
              : 'Permissions are defined by the product itself; one made on a screen would grant nothing. Roles combine them, and each workspace has its own roles screen.'} />
        </span>
      </div>

      <ul className={GRID}>
        {groups.map((g) => (
          <li key={g.group} data-testid={`permissions-group-${g.group}`} className="flex flex-col gap-2.5 rounded-2xl border border-border bg-surface p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="truncate font-heading text-sm font-bold text-text-primary" title={g.group}>{permissionArea(g.group, ar)}</h3>
              <Num className="tnum shrink-0 rounded-full bg-surface-secondary px-2 py-0.5 text-xs font-semibold text-text-secondary">{g.permissions.length}</Num>
            </div>
            <ul className="flex flex-wrap gap-1.5">
              {g.permissions.map((p) => (
                <li key={p.id} data-testid={`permission-${p.key}`} title={p.key}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${p.granted_by_roles === 0 ? 'border-warning/40 bg-warning-soft text-warning' : 'border-border bg-surface-secondary text-text-primary'}`}>
                  {permissionWords(p.key, ar)}
                  {/* Zero is meaningful: the key is new, or dead. A list without this cannot say which. */}
                  <Num className="tnum font-normal text-text-muted">{p.granted_by_roles}</Num>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** A connection's state in words and a tone, as the workspace screens say it. */
const CONNECTION_WORDS: Record<string, { ar: string; en: string; tone: KpiTone }> = {
  connected: { ar: 'متصل', en: 'Connected', tone: 'success' },
  awaiting_credentials: { ar: 'بانتظار بيانات الاعتماد', en: 'Awaiting credentials', tone: 'neutral' },
  pending: { ar: 'قيد الربط', en: 'Connecting', tone: 'info' },
  error: { ar: 'تعذّر الاتصال', en: 'Failing', tone: 'danger' },
  expired: { ar: 'انتهى التفويض', en: 'Authorisation expired', tone: 'warning' },
  revoked: { ar: 'الربط ملغى', en: 'Revoked', tone: 'danger' },
  disconnected: { ar: 'مفصول', en: 'Disconnected', tone: 'neutral' },
}
const connectionWords = (status: string, ar: boolean) => {
  const w = CONNECTION_WORDS[status]
  return w ? { label: ar ? w.ar : w.en, tone: w.tone } : { label: ar ? 'حالة أخرى' : 'Other state', tone: 'neutral' as KpiTone }
}
const NEEDS_ACTION = new Set(['error', 'expired', 'revoked'])

/** Provider connections across tenants — counted, never reinterpreted. */
export function IntegrationsTab() {
  const ar = useUi((s) => s.locale) === 'ar'
  const query = useQuery({ queryKey: ['admin', 'integrations'], queryFn: fetchIntegrations })

  if (query.isPending) return <div className="grid gap-2">{[0, 1].map((i) => <Skeleton key={i} className="h-24" />)}</div>
  if (query.isError || !query.data) {
    return <ErrorState error={query.error} ar={ar} title={ar ? 'تعذّر تحميل التكاملات.' : 'Integrations could not be loaded.'} onRetry={() => void query.refetch()} />
  }

  const providers = query.data.providers
  const sum = (pick: (s: string) => boolean) =>
    providers.reduce((n, p) => n + Object.entries(p.by_status).reduce((m, [s, c]) => m + (pick(s) ? c : 0), 0), 0)
  const all = sum(() => true)
  const connected = sum((s) => s === 'connected')
  const attention = sum((s) => NEEDS_ACTION.has(s))

  return (
    <div className="flex flex-col gap-4" data-testid="integrations-board">
      <KpiStrip testid="integrations-strip" cols={4}>
        <KpiMini icon={Plug} tone="brand" label={ar ? 'مزوّدًا' : 'Providers'} value={providers.length} testid="integrations-providers" />
        <KpiMini icon={Layers} tone="info" label={ar ? 'اتصالًا' : 'Connections'} value={all} testid="integrations-all" />
        <KpiMini icon={CircleCheck} tone="success" label={ar ? 'متصل' : 'Connected'} value={connected} testid="integrations-connected" />
        <KpiMini icon={CircleAlert} tone={attention > 0 ? 'danger' : 'neutral'} label={ar ? 'يحتاج إجراء' : 'Needs action'} value={attention} testid="integrations-attention"
          hint={ar ? 'تعذّر الاتصال، أو انتهى التفويض، أو أُلغي الربط. «بانتظار بيانات الاعتماد» ليست فشلًا ولا تُحسب هنا.' : 'Failing, expired or revoked. «Awaiting credentials» is not a failure and is not counted here.'} />
      </KpiStrip>

      {providers.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border px-4 py-12 text-center text-sm text-text-muted">
          {ar ? 'لا اتصالات بأي مزوّد بعد.' : 'No provider connections yet.'}
        </p>
      ) : (
        <ul data-testid="provider-list" className={GRID}>
          {providers.map((p) => {
            const total = Object.values(p.by_status).reduce((n, c) => n + c, 0)
            const on = p.by_status.connected ?? 0
            const states = Object.entries(p.by_status).sort((a, b) => b[1] - a[1])
            return (
              <li key={p.provider} data-testid={`provider-${p.provider}`} className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-4">
                <div className="flex items-center gap-3">
                  <ProviderMark provider={p.provider} size={36} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-heading text-sm font-bold text-text-primary">{providerLabel(p.provider, ar ? 'ar' : 'en')}</p>
                    <p className="text-xs text-text-muted">
                      {ar ? 'مساحات العمل' : 'Workspaces'}: <Num className="tnum font-semibold text-text-secondary">{p.tenants}</Num>
                    </p>
                  </div>
                  <Num className="tnum shrink-0 text-lg font-extrabold text-text-primary">{on}/{total}</Num>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-surface-secondary" aria-hidden>
                  <div className="h-full rounded-full bg-success" style={{ width: `${total === 0 ? 0 : Math.round((on / total) * 100)}%` }} />
                </div>
                <ul className="flex flex-wrap gap-1.5">
                  {states.map(([status, count]) => {
                    const w = connectionWords(status, ar)
                    return (
                      <li key={status} data-testid={`provider-${p.provider}-${status}`} title={status}
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${CHIP[w.tone]}`}>
                        {w.label} <Num className="tnum">{count}</Num>
                      </li>
                    )
                  })}
                </ul>
              </li>
            )
          })}
        </ul>
      )}

      <MetaDiagnosisPanel />
    </div>
  )
}

/** A service's state in words. */
const SERVICE_STATE: Record<string, { ar: string; en: string; tone: KpiTone }> = {
  running: { ar: 'يعمل', en: 'Running', tone: 'success' },
  degraded: { ar: 'متأخر', en: 'Lagging', tone: 'warning' },
  stopped: { ar: 'متوقف', en: 'Stopped', tone: 'danger' },
  awaiting_credentials: { ar: 'بانتظار الإعداد', en: 'Not set up', tone: 'neutral' },
}
const serviceState = (state: string, ar: boolean) => {
  const w = SERVICE_STATE[state]
  return w ? { label: ar ? w.ar : w.en, tone: w.tone } : { label: ar ? 'غير معروف' : 'Unknown', tone: 'neutral' as KpiTone }
}

/** «2026_12_26_200000_add_pages_to_roles» → the day it was written, or null when the name carries none. */
function migrationDay(name: string | null | undefined): Date | null {
  const m = name ? /^(\d{4})_(\d{2})_(\d{2})_/.exec(name) : null
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null
}

/** Operational status — the SAME checks /dev/status runs, reached through the owner's gate. */
export function StatusTab() {
  const ar = useUi((s) => s.locale) === 'ar'
  const query = useQuery({ queryKey: ['admin', 'status'], queryFn: fetchStatus, refetchInterval: 30_000 })

  if (query.isPending) return <Skeleton className="h-40" />
  if (query.isError || !query.data) {
    return <ErrorState error={query.error} title={ar ? 'تعذّر قراءة الحالة التشغيلية.' : 'Operational status could not be read.'} onRetry={() => void query.refetch()} />
  }

  const d = query.data
  const pending = typeof d.queue_worker?.pending === 'number' ? d.queue_worker.pending : null
  const services: { key: string; label: string; icon: LucideIcon; state: string; detail?: string }[] = [
    { key: 'backend', label: ar ? 'الخادم' : 'Backend', icon: Server, state: d.backend?.state ?? 'unknown' },
    { key: 'database', label: ar ? 'قاعدة البيانات' : 'Database', icon: Database, state: d.database?.state ?? 'unknown' },
    { key: 'redis', label: ar ? 'الذاكرة المؤقتة' : 'Cache', icon: Zap, state: d.redis?.state ?? 'unknown' },
    {
      key: 'queue_worker', label: ar ? 'منفّذ المهام' : 'Queue worker', icon: Cpu, state: d.queue_worker?.state ?? 'unknown',
      detail: pending === null ? undefined : `${ar ? 'في الانتظار' : 'Waiting'}: ${pending}`,
    },
    { key: 'scheduler', label: ar ? 'المجدول' : 'Scheduler', icon: CalendarClock, state: d.scheduler?.state ?? 'unknown' },
    { key: 'storage', label: ar ? 'التخزين' : 'Storage', icon: HardDrive, state: d.storage?.state ?? 'unknown' },
  ]
  const down = services.filter((s) => s.state !== 'running').length
  const day = migrationDay(d.last_migration)
  const dayText = day ? new Intl.DateTimeFormat(ar ? 'ar-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(day) : null

  return (
    <div className="flex flex-col gap-4" data-testid="status-board">
      <div data-testid="status-headline" data-state={down === 0 ? 'ok' : 'attention'}
        className={`flex items-center gap-3 rounded-2xl border p-4 ${down === 0 ? 'border-success/30 bg-success-soft' : 'border-warning/40 bg-warning-soft'}`}>
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${down === 0 ? 'bg-success text-white' : 'bg-warning text-white'}`}>
          {down === 0 ? <CircleCheck size={20} aria-hidden /> : <CircleAlert size={20} aria-hidden />}
        </span>
        <p className="font-heading text-base font-bold text-text-primary">
          {down === 0
            ? (ar ? 'كل الخدمات تعمل' : 'Every service is running')
            : (ar ? `خدمات تحتاج نظرة: ${down} من ${services.length}` : `Services that need a look: ${down} of ${services.length}`)}
        </p>
      </div>

      <ul data-testid="status-list" className="grid grid-cols-2 gap-3 lg:grid-cols-3 [&>*]:min-w-0">
        {services.map((s) => {
          const w = serviceState(s.state, ar)
          return (
            <li key={s.key} data-testid={`status-${s.key}`} data-state={s.state} className="flex items-center gap-3 rounded-2xl border border-border bg-surface p-4">
              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${CHIP[w.tone]}`}><s.icon size={19} aria-hidden /></span>
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-text-primary">{s.label}</p>
                <p className={`text-xs font-semibold ${w.tone === 'success' ? 'text-success' : w.tone === 'danger' ? 'text-danger' : w.tone === 'warning' ? 'text-warning' : 'text-text-muted'}`}>
                  {w.label}{s.detail && <span className="font-normal text-text-muted"> · <Num>{s.detail}</Num></span>}
                </p>
              </div>
            </li>
          )
        })}
      </ul>

      {(dayText !== null || d.commit || d.branch) && (
        <dl data-testid="status-facts" className="grid grid-cols-1 gap-3 rounded-2xl border border-border bg-surface p-4 text-sm sm:grid-cols-3">
          {dayText !== null && (
            <div className="min-w-0">
              <dt className="flex items-center gap-1 text-xs font-semibold text-text-muted">
                {ar ? 'آخر تحديث لقاعدة البيانات' : 'Last database update'}
                <InfoTip label={d.last_migration ?? ''} text={<Num>{d.last_migration}</Num>} />
              </dt>
              <dd className="font-semibold text-text-primary"><Num>{dayText}</Num></dd>
            </div>
          )}
          {d.commit && <div className="min-w-0"><dt className="text-xs font-semibold text-text-muted">{ar ? 'الإصدار' : 'Version'}</dt><dd className="truncate font-semibold text-text-primary"><Num>{d.commit}</Num></dd></div>}
          {d.branch && <div className="min-w-0"><dt className="text-xs font-semibold text-text-muted">{ar ? 'الفرع' : 'Branch'}</dt><dd className="truncate font-semibold text-text-primary"><Num>{d.branch}</Num></dd></div>}
        </dl>
      )}
    </div>
  )
}

const AREA_ICON: Record<ScheduledArea, LucideIcon> = {
  sync: RefreshCw, notify: AlarmClock, reports: BarChart3, money: Wallet, agents: Bot, upkeep: Trash2,
}

/**
 * AUTOMATION-FIRST-OPERATIONS-001 — the schedulers, and whether anybody can see them.
 *
 * Three states, deliberately not two, because they call for different actions:
 *
 *   - **failing** — it ran and it broke. Read the failure.
 *   - **failing repeatedly** — it has broken every run since the last success. Nobody has looked.
 *   - **never observed** — no run has ever been recorded. That is not «fine» and not «broken»; it is
 *     «we cannot see», and treating it as either is how a scheduler that never fired reads as green.
 *
 * `overdue` is null when there is no history to judge against, and that renders as its own thing
 * rather than as «on time» — the same rule, one level down.
 *
 * No «run now». This requirement is about work that runs on schedulers rather than on buttons, and
 * a button here would answer an operational worry by reintroducing what it exists to remove.
 *
 * ADMIN-SCHEDULED-BOARD-001 — each command named by what it does and grouped by the part of the system it serves; its
 * signature and cron expression are one hover away.
 */
export function ScheduledWorkTab() {
  const ar = useUi((s) => s.locale) === 'ar'
  const locale = ar ? 'ar' : 'en'
  const [area, setArea] = useState<'all' | ScheduledArea>('all')
  const query = useQuery({
    queryKey: ['admin', 'scheduled-work'],
    queryFn: fetchScheduledWork,
    refetchInterval: 60_000,
  })

  const counts = useMemo(() => {
    const out: Record<string, number> = {}
    for (const r of query.data?.scheduled ?? []) out[commandArea(r.command)] = (out[commandArea(r.command)] ?? 0) + 1
    return out
  }, [query.data])

  if (query.isPending) return <Skeleton className="h-40" />
  if (query.isError || !query.data) {
    return (
      <ErrorState
        error={query.error}
        title={ar ? 'تعذّرت قراءة حالة المهام المجدولة.' : 'Scheduled work status could not be read.'}
        onRetry={() => void query.refetch()}
      />
    )
  }

  const { scheduled, summary } = query.data

  /* Attention first: broken, then unseen, then overdue, then the rest by name. */
  const rank = (r: ScheduledWorkRow): number =>
    r.consecutive_failures > 1 ? 0
      : r.last_outcome === 'failed' ? 1
        : r.state === 'never_observed' ? 2
          : r.overdue === true ? 3
            : 4
  const rows = [...scheduled]
    .filter((r) => area === 'all' || commandArea(r.command) === area)
    .sort((a, b) => rank(a) - rank(b) || commandName(a.command, ar).localeCompare(commandName(b.command, ar)))

  /* «In 3 hours», not «0 3 * * *»: the question somebody opening this page at 03:40 is actually asking. */
  const untilNext = (iso: string | null): string | null => {
    if (iso === null) return null
    const ms = Date.parse(iso) - Date.now()
    if (Number.isNaN(ms)) return null
    if (ms <= 0) return ar ? 'الآن' : 'due now'
    const mins = Math.round(ms / 60_000)
    if (mins < 60) return ar ? `بعد ${countedMinutes(mins, locale)}` : `in ${mins}m`
    const hrs = Math.round(mins / 60)
    if (hrs < 48) return ar ? `بعد ${countedHours(hrs, locale)}` : `in ${hrs}h`
    return ar ? `بعد ${countedDays(Math.round(hrs / 24), locale)}` : `in ${Math.round(hrs / 24)}d`
  }

  const ago = (iso: string | null): string => {
    if (iso === null) return ar ? 'لم يُرصد' : 'never seen'
    const ms = Date.now() - Date.parse(iso)
    if (Number.isNaN(ms)) return '—'
    const mins = Math.round(ms / 60_000)
    if (mins < 60) return ar ? `قبل ${countedMinutes(mins, locale)}` : `${mins}m ago`
    const hrs = Math.round(mins / 60)
    if (hrs < 48) return ar ? `قبل ${countedHours(hrs, locale)}` : `${hrs}h ago`
    return ar ? `قبل ${countedDays(Math.round(hrs / 24), locale)}` : `${Math.round(hrs / 24)}d ago`
  }

  const areas = (Object.keys(AREA_WORDS) as ScheduledArea[]).filter((a) => (counts[a] ?? 0) > 0)

  return (
    <div className="flex flex-col gap-4" data-testid="scheduled-board">
      <KpiStrip testid="scheduled-summary" cols={5}>
        <KpiMini icon={ListChecks} tone="brand" label={ar ? 'مهام مجدولة' : 'Scheduled'} value={summary.total} testid="scheduled-count-total" />
        <KpiMini icon={CircleAlert} tone={summary.failing > 0 ? 'danger' : 'neutral'} label={ar ? 'فشلت' : 'Failing'} value={summary.failing} testid="scheduled-count-failing" />
        <KpiMini icon={RefreshCw} tone={summary.failing_repeatedly > 0 ? 'danger' : 'neutral'} label={ar ? 'تفشل باستمرار' : 'Failing repeatedly'} value={summary.failing_repeatedly} testid="scheduled-count-failing_repeatedly" />
        <KpiMini icon={Clock} tone={summary.overdue > 0 ? 'warning' : 'neutral'} label={ar ? 'متأخرة' : 'Overdue'} value={summary.overdue} testid="scheduled-count-overdue" />
        <KpiMini icon={Eye} tone={summary.never_observed > 0 ? 'warning' : 'neutral'} label={ar ? 'لم تُرصد قط' : 'Never observed'} value={summary.never_observed} testid="scheduled-count-never_observed"
          hint={ar ? 'لا يوجد سجل تشغيل لها بعد. هذا ليس «تعمل» ولا «معطلة»: لا نستطيع أن نرى.' : 'No run has been recorded yet. Not «fine» and not «broken»: we cannot see.'} />
      </KpiStrip>

      {summary.total === 0 ? (
        <p data-testid="scheduled-empty" className="rounded-2xl border border-dashed border-border px-4 py-12 text-center text-sm text-text-muted">
          {ar ? 'لم يصل جدول المهام من الخادم.' : 'The server sent no schedule.'}
        </p>
      ) : (
        <>
          {areas.length > 1 && (
            <PillTabs size="sm" testid="scheduled-area" label={ar ? 'المجال' : 'Area'} active={area} onChange={setArea}
              items={[
                { key: 'all' as const, label: ar ? 'الكل' : 'All', count: scheduled.length },
                ...areas.map((a) => ({ key: a, label: ar ? AREA_WORDS[a].ar : AREA_WORDS[a].en, icon: AREA_ICON[a], count: counts[a] })),
              ]} />
          )}

          <ul className={GRID}>
            {rows.map((r) => {
              const Icon = AREA_ICON[commandArea(r.command)]
              return (
                <li key={r.command} data-testid={`scheduled-${r.command}`} data-command={r.command}
                  className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-4">
                  <div className="flex items-start gap-3">
                    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${CHIP.neutral}`}><Icon size={17} aria-hidden /></span>
                    <div className="min-w-0 flex-1">
                      <p className="flex min-w-0 items-center gap-0.5 font-heading text-sm font-bold text-text-primary">
                        <span className="truncate">{commandName(r.command, ar)}</span>
                        <InfoTip label={r.command} text={<span dir="ltr" className="font-mono"><Num>{`${r.command} · ${r.expression}`}</Num></span>} />
                      </p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-text-secondary">
                        <span data-testid={`cadence-${r.command}`}><Num>{cadenceWords(r.expression, ar)}</Num></span>
                        <span>{ar ? 'آخر تشغيل' : 'Last run'}: <Num>{ago(r.last_started_at)}</Num></span>
                        {r.last_duration_ms !== null && (
                          <span>{ar ? 'المدة' : 'Took'}: <Num>{r.last_duration_ms < 1000 ? '<1s' : `${Math.round(r.last_duration_ms / 1000)}s`}</Num></span>
                        )}
                        {/* Null is not zero: most commands do not count what they do, and «0 rows» would say a sweep matched nothing. */}
                        {r.last_rows_affected !== null && (
                          <span data-testid={`rows-affected-${r.command}`}>
                            <Num>{r.last_rows_affected.toLocaleString('en-US')}</Num>{ar ? ' سجل' : ' rows'}
                          </span>
                        )}
                        {untilNext(r.next_run_at) !== null && (
                          <span data-testid={`next-run-${r.command}`}>{ar ? 'التالي' : 'Next'}: <Num>{untilNext(r.next_run_at)}</Num></span>
                        )}
                      </p>
                    </div>
                    <ScheduledState row={r} ar={ar} />
                  </div>

                  {/* The failure text, not a category alone: the message is the part that ends the guessing. */}
                  {r.last_outcome === 'failed' && r.failure_message !== null && (
                    <p data-testid={`scheduled-failure-${r.command}`} className="rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger">
                      {r.failure_class !== null && <Num className="font-semibold">{r.failure_class}: </Num>}
                      {r.failure_message}
                    </p>
                  )}
                </li>
              )
            })}
          </ul>
        </>
      )}
    </div>
  )
}

/** One word for what this command is doing, in the order an operator triages. */
function ScheduledState({ row, ar }: { row: ScheduledWorkRow; ar: boolean }) {
  const [label, tone] =
    row.consecutive_failures > 1
      ? [ar ? `تفشل ${row.consecutive_failures} مرات متتالية` : `failing ${row.consecutive_failures} runs`, 'bg-danger/15 text-danger']
      : row.last_outcome === 'failed'
        ? [ar ? 'فشلت' : 'failed', 'bg-danger/15 text-danger']
        : row.state === 'never_observed'
          ? [ar ? 'لم تُرصد قط' : 'never observed', 'bg-warning/15 text-warning']
          : row.overdue === true
            ? [ar ? 'متأخرة' : 'overdue', 'bg-warning/15 text-warning']
            : [ar ? 'تعمل' : 'ok', 'bg-success/15 text-success']

  return (
    <span data-testid={`scheduled-state-${row.command}`} className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${tone}`}>
      {label}
    </span>
  )
}

