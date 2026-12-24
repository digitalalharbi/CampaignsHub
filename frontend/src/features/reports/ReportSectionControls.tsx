import { useState } from 'react'
import { Ga4VisibilityControl } from '@/features/analytics/ga4/Ga4VisibilityBar'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Eye, EyeOff } from 'lucide-react'
import { Switch } from '@/components/ui/Switch'
import { Skeleton } from '@/components/ui/States'
import { toApiError } from '@/lib/api/client'
import { useUi } from '@/stores/ui'
import { providerLabel } from '@/features/campaigns/labels'
import { fmtDate } from '@/lib/datetime'
import { KeptCopyNote } from './ReportVersionHistory'
import {
  getReportSections,
  getShareSections,
  listShares,
  scopeOptions,
  updateShareSections,
  type BusinessStreamDefinition,
  type GenericNameKind,
  type ShareSectionsState,
  listScopeTemplates,
  updateReportSections,
  updateTemplateSections,
  type ReportSectionsState,
  type ResolvedSectionRow,
  type SectionReason,
} from './api'
import { CompositionTree, VIEW_KEYS, withView, type ViewKey, type ViewState } from './CompositionTree'
import { useSiteStoreChoice } from './SiteStoreConfirm'
import { AutoComposePanel, GenericNameSwitches } from './ReportComposeControls'
import { ChoiceSelect } from '@/components/ui/Select'

/**
 * REPORT-SECTION-MODEL-001 — the operator's section switches for one report, with a preview.
 *
 * One compact row per section, the optional breakdowns under their own heading, and beside them the
 * section set a client will actually get — which is the server's resolution, not this component's
 * guess: a switched-on section can still be absent because the platforms or the objective cannot
 * produce it, or because this period has no figures for it, and the preview says which.
 *
 * Saving is immediate and server-checked. An operator without `reports.manage` gets the server's
 * refusal shown under the switches; hiding the UI would not be the control, the API is.
 */

const REASON: Record<SectionReason, { ar: string; en: string }> = {
  disabled_by_operator: { ar: 'مُطفأ', en: 'Off' },
  unsupported_by_provider_or_objective: { ar: 'غير مدعوم للمنصات أو الهدف', en: 'Not supported for these platforms or objective' },
  data_unavailable: { ar: 'لا بيانات في هذه الفترة', en: 'No data in this period' },
}

