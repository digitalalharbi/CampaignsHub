import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAgencyListScope } from '@/features/agency/scopeAddress'
import { Search, Settings2, Truck, X } from 'lucide-react'
import { FitPage } from '@/components/fit/FitPage'
import { QueryFailure } from '@/components/ui/QueryFailure'
import { Skeleton } from '@/components/ui/States'
import { FinancialDisclaimer } from '@/features/funding/FinancialDisclaimer'
import { listProjects } from '@/features/projects/api'
import { useUi } from '@/stores/ui'
import { createTaskFromAlert, listAlertEvents, resolveAlert, snoozeAlert, type AlertEvent } from './api'
import { AlertsSide, AlertsTiles, type AlertsQueue, type ProjectRow } from './AlertsBoard'
import { AlertsCards } from './AlertsCards'
import { AlertRules } from './AlertRules'
import { AlertDeliveriesModal, AlertSettingsModal } from './AlertSettings'
import { AlertDecisionDrawer } from './AlertDecisionDrawer'
import { alertCategory, alertCategoryLabel, ALERT_CATEGORY_ORDER, type AlertCategory } from './alertTaxonomy'
import { COPY, labelFor, messageFor, typeLabel, type Copy } from './alertWords'

/**
 * ALERTS-ONE-PAGE-001 (Owner, 2026-12-21) — the alerts are ONE page.
 *
 * «ادمج التنبيهات والقواعد والتفضيلات وسجل التسليم في صفحة واحدة … خيارات واضحة أو بوب اب للإعدادات». The page had a second row
 * of pills beside its title (alerts / rules / preferences / delivery log) under the category tabs above it, so two tab rows looked
 * alike and meant different things; a «يحتاج قرارك» block of symbols nobody could read the required action from; and a filter
 * block of five axes. Now, under the category's own tabs:
 *
 *  1. the title, with two buttons — «الإعدادات» and «سجل الإرسال» — that open pop-ups (never a view of the page);
 *  2. the four tiles, which switch the list to their queue;
 *  3. the alerts as cards beside the board (ALERTS-CARDS-001, in the automation board's logic): how urgent and what happened,
 *     where, «ماذا حدث» drawn → «المطلوب» in the alert's colour, the decision; the ring and the project bars (which narrow the
 *     whole page) and the platform bars in the side column;
 *  4. the rules as a table, in the automation rules' logic (on/off, rule and type, when, how often, who it reaches);
 *  5. the disclaimer at the foot.
 *
 * The «يحتاج قرارك» matrix is removed; its priority and its decision drawer live on in each row.
 */
export function AlertsPage() {
  const locale = useUi((s) => s.locale)
  const c = COPY[locale]
  const [panel, setPanel] = useState<'settings' | 'deliveries' | null>(null)
  const button = 'inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-sm font-semibold text-text-secondary hover:bg-surface-hover hover:text-text-primary'

  /*
   * OPS-V2-PARALLEL-001 — the same head as the tasks, the automation and the agents: the title, its sentence behind «ⓘ», the
   * actions. The sentence was a line of text under the title here alone.
   */
  return (
    <FitPage
      fit={false}
      testid="alerts-page"
      introTestid="alerts-intro"
      title={c.title}
      info={c.subtitle}
      actions={(
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" data-testid="alerts-settings-open" onClick={() => setPanel('settings')} className={button}>
              <Settings2 size={15} aria-hidden /> {c.settings}
            </button>
            <button type="button" data-testid="alerts-deliveries-open" onClick={() => setPanel('deliveries')} className={button}>
              <Truck size={15} aria-hidden /> {c.deliveries}
            </button>
          </div>
        )}
    >
      <div className="flex w-full flex-col gap-4">
      <AlertsLedger c={c} locale={locale} />
      <AlertRules c={c} locale={locale} />
      <FinancialDisclaimer />

      {panel === 'settings' && <AlertSettingsModal c={c} onClose={() => setPanel(null)} />}
      {panel === 'deliveries' && <AlertDeliveriesModal c={c} onClose={() => setPanel(null)} />}
      </div>
    </FitPage>
  )
}

