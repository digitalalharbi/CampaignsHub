import { ReportIdentityCards, type IdentityNames } from './ReportIdentityCards'
import { useProjectFromUrl } from '@/features/projects/useProjectFromUrl'
import { ColumnPicker } from './ColumnPicker'
import { DETAIL_LEVELS, formOf, levelSections, type DetailLevelKey } from './reportSetupCatalog'
import { StatCard } from '@/components/ui/StatCard'
import { PageIntro } from '@/components/ui/PageIntro'
import { useEffect, useMemo, useState } from 'react'
import { providerLabel } from '@/features/campaigns/labels'
import { canonicalPlatform } from '@/lib/platforms'
import { fmtDate, fmtDateTime } from '@/lib/datetime'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Check, Copy, CopyPlus, Download, FileText, Layers, LayoutGrid, Link2, ListChecks, Loader2, Pencil, Plus, RefreshCw, Rows3, Send, Share2, SlidersHorizontal, Trash2, Type } from 'lucide-react'
import { productName } from '@/lib/brand'
import { ShareAnalyticsStrip } from './ShareAnalyticsStrip'
import { ShareEditDialog } from './ShareEditDialog'
import {
  createReport,
  projectReportIdentity,
  updateReportNames,
  listReportSections,
  updateReportScope,
  getReportScope,
  type ReportScopeShape,
  createShare,
  deleteReport,
  downloadUrl,
  exportReport,
  setReportPdfBreakdowns,
  getReport,
  listReports,
  listShares,
  regenerateReport,
  renewShare,
  revokeShare,
  pauseShare,
  convertShare,
  startDuplicate,
  getReportDraft,
  saveReportDraft,
  publishReportDraft,
  previewReportDraft,
  getCurrentShareLink,
  renameReport,
  resumeShare,
  shareLogs,
} from './api'
import type { CreatedShare, GenericNameKind, ReportDetail, ReportEditorState, ReportFormat, ReportRow, SharePreferences, ShareRow } from './api'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { Modal } from '@/components/ui/Modal'
import { DateRangeField } from '@/components/ui/DateRangeField'
import { DateField } from '@/components/ui/DateField'
import { usePeriod } from '@/lib/period/usePeriod'
import { Skeleton } from '@/components/ui/States'
import { ErrorSummary, SelectField, type FieldError } from '@/components/forms'
import { exportFailureCopy, exportStaleCopy } from './exportFailureCopy'
import { optionLabel } from '@/components/forms/types'
import { toApiError } from '@/lib/api/client'
import { useTaxonomyOptions } from '@/features/taxonomy/taxonomyApi'
import { SchedulesPanel } from './SchedulesPanel'
import { LiveLinkBuilder } from './LiveLinkBuilder'
import { ReportObjectiveChips, ReportScopePicker } from './ReportScopePicker'
import { GenericNameChoices } from './ReportComposeControls'
import { ReportSectionControls } from './ReportSectionControls'
import { AttributionWindowControl } from './AttributionWindowControl'
import {
  ShareCreativeControls,
  creativeSharingBody,
  defaultCreativeSharing,
  type CreativeSharing,
} from './ShareCreativeControls'
import { ProvenanceBadge, type Provenance } from '@/features/analytics/components'
import { InteractiveReport } from './InteractiveReport'
import { AnnotationsPanel } from './AnnotationsPanel'
import { KeptCopyNote, ReportVersionHistory } from './ReportVersionHistory'
import { AttentionDecisionsPanel } from './AttentionDecisionsPanel'
import { useProject } from '@/stores/project'
import { useClientProjectAutoSelect } from '@/features/agency/clientProject'
import { ProjectChooser } from '@/features/projects/ProjectChooser'
import { FilterBar, FilterSearch, FilterSelect } from '@/components/ui/FilterBar'
import { useUi } from '@/stores/ui'
import { reports as countedReports } from '@/lib/counted'
import { LivePerformanceNotice } from '@/features/disclaimers/PerformanceNotice'
import { promptDialog } from '@/stores/dialogs'
import { PeriodText } from '@/components/ui/PeriodText'
import { ChoiceSelect } from '@/components/ui/Select'
import { Num } from '@/components/ui/Num'

const STATUS_STYLE: Record<string, string> = {
  completed: 'bg-[var(--positive-background)] text-success',
  processing: 'bg-[var(--info-background)] text-info',
  failed: 'bg-[var(--negative-background)] text-danger',
  draft: 'bg-surface-secondary text-text-secondary',
}
const STATUS_LABEL: Record<string, { ar: string; en: string }> = {
  completed: { ar: 'مكتمل', en: 'Completed' },
  processing: { ar: 'قيد المعالجة', en: 'Processing' },
  failed: { ar: 'فشل', en: 'Failed' },
  draft: { ar: 'مسودة', en: 'Draft' },
}


/**
 * The reader's language (APP-100).
 *
 * This page was written Arabic-only, so choosing English flipped `dir` and left every heading,
 * column, button title and dialog in Arabic. Each component below is its own function, so each
 * reads the locale rather than threading a prop through six levels.
 */
const useAr = () => useUi((u) => u.locale) === 'ar'

/** A report status in the reader's language; an unknown code reads as itself rather than blank. */
const statusLabel = (code: string, ar: boolean) =>
  STATUS_LABEL[code] ? (ar ? STATUS_LABEL[code].ar : STATUS_LABEL[code].en) : code

