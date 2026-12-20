import { AlertCircle, CheckCircle2, Clock, Layers, MinusCircle, Target, XCircle } from 'lucide-react'
import { MetricTable } from '@/components/ui/MetricTable'
import { Num } from '@/components/ui/Num'
import { useCampaignEvents, useCampaignSummary, useCampaignSyncLog } from './metrics'
import { objectiveLabel } from './labels'
import type { UnifiedCampaign } from './types'
import { Card, CardTitle } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { EmptyState, Skeleton } from '@/components/ui/States'
import type { Range } from '@/features/analytics/api'
import { moneyExact, num } from '@/features/analytics/format'
import { fmtDateTime } from '@/lib/datetime'
import { QueryFailure } from '@/components/ui/QueryFailure'
import { useUi } from '@/stores/ui'
import { syncStatusMeaning } from '@/lib/syncStatus'
import { PeriodText } from '@/components/ui/PeriodText'

/**
 * CAMPDET-010 — the depth sections that were missing from the campaign detail page: who the campaign
 * targets, which conversion events it actually produced, and the real sync history behind its numbers.
 *
 * Each one shows what the system genuinely knows and says plainly when it knows nothing — an empty
 * targeting field reads "not set", an unlinked campaign reads "no sync history", and ad-set/ad level
 * breakdowns are declared as requiring a connected platform rather than being faked.
 */

function Field({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="min-w-0 rounded-lg bg-surface-secondary px-3 py-2">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-text-muted">{label}</div>
      <div className="mt-0.5 min-w-0 break-words text-xs font-semibold text-text-primary">{value}</div>
      {hint && <div className="mt-0.5 text-[11px] text-text-muted">{hint}</div>}
    </div>
  )
}

const notSet = <span className="font-normal text-text-muted">غير محدد</span>

/** Governance fields are loosely typed (some are jsonb) — render only real scalars, never "[object Object]". */
const str = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v) : '')

/** Audience, regions and the attribution settings that decide how results are credited. */
export function CampaignAudienceTab({ campaign, locale }: { campaign: UnifiedCampaign; locale: 'ar' | 'en' }) {
  const regions = Array.isArray(campaign.regions) ? campaign.regions : null
  const audience = typeof campaign.audience === 'string' ? campaign.audience : null

  return (
    <div className="min-w-0 space-y-2">
      <div className="grid min-w-0 gap-2 lg:grid-cols-2">
        <Card density="compact">
          <CardTitle>{locale === 'ar' ? 'الجمهور والاستهداف' : 'Audience & targeting'}</CardTitle>
          <div className="mt-2 grid min-w-0 gap-1.5 sm:grid-cols-2">
            <Field label="الهدف" value={objectiveLabel(campaign.objective, locale)} />
            <Field label="الجمهور المستهدف" value={audience?.trim() ? audience : notSet} />
            <Field label="المناطق" value={regions && regions.length > 0 ? <span className="flex min-w-0 flex-wrap gap-1">{regions.map((r) => <Badge key={String(r)} tone="neutral">{String(r)}</Badge>)}</span> : notSet} />
            <Field label="مؤشر الأداء المستهدف" value={str(campaign.target_kpi) || notSet} />
          </div>
        </Card>
        <Card density="compact">
          <CardTitle>{locale === 'ar' ? 'القياس والإسناد' : 'Measurement & attribution'}</CardTitle>
          <div className="mt-2 grid min-w-0 gap-1.5 sm:grid-cols-2">
            <Field label="غرض التحويل الأساسي" value={str(campaign.primary_conversion_purpose) || notSet} />
            <Field label="نموذج الإسناد" value={str(campaign.attribution_model) || notSet} />
            <Field label="نافذة الإسناد" value={str(campaign.attribution_window) || notSet} />
          </div>
        </Card>
      </div>

      {/* Honest boundary: ad-set and ad level targeting lives inside the ad platform. */}
      <div className="flex items-start gap-2 rounded-xl border border-border bg-surface-secondary p-3 text-sm">
        <Layers size={16} className="mt-0.5 shrink-0 text-text-muted" />
        <p className="text-text-secondary">
          الاستهداف على مستوى <strong className="text-text-primary">المجموعات والإعلانات</strong> يُعرض في تبويب
          «المجموعات والإعلانات» كما تُرجعه المنصة — الهدف، استراتيجية المزايدة، الميزانية اليومية، شرائح الاستهداف وحالة مراجعة كل إعلان.
          كل صف موسوم بمصدره، ولا يُعرض أي تقدير أو بيانات مُصطنعة.
        </p>
      </div>
    </div>
  )
}

const EVENT_ICON = { high: CheckCircle2, low: AlertCircle }

