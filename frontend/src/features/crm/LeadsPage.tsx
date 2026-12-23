import { useState } from 'react'
import { Link } from 'react-router-dom'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { InflowTrend } from '@/components/patterns/InflowTrend'
import { Plus } from 'lucide-react'
import { convertLead, listLeads } from './api'
import { LeadAttributionTrail } from './LeadAttributionTrail'
import { NewLeadModal } from './NewLeadModal'
import { sourceLabel, statusLabel, statusTone } from './labels'
import { LEAD_SOURCES, LEAD_STATUSES, type Lead } from './types'
import type { LeadStageCount } from './api'
import { ChartCard, RankingBarChart } from '@/features/analytics/charts'
import { Alert } from '@/components/ui/Alert'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { DataTable, type Column, type TableLabels, type TableState } from '@/components/ui/DataTable'
import { Modal } from '@/components/ui/Modal'
import { ReferralLinkModal } from '@/features/forms/ReferralLinkModal'
import { Select } from '@/components/ui/Select'
import { toApiError } from '@/lib/api/client'
import { useT } from '@/lib/i18n'
import { useAuth } from '@/stores/auth'
import { useUi } from '@/stores/ui'
import { Num } from '@/components/ui/Num'

export function LeadsPage() {
  const t = useT()
  const locale = useUi((s) => s.locale)
  const canConvert = useAuth((s) => s.hasPermission('leads.convert'))
  const canCreate = useAuth((s) => s.hasPermission('leads.create'))
  const queryClient = useQueryClient()

  const [status, setStatus] = useState('')
  const [source, setSource] = useState('')
  const [uniqueOnly, setUniqueOnly] = useState(false)
  // TABLE-SERVER-PAGING-001 — the server owns the page: asking for the first hundred and paging those hid every lead after them.
  const [table, setTable] = useState<TableState>({ page: 1, pageSize: 10, sort: null, query: '' })
  const [modalOpen, setModalOpen] = useState(false)
  const [referring, setReferring] = useState<Lead | null>(null)
  const [trail, setTrail] = useState<Lead | null>(null)
  /*
   * LEAD-DEDUP-001 — «not in this view» is an answer, and the honest one.
   *
   * The canonical lead is in this table whenever the list is not narrowed to canonicals, and on
   * another page or behind a filter when it is not. A control that scrolled to nothing would be the
   * worse half of that: the reader would read it as «there is no original».
   */
  const [missingCanonical, setMissingCanonical] = useState<string | null>(null)

  const revealCanonical = (canonicalId: string) => {
    const row = document.querySelector(`[data-row-key="${CSS.escape(canonicalId)}"]`)

    if (row === null) {
      setMissingCanonical(canonicalId)

      return
    }

    setMissingCanonical(null)

    /*
      Guarded because scrolling is the optional half.
      
      The highlight is what answers «which row»; the scroll only saves the reader looking for it.
      An environment without `scrollIntoView` — jsdom is one, and it threw here — would otherwise
      take the whole control down and leave the badge inert again.
    */
    if (typeof row.scrollIntoView === 'function') {
      row.scrollIntoView({ block: 'center', behavior: 'smooth' })
    }
    /* A colour the eye can follow back after a scroll — removed so it cannot become permanent. */
    row.classList.add('bg-brand-500/10')
    window.setTimeout(() => row.classList.remove('bg-brand-500/10'), 2500)
  }

  const leadsQuery = useQuery({
    queryKey: ['leads', { status, source, uniqueOnly, table }],
    queryFn: () =>
      listLeads({
        status: status || undefined,
        source: source || undefined,
        unique: uniqueOnly ? 1 : undefined,
        search: table.query.trim() || undefined,
        sort: table.sort?.key,
        dir: table.sort?.dir,
        page: table.page,
        per_page: table.pageSize,
      }),
    placeholderData: keepPreviousData,
  })

  // The search box is part of the redaction: the server refuses it to a reader who may not see identities.
  const canSearch = useAuth((s) => s.hasPermission('leads.pii.view'))
  const tableLabels: Partial<TableLabels> = locale === 'ar'
    ? { search: 'ابحث…', rowsPerPage: 'صفوف في الصفحة', previous: 'السابق', next: 'التالي', total: 'إجمالي', page: 'صفحة' }
    : {}

  const counts = leadsQuery.data?.counts ?? null
  const stages = leadsQuery.data?.stages ?? null

  const convertMutation = useMutation({
    mutationFn: convertLead,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['leads'] }),
  })

  const columns: Column<Lead>[] = [
    { key: 'name', header: t('name'), sortable: true },
    {
      key: 'source',
      header: t('source_label'),
      sortable: true,
      render: (r) => sourceLabel(r.source, locale),
    },
    {
      /*
       * LEAD-SOURCE-ATTRIBUTION-001 — which campaign paid for this row.
       *
       * `source` above says «paid», which is the answer that cannot be acted on: the whole reason a
       * lead-generation client is spending is to learn WHICH ad produced a buyer. The campaign name
       * as it read at ingestion is shown, because a campaign gets renamed and a lead from last
       * quarter must still say what it was called then.
       *
       * The gap marker is not decoration. It appears only where the platform DOES return a rung and
       * this lead has not got it — a real defect in our own pipeline, which otherwise stays
       * invisible behind the same dash as every honest platform limit.
       */
      key: 'attribution',
      header: locale === 'ar' ? 'مصدر الإعلان' : 'Ad source',
      render: (r) => {
        const chain = r.attribution
        if (chain == null) return <span className="text-text-muted">—</span>

        const campaign = chain.rungs.find((rung) => rung.rung === 'campaign')
        const gaps = chain.rungs.filter((rung) => rung.state === 'missing').length

        return (
          <button
            type="button"
            className="hover:text-accent flex flex-col items-start gap-0.5 text-start"
            onClick={() => setTrail(r)}
            data-testid={`lead-source-${r.id}`}
            data-complete={chain.complete ? 'true' : 'false'}
          >
            <span className="truncate">
              {campaign?.state === 'named'
                ? (campaign.name ?? campaign.id)
                : chain.platform.label != null
                  ? (locale === 'ar' ? chain.platform.label : (chain.platform.label_en ?? chain.platform.label))
                  : locale === 'ar'
                    ? chain.route_label
                    : chain.route_label_en}
            </span>
            {gaps > 0 && (
              /*
               * Arabic counts its nouns rather than bracketing a plural: one is «مستوى ناقص», two is
               * a dual, and three or more takes the plural. `${n} مستوى ناقص` reads as broken Arabic
               * to the readers this product is for, and «level(s)» is the English version of the same
               * shrug. The digits stay Latin — the language is not the numerals.
               */
              <span className="text-warning text-xs" data-testid={`lead-source-gap-${r.id}`}>
                {locale === 'ar'
                  ? gaps === 1
                    ? 'مستوى ناقص'
                    : gaps === 2
                      ? 'مستويان ناقصان'
                      : `${gaps} مستويات ناقصة`
                  : gaps === 1
                    ? '1 level missing'
                    : `${gaps} levels missing`}
              </span>
            )}
          </button>
        )
      },
    },
    {
      key: 'status',
      header: t('status_label'),
      render: (r) => <Badge tone={statusTone(r.status)}>{statusLabel(r.status, locale)}</Badge>,
    },
    {
      /*
       * LEAD-DEDUP-001 on the row. The same person arriving twice is recorded twice and counted
       * once, and this column is where «counted once» stops being a claim about the database.
       *
       * Three distinct states, deliberately not two. `ambiguous` is not a kind of duplicate: the
       * email says one person and the phone says another, so the lead was linked to NEITHER on
       * purpose. Showing it as a duplicate would present a refusal to guess as a resolved match,
       * and showing it as an ordinary lead would hide the one row a human should look at.
       */
      key: 'duplicate',
      header: locale === 'ar' ? 'التكرار' : 'Duplicate',
      render: (r) =>
        r.duplicate_reason === 'ambiguous' ? (
          <Badge tone="warning" data-testid={`lead-ambiguous-${r.id}`}>
            {locale === 'ar' ? 'هوية متضاربة' : 'Conflicting identity'}
          </Badge>
        ) : r.canonical_lead_id != null ? (
          /*
            LEAD-DEDUP-001 — the badge says «duplicate» and now says OF WHAT.

            «The duplicate badge still does not link to the canonical row» has been the row's stated
            gap since it was written. A reader was told this person arrived twice and given no way to
            reach the arrival it was folded into — so «counted once» stayed a claim about the
            database rather than something they could check.

            It points at the row in THIS list, because that is where the canonical lead is when the
            list is not narrowed to canonicals. When it is not here, the control says so rather than
            scrolling to nothing: a button that silently does nothing is worse than a label.
          */
          <button
            type="button"
            data-testid={`lead-duplicate-${r.id}`}
            data-canonical={r.canonical_lead_id}
            onClick={() => revealCanonical(r.canonical_lead_id as string)}
            className="rounded-full bg-surface-hover px-2 py-0.5 text-[11px] font-semibold text-text-secondary underline-offset-2 hover:text-brand-600 hover:underline"
          >
            {locale === 'ar' ? 'تكرار — اعرض الأصل' : 'Duplicate — show the original'}
          </button>
        ) : (r.duplicate_count ?? 0) > 0 ? (
          <span className="tnum text-text-secondary" data-testid={`lead-absorbed-${r.id}`}>
            {locale === 'ar' ? `+${r.duplicate_count} وصول` : `+${r.duplicate_count} arrivals`}
          </span>
        ) : (
          <span className="text-text-muted">—</span>
        ),
    },
    {
      key: 'estimated_value',
      header: `${t('value_label')} (SAR)`,
      align: 'end',
      sortable: true,
      value: (r) => r.estimated_value,
      render: (r) => <span className="tnum">{r.estimated_value.toLocaleString('en-US')}</span>,
    },
    {
      key: 'actions',
      header: t('actions'),
      align: 'end',
      render: (r) => (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {r.project_id && r.name && (
            <Button variant="ghost" onClick={() => setReferring(r)} data-testid={`lead-referral-${r.id}`}>
              {locale === 'ar' ? 'رابط إحالة' : 'Referral link'}
            </Button>
          )}
          {r.is_converted ? (
          <Badge tone="success">{t('converted')}</Badge>
        ) : canConvert ? (
          <Button
            variant="secondary"
            onClick={() => convertMutation.mutate(r.id)}
            loading={convertMutation.isPending && convertMutation.variables === r.id}
          >
            {t('convert')}
          </Button>
        ) : (
          <span className="text-text-muted">—</span>
        )}
        </div>
      ),
    },
  ]

  const convertError = convertMutation.isError ? toApiError(convertMutation.error) : null

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-[var(--font-heading)] text-xl font-extrabold">{t('leads')}</h1>
          {/*
            UX-IDENTITY-001, and a naming regression with it.

            This line read «مصدر البيانات: MediaBuying API» — the product's OLD name, on a page a
            customer can open, months after IDENTITY-PROD renamed everything to CampaignsHub. A
            purpose sentence replaces it, so the fix removes the wrong name rather than correcting it
            into a sentence nobody needed.
          */}
          <p className="mt-1 max-w-2xl text-sm text-text-secondary">
            {locale === 'ar'
              ? 'العملاء المحتملون الواردون من حملاتك ونماذجك — مع مصدر كل واحد وحالته.'
              : 'The leads your campaigns and forms brought in — each with its source and where it stands.'}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {/*
            LEAD-OPERATIONS-001 — the way into the follow-up workspace.

            Here rather than in the rail: the rail is gated by an entitlement key and there is no
            «leads» one, so hanging a link there would put a nav decision inside a feature commit.
            This is where a reader asking «what is overdue» already is.
          */}
          <Link
            to="/app/leads/workspace"
            className="text-accent text-sm hover:underline"
            data-testid="leads-workspace-link"
          >
            {locale === 'ar' ? 'المتابعة' : 'Follow-up'}
          </Link>
          <Link to="/app/leads/executive" className="text-accent text-sm hover:underline" data-testid="leads-executive-link">
            {locale === 'ar' ? 'اللوحة التنفيذية' : 'Executive view'}
          </Link>
          {canCreate && (
            <Button onClick={() => setModalOpen(true)}>
              <Plus size={15} /> {t('add_lead')}
            </Button>
          )}
        </div>
      </div>

      {convertError && <Alert severity="danger" title={convertError.message} />}

      {/* UX-COMPACT-CHARTS-001 — leads that arrived per day: a real trend, in its own strip. */}
      <InflowTrend series={leadsQuery.data?.inflow} label={{ ar: 'العملاء المحتملون الواردون', en: 'Leads received' }} ar={locale === 'ar'} testId="leads-inflow" />

      {/*
        Both figures, always, side by side.

        A single «total» would have to be arrivals or people, and whichever it was would be wrong for
        the other question with nothing on screen to say which: an operator judging a campaign wants
        arrivals, a salesperson working the list wants people. Rendered only when the server actually
        sent them — a client that invented a zero would be stating something it was never told.
      */}
      {counts !== null && (
        <p data-testid="lead-counts" className="text-sm text-text-secondary">
          {locale === 'ar'
            ? `وصل ${counts.received} — منهم ${counts.unique} شخصًا مختلفًا`
            : `${counts.received} received — ${counts.unique} distinct people`}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <Select
          value={uniqueOnly ? 'unique' : 'all'}
          onChange={(e) => setUniqueOnly(e.target.value === 'unique')}
          className="w-auto"
          data-testid="lead-dedup-view"
          options={[
            { value: 'all', label: locale === 'ar' ? 'كل الوصولات' : 'Every arrival' },
            { value: 'unique', label: locale === 'ar' ? 'الأشخاص فقط' : 'Distinct people only' },
          ]}
        />
        <Select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="w-auto"
          options={[
            { value: '', label: `${t('status_label')}: ${t('all')}` },
            ...LEAD_STATUSES.map((s) => ({ value: s, label: statusLabel(s, locale) })),
          ]}
        />
        <Select
          value={source}
          onChange={(e) => setSource(e.target.value)}
          className="w-auto"
          options={[
            { value: '', label: `${t('source_label')}: ${t('all')}` },
            ...LEAD_SOURCES.map((s) => ({ value: s, label: sourceLabel(s, locale) })),
          ]}
        />
      </div>

      <DataTable
        columns={columns}
        rows={leadsQuery.data?.leads ?? []}
        rowKey={(r) => r.id}
        loading={leadsQuery.isLoading}
        error={leadsQuery.isError}
        onRetry={() => leadsQuery.refetch()}
        emptyTitle={t('no_leads')}
        searchable={canSearch}
        labels={tableLabels}
        server={{ total: leadsQuery.data?.pagination.total ?? 0, state: table, onChange: setTable }}
      />

      {/*
        The canonical row is not on this page — said plainly, with what to do about it.

        It happens when «canonicals only» is on, or when the original sits on another page of a long
        list. Both are ordinary, and neither means the original does not exist.
      */}
      {missingCanonical !== null && (
        <p data-testid="canonical-not-in-view" className="rounded-xl bg-surface-secondary px-3 py-2 text-xs text-text-secondary">
          {locale === 'ar'
            ? 'الأصل ليس في هذه الصفحة — أوقف تصفية «الفريدة فقط» أو ابحث عنه لعرضه.'
            : 'The original is not on this page — turn off «unique only», or search for it.'}
        </p>
      )}

      {stages !== null && (
        <LeadPipeline
          stages={stages}
          ignoresStatusFilter={leadsQuery.data?.stagesIgnoreStatusFilter === true}
          locale={locale}
        />
      )}

      <NewLeadModal open={modalOpen} onClose={() => setModalOpen(false)} />
      {referring?.project_id && <ReferralLinkModal projectId={referring.project_id} leadId={referring.id} onClose={() => setReferring(null)} />}
      <Modal
        open={trail !== null}
        onClose={() => setTrail(null)}
        title={locale === 'ar' ? 'مصدر هذا العميل المحتمل' : 'Where this lead came from'}
      >
        {trail?.attribution != null && (
          <LeadAttributionTrail attribution={trail.attribution} locale={locale} />
        )}
      </Modal>
    </section>
  )
}