export function ReportsPage() {
  const ar = useAr()
  /* EMAIL-DIGESTS-OPERATIONAL-001 — a button in an email carries `?project=`; it is chosen on arrival. */
  useProjectFromUrl()
  const { currentProjectId } = useProject()
  // CONS-CLIENT-PROJECT — a client chosen in the sidebar brings its project with it.
  useClientProjectAutoSelect()
  const locale = useUi((s) => s.locale)
  const qc = useQueryClient()
  // Report-type labels come from the taxonomy engine (report.type) — no hardcoded type array.
  const reportTypes = useTaxonomyOptions('report.type')
  const typeLabel = (value: string) => {
    const opt = reportTypes.options.find((o) => o.value === value)
    return opt ? optionLabel(opt, locale) : value
  }
  const [status, setStatus] = useState('')
  const [search, setSearch] = useState('')
  const [builderOpen, setBuilderOpen] = useState(false)
  const [previewId, setPreviewId] = useState<string | null>(null)
  // NASEL 2026-10-29 — deletion is confirmed in a dialog that names the reports and says their links stop; several at once, one confirmation.
  const [picked, setPicked] = useState<string[]>([])
  const [confirmDelete, setConfirmDelete] = useState<Array<{ id: string; name: string }> | null>(null)
  const [deleting, setDeleting] = useState(false)
  /*
   * Editing the scope of a report that already exists (§14.5).
   *
   * Deliberately an edit rather than «create a narrowed copy»: a link already with the client keeps
   * working and starts telling the truth. A second report would leave the first one live, unchanged
   * and wrong, with the client holding it and no sign that anything had moved.
   */
  const [scopeId, setScopeId] = useState<string | null>(null)
  const [namesId, setNamesId] = useState<string | null>(null)
  const [sectionsId, setSectionsId] = useState<string | null>(null)
  const [shareId, setShareId] = useState<string | null>(null)
  /* REPORT-SEND-HONEST-001 — no mail path exists here, so the row explains that instead of collecting addresses. */
  const [sendNotice, setSendNotice] = useState<{ id: string; name: string; shareable: boolean } | null>(null)
  // REPORT-SNAPSHOT-PROTECT-001 — replacing a stored copy is asked for; the copy stays in the report's history.
  const [regenAsk, setRegenAsk] = useState<{ id: string; name: string } | null>(null)
  const [liveOpen, setLiveOpen] = useState(false)
  const [view, setView] = useState<'table' | 'cards'>('table')
  const [typeFilter, setTypeFilter] = useState('')
  // REPORT-SCHEDULING: saved documents vs the schedules that produce them.
  const [section, setSection] = useState<'documents' | 'schedules'>('documents')

  const params = new URLSearchParams()
  if (status) params.set('status', status)
  if (search) params.set('search', search)

  const list = useQuery({
    queryKey: ['reports', currentProjectId, status, search],
    queryFn: () => listReports(currentProjectId!, params.toString()),
    enabled: Boolean(currentProjectId),
    /*
     * REPORT-EXPORT-FUNCTIONAL-001 — an EXPORT in flight is a reason to keep looking, too.
     *
     * This watched reports only. Clicking «PDF» dispatches a queue job that renders through a real
     * browser — seconds, not milliseconds — and the only refresh was a single `setTimeout` 1.5s
     * after the click. The export was still `processing` then, so the table redrew the same button
     * and never looked again: a SUCCESSFUL export stayed invisible until somebody reloaded the page,
     * and a failed one stayed invisible for good. «Nothing happened» was the interface, not the job.
     */
    refetchInterval: (q) =>
      q.state.data?.reports.some(
        (r) => r.status === 'processing' || r.exports.some((e) => e.status === 'processing'),
      )
        ? 2500
        : false,
  })

  const invalidate = () => qc.invalidateQueries({ queryKey: ['reports', currentProjectId] })
  const regen = useMutation({ meta: { feedback: 'none' }, mutationFn: (id: string) => regenerateReport(currentProjectId!, id), onSuccess: invalidate })
  /* REPORT-LIFECYCLE-MENU-001 — rename in place; duplicate to an independent report. Neither touches the original's link. */
  const rename = useMutation({ mutationFn: ({ id, name }: { id: string; name: string }) => renameReport(currentProjectId!, id, name), onSuccess: invalidate })
  /*
   * REPORT-DUPLICATE-001 (Owner correction 2026-11-04) — «تكرار» opens the report EDITOR on an independent draft.
   *
   * It used to ask for a name in a browser prompt and make a report and a link at once. Now the server stores nothing when
   * the action is pressed: it answers with the original's settings, and the same builder that creates a report opens
   * filled with them. «حفظ كمسودة», «نشر التقرير» and «إلغاء» are the editor's own buttons. A saved draft reopens the same way.
   */
  const [editorSeed, setEditorSeed] = useState<BuilderSeed | null>(null)
  const [rowNote, setRowNote] = useState<string | null>(null)
  const [editOriginal, setEditOriginal] = useState<ReportRow | null>(null)
  const refusal = (e: unknown) => setRowNote(toApiError(e).message || (ar ? 'تعذّر تنفيذ الإجراء.' : 'The action could not be completed.'))
  const duplicate = useMutation({ meta: { feedback: 'none' },
    mutationFn: (id: string) => startDuplicate(currentProjectId!, id),
    onSuccess: (d) => {
      setRowNote(null)
      setEditorSeed({ state: d.draft, suggestedName: ar ? d.suggested_name.ar : d.suggested_name.en, sourceId: d.source.id, sourceName: d.source.name })
    },
    onError: refusal,
  })
  const openDraft = useMutation({
    mutationFn: (id: string) => getReportDraft(currentProjectId!, id),
    onSuccess: (d) => { setRowNote(null); setEditorSeed({ state: d.draft }) },
    onError: refusal,
  })
  /* «نسخ الرابط» — the link as it is. Nothing is created, and with several links the person picks which in the links dialog. */
  const copyLink = useMutation({ meta: { feedback: 'none' },
    mutationFn: async (id: string): Promise<{ result: 'copied' | 'none' | 'many' | 'unrecoverable' | 'manual'; url?: string }> => {
      /*
       * REPORT-COPY-LINK-ACTIVE-001 — Owner 2026-12-01 «نسخ الرابط ما يشتغل»: the Riwaq report had one live link and two
       * paused ones, so «three links» opened the whole share dialog instead of copying. A paused or expired link is not the
       * one a client is reading: only the links that answer today are counted, and one of them is copied.
       */
      const now = Date.now()
      const all = (await listShares(currentProjectId!, id)).filter((x) => !x.revoked_at)
      if (all.length === 0) return { result: 'none' }
      const live = all.filter((x) => !x.paused_at && (x.active ?? true) && (!x.expires_at || Date.parse(x.expires_at) > now))
      const usable = live.length > 0 ? live : all
      if (usable.length > 1) return { result: 'many' }
      const link = await getCurrentShareLink(currentProjectId!, id, usable[0].id)
      if (!link.available || !link.url) return { result: link.reason === 'revoked' ? 'none' : 'unrecoverable' }
      // A browser may refuse the clipboard once the click is behind a network round trip (Safari): the address is then shown to copy by hand.
      try {
        await navigator.clipboard.writeText(link.url)
      } catch {
        return { result: 'manual', url: link.url }
      }
      return { result: 'copied' }
    },
    onSuccess: ({ result, url }, id) => {
      if (result === 'many') { setRowNote(null); setShareId(id); return }
      if (result === 'manual') { setRowNote(`${ar ? 'انسخ الرابط:' : 'Copy the link:'} ${url ?? ''}`); return }
      setRowNote({
        copied: ar ? 'نُسخ الرابط الحالي كما هو — لم يُنشأ رابط جديد ولم يتغير التقرير.' : 'The current link was copied as it is — no new link was made and the report did not change.',
        none: ar ? 'لا يوجد رابط فعّال لهذا التقرير لنسخه.' : 'This report has no active link to copy.',
        unrecoverable: ar ? 'أُنشئ هذا الرابط قبل دعم النسخ ولا يمكن استرجاع عنوانه؛ استخدم العنوان الذي أُرسل سابقًا.' : 'This link predates copy support, so its address cannot be recovered; use the address you sent earlier.',
      }[result])
    },
    onError: refusal,
  })
  const del = useMutation({ mutationFn: (id: string) => deleteReport(currentProjectId!, id), onSuccess: invalidate })
  const drill = useMutation({ mutationFn: ({ id, on }: { id: string; on: boolean }) => setReportPdfBreakdowns(currentProjectId!, id, { platform_drilldown: on }), onSuccess: invalidate })
  const exp = useMutation({ meta: { feedback: 'none' },
    mutationFn: ({ id, format }: { id: string; format: ReportFormat }) => exportReport(currentProjectId!, id, format),
    // Straight away: the row now holds a `processing` export, which is what keeps the poll above alive.
    onSuccess: invalidate,
  })

  const allRows = list.data?.reports ?? []
  /* A draft has no document to preview: opening it opens the editor it is being written in. */
  const openRow = (r: ReportRow | undefined) => {
    if (!r) return
    if (r.is_draft) openDraft.mutate(r.id)
    else setPreviewId(r.id)
  }
  const presentTypes = [...new Set(allRows.map((r) => r.type))]
  const rows = typeFilter ? allRows.filter((r) => r.type === typeFilter) : allRows

  /*
   * PRODUCT-VISUAL-001 §16 — the library's own state, which the server already answered.
   *
   * `summary` has been on this payload all along — total, completed, processing, failed — and was
   * read into a variable the page never rendered. So a reader could not tell, without counting rows
   * by eye, how many documents this project has, whether anything is still generating, or whether
   * anything failed. «Generation health» is exactly those last two.
   *
   * Sharing is the fourth, and it is derived here rather than asked for: a report that has been sent
   * carries `last_sent_at`. Counted over ALL rows, not the filtered view, so narrowing by type
   * cannot change what the library is said to hold — the same rule the provenance badge below uses.
   */
  const s = list.data?.summary
  const sentCount = allRows.filter((r) => r.last_sent_at !== null).length

  /*
   * ANALYTICS-PROVENANCE-001 — this page used to print «Demo» beside its title unconditionally, even
   * for a project whose every report was generated from live Snapchat spend.
   *
   * The rows already know: each report carries `is_demo`. Derive from ALL of them, not the filtered
   * view, so narrowing by type cannot change what the project is said to be.
   */
  const demoReports = allRows.filter((r) => r.is_demo).length
  const provenance: Provenance | undefined = allRows.length === 0
    ? undefined
    : {
        source: demoReports > 0 && demoReports < allRows.length ? 'mixed' : demoReports > 0 ? 'demo' : 'live',
        live_rows: allRows.length - demoReports,
        demo_rows: demoReports,
      }

  return (
    <div className="space-y-4">
      {/*
        UX-PAGE-HERO-001 — the product's own header, not a third spelling of one.
        This drew its own `<h1>` at `text-3xl` while the shared header is `PAGE_TITLE`, so Reports was
        a different size from Analytics and Content for no reason anybody chose. The eyebrow is the
        addition that matters here: a reader landing on «التقارير» could not tell whether they were
        looking at one project's documents or every project's, and that is the first thing they need.
      */}
      <PageIntro
        testid="reports-hero"
        title={ar ? 'التقارير' : 'Reports'}
        eyebrow={
          /*
            The scope, and the one distinction this product refuses to blur: no project selected is NOT
            every project. A reader with nothing chosen is told so, rather than shown an empty list and
            left to conclude their reports are missing.
          */
          currentProjectId
            ? (ar ? 'تقارير المشروع الحالي' : 'This project’s reports')
            : (ar ? 'لم يُحدَّد مشروع' : 'No project selected')
        }
        badges={<ProvenanceBadge provenance={provenance} />}
        purpose={ar ? 'مستندات محفوظة قابلة للإنشاء والتصدير والمشاركة' : 'Saved documents you can generate, export and share'}
        /*
         * ONE summary row, not two — §34.
         *
         * Adding these four to the head left the page drawing eight cards over the same four facts
         * in two vocabularies: «فشل» above «فاشلة», «قيد المعالجة» twice. Seen in Arabic dark at
         * 1440. The body row is gone and «مكتملة» rides along with the total, where it qualifies
         * rather than competes — «is anything stuck or broken, and has it gone out» is the question
         * this library is opened with.
         */
        /*
         * The row is drawn from the first paint, with «—» where the figures will be.
         *
         * `undefined` until the summary arrived meant the header GREW by a whole KPI grid the moment
         * it did, and everything under it dropped with it — far enough that a click aimed at the
         * filter bar's «reset» landed on what took its place, which is how the firefox gate failed
         * `reports: narrowing names itself as a chip that can be undone`.
         *
         * Four real `StatCard`s rather than four skeletons, because the LABELS are known from the
         * first frame and only the numbers are not: the reader is told what this page will tell them
         * and that it does not know yet, which is also the honest reading of «—».
         */
        kpis={s === undefined ? (
          <>
            <StatCard label={ar ? 'التقارير' : 'Reports'} value="—" tone="brand" dot testid="reports-kpi-total" />
            <StatCard label={ar ? 'قيد المعالجة' : 'Processing'} value="—" tone="neutral" dot testid="reports-kpi-processing" />
            <StatCard label={ar ? 'فشل' : 'Failed'} value="—" tone="neutral" dot testid="reports-kpi-failed" />
            <StatCard label={ar ? 'أُرسلت' : 'Sent'} value="—" tone="neutral" dot testid="reports-kpi-sent" />
          </>
        ) : (
          <>
            <StatCard
              label={ar ? 'التقارير' : 'Reports'}
              value={s.total.toLocaleString('en-US')}
              hint={ar ? `${s.completed} مكتملة` : `${s.completed} completed`}
              tone="brand"
              dot
              testid="reports-kpi-total"
            />
            {/*
              Processing and failed are kept apart because they need different people: one resolves
              itself and the other is somebody's to look at. A single «not completed» would merge
              the two states this page exists to tell apart.
            */}
            <StatCard
              label={ar ? 'قيد المعالجة' : 'Processing'}
              value={s.processing.toLocaleString('en-US')}
              tone={s.processing > 0 ? 'info' : 'neutral'}
              dot
              testid="reports-kpi-processing"
            />
            <StatCard
              label={ar ? 'فشل' : 'Failed'}
              value={s.failed.toLocaleString('en-US')}
              tone={s.failed > 0 ? 'warning' : 'success'}
              dot
              testid="reports-kpi-failed"
            />
            <StatCard
              label={ar ? 'أُرسلت' : 'Sent'}
              value={sentCount.toLocaleString('en-US')}
              hint={ar ? `من ${allRows.length}` : `of ${allRows.length}`}
              tone="neutral"
              dot
              testid="reports-kpi-sent"
            />
          </>
        )}
        actions={
        <>
        {/*
          Two ways out of this page, and they are different things.

          «تقرير رابط» is the primary action, because sharing live figures is what this product is
          FOR — it is a link built from a choice (campaigns, platforms, period, metrics) and needs no
          document. «تقرير جديد» still generates a saved, signed-off document, which is the right tool
          for a monthly PDF and the wrong one for «how is it going today?».
        */}
        <div className="flex flex-wrap items-center gap-2">
          {/*
            Disabled with a reason, never silently inert.
            Both actions need a project — the link's whole ceiling is «this project». Pressing an
            enabled-looking button and having NOTHING happen is the worst of the three options; saying
            why costs one line and turns a dead control into an instruction.
          */}
          <Button
            size="lg"
            data-testid="new-live-link"
            disabled={!currentProjectId}
            title={!currentProjectId ? (ar ? 'اختر مشروعًا أولًا' : 'Choose a project first') : undefined}
            onClick={() => setLiveOpen(true)}
          >
            <Link2 size={18} /> {ar ? 'تقرير رابط' : 'Link Report'}
          </Button>
          <Button
            size="lg"
            variant="secondary"
            disabled={!currentProjectId}
            title={!currentProjectId ? (ar ? 'اختر مشروعًا أولًا' : 'Choose a project first') : undefined}
            /* Addressed by the builder's browser acceptance, which must not depend on the label's language. */
            data-testid="open-report-builder"
            onClick={() => setBuilderOpen(true)}
          >
            <Plus size={18} /> {ar ? 'تقرير محفوظ' : 'Saved report'}
          </Button>
        </div>
        </>
        }
      />

      {!currentProjectId && (
        <div data-testid="reports-need-project">
          <ProjectChooser purpose="reports" />
        </div>
      )}

      {/* Section switcher — the documents themselves vs the schedules that produce them. */}
      <div className="inline-flex rounded-xl border border-border bg-surface-secondary p-1">
        {([['documents', ar ? 'التقارير' : 'Reports'], ['schedules', ar ? 'الجدولة' : 'Schedules']] as const).map(([id, label]) => (
          <button
            key={id}
            data-testid={`reports-section-${id}`}
            aria-pressed={section === id}
            onClick={() => setSection(id)}
            className={`rounded-lg px-4 py-1.5 text-sm font-semibold transition-colors ${
              section === id ? 'bg-surface text-text-primary shadow-[var(--shadow-small)]' : 'text-text-secondary hover:text-text-primary'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {section === 'schedules' ? (
        <SchedulesPanel projectId={currentProjectId!} />
      ) : (
      <>
      {/*
        Status and type, on the page — UX-SWEEP-001.

        SIMPLIFY-003 folded them behind one button because a reports page is opened to FETCH a
        report. True, and «the completed ones» is how somebody fetches it — a status filter is part
        of finding the report, not part of configuring the page. Two controls, both visible.
      */}
      <FilterBar
        id="reports"
        ar={ar}
        applied={[
          ...(status === '' ? [] : [{
            key: `status:${status}`,
            axis: ar ? 'الحالة' : 'Status',
            label: statusLabel(status, ar),
            onRemove: () => setStatus(''),
          }]),
          ...(typeFilter === '' ? [] : [{
            key: `type:${typeFilter}`,
            axis: ar ? 'النوع' : 'Type',
            label: typeLabel(typeFilter),
            onRemove: () => setTypeFilter(''),
          }]),
        ]}
        onReset={() => { setStatus(''); setTypeFilter('') }}
        trailing={
          <div className="flex overflow-hidden rounded-lg border border-border">
            <button onClick={() => setView('table')} aria-label={ar ? 'جدول' : 'Table'} title={ar ? 'جدول' : 'Table'}
              className={`flex items-center px-2.5 py-1.5 ${view === 'table' ? 'bg-brand-500 text-white' : 'text-text-secondary hover:bg-surface-hover'}`}><Rows3 size={14} /></button>
            <button onClick={() => setView('cards')} aria-label={ar ? 'بطاقات' : 'Cards'} title={ar ? 'بطاقات' : 'Cards'}
              className={`flex items-center px-2.5 py-1.5 ${view === 'cards' ? 'bg-brand-500 text-white' : 'text-text-secondary hover:bg-surface-hover'}`}><LayoutGrid size={14} /></button>
          </div>
        }
      >
        <FilterSearch
          value={search}
          placeholder={ar ? 'ابحث في التقارير…' : 'Search reports…'}
          testid="reports-search"
          onChange={setSearch}
        />

        <FilterSelect
          label={ar ? 'الحالة' : 'Status'}
          value={status}
          testid="reports-status"
          options={[
            { value: '', label: ar ? 'الكل' : 'All' },
            { value: 'completed', label: statusLabel('completed', ar) },
            { value: 'processing', label: statusLabel('processing', ar) },
            { value: 'failed', label: statusLabel('failed', ar) },
            { value: 'draft', label: statusLabel('draft', ar) },
          ]}
          onChange={setStatus}
        />

        {presentTypes.length > 1 && (
          <FilterSelect
            label={ar ? 'النوع' : 'Type'}
            value={typeFilter}
            testid="reports-type"
            options={[
              { value: '', label: ar ? 'الكل' : 'All' },
              ...presentTypes.map((tp) => ({ value: tp, label: typeLabel(tp) })),
            ]}
            onChange={setTypeFilter}
          />
        )}
      </FilterBar>

      {rowNote && (
        <p role="status" data-testid="reports-row-note" className="rounded-xl border border-border bg-surface-secondary px-3 py-2 text-sm text-text-secondary">{rowNote}</p>
      )}
      {/* List */}
      <div className="overflow-hidden rounded-2xl border border-border bg-surface shadow-[var(--shadow-small)]">
        {list.isLoading ? (
          <div className="space-y-2 p-4">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 p-12 text-center">
            <FileText size={28} className="text-text-muted" />
            <p className="text-sm text-text-secondary">
              {status || search || typeFilter
                ? (ar ? 'لا تقارير تطابق البحث أو الفلتر.' : 'No reports match the search or filter.')
                : (ar ? 'لا توجد تقارير بعد — أنشئ تقريرك الأول.' : 'No reports yet — create your first one.')}
            </p>
          </div>
        ) : view === 'cards' ? (
          <ReportCards rows={rows} ar={ar} typeLabel={typeLabel} onOpen={(id) => openRow(rows.find((r) => r.id === id))} onEditOriginal={setEditOriginal} onDuplicate={(id) => duplicate.mutate(id)} onCopyLink={(id) => copyLink.mutate(id)} />
        ) : (
          <>
            {/*
              TYPOGRAPHY-PRODUCT-POLISH-001 — a five-column table does not fit a phone, whichever
              view somebody chose on a desktop.

              The table is 720px wide at its narrowest, so on a 390px screen it becomes a sideways
              scroll through «Monthly — Executive Summary» broken over three lines and a date range
              broken around its arrow. The choice between table and cards is a choice about a
              DESKTOP; on a phone the card list is the only one of the two that can be read, so it
              is what a phone gets. Nothing is hidden — the same rows, the same order, the same
              names — and the toggle still does what it says the moment there is width for it.
            */}
            <div className="sm:hidden" data-testid="reports-phone-cards">
              <ReportCards rows={rows} ar={ar} typeLabel={typeLabel} onOpen={(id) => openRow(rows.find((r) => r.id === id))} onEditOriginal={setEditOriginal} onDuplicate={(id) => duplicate.mutate(id)} onCopyLink={(id) => copyLink.mutate(id)} />
            </div>

          {picked.length > 0 && (
            <div className="mb-2 hidden items-center justify-between gap-2 rounded-xl border border-border bg-surface-secondary px-3 py-2 text-sm sm:flex" data-testid="reports-bulk-bar">
              <span>{ar ? `المحدد: ${countedReports(picked.length, 'ar')}` : `Selected: ${countedReports(picked.length, 'en')}`}</span>
              <Button
                type="button"
                variant="danger"
                data-testid="reports-bulk-delete"
                onClick={() => setConfirmDelete(rows.filter((r) => picked.includes(r.id)).map((r) => ({ id: r.id, name: r.name })))}
              >
                {ar ? 'حذف المحدد' : 'Delete selected'}
              </Button>
            </div>
          )}

          <Modal
            open={confirmDelete !== null}
            onClose={() => (deleting ? undefined : setConfirmDelete(null))}
            title={confirmDelete && confirmDelete.length > 1 ? (ar ? `حذف ${countedReports(confirmDelete.length, 'ar')}` : `Delete ${countedReports(confirmDelete.length, 'en')}`) : (ar ? 'حذف التقرير' : 'Delete report')}
            footer={(
              <div className="flex justify-end gap-2">
                <Button type="button" variant="secondary" disabled={deleting} onClick={() => setConfirmDelete(null)}>{ar ? 'إلغاء' : 'Cancel'}</Button>
                <Button
                  type="button"
                  variant="danger"
                  data-testid="reports-delete-confirm"
                  loading={deleting}
                  onClick={async () => {
                    if (!confirmDelete) return
                    setDeleting(true)
                    try {
                      for (const item of confirmDelete) await del.mutateAsync(item.id)
                      setPicked((cur) => cur.filter((id) => !confirmDelete.some((c) => c.id === id)))
                      setConfirmDelete(null)
                    } finally {
                      setDeleting(false)
                    }
                  }}
                >
                  {ar ? 'حذف' : 'Delete'}
                </Button>
              </div>
            )}
          >
            <div data-testid="reports-delete-dialog" className="flex flex-col gap-2 text-sm text-text-secondary">
              <ul className="list-disc ps-5 font-semibold text-text-primary">
                {(confirmDelete ?? []).map((item) => <li key={item.id}>{item.name}</li>)}
              </ul>
              <p>{ar ? 'سيتوقف رابط العميل لكل تقرير منها فورًا، ولن يفتح بعد ذلك.' : 'Each report’s client link stops working immediately and will not open again.'}</p>
            </div>
          </Modal>

          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-b border-border text-text-muted">
                  <th data-col="actions" className="w-8 p-3 text-start">
                    <input
                      type="checkbox"
                      aria-label={ar ? 'تحديد كل التقارير' : 'Select every report'}
                      data-testid="reports-pick-all"
                      checked={rows.length > 0 && rows.every((r) => picked.includes(r.id))}
                      onChange={(e) => setPicked(e.target.checked ? rows.map((r) => r.id) : [])}
                      className="h-4 w-4 accent-brand-600"
                    />
                  </th>
                  <th className="p-3 text-start font-semibold">{ar ? 'التقرير' : 'Report'}</th>
                  <th className="p-3 text-start font-semibold">{ar ? 'الفترة' : 'Period'}</th>
                  <th className="p-3 text-start font-semibold">{ar ? 'الحالة' : 'Status'}</th>
                  <th className="p-3 text-start font-semibold">{ar ? 'أُنشئ' : 'Created'}</th>
                  {/*
                    TABLE-NUMERIC-ALIGNMENT-001 §58 — a CONTROL column, declaring itself as one.
                    End-aligning it is right: buttons belong on the trailing edge, away from the
                    text somebody is reading. The marker is what lets the guard below say «no
                    numeric column is end-aligned» without keeping a list of the tables where
                    end-alignment happens to be correct — a list of allowed exceptions is the
                    exemption list this requirement exists to retire.
                  */}
                  <th data-col="actions" className="p-3 text-end font-semibold">{ar ? 'إجراءات' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <ReportRowView
                    key={r.id}
                    report={r}
                    typeLabel={typeLabel(r.type)}
                    onPreview={() => openRow(r)}
                    onEditOriginal={() => setEditOriginal(r)}
                    onCopyLink={() => copyLink.mutate(r.id)}
                    onShare={() => setShareId(r.id)}
                    onDuplicate={() => duplicate.mutate(r.id)}
                    onRegenerate={() => (r.status === 'completed' ? setRegenAsk({ id: r.id, name: r.name }) : regen.mutate(r.id))}
                    onExport={(f) => exp.mutate({ id: r.id, format: f })}
                    onTogglePdfDrilldown={(on) => drill.mutate({ id: r.id, on })}
                    onSend={() => setSendNotice({ id: r.id, name: r.name, shareable: r.audience !== 'internal' })}
                    picked={picked.includes(r.id)}
                    onPick={(on) => setPicked((cur) => (on ? [...cur, r.id] : cur.filter((id) => id !== r.id)))}
                    onDelete={() => setConfirmDelete([{ id: r.id, name: r.name }])}
                  />
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </div>

      </>
      )}

      {/*
        SCOPE-BUILDER-001 — every project-scoped dialog says what happened when the project goes.

        The project can be cleared WHILE one of these is open. `AgencyScopeSwitcher` drops
        `currentProjectId` whenever a client is selected and the chosen project belongs to a
        different one — right on its own, and it runs asynchronously, after the clients and projects
        queries settle. So an operator opens the builder on a valid project and the project is gone
        underneath the dialog a moment later.

        Every one of these was mounted with `currentProjectId!`, and the `!` was a lie: the builder
        held a null and «إنشاء وتوليد» posted `createReport(null, …)` — a request to
        `/projects/null/reports` that can only ever 404. Nothing on screen said so. The gate met it
        as a three-minute Firefox timeout waiting for a response that was never coming.

        Two rules here, and the second matters more than the first:

        - **Never render a project-scoped dialog without a project.** The `!` is gone from all five.
        - **Never guess the project.** The tempting repair is to fall back to the first project the
          operator can reach, which silently writes one client's report into another client's
          project. `ScopeLostDialog` refuses and says how to fix it — a refusal a person can act on,
          rather than a control that quietly does nothing.
      */}
      {builderOpen && (
        currentProjectId ? (
          <ReportBuilder
            projectId={currentProjectId}
            onClose={() => setBuilderOpen(false)}
            onCreated={() => {
              setBuilderOpen(false)
              invalidate()
            }}
          />
        ) : (
          <ScopeLostDialog ar={ar} onClose={() => setBuilderOpen(false)} />
        )
      )}
      {editorSeed && (
        currentProjectId ? (
          <ReportBuilder
            key={editorSeed.state.id ?? `copy-of-${editorSeed.sourceId}`}
            projectId={currentProjectId}
            seed={editorSeed}
            onClose={() => { setEditorSeed(null); invalidate() }}
            onCreated={() => {
              setEditorSeed(null)
              setRowNote(ar ? 'نُشر التقرير كتقرير مستقل وهو قيد التوليد. لم يُنشأ له رابط؛ أنشئ رابطه من «مشاركة» عند اكتماله.' : 'The report was published as an independent report and is being generated. No link was made for it; create one from “Share” once it completes.')
              invalidate()
            }}
          />
        ) : (
          <ScopeLostDialog ar={ar} onClose={() => setEditorSeed(null)} />
        )
      )}
      {editOriginal && (
        <EditOriginalDialog
          ar={ar}
          report={editOriginal}
          onClose={() => setEditOriginal(null)}
          onRename={async () => {
            const r = editOriginal
            setEditOriginal(null)
            const name = await promptDialog({ title: ar ? 'غيّر الاسم' : 'Rename the report', label: ar ? 'اسم التقرير' : 'Report name', initial: r.name })
            if (name && name !== r.name) rename.mutate({ id: r.id, name })
          }}
          onNames={() => { setNamesId(editOriginal.id); setEditOriginal(null) }}
          onScope={() => { setScopeId(editOriginal.id); setEditOriginal(null) }}
          onSections={() => { setSectionsId(editOriginal.id); setEditOriginal(null) }}
        />
      )}
      {previewId && (
        currentProjectId
          ? <ReportPreview projectId={currentProjectId} id={previewId} onClose={() => setPreviewId(null)} />
          : <ScopeLostDialog ar={ar} onClose={() => setPreviewId(null)} />
      )}
      {liveOpen && (
        currentProjectId
          ? <LiveLinkBuilder projectId={currentProjectId} onClose={() => setLiveOpen(false)} />
          : <ScopeLostDialog ar={ar} onClose={() => setLiveOpen(false)} />
      )}
      {regenAsk && (
        <Modal
          open
          onClose={() => setRegenAsk(null)}
          title={ar ? 'إعادة إنشاء التقرير؟' : 'Rebuild this report?'}
          footer={(
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setRegenAsk(null)}>{ar ? 'إلغاء' : 'Cancel'}</Button>
              <Button
                type="button"
                data-testid="report-regenerate-confirm"
                onClick={() => {
                  regen.mutate(regenAsk.id)
                  setRegenAsk(null)
                }}
              >
                {ar ? 'إعادة الإنشاء' : 'Rebuild'}
              </Button>
            </div>
          )}
        >
          <p data-testid="report-regenerate-ask" className="text-sm text-text-secondary">
            {ar
              ? `ستحل نسخة جديدة محل النسخة المحفوظة من «${regenAsk.name}»، وسيراها من يفتح رابطًا ثابتًا لهذا التقرير. تبقى النسخة الحالية في سجل التقرير ويمكن إعادتها.`
              : `A new copy replaces the stored copy of “${regenAsk.name}”, and anyone opening a fixed link to this report will see it. The current copy stays in the report's history and can be put back.`}
          </p>
        </Modal>
      )}
      {sendNotice && (
        <Modal
          open
          onClose={() => setSendNotice(null)}
          title={ar ? 'لم يُرسل التقرير' : 'The report was not sent'}
          footer={(
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setSendNotice(null)}>{ar ? 'إغلاق' : 'Close'}</Button>
              {sendNotice.shareable && (
                <Button
                  type="button"
                  data-testid="report-send-notice-share"
                  onClick={() => {
                    setShareId(sendNotice.id)
                    setSendNotice(null)
                  }}
                >
                  <Share2 size={15} /> {ar ? 'مشاركة رابط آمن' : 'Share a secure link'}
                </Button>
              )}
            </div>
          )}
        >
          <p role="status" data-testid="report-send-notice" className="text-sm text-text-secondary">
            {ar
              ? `لم يُرسل «${sendNotice.name}»: الإرسال بالبريد غير متاح حاليًا، ولم يصل شيء إلى أي مستلم. ${sendNotice.shareable ? 'يمكنك مشاركة رابط آمن أو تصدير الملف بدلًا من ذلك.' : 'هذا تقرير داخلي لا يُشارك برابط؛ يمكنك تصدير الملف بدلًا من ذلك.'}`
              : `“${sendNotice.name}” was not sent: email sending is not available, and nothing reached any recipient. ${sendNotice.shareable ? 'You can share a secure link or export the file instead.' : 'This is an internal report, which cannot be shared by link; you can export the file instead.'}`}
          </p>
        </Modal>
      )}
      {shareId && (
        currentProjectId
          ? <ShareManager projectId={currentProjectId} reportId={shareId} onClose={() => setShareId(null)} />
          : <ScopeLostDialog ar={ar} onClose={() => setShareId(null)} />
      )}
      {sectionsId && (
        currentProjectId ? (
          <Modal open onClose={() => setSectionsId(null)} title={ar ? 'أقسام التقرير' : 'Report sections'} size="lg">
            <ReportSectionControls projectId={currentProjectId} reportId={sectionsId} />
          </Modal>
        ) : (
          <ScopeLostDialog ar={ar} onClose={() => setSectionsId(null)} />
        )
      )}
      {namesId && currentProjectId && (
        <NamesEditor projectId={currentProjectId} report={(list.data?.reports ?? []).find((r) => r.id === namesId)} onClose={() => setNamesId(null)} onSaved={() => { setNamesId(null); invalidate() }} />
      )}
      {scopeId && (
        currentProjectId ? (
          <ScopeEditor
            projectId={currentProjectId}
            reportId={scopeId}
            onClose={() => setScopeId(null)}
            onSaved={() => {
              setScopeId(null)
              invalidate()
            }}
          />
        ) : (
          <ScopeLostDialog ar={ar} onClose={() => setScopeId(null)} />
        )
      )}
      <LivePerformanceNotice variant="compact" />
    </div>
  )
}

function ReportRowView({
  report,
  typeLabel,
  onPreview,
  onEditOriginal,
  onCopyLink,
  onShare,
  onDuplicate,
  onRegenerate,
  onExport,
  onTogglePdfDrilldown,
  onSend,
  onDelete,
  picked,
  onPick,
}: {
  picked: boolean
  onPick: (on: boolean) => void
  report: ReportRow
  typeLabel: string
  onPreview: () => void
  onShare: () => void
  /** REPORT-DUPLICATE-001 — opens the editor on an independent draft; nothing is made until it is saved or published. */
  onDuplicate: () => void
  /** «تعديل الأصل» — the edits that are saved on THIS report and keep its link. */
  onEditOriginal: () => void
  /** «نسخ الرابط» — the current link, as it is. */
  onCopyLink: () => void
  onRegenerate: () => void
  onExport: (f: ReportFormat) => void
  /** REPORT-DRILLDOWN-001 — the PDF's optional per-platform section; off by default. */
  onTogglePdfDrilldown: (on: boolean) => void
  onSend: () => void
  onDelete: () => void
}) {
  const ar = useAr()
  return (
    <tr className="border-b border-border last:border-0 hover:bg-surface-secondary">
      <td className="w-8 p-3">
        <input type="checkbox" aria-label={ar ? `تحديد «${report.name}»` : `Select “${report.name}”`} data-testid="reports-pick" checked={picked} onChange={(e) => onPick(e.target.checked)} className="h-4 w-4 accent-brand-600" />
      </td>
      <td className="p-3">
        <button onClick={onPreview} className="text-start font-semibold text-text-primary hover:text-brand-600">
          {report.name}
        </button>
        <div className="text-xs text-text-muted">{typeLabel}</div>
      </td>
      <td className="p-3 text-text-secondary">
        {/*
          `dir="ltr"`, and the row below it already knew that.

          In the Arabic dark review of `/app/reports` this cell printed «2026- → 2026-09-02 10-01»:
          a date range is an LTR run, and left in an RTL cell the bidi algorithm reorders it around
          the arrow and the wrap lands mid-date. The card rendering of the same range sets `dir`
          and was correct; this one did not. `whitespace-nowrap` keeps the two dates on one line so
          there is no wrap to land badly in the first place.
        */}
        <Num className="tnum whitespace-nowrap"><PeriodText from={report.period.from} to={report.period.to} /></Num>
      </td>
      <td className="p-3">
        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_STYLE[report.status]}`}>
          {report.status === 'processing' && <Loader2 size={12} className="animate-spin" />}
          {statusLabel(report.status, ar)}
        </span>
        {report.status === 'failed' && report.error && <div className="mt-1 max-w-[220px] truncate text-xs text-danger" title={report.error}>{report.error}</div>}
        {/*
          A failed EXPORT, stated where the failed REPORT is already stated.
          The button beside it turns red and retries; this is the part that says what went wrong, so
          an operator is not left to guess from an icon whether to click again or call somebody.
        */}
        {report.exports.some((e) => e.status === 'failed') && (
          <div data-testid={`export-failure-note-${report.id}`} className="mt-1 max-w-[260px] text-xs leading-snug text-danger">
            {(() => {
              const worst = [...report.exports].reverse().find((e) => e.status === 'failed')!
              return `${worst.format.toUpperCase()}: ${exportFailureCopy(worst.failure_reason, ar)}`
            })()}
          </div>
        )}
      </td>
      <td className="p-3 text-text-muted"><span className="tnum">{report.created_at ? fmtDate(report.created_at) : '—'}</span></td>
      <td className="p-3">
        <div className="flex items-center justify-end gap-1">
          {/* REPORT-SNAPSHOT-PROTECT-001 — the copies a rebuild replaced, and putting one back. Self-contained: this line is the whole mount. */}
          <ReportVersionHistory report={report} />
          {report.status === 'completed' && (
            <>
              <ExportChips report={report} ar={ar} onExport={onExport} />
              {(() => {
                const on = report.config?.breakdowns?.pdf?.platform_drilldown === true
                return (
                  <button
                    type="button"
                    data-testid={`pdf-drilldown-${report.id}`}
                    aria-pressed={on}
                    onClick={() => onTogglePdfDrilldown(!on)}
                    title={ar
                      ? (on ? 'ملف PDF يتضمن تفصيل كل منصة — اضغط للإيقاف، ثم أعد التصدير' : 'إضافة تفصيل كل منصة إلى ملف PDF — ثم أعد التصدير')
                      : (on ? 'The PDF includes each platform in detail — click to turn off, then export again' : 'Add each platform in detail to the PDF — then export again')}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-semibold hover:bg-surface-hover ${on ? 'border-brand-500 text-brand-600' : 'border-border text-text-muted'}`}
                  >
                    <Layers size={12} /> {ar ? 'تفصيل المنصات' : 'Platform detail'}
                  </button>
                )
              })()}
              <IconBtn title={ar ? 'مشاركة رابط آمن' : 'Share a secure link'} onClick={onShare}><Share2 size={15} /></IconBtn>
              <IconBtn title={ar ? 'الإرسال بالبريد غير متاح' : 'Email sending is not available'} onClick={onSend}><Send size={15} /></IconBtn>
            </>
          )}
          {report.is_draft ? (
            /* A draft has one thing to do with it: carry on in the editor, where it is saved again or published. */
            <button type="button" data-testid={`report-draft-continue-${report.id}`} onClick={onPreview} className={ROW_ACTION}>
              <Pencil size={13} /> {ar ? 'متابعة تحرير المسودة' : 'Continue editing draft'}
            </button>
          ) : (
            <>
              <RowActions ar={ar} id={report.id} onEditOriginal={onEditOriginal} onDuplicate={onDuplicate} onCopyLink={onCopyLink} />
              {/* The name, the identity names, the scope and the sections are under «تعديل الأصل»: four icons beside «تكرار» is how the two were confused. */}
              <IconBtn title={ar ? 'إعادة الإنشاء' : 'Regenerate'} onClick={onRegenerate}><RefreshCw size={15} /></IconBtn>
            </>
          )}
          <IconBtn title={ar ? 'حذف' : 'Delete'} onClick={onDelete} danger><Trash2 size={15} /></IconBtn>
        </div>
      </td>
    </tr>
  )
}