/** Conversion events actually recorded, with cost per event and a mismatch warning. */
export function CampaignEventsTab({ campaign, projectId, range }: { campaign: UnifiedCampaign; projectId: string; range: Range }) {
  const ar = useUi((s) => s.locale) === 'ar'
  const q = useCampaignEvents(projectId, campaign.id, range)
  // FX-APPLY-001 — a cost per event is platform money in the REPORTING currency, never the budget's (nor a guessed «SAR»).
  const cur = useCampaignSummary(projectId, campaign.id, range).data?.currency ?? null

  if (q.isLoading) return <Skeleton className="h-48" />
  if (q.isError) {
    return <QueryFailure error={q.error} ar={ar} testId="campaign-events-failure" onRetry={() => void q.refetch()}
      fallbackTitle={ar ? 'تعذّر تحميل الأحداث.' : 'The events could not be loaded.'} />
  }

  const data = q.data
  const events = data?.events ?? []
  const purpose = data?.declared_purpose
  // The campaign declares a conversion purpose but that event never fired in this window.
  const purposeMissing = Boolean(purpose) && !events.some((e) => e.key === purpose)

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="غرض التحويل المعلن" value={purpose || notSet} />
        <Field label="نموذج الإسناد" value={data?.attribution_model || notSet} />
        <Field label="نافذة الإسناد" value={data?.attribution_window || notSet} />
      </div>

      {purposeMissing && (
        <div className="flex items-start gap-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm">
          <AlertCircle size={16} className="mt-0.5 shrink-0 text-warning" />
          <p className="text-text-secondary">
            الحملة تعلن غرض تحويل <strong className="text-text-primary">{purpose}</strong> لكن هذا الحدث لم يُسجَّل ولا مرة في الفترة المحددة — تحقق من إعداد التتبع.
          </p>
        </div>
      )}

      {events.length === 0 ? (
        <EmptyState
          title="لم يُسجَّل أي حدث تحويل في هذه الفترة"
          description="لا تُعرض أحداث بقيمة صفر. إذا كنت تتوقع أحداثًا، تحقق من ربط المنصة وإعداد التتبع."
        />
      ) : (
        <div data-testid="events-table" className="overflow-hidden rounded-2xl border border-border bg-surface">
          {/*
            TABLE-NUMERIC-ALIGNMENT-001 §58 — a consumer. The exemption said «nested expansion rows»
            and there are none: three columns, one row per event, nothing expands. The testid moves
            to the wrapper so anything addressing this block still finds it.
          */}
          <MetricTable
            head={['الحدث', 'العدد', 'التكلفة لكل حدث']}
            rows={events.map((e) => {
              const Icon = e.key === purpose ? EVENT_ICON.high : Target

              return [
                <span key="l" className="flex items-center gap-2">
                  <Icon size={14} className={e.key === purpose ? 'text-success' : 'text-text-muted'} />
                  <span className="font-semibold text-text-primary">{e.label_ar}</span>
                  {e.key === purpose && <Badge tone="success">الغرض المعلن</Badge>}
                </span>,
                <Num key="c">{num(e.count)}</Num>,
                <Num key="p">{e.cost_per !== null ? moneyExact(e.cost_per, cur ?? null) : '—'}</Num>,
              ]
            })}
          />
        </div>
      )}
    </div>
  )
}

/**
 * The icon per status. The WORD and the COLOUR come from `syncStatusMeaning` — INTEG-RUNTIME §8.
 *
 * This file used to own all three, and so did `PlatformIntegrationsPanel`, which is how the same run
 * could be amber here and grey there. Only the icon is local now, because only the icon is this
 * layout's business.
 */
const SYNC_ICON: Record<string, typeof CheckCircle2> = {
  success: CheckCircle2,
  no_data: MinusCircle,
  partial_mapping: AlertCircle,
  failed: XCircle,
  running: Clock,
  awaiting_assignment: AlertCircle,
}

const TONE_TEXT: Record<string, string> = {
  danger: 'text-danger',
  success: 'text-success',
  warning: 'text-warning',
  neutral: 'text-text-muted',
}

const TRIGGER_LABEL: Record<string, { ar: string; en: string }> = {
  automatic: { ar: 'تلقائية', en: 'Automatic' },
  manual: { ar: 'يدوية', en: 'Manual' },
  backfill: { ar: 'سحب تاريخي', en: 'Backfill' },
}

/** «—» for a count nobody took, the number for a count of zero. The two are not the same claim. */
function count(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : num(value)
}

function duration(seconds: number | null, ar: boolean): string {
  if (seconds === null) return '—'
  if (seconds < 60) return ar ? `${num(seconds)} ث` : `${num(seconds)}s`

  const minutes = Math.floor(seconds / 60)

  return ar ? `${num(minutes)} د ${num(seconds % 60)} ث` : `${num(minutes)}m ${num(seconds % 60)}s`
}