/**
 * VIZ-LEADS-001 — where the pipeline is standing, and the claim this chart refuses to make.
 *
 * ## It is drawn AFTER the leads, not before them
 *
 * The owner's rule: «the feature and the service come first on the page, clearly, without needing to
 * scroll — and the analytical results after them.» The feature here is the leads themselves: the
 * list, the filters, adding one, converting one. This first sat between the counts and the filters,
 * so a page for WORKING leads opened on a chart about leads and pushed the work below it.
 *
 * ## Occupancy, not a funnel
 *
 * The server groups leads by their CURRENT stage. That is a snapshot of who is standing where, and
 * it is not a conversion flow — so no step rate is drawn and none is derived. The leads sitting at
 * `new` have not failed to reach `contacted`; they arrived this morning. «40% of new leads convert»
 * computed from occupancy is a sentence about a cohort, read off a photograph of a queue, and it
 * would be wrong in whichever direction the team's recent volume happened to move.
 *
 * That is also why this is a ranked bar in pipeline ORDER rather than a funnel silhouette: a funnel's
 * tapering shape is itself the flow claim, made before anybody reads a number.
 *
 * ## The order is the work's, and the ends are set apart
 *
 * `won`, `lost` and `invalid` share the pipeline's last rank because they are ends rather than
 * degrees — a lead marked invalid did not get further than one that was won. They are drawn in their
 * own group so the progressive stages read as a progression.
 *
 * ## A missing shape is not an empty pipeline
 *
 * The caller renders this only when the server sent `stages`. An older server sends nothing, and a
 * chart of invented zeros would say «no leads anywhere» on behalf of a server that said nothing.
 */