const ROW_ACTION = 'inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-border px-2 py-1 text-xs font-semibold text-text-secondary hover:bg-surface-hover hover:text-text-primary'

/**
 * REPORT-DUPLICATE-001 — three actions that were easy to mistake for one another, each said in words.
 *
 * «تعديل الأصل» changes THIS report and keeps the link already sent. «تكرار» starts a different report from this one's
 * settings, as a draft, and touches neither this report nor its link. «نسخ الرابط» copies the link as it is and changes
 * nothing. The table row and the phone card draw the same three, in the same order, from this one component.
 */
function RowActions({ ar, id, onEditOriginal, onDuplicate, onCopyLink }: { ar: boolean; id: string; onEditOriginal: () => void; onDuplicate: () => void; onCopyLink: () => void }) {
  return (
    <>
      <button type="button" data-testid={`report-edit-original-${id}`} onClick={onEditOriginal} className={ROW_ACTION} title={ar ? 'تعديل هذا التقرير نفسه — رابطه المُرسَل يبقى كما هو' : 'Edit this same report — the link already sent stays the same'}>
        <Pencil size={13} /> {ar ? 'تعديل الأصل' : 'Edit original'}
      </button>
      <button type="button" data-testid={`report-duplicate-${id}`} onClick={onDuplicate} className={ROW_ACTION} title={ar ? 'نسخة مستقلة تُفتح كمسودة في محرر التقرير — لا يُنشر شيء ولا يُنشأ رابط حتى تقرر' : 'An independent copy, opened as a draft in the report editor — nothing is published and no link is made until you decide'}>
        <CopyPlus size={13} /> {ar ? 'تكرار' : 'Duplicate'}
      </button>
      <button type="button" data-testid={`report-copy-link-${id}`} onClick={onCopyLink} className={ROW_ACTION} title={ar ? 'نسخ الرابط الحالي كما هو — لا يُنشأ رابط جديد' : 'Copy the current link as it is — no new link is made'}>
        <Copy size={13} /> {ar ? 'نسخ الرابط' : 'Copy link'}
      </button>
    </>
  )
}

