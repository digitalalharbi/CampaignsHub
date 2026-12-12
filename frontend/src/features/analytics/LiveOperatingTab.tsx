import { ProviderMark } from '@/components/ProviderMark'
import { Activity, Clock, RefreshCw, Webhook } from 'lucide-react'
import { MetricTable } from '@/components/ui/MetricTable'
import { Num } from '@/components/ui/Num'
import { SyncStatusPill } from '@/components/ui/SyncStatusPill'
import { EmptyState, Skeleton } from '@/components/ui/States'
import { QueryFailure } from '@/components/ui/QueryFailure'
import { fmtDateTime } from '@/lib/datetime'
import { platformLabel } from '@/lib/platforms'
import { useUi } from '@/stores/ui'
import { useLiveView, type LiveSource, type SchedulerRow } from './liveView'
import { days as countedDays } from '@/lib/counted'

/**
 * LIVE-OPERATING-VIEW-001 — the consolidated live operating view.
 *
 * One row per source the project reads from: the latest SUCCESSFUL sync (not the latest attempt), the
 * latest timestamp the source itself vouched for, the next sync, and the state the freshness engine
 * gives it — then how the figures move: the scheduled sweep, its incremental window, the manual
 * refresh, and whether the provider publishes webhooks at all.
 *
 * The first thing on the screen is the sentence the Owner required: this is live as of the latest
 * successful sync, and provider-delayed data is never called real-time. The server sends that
 * sentence; the page shows it before any figure.
 */

/** A cron expression, said in words where the product's own schedules fall into a known shape. */
export function cadence(expression: string | null | undefined, ar: boolean): string {
  if (!expression) return ar ? 'جدول غير معروف' : 'Unknown schedule'
  const everyMinutes = /^\*\/(\d+) \* \* \* \*$/.exec(expression)
  if (everyMinutes) return ar ? `كل ${everyMinutes[1]} دقيقة` : `Every ${everyMinutes[1]} minutes`
  if (/^\d+ \* \* \* \*$/.test(expression)) return ar ? 'كل ساعة' : 'Hourly'
  const everyHours = /^\d+ \*\/(\d+) \* \* \*$/.exec(expression)
  if (everyHours) return ar ? `كل ${everyHours[1]} ساعات` : `Every ${everyHours[1]} hours`
  if (/^\d+ \d+ \* \* \*$/.test(expression)) return ar ? 'يومياً' : 'Daily'
  return expression
}

const WEBHOOKS: Record<LiveSource['mechanisms']['webhooks'], { ar: string; en: string }> = {
  supported: { ar: 'Webhooks مدعومة', en: 'Webhooks supported' },
  polling_only: { ar: 'استطلاع فقط — لا Webhooks', en: 'Polling only — no webhooks' },
  requires_confirmation: { ar: 'Webhooks تتطلب تأكيداً', en: 'Webhooks need confirmation' },
}

const OUTCOME: Record<string, { ar: string; en: string }> = {
  success: { ar: 'نجح', en: 'Succeeded' },
  failed: { ar: 'تعذّر', en: 'Failed' },
  skipped: { ar: 'تخطّى', en: 'Skipped' },
}

function when(iso: string | null | undefined, ar: boolean): string {
  return iso ? fmtDateTime(iso) : (ar ? 'لم يحدث بعد' : 'Not yet')
}

function sourceName(s: LiveSource, ar: boolean): string {
  const platform = platformLabel(s.provider, ar)
  return s.kind === 'store' && s.name ? `${s.name} · ${platform}` : platform
}

function mechanisms(s: LiveSource, ar: boolean): string {
  const parts: string[] = []
  if (s.mechanisms.scheduled) parts.push(cadence(s.mechanisms.scheduled.expression, ar))
  if ('window_days' in s.mechanisms.incremental) {
    parts.push(ar ? `تزايدي: آخر ${countedDays(s.mechanisms.incremental.window_days, 'ar')}` : `Incremental: last ${countedDays(s.mechanisms.incremental.window_days, 'en')}`)
  } else {
    parts.push(ar ? 'تزايدي بمؤشّر المتجر' : 'Incremental by store cursor')
  }
  if (s.mechanisms.manual) parts.push(ar ? 'يدوي متاح' : 'Manual available')
  parts.push(WEBHOOKS[s.mechanisms.webhooks][ar ? 'ar' : 'en'])
  return parts.join(' · ')
}