function LeadPipeline({
  stages,
  ignoresStatusFilter,
  locale,
}: {
  stages: LeadStageCount[]
  ignoresStatusFilter: boolean
  locale: 'ar' | 'en'
}) {
  const ar = locale === 'ar'
  const open = stages.filter((s) => !s.terminal)
  const ended = stages.filter((s) => s.terminal)
  const rows = (group: LeadStageCount[]) =>
    group.map((s) => ({ label: statusLabel(s.status, locale), count: s.count }))

  return (
    <div data-testid="lead-pipeline-panel">
      <ChartCard
        title={ar ? 'أين تقف العملاء المحتملون الآن' : 'Where the leads are standing'}
        subtitle={ar
          ? 'عدد من يقف عند كل مرحلة في هذه اللحظة — ليست نسب تحوّل بين المراحل.'
          : 'How many are at each stage right now — not a conversion flow between them.'}
      >
        <div data-testid="lead-pipeline" className="grid min-w-0 gap-4 lg:grid-cols-[2fr_1fr]">
          <div className="min-w-0">
            <RankingBarChart
              horizontal
              height={Math.max(180, open.length * 40)}
              data={rows(open)}
              bars={[{ key: 'count', name: ar ? 'عملاء محتملون' : 'Leads', kind: 'num' }]}
            />
          </div>
          <div className="min-w-0">
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-text-muted">
              {ar ? 'نهايات' : 'Ended'}
            </p>
            <RankingBarChart
              horizontal
              height={Math.max(140, ended.length * 40)}
              data={rows(ended)}
              bars={[{ key: 'count', name: ar ? 'عملاء محتملون' : 'Leads', kind: 'num' }]}
            />
          </div>
        </div>

        {/*
          The same figures as text. A recharts chart is an SVG a screen reader walks as unlabelled
          shapes, and this list is its key rather than a duplicate — the labels here are the axis's.
        */}
        <ul data-testid="lead-pipeline-legend" className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-text-secondary">
          {stages.map((s) => (
            <li key={s.status} className="flex items-center gap-1.5">
              <span>{statusLabel(s.status, locale)}</span>
              <Num className="tnum font-bold text-text-primary">{s.count.toLocaleString('en-US')}</Num>
            </li>
          ))}
        </ul>

        {ignoresStatusFilter && (
          <p data-testid="lead-pipeline-scope-note" className="mt-3 text-sm text-text-muted">
            {ar
              ? 'القائمة أدناه مُصفّاة بمرحلة واحدة؛ هذا الشكل يتجاهل تلك التصفية ويعرض المسار كاملًا — فمسار بمرحلة واحدة لا يجيب عن شيء.'
              : 'The list below is filtered to one stage; this shape ignores that filter and shows the whole pipeline — a pipeline cut to one stage answers nothing.'}
          </p>
        )}
      </ChartCard>
    </div>
  )
}