/**
 * «تعديل الأصل» — where the edits that stay on this report are.
 *
 * Not a second editor: it names the four edits this page already had (name, identity names, scope, sections) and opens the
 * one chosen. Each is saved on the report itself, so the address already with the client goes on answering.
 */
function EditOriginalDialog({ ar, report, onClose, onRename, onNames, onScope, onSections }: {
  ar: boolean
  report: ReportRow
  onClose: () => void
  onRename: () => void
  onNames: () => void
  onScope: () => void
  onSections: () => void
}) {
  const item = 'flex w-full items-center gap-2 rounded-xl border border-border px-3 py-2.5 text-start text-sm font-semibold text-text-primary hover:border-brand-400'
  return (
    <Modal open onClose={onClose} title={ar ? `تعديل الأصل: ${report.name}` : `Edit original: ${report.name}`} footer={<Button variant="secondary" onClick={onClose}>{ar ? 'إغلاق' : 'Close'}</Button>}>
      <div className="space-y-2" data-testid="edit-original-dialog">
        <p className="text-sm text-text-secondary">
          {ar
            ? 'هذه التعديلات تُحفظ على التقرير نفسه، ورابطه المُرسَل يبقى كما هو. لإنشاء تقرير مختلف دون المساس بهذا استخدم «تكرار».'
            : 'These edits are saved on this same report, and the link already sent stays the same. To make a different report without touching this one, use “Duplicate”.'}
        </p>
        <button type="button" className={item} onClick={onRename} data-testid="edit-original-rename"><Type size={15} /> {ar ? 'الاسم' : 'Name'}</button>
        <button type="button" className={item} onClick={onNames} data-testid="edit-original-names"><Pencil size={15} /> {ar ? 'أسماء الهوية (مقدم إلى / من)' : 'Identity names (prepared for / by)'}</button>
        <button type="button" className={item} onClick={onScope} data-testid="edit-original-scope"><SlidersHorizontal size={15} /> {ar ? 'النطاق: الحسابات والحملات' : 'Scope: accounts and campaigns'}</button>
        <button type="button" className={item} onClick={onSections} data-testid="edit-original-sections"><ListChecks size={15} /> {ar ? 'الأقسام' : 'Sections'}</button>
        {/* REPORT-SNAPSHOT-PROTECT-001 — putting an earlier copy back is an edit of this same report; opened in place, never a second dialog. */}
        <ReportVersionHistory report={report} inline />
      </div>
    </Modal>
  )
}

/**
 * REPORT-DUPLICATE-001 — the original link's switches, said in words, wherever a copy carries them.
 *
 * The editor and the share dialog both show it, so the person sees the same list before the copy exists and when they share
 * it. It names what is ON, says the password and the expiry were not copied, and never shows anything of the link itself.
 */
function SharePreferencesNote({ ar, prefs, testid, children }: { ar: boolean; prefs: SharePreferences; testid: string; children: React.ReactNode }) {
  const on: string[] = [
    ...(prefs.hide_spend ? [ar ? 'إخفاء الإنفاق' : 'Hide spend'] : []),
    ...(prefs.hide_revenue ? [ar ? 'إخفاء الإيرادات' : 'Hide revenue'] : []),
    ...(prefs.hide_campaign_names ? [ar ? 'إخفاء أسماء الحملات' : 'Hide campaign names'] : []),
    ...(prefs.generic_names.length > 0 ? [ar ? 'أسماء عامة بدل الأسماء الحقيقية' : 'Generic names instead of real names'] : []),
    ...(prefs.watermark ? [ar ? 'علامة مائية' : 'Watermark'] : []),
    ...(prefs.allow_download === false ? [ar ? 'التنزيل غير مسموح' : 'Download not allowed'] : []),
    ...(prefs.mode === 'live' ? [ar ? 'رابط لحظي' : 'Live link'] : []),
  ]
  return (
    <div role="note" data-testid={testid} className="min-w-0 space-y-1 rounded-xl border border-border bg-surface-secondary px-3 py-2 text-xs leading-relaxed text-text-secondary">
      <p>{children}</p>
      {on.length > 0 && <p className="font-semibold text-text-primary">{on.join(ar ? '، ' : ', ')}</p>}
      <p>
        {prefs.was_locked
          ? (ar ? 'رابط الأصل كان محميًا بكلمة مرور. كلمة المرور وتاريخ الانتهاء لا يُنسخان: اكتب كلمة مرور جديدة عند المشاركة إن أردت الحماية نفسها.' : 'The original link was protected by a password. The password and the expiry date are never copied: type a new password when you share if you want the same protection.')
          : (ar ? 'كلمة المرور وتاريخ الانتهاء لا يُنسخان من رابط الأصل.' : 'The password and the expiry date are never copied from the original link.')}
      </p>
    </div>
  )
}

function IconBtn({ children, title, onClick, danger }: { children: React.ReactNode; title: string; onClick: () => void; danger?: boolean }) {
  return (
    <button
      onClick={onClick}
      title={title}
      className={`flex h-8 w-8 items-center justify-center rounded-lg text-text-muted hover:bg-surface-hover ${danger ? 'hover:text-danger' : 'hover:text-text-primary'}`}
    >
      {children}
    </button>
  )
}

/**
 * Narrow a report that already exists, and rebuild it in place.
 *
 * The report's stored scope is loaded first rather than starting from empty: opening this on a
 * report already scoped to two platforms and seeing nothing selected would invite an operator to
 * «re-apply» what was already there, and saving that would silently widen the report back to the
 * whole project.
 */
/** REPORT-IDENTITY-NAMES-001 — re-open an existing report and change its printed «prepared for» / «prepared by» names. */
function NamesEditor({ projectId, report, onClose, onSaved }: { projectId: string; report: ReportRow | undefined; onClose: () => void; onSaved: () => void }) {
  const ar = useAr()
  const identity = useQuery({ queryKey: ['report-identity', projectId], queryFn: () => projectReportIdentity(projectId) })
  const stored = report?.config?.branding
  const [forName, setForName] = useState<string | null>(null)
  const [byName, setByName] = useState<string | null>(null)
  const defaults = { for: identity.data?.client?.name ?? '', by: identity.data?.agency?.name ?? '' }
  const forValue = forName ?? stored?.prepared_for_name ?? defaults.for
  const byValue = byName ?? stored?.prepared_by_name ?? defaults.by

  const save = useMutation({
    mutationFn: () => updateReportNames(projectId, report!.id, {
      prepared_for_name: forValue.trim() === defaults.for ? null : forValue.trim(),
      prepared_by_name: byValue.trim() === defaults.by ? null : byValue.trim(),
    }),
    onSuccess: onSaved,
  })
  const field = 'h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm font-bold text-text-primary outline-none focus:border-brand-500'

  return (
    <Modal
      open
      onClose={onClose}
      title={ar ? 'أسماء هوية التقرير' : 'Report identity names'}
      footer={<><Button variant="secondary" onClick={onClose}>{ar ? 'إلغاء' : 'Cancel'}</Button><Button loading={save.isPending} disabled={report === undefined} onClick={() => save.mutate()} data-testid="names-save">{ar ? 'حفظ' : 'Save'}</Button></>}
    >
      <div className="space-y-3" data-testid="names-editor">
        <label className="grid gap-1 text-xs font-semibold text-text-secondary">{ar ? 'مقدم إلى' : 'Prepared for'}
          <input className={field} maxLength={120} value={forValue} placeholder={defaults.for} onChange={(e) => setForName(e.target.value)} data-testid="names-for" />
        </label>
        <label className="grid gap-1 text-xs font-semibold text-text-secondary">{ar ? 'مقدم من' : 'Prepared by'}
          <input className={field} maxLength={120} value={byValue} placeholder={defaults.by} onChange={(e) => setByName(e.target.value)} data-testid="names-by" />
        </label>
        <p className="text-[11px] text-text-muted">{ar ? 'يُطبَّق على المعاينة والرابط المباشر والروابط المشاركة وملف PDF. اتركه فارغًا لاستخدام الاسم المسجّل؛ لا يتغير اسم العميل أو الشركة المسجّل.' : 'Applied to the preview, the live link, shared links and the PDF. Leave empty to use the stored name; the stored client and company are never renamed.'}</p>
        {save.isError && <p role="alert" className="text-xs text-danger">{toApiError(save.error).message}</p>}
      </div>
    </Modal>
  )
}

function ScopeEditor({
  projectId,
  reportId,
  onClose,
  onSaved,
}: {
  projectId: string
  reportId: string
  onClose: () => void
  onSaved: () => void
}) {
  const ar = useAr()
  const current = useQuery({ queryKey: ['report-scope', projectId, reportId], queryFn: () => getReportScope(projectId, reportId) })
  const [scope, setScope] = useState<ReportScopeShape | null>(null)
  const value = scope ?? current.data?.scope ?? {}

  const save = useMutation({
    mutationFn: () => updateReportScope(projectId, reportId, value),
    onSuccess: onSaved,
  })

  return (
    <Modal
      open
      onClose={onClose}
      title={ar ? 'نطاق التقرير' : 'Report scope'}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{ar ? 'إلغاء' : 'Cancel'}</Button>
          <Button loading={save.isPending} disabled={(value.account_ids ?? []).length === 0} onClick={() => save.mutate()} data-testid="scope-save">
            {ar ? 'حفظ وإعادة التوليد' : 'Save and regenerate'}
          </Button>
        </>
      }
    >
      {current.isLoading ? (
        <Skeleton className="h-48 w-full" />
      ) : (
        <div className="space-y-4">
          {/*
            The report's OWN audience, from the scope endpoint — a client report must not name
            campaigns, ad sets, ads or ad accounts, and an internal one keeps every one of them. The
            editor is opened by id alone, so without this it offered the whole hierarchy to both.
          */}
          <ReportScopePicker projectId={projectId} value={value} onChange={setScope} audience={current.data?.audience ?? 'client'} />
          <p className="text-[11px] text-text-muted">
            {ar
              ? 'الحفظ يعيد توليد هذا التقرير نفسه — الرابط المُرسَل للعميل يبقى كما هو ويعرض النطاق الجديد.'
              : 'Saving regenerates this same report — a link already sent to the client keeps working and shows the new scope.'}
          </p>
          <KeptCopyNote />
        </div>
      )}
    </Modal>
  )
}

/**
 * The project went away while this dialog was open — SCOPE-BUILDER-001.
 *
 * It is a REFUSAL with an instruction, not a disabled button. A greyed-out «إنشاء وتوليد» would be
 * the same dead control with a lighter colour: it still would not say which of the two scopes is
 * missing, or what to do about it. And it deliberately offers no «pick a project for me» — the
 * project decides which client's data a report is built from, and choosing one on the operator's
 * behalf is how one client's report ends up in another client's account.
 */
function ScopeLostDialog({ ar, onClose }: { ar: boolean; onClose: () => void }) {
  return (
    <Modal open onClose={onClose} title={ar ? 'المشروع لم يعد محددًا' : 'No project is selected'}>
      <div data-testid="builder-no-project" className="space-y-3">
        <p className="text-sm text-text-secondary">
          {ar
            ? 'تغيّر نطاق العميل أثناء فتح هذه النافذة، فلم يعد المشروع محددًا. اختر العميل ثم المشروع من أعلى الشريط الجانبي، ثم افتح النافذة من جديد.'
            : 'The client scope changed while this was open, so no project is selected any more. Choose the client and then the project at the top of the sidebar, then open this again.'}
        </p>
        <p className="text-sm text-text-secondary">
          {ar
            ? 'لم يُرسَل أي شيء — التقرير يُبنى من بيانات مشروع بعينه، ولن نختار مشروعًا نيابة عنك.'
            : 'Nothing was submitted. A report is built from one project’s data, and we will not pick a project on your behalf.'}
        </p>
        <div className="flex justify-end">
          <Button variant="secondary" onClick={onClose}>{ar ? 'إغلاق' : 'Close'}</Button>
        </div>
      </div>
    </Modal>
  )
}

/**
 * REPORT-DUPLICATE-001 — what the builder opens with when it is editing a draft rather than starting empty.
 *
 * `state` is the server's account of a report as the builder's own fields. With a `sourceId` it is the unsaved copy «تكرار»
 * started (nothing exists yet); with `state.id` it is a draft that was saved earlier.
 */
export interface BuilderSeed {
  state: ReportEditorState
  suggestedName?: string
  sourceId?: string
  sourceName?: string
}