/** The real sync history for the accounts feeding this campaign — failures included, not hidden. */
export function CampaignSyncLogTab({ campaign, projectId }: { campaign: UnifiedCampaign; projectId: string }) {
  const ar = useUi((s) => s.locale) === 'ar'
  const q = useCampaignSyncLog(projectId, campaign.id)

  if (q.isLoading) return <Skeleton className="h-48" />
  if (q.isError) {
    return <QueryFailure error={q.error} ar={ar} testId="campaign-sync-log-failure" onRetry={() => void q.refetch()}
      fallbackTitle={ar ? 'تعذّر تحميل سجل المزامنة.' : 'The sync log could not be loaded.'} />
  }

  const { linked_accounts: accounts = 0, runs = [] } = q.data ?? {}

  if (accounts === 0) {
    return (
      <EmptyState
        title="لا يوجد سجل مزامنة"
        description="هذه الحملة غير مرتبطة بأي حساب إعلاني، لذلك لا توجد عمليات مزامنة تخصها. اربطها من تبويب «المنصات»."
      />
    )
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-text-secondary">
        <span className="tnum font-semibold text-text-primary">{accounts}</span> حساب إعلاني يغذّي هذه الحملة —
        آخر <span className="tnum font-semibold text-text-primary">{runs.length}</span> عملية مزامنة:
      </p>

      {runs.length === 0 ? (
        <EmptyState title="لم تُنفَّذ أي مزامنة بعد" description="الحساب مرتبط لكن لم تُسجَّل عملية مزامنة واحدة حتى الآن." />
      ) : (
        <ul data-testid="sync-log" className="space-y-2">
          {runs.map((r) => {
            const meaning = syncStatusMeaning(r.status)
            const Icon = SYNC_ICON[r.status] ?? Clock
            const trigger = TRIGGER_LABEL[r.trigger] ?? { ar: r.trigger, en: r.trigger }

            return (
              <li key={r.id} data-testid="sync-log-row" data-status={r.status} className="rounded-xl border border-border bg-surface p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-2">
                    <Icon size={15} className={TONE_TEXT[meaning.tone]} />
                    <span className="font-semibold text-text-primary">{r.provider}</span>
                    <Badge tone={meaning.tone}>{ar ? meaning.ar : meaning.en}</Badge>
                    <Badge tone="neutral">{ar ? trigger.ar : trigger.en}</Badge>
                    {/*
                      * §8 — «٤٨ محاولة متطابقة» instead of forty-eight identical rows.
                      *
                      * Every run is still recorded. Saying the same answer once, with a count and a
                      * since, is what keeps the row that IS different visible.
                      */}
                    {r.repeats > 1 && (
                      <Badge tone="neutral" data-testid="sync-log-repeats">
                        {ar ? `${num(r.repeats)} محاولة متطابقة` : `${num(r.repeats)} identical attempts`}
                      </Badge>
                    )}
                  </span>
                  <span className="tnum text-xs text-text-muted">
                    <PeriodText from={r.window_start} to={r.window_end} />
                  </span>
                </div>

                {/* What the status MEANS, in the reader's own language — not left to be inferred. */}
                {(ar ? meaning.hint_ar : meaning.hint_en) && (
                  <p className="mt-1 text-xs text-text-secondary">{ar ? meaning.hint_ar : meaning.hint_en}</p>
                )}

                <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-muted">
                  <span>
                    {r.repeats > 1 ? (ar ? 'منذ' : 'Since') : (ar ? 'بدأت' : 'Started')}:{' '}
                    <span className="tnum">
                      {(r.repeats > 1 ? r.repeats_since : r.started_at) === null
                        ? '—'
                        : fmtDateTime((r.repeats > 1 ? r.repeats_since : r.started_at) as string)}
                    </span>
                  </span>
                  <span>{ar ? 'المدة' : 'Duration'}: <span className="tnum">{duration(r.duration_seconds, ar)}</span></span>
                  <span>{ar ? 'صفوف من المنصة' : 'Rows from the platform'}: <span className="tnum">{count(r.provider_rows)}</span></span>
                  <span>{ar ? 'قياسات محفوظة' : 'Metrics imported'}: <span className="tnum">{num(r.metrics_imported)}</span></span>
                  {r.attempts > 1 && <span>{ar ? 'محاولات' : 'Attempts'}: <span className="tnum">{r.attempts}</span></span>}
                </div>

                {/*
                  * INTEG-RUNTIME §9 — the provider's own words belong behind a disclosure.
                  *
                  * This was a red English paragraph on the face of every failed row. On an Arabic
                  * screen it is unreadable to the person it is aimed at and alarming to the person it
                  * is not, and it says nothing the badge above has not already said. The detail is
                  * kept — an operator needs it verbatim — and it is one click away.
                  */}
                {r.error && (
                  <details className="mt-2">
                    <summary className="cursor-pointer text-xs text-text-secondary">
                      {ar ? 'تفاصيل تقنية' : 'Technical detail'}
                    </summary>
                    <p data-testid="sync-log-detail" className="mt-1 rounded-lg bg-surface-secondary p-2 text-xs text-text-secondary" dir="ltr">{r.error}</p>
                  </details>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