export function ReportSectionControls({ projectId, reportId }: { projectId: string; reportId: string }) {
  const ar = useUi((s) => s.locale) === 'ar'
  const qc = useQueryClient()
  const key = ['report-sections', projectId, reportId]
  const state = useQuery({ queryKey: key, queryFn: () => getReportSections(projectId, reportId) })
  const templates = useQuery({ queryKey: ['report-scope-templates', projectId], queryFn: () => listScopeTemplates(projectId), retry: false })
  const [error, setError] = useState<string | null>(null)
  const [templateId, setTemplateId] = useState('')
  /*
   * Coordinator decision — one list, two levels. The report's switches, or one link's: the same
   * registry rows, where a link can only switch OFF what the report shows and says «hidden by the
   * report» for the rest. An executive link with no drill-down is a link-level choice.
   */
  const [level, setLevel] = useState('')
  const shares = useQuery({ queryKey: ['report-shares', projectId, reportId], queryFn: () => listShares(projectId, reportId), retry: false })
  const linkKey = ['share-sections', projectId, reportId, level]
  const link = useQuery({ queryKey: linkKey, queryFn: () => getShareSections(projectId, reportId, level), enabled: level !== '' })
  const toggleLink = useMutation({
    mutationFn: ({ section, on, money, views, names, ga4 }: { section?: string; on?: boolean; money?: { hide_spend?: boolean; hide_revenue?: boolean }; views?: string[] | null; names?: GenericNameKind[]; ga4?: string[] }) =>
      ga4 !== undefined
        ? updateShareSections(projectId, reportId, level, {}, {}, undefined, undefined, ga4)
        : names !== undefined
        ? updateShareSections(projectId, reportId, level, {}, {}, undefined, names)
        : views === undefined
        ? updateShareSections(projectId, reportId, level, section === undefined ? {} : { [section]: on ?? false }, money ?? {})
        : updateShareSections(projectId, reportId, level, {}, {}, views),
    onSuccess: (next: ShareSectionsState) => {
      setError(null)
      qc.setQueryData(linkKey, next)
    },
    onError: (e: unknown) => setError(toApiError(e).message),
  })

  const onSaved = (next: ReportSectionsState) => {
    setError(null)
    qc.setQueryData(key, next)
  }
  const onFailed = (e: unknown) => setError(toApiError(e).message)

  const toggle = useMutation({
    mutationFn: ({ section, on }: { section: string; on: boolean }) => updateReportSections(projectId, reportId, { sections: { [section]: on } }),
    onSuccess: onSaved,
    onError: onFailed,
  })
  // REPORT-COMPOSITION-CONTROL-001 — the report's main sections, saved like a switch.
  const setViews = useMutation({
    mutationFn: (views: string[] | null) => updateReportSections(projectId, reportId, { views }),
    onSuccess: onSaved,
    onError: onFailed,
  })
  // REPORT-GENERIC-LABELS-001 — saved like any other switch.
  // GA4-VISIBILITY-001 — the store / GA4 elements, one list per report and one per link.
  const setGa4 = useMutation({
    mutationFn: (ga4_hidden: string[]) => updateReportSections(projectId, reportId, { ga4_hidden }),
    onSuccess: onSaved,
    onError: onFailed,
  })
  const setNames = useMutation({
    mutationFn: (generic_names: GenericNameKind[]) => updateReportSections(projectId, reportId, { generic_names }),
    onSuccess: onSaved,
    onError: onFailed,
  })
  const fromTemplate = useMutation({
    mutationFn: (id: string) => updateReportSections(projectId, reportId, { template_id: id }),
    onSuccess: onSaved,
    onError: onFailed,
  })
  const toTemplate = useMutation({
    mutationFn: (id: string) => updateTemplateSections(projectId, id, state.data?.effective ?? {}),
    onSuccess: () => setError(null),
    onError: onFailed,
  })

  const bindSiteStore = useSiteStoreChoice(ar)
  if (state.isLoading) return <Skeleton className="h-64 w-full" />
  if (!state.data) {
    return <p className="text-sm text-text-secondary">{ar ? 'تعذّر تحميل أقسام التقرير.' : 'The report sections could not be loaded.'}</p>
  }

  const onLink = level !== ''
  const linkData = onLink ? link.data : undefined
  const { effective } = state.data
  const resolved = linkData?.resolved ?? state.data.resolved
  const judged = linkData?.availability_judged ?? state.data.availability_judged
  const linkState = Object.fromEntries((linkData?.sections ?? []).map((r) => [r.key, r.state]))
  // The rows are always the registry list; only the preview follows the chosen level.
  const rows = state.data.resolved
  const busy = toggle.isPending || fromTemplate.isPending || setViews.isPending || setNames.isPending
  const title = (r: ResolvedSectionRow) => (ar ? r.title_ar : r.title_en)
  const byKey = Object.fromEntries(rows.map((r) => [r.key, r]))

  /*
   * REPORT-COMPOSITION-CONTROL-001 — the two levels. On the report, a main section is on unless the
   * report narrowed it; on a link, a section the report closed is fixed («hidden by the report») and
   * the rest are the link's own narrowing.
   */
  const reportViews: string[] = state.data.views ?? [...VIEW_KEYS]
  const offersViews = onLink ? (linkData?.offers_views ?? false) : (state.data.offers_views ?? false)
  const linkViews: string[] = linkData?.effective_views ?? reportViews
  const viewState = (v: ViewKey): ViewState => {
    if (!onLink) return reportViews.includes(v) ? 'on' : 'off'
    if (!(linkData?.report_views ?? [...VIEW_KEYS]).includes(v)) return 'locked_off'

    return linkViews.includes(v) ? 'on' : 'off'
  }
  const applyView = (v: ViewKey, on: boolean, keepRival: boolean) => {
    const current = onLink ? linkViews : reportViews
    // SITE-OR-STORE-001 — the website and the store are one choice: the other one leaves when this one comes on, unless the person
    // chose both on SITE-AND-STORE-001's confirm step.
    const next = withView(current as ViewKey[], v, on, keepRival)
    const ceiling = onLink ? (linkData?.report_views ?? [...VIEW_KEYS]) : [...VIEW_KEYS]
    const body = ceiling.every((k) => next.includes(k as ViewKey)) ? null : next
    if (onLink) toggleLink.mutate({ views: body })
    else setViews.mutate(body)
  }
  const [onView, siteStoreDialog] = bindSiteStore((v) => viewState(v) === 'on', applyView)

  // REPORT-PART-SWITCHES-001 — a card follows its section: with the section off its switch waits, and keeps its own choice.
  const isOn = (key: string): boolean => {
    const own = onLink ? linkState[key] === 'shown' : (effective[key] ?? false)
    const parent = byKey[key]?.parent

    return own && (!parent || isOn(parent))
  }
  const waiting = (r: ResolvedSectionRow) => !!r.parent && !isOn(r.parent)
  // STORE-SOURCE-BOARD-001 — the sources board replaced these two; they are drawn only without it, and the switch says so.
  const replaced = (r: ResolvedSectionRow) => (r.key === 'store_attribution' || r.key === 'store_match') && isOn('store_trail')

  const control = (r: ResolvedSectionRow) => (
    <span className="flex shrink-0 items-center gap-2">
      {replaced(r) && (
        <span data-testid={`section-replaced-${r.key}`} className="text-[11px] font-normal text-text-muted">{ar ? 'ضمن «مصادر الطلبات»' : 'Inside «Order sources»'}</span>
      )}
      {!onLink && effective[r.key] && !r.visible && r.reason && r.reason !== 'disabled_by_operator' && (
        <span data-testid={`section-reason-${r.key}`} className="text-[11px] text-text-muted">
          {ar ? REASON[r.reason].ar : REASON[r.reason].en}
        </span>
      )}
      {onLink && linkState[r.key] === 'hidden_by_report' ? (
        <span data-testid={`section-link-hidden-by-report-${r.key}`} className="text-[11px] text-text-muted">
          {ar ? 'مخفي في التقرير' : 'Hidden by the report'}
        </span>
      ) : (
        <Switch
          id={`section-toggle-${r.key}`}
          testId={`section-toggle-${r.key}`}
          checked={onLink ? linkState[r.key] === 'shown' : (effective[r.key] ?? false)}
          disabled={waiting(r) || (onLink ? toggleLink.isPending || !linkData : busy)}
          onCheckedChange={(on) => (onLink ? toggleLink.mutate({ section: r.key, on }) : toggle.mutate({ section: r.key, on }))}
        />
      )}
    </span>
  )

  return (
    <div className="grid gap-4 md:grid-cols-[1fr_15rem]" data-testid="report-section-controls">
      {siteStoreDialog}
      <div>
        {(shares.data?.length ?? 0) > 0 && (
          <label className="mb-2 flex items-center gap-2 text-xs text-text-secondary">
            {ar ? 'المستوى' : 'Level'}
            <ChoiceSelect
              value={level}
              onChange={(e) => setLevel(e.target.value)}
              data-testid="section-level"
              className="rounded-lg border border-border bg-surface px-2 py-1 text-xs"
            >
              <option value="">{ar ? 'التقرير' : 'The report'}</option>
              {(shares.data ?? []).filter((sh) => sh.active).map((sh, i) => (
                <option key={sh.id} value={sh.id}>
                  {(ar ? 'رابط ' : 'Link ') + (i + 1) + (sh.created_at ? ` · ${fmtDate(sh.created_at)}` : '')}
                </option>
              ))}
            </ChoiceSelect>
          </label>
        )}
        {onLink && (
          <p className="mb-1 text-[11px] text-text-muted">
            {ar ? 'يمكن للرابط إخفاء أقسام يعرضها التقرير فقط، لا إظهار ما يخفيه.' : 'A link can only hide sections the report shows — never show what it hides.'}
          </p>
        )}
        {/* REPORT-AUTO-COMPOSE-001 — closed until opened, saved only on Apply, and it writes the switches below. */}
        <AutoComposePanel
          key={level}
          projectId={projectId}
          reportId={reportId}
          shareId={onLink ? level : undefined}
          ar={ar}
          onChanged={() => {
            void qc.invalidateQueries({ queryKey: key })
            void qc.invalidateQueries({ queryKey: linkKey })
            void qc.invalidateQueries({ queryKey: ['report-auto-compose', projectId, reportId, level] })
          }}
        />
        <CompositionTree
          testid="section"
          rows={rows}
          ar={ar}
          offersViews={offersViews}
          viewState={viewState}
          onView={onView}
          viewDisabled={onLink ? toggleLink.isPending || !linkData : busy}
          control={(row) => control(byKey[row.key])}
        />
        {/*
          CLIENT-LIVE-LINK-SAFETY-001 — the financial figures this link shows, switchable after it was
          sent. Enforced on the payload (`HiddenMoney`): spend takes every cost-per, ROAS and budget
          pacing with it; revenue takes ROAS with it.
        */}
        {onLink && linkData && (
          <>
            <p className="mt-4 mb-1 text-xs font-bold text-text-muted">{ar ? 'الأرقام المالية في الرابط' : 'Financial figures on this link'}</p>
            <ul className="divide-y divide-border" data-testid="section-link-money">
              {([
                ['hide_spend', ar ? 'الإنفاق والتكاليف ومعدل العائد' : 'Spend, costs and return on spend'],
                ['hide_revenue', ar ? 'الإيراد' : 'Revenue'],
              ] as const).map(([flag, label]) => (
                <li key={flag} className="flex items-center justify-between gap-3 py-1.5">
                  <span className="text-sm font-semibold text-text-primary">{label}</span>
                  <Switch
                    id={`section-link-${flag}`}
                    testId={`section-link-${flag}`}
                    checked={!(linkData[flag] ?? false)}
                    disabled={toggleLink.isPending}
                    onCheckedChange={(on) => toggleLink.mutate({ money: { [flag]: !on } })}
                  />
                </li>
              ))}
            </ul>
          </>
        )}
        <GenericNameSwitches
          ar={ar}
          chosen={(onLink ? linkData?.generic_names : state.data.generic_names) ?? []}
          lockedByReport={onLink ? linkData?.generic_names_of_report : undefined}
          disabled={onLink ? toggleLink.isPending || !linkData : busy}
          onChange={(next) => (onLink ? toggleLink.mutate({ names: next }) : setNames.mutate(next))}
        />
        {(effective.ga4_overview || effective.ga4_attribution || effective.ga4_gap_reasons || effective.ga4_pulse) && (
          <div data-testid="ga4-visibility-section" className="mt-3 rounded-xl border border-border p-3">
            <p className="mb-2 text-xs font-bold text-text-primary">{ar ? 'الموقع' : 'Website'}</p>
            <Ga4VisibilityControl
              ar={ar}
              hidden={(onLink ? linkData?.ga4_hidden : state.data.ga4_hidden) ?? []}
              onChange={(next) => (onLink ? toggleLink.mutate({ ga4: next }) : setGa4.mutate(next))}
              testId="report-ga4-visibility"
            />
          </div>
        )}
        {!onLink && effective.advanced_segmentation && (
          <StreamsEditor projectId={projectId} reportId={reportId} saved={state.data.streams ?? []} ar={ar} onSaved={onSaved} onFailed={onFailed} />
        )}

        {!onLink && (templates.data?.templates.length ?? 0) > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-3 text-xs">
            <ChoiceSelect
              value={templateId}
              onChange={(e) => setTemplateId(e.target.value)}
              data-testid="section-template-select"
              className="rounded-lg border border-border bg-surface px-2 py-1.5 text-xs"
            >
              <option value="">{ar ? 'قالب…' : 'Template…'}</option>
              {templates.data?.templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </ChoiceSelect>
            <button
              type="button"
              disabled={!templateId || busy}
              onClick={() => fromTemplate.mutate(templateId)}
              data-testid="section-template-apply"
              className="rounded-lg border border-border px-2 py-1.5 font-semibold text-text-secondary hover:bg-surface-hover disabled:opacity-50"
            >
              {ar ? 'تطبيق أقسام القالب' : 'Use template sections'}
            </button>
            <button
              type="button"
              disabled={!templateId || toTemplate.isPending}
              onClick={() => toTemplate.mutate(templateId)}
              data-testid="section-template-save"
              className="rounded-lg border border-border px-2 py-1.5 font-semibold text-text-secondary hover:bg-surface-hover disabled:opacity-50"
            >
              {ar ? 'حفظها في القالب' : 'Save to template'}
            </button>
          </div>
        )}

        {error && <p role="alert" data-testid="section-controls-error" className="mt-3 text-xs text-danger">{error}</p>}
      </div>

      <aside data-testid="section-preview" className="rounded-2xl border border-border bg-surface-secondary p-3">
        <p className="mb-2 text-xs font-bold text-text-primary">{ar ? 'ما سيراه العميل' : 'What the client sees'}</p>
        <ol className="space-y-1">
          {resolved.map((r) => (
            <li
              key={r.key}
              data-testid={`section-preview-${r.key}`}
              data-visible={r.visible ? 'true' : 'false'}
              className={`flex items-center gap-1.5 text-xs ${r.visible ? 'text-text-primary' : 'text-text-muted line-through'}`}
            >
              {r.visible ? <Eye size={12} aria-hidden /> : <EyeOff size={12} aria-hidden />}
              {title(r)}
            </li>
          ))}
        </ol>
        {!judged && (
          <p className="mt-2 text-[11px] text-text-muted">
            {ar ? 'توفّر البيانات يُفحص عند فتح العميل للرابط.' : 'Whether each section has data is checked when the client opens the link.'}
          </p>
        )}
      </aside>
    </div>
  )
}