/** The editor's settings as a reader names them, each with the fields of the request it is made of. */
const DIFF_GROUPS: Array<{ keys: string[]; ar: string; en: string }> = [
  { keys: ['description'], ar: 'الوصف', en: 'description' },
  { keys: ['type'], ar: 'نوع التقرير', en: 'report type' },
  { keys: ['mode'], ar: 'نوع الرابط (لحظي أو ثابت)', en: 'report mode (live or fixed)' },
  { keys: ['detail_level'], ar: 'مستوى التفصيل', en: 'detail level' },
  { keys: ['period_start', 'period_end'], ar: 'الفترة', en: 'period' },
  { keys: ['scope'], ar: 'مصادر البيانات', en: 'data sources' },
  { keys: ['section_settings'], ar: 'الأقسام', en: 'sections' },
  { keys: ['config'], ar: 'أعمدة الجداول', en: 'table columns' },
  { keys: ['branding_identity', 'prepared_for_name', 'prepared_by_name'], ar: 'الهوية', en: 'identity' },
  { keys: ['audience'], ar: 'الجمهور', en: 'audience' },
]

export function ReportBuilder({ projectId, onClose, onCreated, seed }: { projectId: string; onClose: () => void; onCreated: () => void; seed?: BuilderSeed }) {
  const ar = useAr()
  const start = seed?.state
  const [name, setName] = useState(start ? (start.name ?? seed?.suggestedName ?? '') : '')
  const [description, setDescription] = useState(start?.description ?? '')
  const [type, setType] = useState<string | null>(start?.type ?? 'executive')
  /*
   * What the report IS — a decision-length summary, or the full account (REPORT-LINKS-13).
   *
   * A separate question from the type (what it is about) and from live-versus-snapshot (where its
   * numbers come from), and all four combinations are real. It defaults to the summary because that
   * is the one somebody sends a client; the full report is what you open when the summary raises a
   * question.
   */
  const [level, setLevel] = useState<DetailLevelKey>(start?.detail_level ?? 'summary')
  const form = formOf(level)
  /* Snapshot stays the default: it is what every report made before this chooser existed was. */
  const [mode, setMode] = useState<'snapshot' | 'live'>(start?.mode ?? 'snapshot')
  /*
   * WHOSE identity the report carries — REPORT-CREATION-UX-001's last clause.
   *
   * `null` is «let the hierarchy decide», which is what every report made before this did, and
   * what most client reports should keep doing. It is a deliberate third state rather than a
   * default of «client»: sending a choice nobody made would freeze a decision on every report.
   */
  const [brandingIdentity, setBrandingIdentity] = useState<'client' | 'agency' | null>(start?.branding_identity ?? null)
  // REPORT-IDENTITY-NAMES-001 — the two printed names; null = the stored names.
  const [names, setNames] = useState<IdentityNames>({ for: start?.prepared_for_name ?? null, by: start?.prepared_by_name ?? null })
  const [audience, setAudience] = useState<string | null>(start?.audience ?? 'client')
  /*
   * What the report COVERS (§14.5) — chosen here, before it is generated.
   *
   * Empty means «the whole project», which is what every report was before this existed, so an
   * operator who skips this step gets exactly what they used to.
   */
  const [scope, setScope] = useState<ReportScopeShape>(start?.scope ?? {})
  // DATE-RANGE-001 — a new report starts on the system's period (ending yesterday), not on «30 days to today».
  // URL-WRITE-RACE-001 — a dialog seeds its own dates from the period and leaves the page address alone.
  const sharedPeriod = usePeriod({ writeUrl: false }).range
  const [from, setFrom] = useState(start?.period_start ?? sharedPeriod.from)
  const [to, setTo] = useState(start?.period_end ?? sharedPeriod.to)
  // Type & audience are fed by the taxonomy engine (report.type / report.audience) — system definitions, so
  // the option keys are exactly the values ReportController::TYPES / the audience Rule::in already accept.
  const types = useTaxonomyOptions('report.type')
  const audiences = useTaxonomyOptions('report.audience')
  /*
   * Which sections this audience implies. Read once per project and never blocking: `enabled` keeps
   * it off until there IS a project, and a failure leaves `sectionPreview` empty so the builder
   * renders exactly as it did before.
   */
  const sectionRegistry = useQuery({
    queryKey: ['report-sections', projectId],
    queryFn: () => listReportSections(projectId),
    enabled: Boolean(projectId),
    staleTime: 5 * 60 * 1000,
    retry: false,
  })
  /*
   * REPORT-SETUP-001 — the sections are CHOICES here, not a description of them.
   * Each starts where the detail level and the audience put it, and what the Owner switches is sent
   * as `section_settings`, so the report that is generated carries exactly this set.
   */
  const [sectionChoice, setSectionChoice] = useState<Record<string, boolean>>(start?.sections ?? {})
  /*
   * REPORT-TABLES-OWNER-COLUMNS-001 — the Owner's column choice per table, SAVED with the report.
   *
   * The link builder had the picker and the saved report did not, so a snapshot's page, PDF and
   * files were the surfaces the Owner could not restrict. Null per table means «every column»;
   * only restricted tables travel, under `config.columns`, the shape a link stores.
   */
  const [columnChoice, setColumnChoice] = useState<Record<string, string[] | null>>(start?.columns ?? {})
  const chosenColumns = Object.fromEntries(Object.entries(columnChoice).filter(([, v]) => v !== null)) as Record<string, string[]>
  const startingSections = levelSections(level)
  const sectionPreview = (sectionRegistry.data?.sections ?? []).map((x) => ({
    ...x,
    on: sectionChoice[x.key] ?? startingSections[x.key] ?? (audience === 'internal' ? x.default_internal : x.default_client),
  }))
  const create = useMutation({
    mutationFn: () =>
      createReport(projectId, {
        // REPORT-TITLE-EXACT-001 — exactly what was typed; the form refuses an empty title rather
        // than inventing «تقرير».
        name: name.trim(),
        ...(description.trim() === '' ? {} : { description: description.trim() }),
        type: type ?? 'executive',
        mode,
        form,
        detail_level: level,
        ...(Object.keys(sectionChoice).length === 0 ? {} : { section_settings: { sections: sectionChoice } }),
        ...(brandingIdentity === null ? {} : { branding_identity: brandingIdentity }),
        ...(names.for === null || names.for.trim() === '' ? {} : { prepared_for_name: names.for.trim() }),
        ...(names.by === null || names.by.trim() === '' ? {} : { prepared_by_name: names.by.trim() }),
        ...(Object.keys(chosenColumns).length === 0 ? {} : { config: { columns: chosenColumns } }),
        audience: audience ?? 'client',
        period_start: from,
        period_end: to,
        currency: 'SAR',
        scope,
      }),
    onSuccess: onCreated,
  })
  /*
   * REPORT-DUPLICATE-001 — the draft's three ways out, and what «unsaved» means.
   *
   * In draft mode the builder sends EVERY field it shows, including the ones left empty, so what is stored is exactly what
   * is on screen: a column restriction that was cleared is cleared, «تلقائي» clears an identity choice the copy began with.
   * The period keeps the original's rolling or fixed reading until a date is changed, and from then it is the dates typed.
   *
   * Nothing exists on the server until «حفظ كمسودة» or «نشر التقرير» is pressed, so «إلغاء» has nothing to undo. A save or a
   * publish that is refused leaves this dialog open with everything in it.
   */
  const drafting = seed !== undefined
  const [draftId, setDraftId] = useState<string | null>(start?.id ?? null)
  const draftBody: Record<string, unknown> = {
    name: name.trim(),
    description: description.trim() === '' ? null : description.trim(),
    type: type ?? 'executive',
    mode,
    form,
    detail_level: level,
    section_settings: { sections: sectionChoice },
    branding_identity: brandingIdentity,
    prepared_for_name: (names.for ?? '').trim(),
    prepared_by_name: (names.by ?? '').trim(),
    config: { columns: chosenColumns },
    audience: audience ?? 'client',
    period_start: from,
    period_end: to,
    period_mode: start && from === start.period_start && to === start.period_end ? start.period_mode : 'fixed',
    period_kind: start && from === start.period_start && to === start.period_end ? start.period_kind : 'custom',
    scope,
  }
  const draftJson = JSON.stringify(draftBody)
  /*
   * How the copy differs from its original, for the preview (§8.3: «توضح الفرق عن التقرير الأصلي»).
   *
   * An unsaved copy opens on the original's own settings, so what the editor held when it opened IS the original; the
   * settings that no longer match are named. The name is left out: a copy always has its own. A saved draft that is
   * reopened has no original to compare with here, so it says nothing rather than comparing the draft with itself.
   */
  const [openedWith] = useState(draftBody)
  const differs = seed?.sourceId === undefined ? null : DIFF_GROUPS
    .filter((g) => g.keys.some((k) => JSON.stringify(draftBody[k]) !== JSON.stringify(openedWith[k])))
    .map((g) => (ar ? g.ar : g.en))
  const [savedJson, setSavedJson] = useState(draftJson)
  const dirty = drafting && draftJson !== savedJson
  const [leaveAsk, setLeaveAsk] = useState(false)
  const [previewOpen, setPreviewOpen] = useState(false)
  /* Escape reaches every open dialog; while the preview is on top it closes the preview and nothing underneath. */
  const requestClose = () => {
    if (previewOpen) return
    if (dirty) setLeaveAsk(true)
    else onClose()
  }
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const saveDraft = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      draftId ? saveReportDraft(projectId, draftId, body) : createReport(projectId, { ...body, draft: true, ...(seed?.sourceId ? { source_report_id: seed.sourceId } : {}) }),
    onSuccess: (row, body) => {
      setDraftId(row.id)
      setSavedJson(JSON.stringify(body))
      setLeaveAsk(false)
    },
  })
  const publish = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      draftId ? publishReportDraft(projectId, draftId, body) : createReport(projectId, { ...body, ...(seed?.sourceId ? { source_report_id: seed.sourceId } : {}) }),
    onSuccess: onCreated,
  })
  const preview = useMutation({ meta: { feedback: 'none' },
    mutationFn: (body: Record<string, unknown>) => {
      const from = draftId ?? seed?.sourceId
      return previewReportDraft(projectId, { ...body, ...(from ? { source_report_id: from } : {}) })
    },
    onSuccess: () => setPreviewOpen(true),
  })
  const incomplete = name.trim() === '' || (scope.account_ids ?? []).length === 0
  const busy = saveDraft.isPending || publish.isPending
  const failed = drafting ? [publish, saveDraft, preview].find((m) => m.isError)?.error : (create.isError ? create.error : undefined)

  const RB_FIELD_IDS: Record<string, string> = { name: 'rb-name', period_start: 'rb-from', period_end: 'rb-to' }
  const summaryErrors: FieldError[] = failed !== undefined && failed !== null
    ? (() => { const api = toApiError(failed); return api.errors ? Object.entries(api.errors).flatMap(([f, m]) => (m?.length ? [{ field: RB_FIELD_IDS[f] ?? f, message: m[0] }] : [])) : [] })()
    : []
  /* A refusal that names no field (no permission, an account that left the project) is still said, in the server's words. */
  const refusalNote = failed !== undefined && failed !== null && summaryErrors.length === 0 ? (toApiError(failed).message || (ar ? 'تعذّر تنفيذ الطلب.' : 'The request could not be completed.')) : null
  return (
    <Modal
      open
      onClose={requestClose}
      title={!drafting ? (ar ? 'منشئ التقرير' : 'Report builder') : draftId ? (ar ? 'محرر التقرير — مسودة' : 'Report editor — draft') : (ar ? 'محرر التقرير — نسخة مستقلة' : 'Report editor — independent copy')}
      /*
        Pinned, because the scope picker below fills in from two queries and used to carry these
        buttons down the screen with it — CLICK-STABLE-001.
      */
      footer={
        !drafting ? (
          <>
            <Button variant="secondary" onClick={onClose}>{ar ? 'إلغاء' : 'Cancel'}</Button>
            <Button loading={create.isPending} disabled={name.trim() === '' || (scope.account_ids ?? []).length === 0} onClick={() => create.mutate()}>{ar ? 'إنشاء وتوليد' : 'Create and generate'}</Button>
          </>
        ) : leaveAsk ? (
          <div role="alertdialog" aria-label={ar ? 'تعديلات غير محفوظة' : 'Unsaved changes'} data-testid="rb-unsaved" className="flex w-full flex-wrap items-center justify-end gap-2">
            <span className="min-w-0 flex-1 text-sm text-text-secondary">
              {ar ? 'لديك تعديلات غير محفوظة. إن أغلقت الآن فلن تُحفظ.' : 'You have unsaved changes. If you close now they will not be saved.'}
            </span>
            <Button variant="secondary" onClick={() => setLeaveAsk(false)} data-testid="rb-unsaved-stay">{ar ? 'متابعة التحرير' : 'Keep editing'}</Button>
            <Button variant="secondary" onClick={onClose} data-testid="rb-unsaved-discard">{ar ? 'إغلاق دون حفظ' : 'Close without saving'}</Button>
          </div>
        ) : (
          <div className="flex w-full flex-wrap items-center justify-end gap-2">
            <Button variant="secondary" onClick={requestClose} data-testid="rb-cancel">{ar ? 'إلغاء' : 'Cancel'}</Button>
            <Button variant="secondary" loading={preview.isPending} disabled={incomplete || busy} onClick={() => preview.mutate(draftBody)} data-testid="rb-preview">{ar ? 'معاينة' : 'Preview'}</Button>
            <Button variant="secondary" loading={saveDraft.isPending} disabled={incomplete || busy} onClick={() => saveDraft.mutate(draftBody)} data-testid="rb-save-draft">{ar ? 'حفظ كمسودة' : 'Save as draft'}</Button>
            <Button loading={publish.isPending} disabled={incomplete || busy} onClick={() => publish.mutate(draftBody)} data-testid="rb-publish">{ar ? 'نشر التقرير' : 'Publish report'}</Button>
          </div>
        )
      }
    >
      {previewOpen && preview.data && (
        <Modal open onClose={() => setPreviewOpen(false)} title={ar ? `معاينة: ${preview.data.name}` : `Preview: ${preview.data.name}`} size="xl">
          <div className="max-h-[76vh] space-y-3 overflow-y-auto" data-testid="rb-preview-body">
            <p role="status" className="rounded-xl border border-border bg-surface-secondary px-3 py-2 text-xs text-text-secondary">
              {ar
                ? 'معاينة بمحرك التقرير المنشور نفسه وبإعداداتك الحالية. لم يُحفظ شيء، ولا يوجد رابط، والتقرير الأصلي لم يتغير.'
                : 'A preview through the published report’s own engine, with your current settings. Nothing was saved, no link exists, and the original report did not change.'}
            </p>
            {differs !== null && (
              <p role="status" data-testid="rb-preview-diff" className="rounded-xl border border-border px-3 py-2 text-xs text-text-secondary">
                {differs.length === 0
                  ? (ar ? `هذه النسخة مطابقة لإعدادات التقرير الأصلي «${seed?.sourceName ?? ''}» عدا الاسم.` : `This copy matches the settings of the original report “${seed?.sourceName ?? ''}”, apart from its name.`)
                  : (ar ? `هذه النسخة تختلف عن التقرير الأصلي «${seed?.sourceName ?? ''}» في: ${differs.join('، ')}.` : `This copy differs from the original report “${seed?.sourceName ?? ''}” in: ${differs.join(', ')}.`)}
              </p>
            )}
            <div className="contents" data-approved-report>
              <InteractiveReport
                data={preview.data.data as never}
                meta={{ reportName: preview.data.name, platforms: preview.data.platforms, isDemo: false, agencyName: productName(ar ? 'ar' : 'en') }}
              />
            </div>
          </div>
        </Modal>
      )}
      <div className="space-y-4">
        {drafting && (
          <div role="status" data-testid="rb-draft-banner" className="rounded-xl border border-border bg-surface-secondary px-3 py-2 text-xs leading-relaxed text-text-secondary">
            {draftId
              ? (ar
                ? `مسودة محفوظة وغير منشورة: لا رابط لها ولا يراها العميل.${dirty ? ' فيها تعديلات لم تُحفظ بعد.' : ''}`
                : `A saved draft, not published: it has no link and no client can see it.${dirty ? ' It has changes that are not saved yet.' : ''}`)
              : (ar
                ? `نسخة مستقلة من «${seed?.sourceName ?? ''}». لم يُنشأ شيء بعد: لا تقرير ولا رابط. احفظها كمسودة أو انشرها أو ألغِ. التقرير الأصلي ورابطه لا يتغيران في كل الأحوال.`
                : `An independent copy of “${seed?.sourceName ?? ''}”. Nothing has been created yet: no report and no link. Save it as a draft, publish it, or cancel. The original report and its link do not change either way.`)}
          </div>
        )}
        {drafting && start?.share_preferences && (
          <SharePreferencesNote ar={ar} prefs={start.share_preferences} testid="rb-share-preferences">
            {ar
              ? 'إعدادات رابط التقرير الأصلي محفوظة مع هذه النسخة كتفضيلات فقط. لا يُنشأ رابط الآن ولا عند النشر: ستجدها معبأة في نافذة «روابط العميل» عندما تشارك النسخة، ويمكنك تغييرها هناك.'
              : 'The original report’s link settings are kept with this copy as preferences only. No link is made now or on publishing: you will find them filled in under “Client links” when you share the copy, and you can change them there.'}
          </SharePreferencesNote>
        )}
        {refusalNote && <p role="alert" data-testid="rb-refusal" className="rounded-xl border border-danger px-3 py-2 text-sm text-danger">{refusalNote}</p>}
        {summaryErrors.length > 0 && <ErrorSummary errors={summaryErrors} title={ar ? 'صحّح هذه الأخطاء' : 'Please correct the following'} />}
        <Field label={ar ? 'اسم التقرير' : 'Report name'} htmlFor="rb-name">
          <input id="rb-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={ar ? 'مثال: التقرير الشهري — يوليو' : 'e.g. Monthly report — July'} className="w-full rounded-xl border border-border bg-surface px-3 py-2.5 text-base outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20" />
        </Field>
        <Field label={ar ? 'وصف (اختياري)' : 'Description (optional)'} htmlFor="rb-description">
          <textarea id="rb-description" value={description} maxLength={500} rows={2} onChange={(e) => setDescription(e.target.value)} placeholder={ar ? 'يظهر في التقرير وفي معاينة الرابط إن كتبته' : 'Shown in the report and the link preview only if you write one'} className="w-full rounded-xl border border-border bg-surface px-3 py-2.5 text-base outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20" />
        </Field>
        {/* REPORT-OBJECTIVE-FIRST-001 (Owner 2026-11-30) — the objective right after the name: it is the report's standard. */}
        <ReportObjectiveChips value={scope} onChange={setScope} />
        <SelectField
          label={ar ? 'نوع التقرير' : 'Report type'}
          value={type}
          onChange={setType}
          options={types.options}
          loading={types.isPending}
          optionsError={types.error}
          onRetry={() => types.refetch()}
          clearable={false}
        />
        {/*
          REPORT-PRODUCT-MODEL-001 — the product is mode × form, and only one of them was being asked.

          The backend has accepted `mode` since the model was written and defaults it to `snapshot`.
          The builder never offered it, so EVERY report an operator created was a snapshot and the
          live link — the dashboard a client filters, which the product sells as its own mode — could
          not be reached from the one screen that makes reports.

          Stated as a choice between two readers rather than two settings, because that is what it
          is: a snapshot is the document that was signed off and cannot change underneath anybody, a
          live link keeps answering as the numbers move. `LiveSharedReport`'s own note says folding
          them together would force the page to mislabel one half of itself.
        */}
        <Field label={ar ? 'نوع الرابط' : 'Report mode'}>
          <div className="grid grid-cols-2 gap-2">
            {([
              { key: 'snapshot' as const, ar: 'لقطة ثابتة', en: 'Snapshot',
                hintAr: 'أرقام محفوظة لا تتغيّر بعد الإصدار', hintEn: 'Figures frozen at issue, never move' },
              { key: 'live' as const, ar: 'تقرير رابط', en: 'Link Report',
                hintAr: 'لوحة يفلترها العميل وتتحدّث', hintEn: 'A dashboard the client filters, kept current' },
            ]).map((o) => (
              <button
                key={o.key}
                type="button"
                data-testid={`rb-mode-${o.key}`}
                aria-pressed={mode === o.key}
                onClick={() => setMode(o.key)}
                className={`rounded-xl border p-3 text-start transition-colors ${
                  mode === o.key ? 'border-brand-500 bg-brand-500/5' : 'border-border hover:border-border-strong'
                }`}
              >
                <span className="block text-sm font-bold text-text-primary">{ar ? o.ar : o.en}</span>
                <span className="mt-0.5 block text-[11px] text-text-secondary">{ar ? o.hintAr : o.hintEn}</span>
              </button>
            ))}
          </div>
        </Field>
        <Field label={ar ? 'مستوى التفصيل' : 'Detail level'}>
          <div className="grid grid-cols-3 gap-2">
            {DETAIL_LEVELS.map((o) => (
              <button
                key={o.key}
                type="button"
                data-testid={`rb-level-${o.key}`}
                aria-pressed={level === o.key}
                onClick={() => setLevel(o.key)}
                className={`rounded-xl border p-3 text-start transition-colors ${
                  level === o.key ? 'border-brand-500 bg-brand-500/5' : 'border-border hover:border-border-strong'
                }`}
              >
                <span className="block text-sm font-bold text-text-primary">{ar ? o.ar : o.en}</span>
                <span className="mt-0.5 block text-[11px] text-text-secondary">{ar ? o.noteAr : o.noteEn}</span>
              </button>
            ))}
          </div>
        </Field>
        {/*
          REPORT-SETUP-001 — Branding: the CLIENT's logo and the PRESENTING company's logo, set here.
          The client's identity is the report's primary one and the only custom mark a shared link
          wears; the company's is secondary attribution inside the report.
        */}
        <ReportIdentityCards projectId={projectId} ar={ar} names={names} onNames={setNames} />
        {/*
          REPORT-CREATION-UX-001 — WHOSE report this is, said at creation.

          A report about a client resolves at the client layer: the client's name leads and the
          client's mark is the one drawn, with the agency underneath as «بواسطة». That is right for
          most client reports and wrong for an agency that wants its OWN mark on the document it
          issued — and there was no way to say so, because nothing in this screen ever wrote
          `config['branding']`, which every surface already reads.

          «تلقائي» is a real third answer, not a disabled state: it leaves the hierarchy deciding,
          which is what every report made before this one did.

          What is sent is a LAYER, never an identity. The name and the mark are resolved on the
          server by `SharedLinkBranding` — a screen that could post a `logo_url` could put any
          agency's mark on any client's report.
        */}
        <Field label={ar ? 'هوية التقرير' : 'Report identity'}>
          <div className="grid grid-cols-3 gap-2">
            {([
              { key: null, ar: 'تلقائي', en: 'Automatic',
                hintAr: 'العميل إن وُجد، وإلا الوكالة', hintEn: 'The client if there is one, else the agency' },
              { key: 'client' as const, ar: 'هوية العميل', en: "The client's",
                hintAr: 'اسم العميل وشعاره في المقدّمة', hintEn: 'Their name and mark lead' },
              { key: 'agency' as const, ar: 'هوية الوكالة', en: "The agency's",
                hintAr: 'اسمك وشعارك، والعميل تحتهما', hintEn: 'Yours lead, the client underneath' },
            ]).map((o) => (
              <button
                key={o.key ?? 'auto'}
                type="button"
                data-testid={`rb-identity-${o.key ?? 'auto'}`}
                aria-pressed={brandingIdentity === o.key}
                onClick={() => setBrandingIdentity(o.key)}
                className={`rounded-xl border p-3 text-start transition-colors ${
                  brandingIdentity === o.key ? 'border-brand-500 bg-brand-500/5' : 'border-border hover:border-border-strong'
                }`}
              >
                <span className="block text-sm font-bold text-text-primary">{ar ? o.ar : o.en}</span>
                <span className="mt-0.5 block text-[11px] text-text-secondary">{ar ? o.hintAr : o.hintEn}</span>
              </button>
            ))}
          </div>
        </Field>
        {/*
          REPORT-CREATION-UX-001 — the builder SAYS what it is about to make.

          The audience already decides which sections a report carries — the registry holds a
          `default_client` and a `default_internal` per section — and the builder chose one without
          ever naming the consequence. An operator picked «client» and found out what that meant by
          opening the finished report.

          So the choice states its own result, in the reader's language, and says it can be changed
          afterwards rather than implying this is the last chance. Nothing is editable here on
          purpose: a full section picker inside a modal that already carries seven decisions would
          trade one silence for a wall, and the sections panel on the report is where the fine
          control belongs.

          It fails QUIET. A registry that will not load leaves the builder exactly as it was; a
          creation screen that blocked on a description of itself would be worse than one that says
          nothing.
        */}
        {sectionPreview.length > 0 && (
          <fieldset data-testid="rb-sections" className="-mt-1 grid gap-1.5 rounded-xl border border-border p-3">
            <legend className="px-1 text-xs font-bold text-text-muted">{ar ? 'أقسام التقرير' : 'Report sections'}</legend>
            {sectionPreview.map((x) => (
              <label key={x.key} className="flex items-center gap-2 text-xs text-text-primary">
                <input
                  type="checkbox"
                  data-testid={`rb-section-${x.key}`}
                  checked={x.on}
                  onChange={(e) => setSectionChoice((c) => ({ ...c, [x.key]: e.target.checked }))}
                />
                <span>{ar ? x.title_ar : x.title_en}</span>
              </label>
            ))}
          </fieldset>
        )}
        {/* REPORT-TABLES-OWNER-COLUMNS-001 — the table columns, chosen here and saved with the report. Closed by default: every column is the default. */}
        <details data-testid="rb-columns" className="rounded-xl border border-border p-3">
          <summary className="cursor-pointer text-xs font-bold text-text-muted">{ar ? 'أعمدة الجداول' : 'Table columns'}</summary>
          <div className="mt-2 grid gap-2">
            <ColumnPicker value={columnChoice.platforms ?? null} onChange={(next) => setColumnChoice((c) => ({ ...c, platforms: next }))} ar={ar} />
            {(['accounts', 'content', 'days'] as const).map((table) => (
              <ColumnPicker key={table} table={table} value={columnChoice[table] ?? null} onChange={(next) => setColumnChoice((c) => ({ ...c, [table]: next }))} ar={ar} />
            ))}
          </div>
        </details>
        <div data-testid="builder-audience">
        <SelectField
          label={ar ? 'هذا التقرير موجّه إلى' : 'This report is for'}
          value={audience}
          onChange={setAudience}
          options={audiences.options}
          loading={audiences.isPending}
          optionsError={audiences.error}
          onRetry={() => audiences.refetch()}
          clearable={false}
        />
        </div>
        <div className="grid gap-3">
          <Field label={ar ? 'الفترة' : 'Period'} htmlFor="rb-from"><DateRangeField id="rb-from" testId="report-period" from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t) }} /></Field>
        </div>
        <div className="border-t border-border pt-4">
          {/*
            The audience decides what the picker may name — see `ReportScopePicker`. It sits directly
            above this control, so changing it re-shapes the axes underneath immediately.
          */}
          <ReportScopePicker projectId={projectId} value={scope} onChange={setScope} audience={audience ?? 'client'} hideObjectives />
        </div>
      </div>
    </Modal>
  )
}