export function LiveOperatingTab({ projectId }: { projectId: string | null }) {
  const ar = useUi((s) => s.locale) === 'ar'
  const q = useLiveView(projectId)

  if (!projectId) return <EmptyState title={ar ? 'اختر مشروعاً' : 'Choose a project'} />
  if (q.isPending) return <Skeleton className="h-48" />
  if (q.isError || !q.data) {
    return <QueryFailure error={q.error} ar={ar} fallbackTitle={ar ? 'تعذّرت قراءة العرض الحي' : 'The live view could not be read'} onRetry={() => { void q.refetch() }} testId="live-view-failure" />
  }

  const v = q.data

  return (
    <section data-testid="live-operating-view" className="space-y-4">
      {/* QUALITY-VISUAL-001 — the statement is the tag's tooltip, not a paragraph across the page. */}
      <p data-testid="live-not-realtime" title={ar ? v.realtime_statement.ar : v.realtime_statement.en}
        className="inline-flex w-fit items-center gap-1.5 rounded-full bg-surface-secondary px-3 py-1 text-xs font-bold text-text-secondary">
        <Activity size={13} aria-hidden className="text-text-muted" />
        {ar ? 'حتى آخر تحديث ناجح' : 'As of the last successful sync'}
        <span className="sr-only">{ar ? v.realtime_statement.ar : v.realtime_statement.en}</span>
      </p>

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface p-3.5" data-testid="live-verdict">
        <SyncStatusPill status={v.verdict.state} ar={ar} />
        <span className="text-xs text-text-muted">
          {ar ? 'حتى' : 'As of'} <span dir="ltr" className="tabular-nums">{fmtDateTime(v.as_of)}</span>
          {' · '}
          {ar ? `نافذة ${countedDays(v.window_days, 'ar')}` : `${v.window_days}-day window`}
          {v.verdict.missing_days > 0 && <> · <span data-testid="live-missing-days">{ar ? `أيام ناقصة: ${v.verdict.missing_days}` : `Missing days: ${v.verdict.missing_days}`}</span></>}
        </span>
      </div>

      {v.sources.length === 0 ? (
        <EmptyState
          title={ar ? 'لا مصادر مرتبطة بهذا المشروع' : 'No sources are bound to this project'}
          description={ar ? 'اربط حساباً إعلانياً أو متجراً ليظهر هنا بحالته ومواعيد مزامنته.' : 'Bind an ad account or a store and it appears here with its state and sync times.'}
        />
      ) : (
        <>
        {/* ANALYTICS-REPORT-LAYOUT-001 — one card per source: its state, how fresh it is set large, the next sync and how it
            moves as chips. The full table stays under «الجدول». */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {v.sources.map((s) => (
            <div key={`${s.provider}-${s.name ?? ''}`} className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5">
                  <ProviderMark provider={s.provider} size={22} />
                  <span data-testid={`live-source-${s.provider}`} className="truncate text-sm font-bold text-text-primary">{sourceName(s, ar)}</span>
                </span>
                <SyncStatusPill status={s.state} ar={ar} />
              </div>
              <div>
                <div className="text-xs text-text-muted">{ar ? 'آخر مزامنة ناجحة' : 'Last successful sync'}</div>
                <div className="tnum text-base font-extrabold text-text-primary" data-testid={`live-success-${s.provider}`}><Num>{when(s.latest_successful_sync_at, ar)}</Num></div>
              </div>
              <div className="text-xs text-text-secondary">
                {ar ? 'التالية: ' : 'Next: '}
                <span data-testid={`live-next-sync-${s.provider}`}>{s.next_sync_at
                  ? <Num className="tnum">{fmtDateTime(s.next_sync_at)}</Num>
                  : <span className="text-text-muted">{s.next_sync_reason === 'not_connected' ? (ar ? 'لا مزامنة — غير متصل' : 'No sync — not connected') : '—'}</span>}</span>
              </div>
              {s.missing_grain && <span className="w-fit rounded-full bg-warning/10 px-2 py-0.5 text-xs text-warning">{ar ? `ناقص: ${s.missing_grain}` : `missing: ${s.missing_grain}`}</span>}
              <div className="flex flex-wrap gap-1" data-testid={`live-mechanisms-${s.provider}`}>
                {mechanisms(s, ar).split(' · ').map((m, i) => (
                  <span key={m} className="contents">
                    {i > 0 && <span className="sr-only"> · </span>}
                    <span className="rounded-full bg-surface-secondary px-2 py-0.5 text-xs text-text-secondary">{m}</span>
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
        <details className="text-xs">
          <summary className="cursor-pointer select-none font-semibold text-text-muted">{ar ? 'الجدول' : 'Table'}</summary>
        <MetricTable
          head={ar
            ? ['المصدر', 'الحالة', 'آخر مزامنة ناجحة', 'آخر طابع زمني من المصدر', 'المزامنة التالية']
            : ['Source', 'State', 'Latest successful sync', 'Latest source timestamp', 'Next sync']}
          rows={v.sources.map((s) => [
            <span key="n" className="font-semibold text-text-primary">{sourceName(s, ar)}</span>,
            <SyncStatusPill key="s" status={s.state} ar={ar} />,
            <Num key="ok" className="tabular-nums">{when(s.latest_successful_sync_at, ar)}</Num>,
            <Num key="ts" className="tabular-nums">{when(s.latest_source_timestamp, ar)}</Num>,
            <span key="nx">{s.next_sync_at ? <Num className="tabular-nums">{fmtDateTime(s.next_sync_at)}</Num> : '—'}</span>,
          ])}
          values={v.sources.map((s) => [
            sourceName(s, ar), s.state, s.latest_successful_sync_at ?? '', s.latest_source_timestamp ?? '', s.next_sync_at ?? '',
          ])}
        />
        </details>
        </>
      )}

      <details data-testid="live-scheduler" className="rounded-xl border border-border bg-surface p-3.5">
        <summary className="flex cursor-pointer select-none items-center gap-1.5 text-sm font-bold text-text-primary"><Clock size={14} /> {ar ? 'تفاصيل تقنية: المجدوِل' : 'Technical details: scheduler'}</summary>
        <div className="mt-2">
        {v.scheduler.length === 0 ? (
          <p className="text-xs text-text-muted">{ar ? 'لم يسجّل المجدوِل أي تشغيل بعد.' : 'The scheduler has not recorded a run yet.'}</p>
        ) : (
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {v.scheduler.map((row: SchedulerRow) => (
              <li key={row.command} className="min-w-0 rounded-lg border border-border p-2 text-xs" data-testid={`live-scheduler-${row.command}`}>
                <div className="flex items-center justify-between gap-2">
                  <code className="truncate font-mono text-[11px] text-text-primary" dir="ltr">{row.command}</code>
                  <span className="shrink-0 text-text-muted">{cadence(row.expression, ar)}</span>
                </div>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-text-secondary">
                  <span><RefreshCw size={11} className="me-1 inline-block align-[-1px]" />{ar ? 'التالي' : 'Next'}: <span dir="ltr" className="tabular-nums">{when(row.next_run_at, ar)}</span></span>
                  <span>{ar ? 'آخر نتيجة' : 'Last outcome'}: {row.last_outcome ? (OUTCOME[row.last_outcome]?.[ar ? 'ar' : 'en'] ?? row.last_outcome) : (ar ? 'لم يُشغَّل بعد' : 'Not run yet')}</span>
                  {row.overdue && <span className="text-warning">{ar ? 'متأخر' : 'Overdue'}</span>}
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-[11px] text-text-muted"><Webhook size={11} className="me-1 inline-block align-[-1px]" />{ar ? 'الـ Webhooks تُسرّع المزامنة حيث ينشرها المزوّد؛ وإلا فالاستطلاع المجدوَل هو الطريق.' : 'Webhooks hasten a sync where the provider publishes them; otherwise the scheduled poll is the path.'}</p>
        </div>
      </details>
    </section>
  )
}