/** Neutral labels an operator can start from; any other label may be typed. */
const STREAM_PRESETS = ['التوعية في الفروع', 'المبيعات عبر الإنترنت', 'الاستحواذ', 'إعادة الاستهداف']

/**
 * REPORT-SECTION-STREAMS-001 — the operator names the business streams and maps platforms or ad
 * accounts to them. Campaigns are deliberately not offered: a stream divides the client's business,
 * it does not publish how the buying was arranged.
 */
function StreamsEditor({
  projectId,
  reportId,
  saved,
  ar,
  onSaved,
  onFailed,
}: {
  projectId: string
  reportId: string
  saved: BusinessStreamDefinition[]
  ar: boolean
  onSaved: (next: ReportSectionsState) => void
  onFailed: (e: unknown) => void
}) {
  const options = useQuery({ queryKey: ['report-scope-options', projectId], queryFn: () => scopeOptions(projectId), retry: false })
  const [draft, setDraft] = useState<BusinessStreamDefinition[] | null>(null)
  const streams = draft ?? saved
  const save = useMutation({
    mutationFn: () => updateReportSections(projectId, reportId, { streams: streams.filter((s) => s.label.trim() !== '') }),
    onSuccess: (next) => {
      setDraft(null)
      onSaved(next)
    },
    onError: onFailed,
  })

  const change = (i: number, next: Partial<BusinessStreamDefinition>) =>
    setDraft(streams.map((s, j) => (j === i ? { ...s, ...next } : s)))
  const flip = (list: string[], value: string) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value])

  return (
    <div data-testid="streams-editor" className="mt-3 rounded-xl border border-border p-3">
      <p className="text-xs font-bold text-text-primary">{ar ? 'مسارات العمل' : 'Business streams'}</p>
      <p className="mb-2 text-[11px] text-text-muted">
        {ar ? 'أسماء محايدة تحدّدها أنت، وتُربط بالمنصات أو الحسابات الإعلانية — لا بالحملات.' : 'Neutral names you choose, mapped to platforms or ad accounts — never campaigns.'}
      </p>
      <datalist id={`stream-presets-${reportId}`}>
        {STREAM_PRESETS.map((p) => <option key={p} value={p} />)}
      </datalist>
      <ul className="space-y-3">
        {streams.map((stream, i) => (
          <li key={i} data-testid={`stream-${i}`} className="rounded-lg bg-surface-secondary p-2">
            <div className="flex gap-2">
              <input
                value={stream.label}
                list={`stream-presets-${reportId}`}
                maxLength={60}
                onChange={(e) => change(i, { label: e.target.value })}
                placeholder={ar ? 'اسم المسار' : 'Stream name'}
                data-testid={`stream-label-${i}`}
                className="min-w-0 flex-1 rounded-lg border border-border bg-surface px-2 py-1 text-xs"
              />
              <button type="button" onClick={() => setDraft(streams.filter((_, j) => j !== i))} className="text-xs text-text-muted hover:text-danger">
                {ar ? 'حذف' : 'Remove'}
              </button>
            </div>
            <div className="mt-2 flex flex-wrap gap-1">
              {(options.data?.providers ?? []).map((p) => (
                <button
                  key={p}
                  type="button"
                  aria-pressed={stream.providers.includes(p)}
                  data-testid={`stream-${i}-provider-${p}`}
                  onClick={() => change(i, { providers: flip(stream.providers, p) })}
                  className={`rounded-md border px-2 py-0.5 text-[11px] ${stream.providers.includes(p) ? 'border-brand-600 bg-brand-600 text-white' : 'border-border text-text-secondary'}`}
                >
                  {providerLabel(p, ar ? 'ar' : 'en')}
                </button>
              ))}
              {(options.data?.accounts ?? []).map((a) => (
                <button
                  key={a.id}
                  type="button"
                  aria-pressed={stream.account_ids.includes(a.id)}
                  onClick={() => change(i, { account_ids: flip(stream.account_ids, a.id) })}
                  className={`rounded-md border px-2 py-0.5 text-[11px] ${stream.account_ids.includes(a.id) ? 'border-brand-600 bg-brand-600 text-white' : 'border-border text-text-secondary'}`}
                >
                  {a.name}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex gap-2">
        <button
          type="button"
          disabled={streams.length >= 8}
          onClick={() => setDraft([...streams, { label: '', providers: [], account_ids: [] }])}
          data-testid="stream-add"
          className="rounded-lg border border-border px-2 py-1 text-xs font-semibold text-text-secondary hover:bg-surface-hover disabled:opacity-50"
        >
          {ar ? 'إضافة مسار' : 'Add stream'}
        </button>
        <button
          type="button"
          disabled={draft === null || save.isPending}
          onClick={() => save.mutate()}
          data-testid="stream-save"
          className="rounded-lg bg-brand-600 px-2 py-1 text-xs font-semibold text-white disabled:opacity-50"
        >
          {ar ? 'حفظ المسارات' : 'Save streams'}
        </button>
      </div>
      {/* A changed stream rebuilds a stored report; the other switches on this panel do not. */}
      <KeptCopyNote className="mt-2" />
    </div>
  )
}