function ReportPreview({ projectId, id, onClose }: { projectId: string; id: string; onClose: () => void }) {
  const ar = useAr()
  const q = useQuery({ queryKey: ['report', projectId, id], queryFn: () => getReport(projectId, id) })
  const r = q.data as ReportDetail | undefined
  const platforms = r?.scope_options?.platforms ?? (r?.data?.platforms ?? []).map((p) => String(p.provider))
  return (
    <Modal open onClose={onClose} title={r?.name ?? (ar ? 'معاينة التقرير' : 'Report preview')} size="xl">
      {q.isLoading ? (
        <Skeleton className="h-64 w-full" />
      ) : !r?.data ? (
        <p className="py-8 text-center text-sm text-text-secondary">{r?.status === 'failed'
            ? (ar ? `فشل: ${r.error}` : `Failed: ${r.error}`)
            : (ar ? 'التقرير قيد المعالجة…' : 'The report is still processing…')}</p>
      ) : (
        <div className="max-h-[76vh] space-y-4 overflow-y-auto">
          <AnnotationsPanel projectId={projectId} reportId={id} />
          <AttentionDecisionsPanel projectId={projectId} reportId={id} ar={ar} />
          <div className="contents" data-approved-report>
            <InteractiveReport
              data={r.data as never}
              meta={{ reportName: r.name, platforms, isDemo: r.is_demo, agencyName: productName(ar ? 'ar' : 'en') }}
            />
          </div>
        </div>
      )}
    </Modal>
  )
}