function AlertsLedger({ c, locale }: { c: Copy; locale: 'ar' | 'en' }) {
  const ar = locale === 'ar'
  const qc = useQueryClient()
  /*
   * ANALYTICS-FILTER-TRUTH-001 — the scope is CHOSEN here, not assumed: every project by default, narrowed by the board's project
   * bars. The project travels in the request AND in the query key, so the counts narrow with it and a cached page of one scope
   * is never served under another.
   */
  /* SCOPE-DRIVES-PAGE-001 — the project on the bar is where the page opens and what a change of the bar moves it to; the board's bars
     can still read another one from here. */
  const { onlyProjectId } = useAgencyListScope()
  const [project, setProject] = useState<string>(onlyProjectId ?? 'all')
  useEffect(() => setProject(onlyProjectId ?? 'all'), [onlyProjectId])
  const scope = project === 'all' ? null : project
  const projectsQuery = useQuery({ queryKey: ['projects', 'list'], queryFn: () => listProjects(false), retry: false })
  const projects = projectsQuery.data ?? []
  const projectName = (id: string | null) => projects.find((p) => p.id === id)?.name ?? null
  // LIFECYCLE-6 — a project outside the list (e.g. archived) is named from what the rule recorded, never the bare «المشروع».
  const recordedProjectName = (e: AlertEvent): string | null => {
    const n = e.context?.project_name
    return typeof n === 'string' && n !== '' ? n : null
  }
  const projectLabel = (e: AlertEvent): string => (e.project_id === null ? c.account_wide : (projectName(e.project_id) ?? recordedProjectName(e) ?? c.project))

  const [queue, setQueue] = useState<AlertsQueue>('open')
  const [category, setCategory] = useState<'all' | AlertCategory>('all')
  const [term, setTerm] = useState('')
  const [drawerId, setDrawerId] = useState<string | null>(null)
  /* OPS-LINK-001 — a task raised from an alert links back here with `?event=<id>`: shown first and outlined, whatever the filters. */
  const [params] = useSearchParams()
  const focusId = params.get('event')

  // One read of the ledger, filtered on the page; the server caps the page at 200 and sends the counts over the whole ledger.
  const q = useQuery({ queryKey: ['alert-events', 'all', scope], queryFn: () => listAlertEvents(undefined, scope), refetchInterval: 20_000 })
  // The board's project bars read every project, so a narrowed page can switch straight to another one.
  const everyQ = useQuery({ queryKey: ['alert-events', 'all', null], queryFn: () => listAlertEvents(undefined, null), refetchInterval: 20_000 })
  const invalidate = () => qc.invalidateQueries({ queryKey: ['alert-events'] })
  const resolveM = useMutation({ mutationFn: resolveAlert, onSuccess: invalidate })
  const snoozeM = useMutation({ mutationFn: ({ id, m }: { id: string; m: number }) => snoozeAlert(id, m), onSuccess: invalidate })
  const [tasked, setTasked] = useState<Record<string, boolean>>({})
  const taskM = useMutation({
    mutationFn: (e: AlertEvent) => createTaskFromAlert(labelFor(e, locale), messageFor(e, locale), e.project_id),
    onSuccess: (_d, e) => setTasked((t) => ({ ...t, [e.id]: true })),
  })

  const all = q.data?.events ?? []
  const total = q.data?.total ?? all.length
  /* From the server, over the whole ledger — never counted from the capped page (a badge nobody re-reads has to be right). */
  const summary = {
    open: q.data?.counts.open ?? 0,
    critical: q.data?.counts.open_critical ?? 0,
    snoozed: q.data?.counts.snoozed ?? 0,
    resolved: q.data?.counts.resolved ?? 0,
  }
  const capped = total > all.length

  const projectRows: ProjectRow[] = (() => {
    const rows = new Map<string, ProjectRow>()
    for (const e of everyQ.data?.events ?? []) {
      if (e.project_id === null) continue
      const row = rows.get(e.project_id) ?? { id: e.project_id, name: projectName(e.project_id) ?? recordedProjectName(e) ?? c.project, open: 0, critical: false }
      if (e.status === 'open') { row.open += 1; row.critical ||= e.severity === 'critical' }
      rows.set(e.project_id, row)
    }
    return [...rows.values()]
  })()

  const status: AlertEvent['status'] = queue === 'critical' ? 'open' : queue
  const inQueue = all.filter((e) => e.status === status && (queue !== 'critical' || e.severity === 'critical'))
  /* ALERT-TAXONOMY-001 — the kinds actually in this queue, in reading order; one kind is not a choice, so no control is drawn. */
  const presentCategories = ALERT_CATEGORY_ORDER.filter((k) => inQueue.some((e) => alertCategory(e.type) === k))
  const needle = term.trim().toLowerCase()
  // A link to one alert opens it whatever the bar is set to.
  const focused = focusId ? all.find((e) => e.id === focusId) ?? everyQ.data?.events.find((e) => e.id === focusId) : undefined
  const filtered = inQueue.filter((e) => {
    if (e.id === focused?.id) return false
    if (category !== 'all' && alertCategory(e.type) !== category) return false
    if (!needle) return true
    const hay = `${labelFor(e, locale)} ${messageFor(e, locale)} ${typeLabel(e.type, locale)} ${e.campaign_name ?? ''} ${projectLabel(e)}`.toLowerCase()
    return hay.includes(needle)
  })
  const events = focused ? [focused, ...filtered] : filtered

  const queueTitle = { open: c.queue_open, critical: c.queue_critical, snoozed: c.queue_snoozed, resolved: c.queue_resolved }[queue]
  const queueCount = { open: summary.open, critical: summary.critical, snoozed: summary.snoozed, resolved: summary.resolved }[queue]
  const applied = [
    ...(project === 'all' ? [] : [{ key: 'project', label: `${c.project}: ${projectName(project) ?? projectRows.find((p) => p.id === project)?.name ?? c.project}`, clear: () => setProject('all') }]),
    ...(category === 'all' ? [] : [{ key: 'category', label: `${c.category}: ${alertCategoryLabel(category, locale)}`, clear: () => setCategory('all') }]),
  ]
  const chip = (on: boolean) => `inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors ${
    on ? 'border-brand-600 bg-brand-600 text-white' : 'border-border bg-surface text-text-secondary hover:border-brand-500 hover:text-text-primary'}`

  return (
    <>
      {/* ALERTS-LOADING-001 — before the ledger answers there is nothing to count: tiles of «0» and «لا تنبيهات مفتوحة» read as
          a result, so the shape waits instead. */}
      {q.data === undefined ? (
        <div data-testid="alerts-tiles-loading" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}
        </div>
      ) : (
        <AlertsTiles
          summary={summary}
          events={all}
          queue={queue}
          onQueue={(next) => { setQueue(next); setCategory('all') }}
          locale={locale}
          projectOf={projectLabel}
        />
      )}
      {drawerId && <AlertDecisionDrawer id={drawerId} locale={locale} onClose={() => setDrawerId(null)} />}

      <section data-testid="alerts-ledger" className="flex min-w-0 flex-col gap-3">
        <div data-testid="alerts-filters" className="flex flex-wrap items-center gap-2">
          {/* `contents`: the row lays out as before; the id is where the appearance spec reads a visible label from. */}
          <div data-testid="alerts-filters-controls" className="contents">
          <h2 className="flex shrink-0 items-center gap-2 text-base font-bold text-text-primary">
            {queueTitle}
            <span className="tnum rounded-full bg-surface-secondary px-2 py-0.5 text-xs font-bold text-text-secondary">{queueCount}</span>
          </h2>
          <label className="relative block min-w-48 flex-1">
            <span className="sr-only">{c.search_ph}</span>
            <Search size={15} aria-hidden className="pointer-events-none absolute end-2.5 top-2.5 text-text-muted" />
            <input type="search" data-testid="alerts-search" value={term} placeholder={c.search_ph} aria-label={c.search_ph} onChange={(e) => setTerm(e.target.value)}
              className="h-9 w-full rounded-xl border border-border bg-surface pe-8 ps-2.5 text-sm text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40" />
          </label>
          {presentCategories.length > 1 && (
            <div role="radiogroup" aria-label={c.category} data-testid="alerts-category" className="flex max-w-full flex-wrap items-center gap-1.5">
              <button type="button" role="radio" aria-checked={category === 'all'} data-value="all" onClick={() => setCategory('all')} className={chip(category === 'all')}>
                {c.all} <span className="tnum opacity-80">{inQueue.length}</span>
              </button>
              {presentCategories.map((k) => (
                <button key={k} type="button" role="radio" aria-checked={category === k} data-value={k} onClick={() => setCategory(category === k ? 'all' : k)} className={chip(category === k)}>
                  {alertCategoryLabel(k, locale)} <span className="tnum opacity-80">{inQueue.filter((e) => alertCategory(e.type) === k).length}</span>
                </button>
              ))}
            </div>
          )}
          {capped && (
            /* The queue is ordered open → snoozed → resolved, so what the cap drops is the oldest resolved events — said in the chip's title. */
            <span data-testid="alert-events-capped" title={ar ? 'الأقدم من المُغلقة غير معروضة.' : 'The oldest resolved ones are not listed.'}
              className="tnum shrink-0 rounded-full bg-surface-secondary px-2.5 py-1 text-xs font-semibold text-text-secondary">
              {ar ? `${all.length} من ${total}` : `${all.length} of ${total}`}
            </span>
          )}
          </div>
        </div>

        {applied.length > 0 && (
          <div data-testid="alerts-applied" className="flex flex-wrap items-center gap-1.5">
            {applied.map((a) => (
              <span key={a.key} className="inline-flex items-center gap-1 rounded-full border border-brand-500/40 bg-brand-500/10 px-2 py-0.5 text-xs font-semibold text-text-primary">
                {a.label}
                <button type="button" onClick={a.clear} aria-label={`${c.clear} ${a.label}`} className="rounded-full p-0.5 text-text-muted hover:bg-surface-hover hover:text-text-primary"><X size={12} /></button>
              </span>
            ))}
            <button type="button" data-testid="alerts-reset" onClick={() => { setProject('all'); setCategory('all') }}
              className="text-xs font-semibold text-text-muted underline underline-offset-2 hover:text-text-primary">{c.clear}</button>
          </div>
        )}

        {focusId && q.isSuccess && !focused && (
          <p className="rounded-xl border border-border bg-surface p-3 text-sm text-text-secondary" data-testid="alert-event-focus-missing">{c.focus_missing}</p>
        )}

        <div className="grid grid-cols-1 gap-3 xl:grid-cols-4">
          <div className="min-w-0 xl:col-span-3">
            {q.isError && q.data === undefined ? (
              <QueryFailure error={q.error} ar={ar} onRetry={() => void q.refetch()} fallbackTitle={ar ? 'تعذّر تحميل التنبيهات' : 'Could not load the alerts'} testId="alerts-failure" />
            ) : q.data === undefined ? (
              <div data-testid="alert-ledger-loading" className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-40 rounded-2xl" />)}
              </div>
            ) : events.length === 0 ? (
              /* An empty ledger is a RESULT — nothing has fired — not a page that failed to load. */
              <p data-testid="alert-ledger-empty" className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-text-secondary">
                {all.length === 0 ? (scope === null ? c.none_clear_all : c.none_clear) : c.no_match}
              </p>
            ) : (
              <AlertsCards
                events={events}
                c={c}
                locale={locale}
                resolvedQueue={queue === 'resolved'}
                projectLabel={projectLabel}
                focusId={focused?.id ?? null}
                onOpen={setDrawerId}
                onResolve={(id) => resolveM.mutate(id)}
                onSnooze={(id, m) => snoozeM.mutate({ id, m })}
                onTask={(e) => taskM.mutate(e)}
                tasked={tasked}
                busy={taskM.isPending}
              />
            )}
          </div>
          <AlertsSide summary={summary} events={all} locale={locale} projects={projectRows} project={project} onProject={setProject} />
        </div>
      </section>
    </>
  )
}