export function ShareManager({ projectId, reportId, onClose }: { projectId: string; reportId: string; onClose: () => void }) {
  const ar = useAr()
  const qc = useQueryClient()
  const shares = useQuery({ queryKey: ['shares', projectId, reportId], queryFn: () => listShares(projectId, reportId) })

  /*
   * The report itself, so the scope pickers offer what this report actually covers.
   *
   * An operator narrowing a link should be choosing from the campaigns and platforms in front of them,
   * not typing ids. Sourcing the options from the report also means the ceiling can never be set wider
   * than the document it came from — the picker cannot offer what the report does not contain.
   */
  const detail = useQuery({ queryKey: ['report', projectId, reportId], queryFn: () => getReport(projectId, reportId) })
  const allCampaigns = useMemo(
    () => (detail.data?.scope_options?.campaigns ?? detail.data?.data?.campaigns ?? []).map((c) => ({
      id: String(c.campaign_id ?? ''),
      name: String(c.campaign_name ?? '—'),
    })).filter((c) => c.id !== ''),
    [detail.data],
  )
  const allProviders = useMemo(
    () => detail.data?.scope_options?.platforms ?? [...new Set((detail.data?.data?.platforms ?? []).map((p) => String(p.provider ?? '')).filter(Boolean))],
    [detail.data],
  )

  // REPORT-GENERIC-LABELS-001 — asked before the link exists as well as after.
  const [genericNames, setGenericNames] = useState<GenericNameKind[]>([])
  const [opts, setOpts] = useState({ password: '', allow_download: true, hide_spend: true, hide_revenue: false, hide_campaign_names: false, watermark: false, expires_at: '' })
  const [live, setLive] = useState(false)
  /*
   * The FORM is a per-LINK choice, and it is not the same question as live-or-fixed (§15.12).
   *
   * One generated report is legitimately two documents: the board reads the summary and the
   * performance manager reads the detail. Before this the form came from the report row, so sending
   * both meant generating the report twice — two snapshots, and a fortnight later two different
   * answers to the same question. `''` means «whatever this report is», which is what a link made
   * before this existed does.
   */
  const [form, setForm] = useState('')
  // REPORT-ADS-ALL-ON-001 — the report's own share dialog starts from the same default as the live-link builder.
  const [creatives, setCreatives] = useState<CreativeSharing>(defaultCreativeSharing)
  /*
   * ATTRIB-VIS-001 — off unless the operator turns it on, for this link.
   *
   * The attribution panel compares what the platforms claim with what the shop recorded. That is a
   * sentence about the agency's own reporting as much as about the campaigns, so it is published
   * deliberately or not at all.
   */
  const [showAttribution, setShowAttribution] = useState(false)
  const [scopeCampaigns, setScopeCampaigns] = useState<string[]>([])
  const [scopeProviders, setScopeProviders] = useState<string[]>([])
  const [created, setCreated] = useState<CreatedShare | null>(null)
  const [copied, setCopied] = useState(false)
  const [logsFor, setLogsFor] = useState<string | null>(null)
  const [editing, setEditing] = useState<ShareRow | null>(null)

  /*
   * REPORT-DUPLICATE-001 — a copy opens this form filled from its original link's switches, once, when the report arrives.
   *
   * Filled, not applied: nothing is sent until «إنشاء رابط آمن», and every field can still be changed. The password and the
   * expiry are not among them, so they are asked again here. A report that was not copied keeps the defaults above.
   */
  const prefs = detail.data?.share_preferences ?? null
  const [prefilledFor, setPrefilledFor] = useState<string | null>(null)
  if (prefs !== null && prefilledFor !== reportId) {
    setPrefilledFor(reportId)
    setOpts((o) => ({
      ...o,
      allow_download: prefs.allow_download ?? o.allow_download,
      hide_spend: prefs.hide_spend ?? o.hide_spend,
      hide_revenue: prefs.hide_revenue ?? o.hide_revenue,
      hide_campaign_names: prefs.hide_campaign_names ?? o.hide_campaign_names,
      watermark: prefs.watermark ?? o.watermark,
    }))
    setGenericNames(prefs.generic_names)
    setForm(prefs.form ?? '')
    setLive(prefs.mode === 'live')
    setShowAttribution(prefs.sections.attribution === true)
    setCreatives((c) => ({ ...c, permissions: { ...c.permissions, ...prefs.creatives } }))
  }

  const create = useMutation({
    mutationFn: () =>
      createShare(projectId, reportId, {
        allow_download: opts.allow_download,
        hide_spend: opts.hide_spend,
        hide_revenue: opts.hide_revenue,
        hide_campaign_names: opts.hide_campaign_names,
        ...(genericNames.length > 0 ? { generic_names: genericNames } : {}),
        watermark: opts.watermark,
        ...(opts.password ? { password: opts.password } : {}),
        ...(opts.expires_at ? { expires_at: opts.expires_at } : {}),
        /*
         * Both facts, always stated (§15.12).
         *
         * `mode` is sent explicitly so that choosing which creatives a link may show — which writes
         * a scope — cannot silently turn a frozen report into a live one.
         */
        mode: live ? 'live' : 'snapshot',
        ...(form ? { form } : {}),
        ...creativeSharingBody(creatives),
        sections: { attribution: showAttribution },
        /*
         * An empty picker means "everything this report covers", which the backend fills in from the
         * report itself — see ReportShareController::scopeFor. Sending [] would be read as a ceiling of
         * nothing and produce a link showing no data at all.
         */
        ...(live
          ? {
              live: true,
              ...(scopeCampaigns.length ? { campaign_ids: scopeCampaigns } : {}),
              ...(scopeProviders.length ? { providers: scopeProviders } : {}),
            }
          : {}),
      }),
    onSuccess: (s) => {
      setCreated(s)
      qc.invalidateQueries({ queryKey: ['shares', projectId, reportId] })
    },
  })
  const revoke = useMutation({
    mutationFn: (id: string) => revokeShare(projectId, reportId, id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['shares', projectId, reportId] }),
  })
  /* REPORT-LINK-PAUSE-001 — the reversible switch; «إلغاء» below stays the permanent one. */
  const pause = useMutation({
    mutationFn: ({ id, on }: { id: string; on: boolean }) => (on ? pauseShare : resumeShare)(projectId, reportId, id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['shares', projectId, reportId] }),
  })
  /* The CURRENT link, copied: nothing is created and the type does not change. An older link (token never kept) says so. */
  const [copyNote, setCopyNote] = useState<{ id: string; text: string } | null>(null)
  const copyCurrent = useMutation({
    mutationFn: (id: string) => getCurrentShareLink(projectId, reportId, id),
    onSuccess: async (r, id) => {
      if (r.available && r.url) {
        await navigator.clipboard.writeText(r.url)
        setCopyNote({ id, text: ar ? 'نُسخ الرابط الحالي — لم يُنشأ رابط جديد.' : 'Current link copied — no new link was made.' })
      } else {
        setCopyNote({ id, text: r.reason === 'revoked'
          ? (ar ? 'الرابط ملغى نهائيًا.' : 'This link is permanently revoked.')
          : (ar ? 'أُنشئ هذا الرابط قبل دعم النسخ ولا يمكن استرجاع عنوانه؛ استخدم العنوان الذي أُرسل سابقًا.' : 'This link predates copy support, so its address cannot be recovered; use the address you sent earlier.') })
      }
    },
  })
  /* Live <-> Snapshot on the same URL: ask first (nothing is written), show what will happen, then confirm. */
  const [pendingConvert, setPendingConvert] = useState<{ id: string; to: 'live' | 'snapshot'; notice: string } | null>(null)
  const convert = useMutation({
    mutationFn: ({ id, to, confirm }: { id: string; to: 'live' | 'snapshot'; confirm: boolean }) => convertShare(projectId, reportId, id, to, confirm),
    onSuccess: (r, v) => {
      if (r.requires_confirmation) setPendingConvert({ id: v.id, to: v.to, notice: ar ? r.notice.ar : r.notice.en })
      else {
        setPendingConvert(null)
        qc.invalidateQueries({ queryKey: ['shares', projectId, reportId] })
      }
    },
  })
  const renew = useMutation({
    mutationFn: ({ id, until }: { id: string; until: string }) => renewShare(projectId, reportId, id, until),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['shares', projectId, reportId] }),
  })

  /*
   * The link the SERVER says it is, not one assembled from whatever host this tab happens to be on.
   *
   * This used to be `window.location.origin + created.url`, which is right on production and quietly
   * wrong everywhere else: an operator reviewing on staging, on a preview deployment or on localhost
   * copied a host only they could reach and sent it to a client. Silent on the sending side, total
   * on the receiving one. `created.url` is now the canonical `https://campaignshub.io/r/…`.
   */
  const fullUrl = created?.url ?? ''
  const copy = () => {
    navigator.clipboard.writeText(fullUrl).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  }

  const Toggle = ({ k, label }: { k: keyof typeof opts; label: string }) => (
    <label className="flex cursor-pointer items-center justify-between rounded-xl border border-border px-3 py-2 text-sm">
      <span>{label}</span>
      <input type="checkbox" checked={opts[k] as boolean} onChange={(e) => setOpts((o) => ({ ...o, [k]: e.target.checked }))} className="h-4 w-4 accent-brand-600" />
    </label>
  )

  return (
    <Modal open onClose={onClose} title={ar ? 'روابط العميل الآمنة' : 'Secure client links'} size="lg">
      <div className="space-y-4">
        {created ? (
          <div className="rounded-2xl border border-brand-200 bg-[var(--brand-background)] p-4">
            <div className="mb-2 flex items-center gap-2 text-sm font-bold text-brand-700"><Link2 size={16} /> {ar ? 'تم إنشاء الرابط — انسخه الآن (يُعرض مرة واحدة)' : 'Link created — copy it now, it is shown once'}</div>
            <div className="flex items-center gap-2">
              <input readOnly value={fullUrl} className="tnum flex-1 rounded-lg border border-border bg-surface px-3 py-2 text-xs" />
              <Button size="sm" onClick={copy}>{copied ? <Check size={15} /> : <Copy size={15} />} {copied ? (ar ? 'نُسخ' : 'Copied') : (ar ? 'نسخ' : 'Copy')}</Button>
            </div>
            <button onClick={() => setCreated(null)} className="mt-2 text-xs font-semibold text-brand-700 hover:underline">{ar ? 'إنشاء رابط آخر' : 'Create another link'}</button>
          </div>
        ) : (
          <div className="space-y-3">
            {prefs !== null && (
              <SharePreferencesNote ar={ar} prefs={prefs} testid="share-prefilled-note">
                {ar
                  ? 'هذا التقرير نسخة، والخيارات أدناه معبأة من إعدادات رابط التقرير الأصلي. لم يُنشأ رابط بعد: راجعها وغيّر ما تشاء ثم اضغط «إنشاء رابط آمن».'
                  : 'This report is a copy, and the options below are filled from the original report’s link settings. No link has been made yet: review them, change what you like, then press “Create a secure link”.'}
              </SharePreferencesNote>
            )}
            {/*
              Live or fixed, chosen first, because it changes what the rest of this form means.
              A fixed link shares the document that was signed off; a live one shares a dashboard the
              client can filter, bounded by the two pickers below and by nothing else.
            */}
            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border bg-surface-secondary p-3">
              <input
                type="checkbox"
                data-testid="share-live"
                checked={live}
                onChange={(e) => setLive(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-brand-600"
              />
              <span className="text-sm">
                <b className="block font-semibold">{ar ? 'رابط لحظي يتحدث تلقائيًا' : 'A live link that keeps updating'}</b>
                <span className="text-xs text-text-secondary">
                  {ar
                    ? 'يرى العميل أحدث الأرقام ويستطيع تغيير الفترة والمنصة والحملة، ضمن ما تختاره أدناه فقط.'
                    : 'The client sees current figures and can change period, platform and campaign — only within what you choose below.'}
                </span>
              </span>
            </label>

            {live && (
              <div className="grid gap-2 rounded-xl border border-border p-3" data-testid="share-scope">
                <span className="text-xs font-bold text-text-muted">{ar ? 'ما الذي يستطيع هذا الرابط عرضه؟' : 'What may this link show?'}</span>

                {allProviders.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {allProviders.map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setScopeProviders((s) => (s.includes(p) ? s.filter((v) => v !== p) : [...s, p]))}
                        className={`rounded-lg border px-2 py-1 text-xs font-semibold ${scopeProviders.includes(p) ? 'border-brand-500 bg-[var(--brand-background)] text-brand-700' : 'border-border text-text-secondary'}`}
                      >
                        {providerLabel(canonicalPlatform(p), ar ? 'ar' : 'en')}
                      </button>
                    ))}
                  </div>
                )}

                {allCampaigns.length > 0 && (
                  <div className="grid max-h-32 gap-1 overflow-y-auto">
                    {allCampaigns.map((c) => (
                      <label key={c.id} className="flex items-center gap-2 text-xs">
                        <input
                          type="checkbox"
                          checked={scopeCampaigns.includes(c.id)}
                          onChange={() => setScopeCampaigns((s) => (s.includes(c.id) ? s.filter((v) => v !== c.id) : [...s, c.id]))}
                          className="h-3.5 w-3.5 accent-brand-600"
                        />
                        <span className="truncate">{c.name}</span>
                      </label>
                    ))}
                  </div>
                )}

                <p className="text-[11px] text-text-muted">
                  {ar
                    ? 'اترك الاختيار فارغًا ليشمل الرابط كل ما يغطيه هذا التقرير.'
                    : 'Leave empty to cover everything this report already covers.'}
                </p>
              </div>
            )}

            {/*
              How much of the report this link is — a separate question from live-or-fixed, and asked
              separately. All four combinations are valid: a summary can be live, a detailed report
              can be a snapshot.
            */}
            <Field label={ar ? 'شكل التقرير في هذا الرابط' : 'The form this link presents'}>
              <ChoiceSelect
                data-testid="share-form"
                value={form}
                onChange={(e) => setForm(e.target.value)}
                className="w-full rounded-xl border border-border bg-surface px-3 py-2.5 text-base"
              >
                <option value="">{ar ? 'كما هو التقرير' : 'As the report is'}</option>
                <option value="executive_summary">{ar ? 'ملخص تنفيذي' : 'Executive summary'}</option>
                <option value="detailed">{ar ? 'تقرير تفصيلي' : 'Detailed report'}</option>
              </ChoiceSelect>
            </Field>

            <ShareCreativeControls projectId={projectId} value={creatives} onChange={setCreatives} />
            <AttributionWindowControl projectId={projectId} />

            {/*
              ATTRIB-VIS-001 — its own control, because it publishes its own kind of thing.

              Off leaves the section out of the payload and the endpoint answering 404, so there is
              nothing to hide in the interface and nothing to strip from the export.
            */}
            <label
              data-testid="share-attribution"
              className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border p-3"
            >
              <input
                type="checkbox"
                checked={showAttribution}
                onChange={(e) => setShowAttribution(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[var(--brand-600)]"
              />
              <span className="text-sm">
                <b className="block font-semibold">{ar ? 'إظهار شفافية الإسناد' : 'Show attribution transparency'}</b>
                <span className="text-text-secondary">
                  {ar
                    ? 'يعرض ما أبلغت به المنصات مقابل ما أكده المتجر، مع نموذج الإسناد وحالة معالجة التكرار.'
                    : 'Shows what the platforms reported against what the store confirmed, with the attribution model and deduplication status.'}
                </span>
              </span>
            </label>

            <div className="grid gap-2 sm:grid-cols-2">
              <Toggle k="allow_download" label={ar ? 'السماح بالتنزيل' : 'Allow download'} />
              <Toggle k="watermark" label={ar ? 'علامة مائية' : 'Watermark'} />
              <Toggle k="hide_spend" label={ar ? 'إخفاء الإنفاق' : 'Hide spend'} />
              <Toggle k="hide_revenue" label={ar ? 'إخفاء الإيرادات' : 'Hide revenue'} />
              <Toggle k="hide_campaign_names" label={ar ? 'إخفاء أسماء الحملات' : 'Hide campaign names'} />
            </div>
            <GenericNameChoices ar={ar} chosen={genericNames} onChange={setGenericNames} testid="share-generic-names" />
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label={ar ? 'كلمة مرور (اختياري)' : 'Password (optional)'}><input type="text" value={opts.password} onChange={(e) => setOpts((o) => ({ ...o, password: e.target.value }))} placeholder={ar ? '4 أحرف فأكثر' : '4 characters or more'} className="w-full rounded-xl border border-border bg-surface px-3 py-2.5 text-base" /></Field>
              <Field label={ar ? 'تاريخ الانتهاء (اختياري)' : 'Expiry date (optional)'}><DateField value={opts.expires_at} onChange={(v) => setOpts((o) => ({ ...o, expires_at: v }))} /></Field>
            </div>
            <Button loading={create.isPending} onClick={() => create.mutate()}><Share2 size={16} /> {ar ? 'إنشاء رابط آمن' : 'Create a secure link'}</Button>
          </div>
        )}

        <div>
          <h4 className="mb-2 text-sm font-bold">{ar ? 'الروابط الحالية' : 'Existing links'}</h4>
          {shares.isLoading ? (
            <Skeleton className="h-16 w-full" />
          ) : (shares.data?.length ?? 0) === 0 ? (
            <p className="text-sm text-text-muted">{ar ? 'لا روابط بعد.' : 'No links yet.'}</p>
          ) : (
            <div className="space-y-2">
              {shares.data!.map((s: ShareRow) => (
                <div key={s.id} data-testid="share-row" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3 text-sm">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${s.active ? 'bg-[var(--positive-background)] text-success' : 'bg-surface-secondary text-text-muted'}`}>{s.active ? (ar ? 'نشط' : 'Active') : s.revoked_at ? (ar ? 'مُلغى' : 'Revoked') : s.paused_at ? (ar ? 'متوقف' : 'Paused') : (ar ? 'منتهٍ' : 'Expired')}</span>
                    {/* Which kind of link this is, said plainly — the client's experience differs entirely. */}
                    <span className="rounded-full border border-border px-2 py-0.5 text-xs font-semibold text-text-secondary">
                      {s.mode === 'live' ? (ar ? 'لحظي' : 'Live') : (ar ? 'ثابت' : 'Fixed')}
                    </span>
                    {s.password_protected && <span className="text-xs text-text-muted">🔒 {ar ? 'محمي' : 'Protected'}</span>}
                    {s.hide_spend && <span className="text-xs text-text-muted">{ar ? 'إنفاق مخفي' : 'Spend hidden'}</span>}
                    <span className="tnum text-xs text-text-muted">{s.view_count} {ar ? 'مشاهدة' : 'views'}</span>
                    {s.expires_at && <span className="tnum text-xs text-text-muted">{ar ? 'ينتهي' : 'expires'} {fmtDate(s.expires_at)}</span>}
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <button type="button" data-testid={`share-copy-${s.id}`} disabled={copyCurrent.isPending} onClick={() => copyCurrent.mutate(s.id)} className="text-xs font-semibold text-text-secondary hover:underline">
                      {ar ? 'نسخ الرابط الحالي' : 'Copy current link'}
                    </button>
                    {(s.active || s.paused_at) && (
                      <button
                        type="button"
                        data-testid={`share-convert-${s.id}`}
                        onClick={() => convert.mutate({ id: s.id, to: s.mode === 'live' ? 'snapshot' : 'live', confirm: false })}
                        className="text-xs font-semibold text-text-secondary hover:underline"
                      >
                        {s.mode === 'live' ? (ar ? 'تحويل إلى ثابت' : 'Convert to Snapshot') : (ar ? 'تحويل إلى لحظي' : 'Convert to Live')}
                      </button>
                    )}
                    <button onClick={() => setLogsFor(s.id)} className="text-xs font-semibold text-text-secondary hover:underline">
                      {ar ? 'سجل الفتح' : 'Access history'}
                    </button>
                    {/* Pause / resume leads the actions: it is the urgent one, and it keeps everything. */}
                    {(s.active || s.paused_at) && (
                      <button
                        type="button"
                        data-testid={`share-pause-${s.id}`}
                        aria-pressed={Boolean(s.paused_at)}
                        disabled={pause.isPending}
                        onClick={() => pause.mutate({ id: s.id, on: !s.paused_at })}
                        className={`rounded-lg px-2.5 py-1 text-xs font-bold focus-visible:outline-2 focus-visible:outline-brand-500 ${s.paused_at ? 'bg-brand-600 text-white hover:bg-brand-700' : 'border border-warning text-warning hover:bg-[var(--warning-background)]'}`}
                      >
                        {s.paused_at ? (ar ? 'تفعيل الرابط' : 'Resume link') : (ar ? 'إيقاف الرابط' : 'Pause link')}
                      </button>
                    )}
                    {(s.active || s.paused_at) && (
                      <>
                        <button data-testid={`share-edit-${s.id}`} onClick={() => setEditing(s)} className="text-xs font-semibold text-text-secondary hover:underline">
                          {ar ? 'تعديل' : 'Edit'}
                        </button>
                        {/*
                          Renew pushes the expiry out by a month from today rather than opening a date
                          picker. The action an operator wants here is «keep this working», and asking
                          them to pick a date to express that is a step for nothing.
                        */}
                        <button
                          disabled={renew.isPending} onClick={() => renew.mutate({ id: s.id, until: new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10) })}
                          className="text-xs font-semibold text-text-secondary hover:underline"
                        >
                          {ar ? 'تمديد شهر' : 'Extend a month'}
                        </button>
                        <button disabled={revoke.isPending} onClick={() => revoke.mutate(s.id)} className="text-xs font-semibold text-danger hover:underline">{ar ? 'إلغاء' : 'Revoke'}</button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {copyNote && <p role="status" data-testid="share-copy-note" className="text-xs text-text-secondary">{copyNote.text}</p>}
        {pendingConvert && (
          <div role="alertdialog" aria-label={ar ? 'تأكيد التحويل' : 'Confirm conversion'} data-testid="share-convert-confirm" className="rounded-xl border border-warning p-3 text-sm">
            <p className="mb-2">{pendingConvert.notice}</p>
            <div className="flex gap-2">
              <Button size="sm" loading={convert.isPending} onClick={() => convert.mutate({ id: pendingConvert.id, to: pendingConvert.to, confirm: true })} data-testid="share-convert-go">{ar ? 'تأكيد التحويل' : 'Confirm'}</Button>
              <Button size="sm" variant="secondary" onClick={() => setPendingConvert(null)}>{ar ? 'إلغاء' : 'Cancel'}</Button>
            </div>
          </div>
        )}
        {logsFor && <ShareAccessHistory projectId={projectId} reportId={reportId} shareId={logsFor} onClose={() => setLogsFor(null)} />}
        {editing && (
          <ShareEditDialog
            projectId={projectId}
            reportId={reportId}
            share={editing}
            onClose={() => setEditing(null)}
            onSaved={() => qc.invalidateQueries({ queryKey: ['shares', projectId, reportId] })}
          />
        )}
      </div>
    </Modal>
  )
}

/**
 * Who opened a link, and when — the answer to «did the client actually see the report?».
 *
 * Shows denials too, not only views. A run of `denied` rows against a password-protected link is the
 * difference between «the client never opened it» and «the client could not get in», and an operator
 * who only ever sees successful views will keep resending a link that works.
 */
function ShareAccessHistory({
  projectId,
  reportId,
  shareId,
  onClose,
}: {
  projectId: string
  reportId: string
  shareId: string
  onClose: () => void
}) {
  const ar = useAr()
  const logs = useQuery({
    queryKey: ['share-logs', projectId, reportId, shareId],
    queryFn: () => shareLogs(projectId, reportId, shareId),
  })

  const label = (action: string) =>
    action === 'view' ? (ar ? 'فتح' : 'Opened')
      : action === 'download' ? (ar ? 'تنزيل' : 'Downloaded')
        : action === 'denied' ? (ar ? 'رُفض' : 'Denied')
          : action

  return (
    <Modal open onClose={onClose} title={ar ? 'سجل فتح الرابط' : 'Link access history'} size="md">
      <ShareAnalyticsStrip projectId={projectId} reportId={reportId} shareId={shareId} />
      {logs.isLoading ? (
        <Skeleton className="h-24 w-full" />
      ) : (logs.data?.length ?? 0) === 0 ? (
        <p className="py-6 text-center text-sm text-text-muted">
          {ar ? 'لم يُفتح هذا الرابط بعد.' : 'This link has not been opened yet.'}
        </p>
      ) : (
        <div className="max-h-80 overflow-y-auto" data-testid="share-log-list">
          <table className="w-full text-start text-sm">
            <thead className="text-xs text-text-muted">
              <tr>
                <th className="p-2 text-start font-semibold">{ar ? 'الحدث' : 'Event'}</th>
                <th className="p-2 text-start font-semibold">{ar ? 'الوقت' : 'When'}</th>
                <th className="p-2 text-start font-semibold">IP</th>
              </tr>
            </thead>
            <tbody>
              {logs.data!.map((l, i) => (
                <tr key={i} className="border-t border-border">
                  <td className="p-2">
                    <span className={l.action === 'denied' ? 'font-semibold text-danger' : ''}>{label(l.action)}</span>
                    {l.detail && <span className="ms-1 text-xs text-text-muted">({l.detail})</span>}
                  </td>
                  <td className="p-2 text-xs text-text-secondary"><span className="tnum">{fmtDateTime(l.created_at)}</span></td>
                  <td className="p-2 text-xs text-text-muted"><span className="tnum">{l.ip ?? '—'}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  )
}

/**
 * The report list as cards — the phone's only readable form, and the desktop's «cards» view.
 *
 * One component rather than two copies: the pair drifted the moment one of them gained a field, and
 * a reader switching orientation would find a different list of facts about the same report.
 */
function ReportCards({
  rows, ar, typeLabel, onOpen, onEditOriginal, onDuplicate, onCopyLink,
}: {
  rows: ReportRow[]
  ar: boolean
  typeLabel: (type: string) => string
  onOpen: (id: string) => void
  onEditOriginal: (r: ReportRow) => void
  onDuplicate: (id: string) => void
  onCopyLink: (id: string) => void
}) {
  return (
    <div className="grid grid-cols-1 gap-3 p-3 sm:grid-cols-2 xl:grid-cols-3">
      {rows.map((r) => (
        <div key={r.id} className="flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-surface p-4 transition-colors hover:border-brand-400">
          <button
            onClick={() => onOpen(r.id)}
            data-testid="report-card"
            className="flex min-w-0 flex-col gap-2 text-start"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="line-clamp-2 min-w-0 font-bold text-text-primary">{r.name}</span>
              <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS_STYLE[r.status] ?? ''}`}>
                {statusLabel(r.status, ar)}
              </span>
            </div>
            <span className="text-[11px] text-text-muted">{typeLabel(r.type)}</span>
            <Num className="tnum text-[11px] text-text-muted">
              {r.period.from && r.period.to ? <PeriodText from={r.period.from} to={r.period.to} /> : '…'}
            </Num>
          </button>
          {/* The same three actions as the table row, so a phone can tell them apart too. A draft is opened by its card. */}
          {!r.is_draft && (
            <div className="flex flex-wrap gap-1.5 border-t border-border pt-2" data-testid={`report-card-actions-${r.id}`}>
              <RowActions ar={ar} id={`card-${r.id}`} onEditOriginal={() => onEditOriginal(r)} onDuplicate={() => onDuplicate(r.id)} onCopyLink={() => onCopyLink(r.id)} />
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

/**
 * REPORT-EXPORT-STALE-DEADEND-001 — the export chips, extracted so the offer can be tested.
 *
 * They were inline in the row, which is why nothing asserted the one thing that mattered: that the
 * chip a customer sees matches what a click would actually get. A `completed` export whose renderer
 * or template has moved on is refused by the download endpoint with 409, and a plain `<a href>` has
 * nowhere to put that — the browser just navigates away to a JSON error body.
 */
export function ExportChips({ report, ar, onExport }: {
  report: Pick<ReportRow, 'id' | 'exports'>
  ar: boolean
  onExport: (format: ReportFormat) => void
}) {
  return (
    <>
      {(['pdf', 'xlsx', 'csv'] as ReportFormat[]).map((f) => {
        /*
         * REPORT-EXPORT-STALE-DEADEND-001 — a completed export is not automatically one the
         * server will hand over.
         *
         * `stale_reason` is the download endpoint's own rule, answered here so the offer
         * matches what a click would actually get. Without it this found a «completed»
         * export, drew a link, and the browser navigated away to a 409 JSON body.
         */
        const completed = report.exports.find((e) => e.format === f && e.status === 'completed' && e.token)
        const stale = completed?.stale_reason ? completed : null
        const ready = stale ? undefined : completed
        /*
         * REPORT-EXPORT-FUNCTIONAL-001 — the other two states an export can be in.
         *
         * Only `completed` was ever read here, so a render still in flight and a render that
         * FAILED drew the same thing: the export button again. The owner clicked PDF in
         * Production, the job failed with its reason sitting in the export row, and the
         * interface said nothing at all — which reads as «the button does not work».
         *
         * The newest row wins for a format that has been tried more than once, so a retry
         * that succeeded is never described by the attempt before it.
         */
        const latest = [...report.exports].reverse().find((e) => e.format === f)
        const running = !ready && latest?.status === 'processing'
        const failed = !ready && latest?.status === 'failed' ? latest : null

        if (running) {
          return (
            <span
              key={f}
              data-testid={`export-running-${f}-${report.id}`}
              className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs font-semibold text-text-muted"
            >
              <Loader2 size={12} className="animate-spin" />
              {f.toUpperCase()}
            </span>
          )
        }

        if (failed) {
          return (
            <button
              key={f}
              onClick={() => onExport(f)}
              data-testid={`export-failed-${f}-${report.id}`}
              title={`${exportFailureCopy(failed.failure_reason, ar)} — ${ar ? 'إعادة المحاولة' : 'try again'}`}
              className="inline-flex items-center gap-1 rounded-lg border border-danger px-2 py-1 text-xs font-semibold text-danger hover:bg-surface-hover"
            >
              <AlertTriangle size={12} /> {f.toUpperCase()}
            </button>
          )
        }

        if (stale) {
          return (
            <button
              key={f}
              onClick={() => onExport(f)}
              data-testid={`export-stale-${f}-${report.id}`}
              title={`${exportStaleCopy(stale.stale_reason, ar)} — ${ar ? 'إعادة الإنشاء' : 'regenerate'}`}
              className="inline-flex items-center gap-1 rounded-lg border border-warning px-2 py-1 text-xs font-semibold text-warning hover:bg-surface-hover"
            >
              <RefreshCw size={12} /> {f.toUpperCase()}
            </button>
          )
        }

        return ready ? (
          <a
            key={f}
            href={downloadUrl(ready.token!)}
            data-testid={`download-${f}-${report.id}`}
            className="rounded-lg border border-border px-2 py-1 text-xs font-semibold text-text-secondary hover:bg-surface-hover"
            title={ar ? `تنزيل ${f.toUpperCase()}` : `Download ${f.toUpperCase()}`}
          >
            {f.toUpperCase()}
          </a>
        ) : (
          <button
            key={f}
            onClick={() => onExport(f)}
            data-testid={`export-${f}-${report.id}`}
            className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs font-semibold text-text-muted hover:bg-surface-hover"
            title={ar ? `تصدير ${f.toUpperCase()}` : `Export ${f.toUpperCase()}`}
          >
            <Download size={12} /> {f.toUpperCase()}
          </button>
        )
      })}
    </>
  )
}

