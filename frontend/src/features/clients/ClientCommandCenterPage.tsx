import { useState, type Dispatch, type SetStateAction } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { ArrowLeft, BarChart3, ClipboardList, FileText, Pencil, Plus, Search, Settings2 } from 'lucide-react'
import { createProject } from '@/features/projects/api'
import { useClientFromPath } from '@/features/projects/useProjectFromUrl'
import { promptDialog } from '@/stores/dialogs'
import { getClient, type ClientDetail } from './api'
import { CLIENT_STATUS_LABELS, INDUSTRY_LABELS, labelOf, PRIORITY_LABELS, SERVICE_LEVEL_LABELS } from './labels'
import { ClassificationEditor } from './ClassificationEditor'
/*
 * The canonical labels, not a fourth copy of them.
 *
 * These three tabs printed `p.status`, `c.objective` and `c.status` verbatim, so an Arabic command
 * centre listed «active», «sales», «paused» — the column values. Every one of them already has a
 * written name elsewhere in the product: the portfolio card calls `projectStatusLabel`, and the
 * campaigns feature owns `campaignStatusLabel` and `objectiveLabel`. Importing them is what keeps
 * the two surfaces from drifting into different words for the same state.
 */
import { campaignStatusLabel, campaignStatusTone, objectiveLabel } from '@/features/campaigns/labels'
import { TabBilling } from './TabBilling'
import { ClientBudgetCard } from './ClientBudgetCard'
import { TabDelivery } from './delivery/TabDelivery'
import { TabPortal } from './portal/TabPortal'
import { TabContentApprovals } from './portal/TabContentApprovals'
import { useAuth } from '@/stores/auth'
import { useSectionAllowed } from '@/lib/accessSections'
import { TabMessages } from './TabMessages'
import { TabActivity } from './TabActivity'
import { TabAnalytics } from './TabAnalytics'
import { TabFiles } from './TabFiles'
import { TabReports } from './TabReports'
import { TabSettings } from './TabSettings'
import { TabTeam } from './TabTeam'
import { ClientProjectsTab } from './ClientProjectsTab'
import { useT } from '@/lib/i18n'
import { useUi } from '@/stores/ui'
import { usePortalPath } from '@/app/portalPath'
import { toApiError } from '@/lib/api/client'
import { FitPage } from '@/components/fit/FitPage'
import { KpiMini, KpiStrip } from '@/components/fit/KpiMini'
import { DetailPanel } from '@/components/fit/DetailPanel'
import { MetricTable } from '@/components/ui/MetricTable'
import { Building2, FolderKanban, Inbox, Megaphone } from 'lucide-react'

type Tab = 'overview' | 'projects' | 'campaigns' | 'analytics' | 'reports' | 'requests' | 'billing' | 'delivery' | 'portal' | 'approvals' | 'messages' | 'team' | 'files' | 'activity' | 'settings'

// Navigation reflects the type of work, not the number of features. Permissions still come from TABS.
const GROUPS = [
  { key: 'performance', ar: 'الأداء', en: 'Performance', icon: BarChart3, tabs: ['overview', 'analytics', 'campaigns'] },
  { key: 'reporting', ar: 'التقارير والجدولة', en: 'Reports & delivery', icon: FileText, tabs: ['reports', 'delivery'] },
  { key: 'operations', ar: 'العمل والمتابعة', en: 'Work & follow-up', icon: ClipboardList, tabs: ['requests', 'messages', 'approvals', 'files'] },
  { key: 'administration', ar: 'الإدارة', en: 'Administration', icon: Settings2, tabs: ['projects', 'billing', 'portal', 'team', 'activity', 'settings'] },
] as const satisfies readonly { key: string; ar: string; en: string; icon: typeof Settings2; tabs: readonly Tab[] }[]

type ClientTab = { key: Tab; label: string; count?: number }

function ClientSections({ tabs, tab, onSelect, ar }: { tabs: ClientTab[]; tab: Tab; onSelect: (tab: Tab) => void; ar: boolean }) {
  const groups = GROUPS.map((group) => ({
    ...group,
    sections: group.tabs.flatMap((key) => tabs.filter((item) => item.key === key)),
  })).filter((group) => group.sections.length > 0)
  const active = groups.find((group) => group.sections.some((item) => item.key === tab)) ?? groups[0]
  if (!active) return null

  return (
    <nav aria-label={ar ? 'أقسام العميل' : 'Client sections'} data-testid="client-tabs" className="grid min-w-0 gap-1.5">
      <div className="grid min-w-0 grid-cols-2 gap-1 sm:grid-cols-4" role="group" aria-label={ar ? 'تصنيفات العميل' : 'Client categories'}>
        {groups.map((group) => {
          const Icon = group.icon
          const count = group.sections.reduce((sum, item) => sum + (item.count ?? 0), 0)
          return (
            <button key={group.key} type="button" data-testid={`client-category-${group.key}`} aria-pressed={active.key === group.key} onClick={() => { const first = group.sections[0]; if (first && active.key !== group.key) onSelect(first.key) }} className={`flex min-h-10 min-w-0 items-center justify-center gap-1.5 rounded-xl border px-2 text-xs font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600 ${active.key === group.key ? 'border-brand-500 bg-brand-primary-soft text-brand-600' : 'border-border bg-surface text-text-secondary hover:text-text-primary'}`}>
              <Icon size={16} className="shrink-0" aria-hidden />
              <span className="min-w-0 truncate" title={ar ? group.ar : group.en}>{ar ? group.ar : group.en}</span>
              {count > 0 && <span aria-hidden className="tnum grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-danger px-1 text-[11px] text-white">{count}</span>}
            </button>
          )
        })}
      </div>
      <div data-testid="client-category-sections" className="flex min-w-0 flex-wrap gap-1 rounded-xl border border-border bg-surface-secondary p-1">
        {active.sections.map((tb) => (
          <button key={tb.key} type="button" aria-pressed={tab === tb.key} data-testid={`client-tab-${tb.key}`} onClick={() => onSelect(tb.key)} className={`inline-flex min-h-9 min-w-0 max-w-full items-center gap-1.5 rounded-lg px-2.5 text-xs font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600 ${tab === tb.key ? 'bg-brand-600 text-white' : 'text-text-secondary hover:bg-surface hover:text-text-primary'}`}>
            <span className="min-w-0 truncate" title={tb.label}>{tb.label}</span>
            {(tb.count ?? 0) > 0 && <span aria-hidden data-testid={`client-tab-${tb.key}-count`} className="tnum inline-grid h-5 min-w-5 place-items-center rounded-full bg-danger px-1.5 text-[11px] font-extrabold text-white">{tb.count}</span>}
          </button>
        ))}
      </div>
    </nav>
  )
}

const CAMPAIGN_TONE = {
  success: 'bg-success/15 text-success',
  warning: 'bg-warning/15 text-warning',
  danger: 'bg-danger/15 text-danger',
  info: 'bg-info/15 text-info',
  neutral: 'bg-surface-secondary text-text-muted',
} as const

function ClientLinkedCampaigns({ campaigns, locale, href }: { campaigns: ClientDetail['campaigns']; locale: 'ar' | 'en'; href: (campaign: ClientDetail['campaigns'][number]) => string }) {
  const ar = locale === 'ar'
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<string | null>(null)
  const states = [...new Set(campaigns.map((campaign) => campaign.status))]
  const counts = states.map((state) => ({ state, count: campaigns.filter((campaign) => campaign.status === state).length }))
  const rows = campaigns.filter((campaign) => (status === null || campaign.status === status) && campaign.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))
  return (
    <section data-testid="client-linked-campaigns" className="grid min-w-0 gap-2 rounded-xl border border-border bg-surface p-2.5">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-text-primary">{ar ? 'الحملات المرتبطة · تشغيلية' : 'Linked campaigns · operational'}</h3>
        <label className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-border px-2 sm:max-w-xs">
          <Search size={14} className="shrink-0 text-text-muted" aria-hidden />
          <input value={search} onChange={(event) => setSearch(event.target.value)} aria-label={ar ? 'بحث في الحملات المرتبطة' : 'Search linked campaigns'} placeholder={ar ? 'بحث في الحملات' : 'Search campaigns'} className="h-8 min-w-0 flex-1 bg-transparent text-xs outline-none" />
        </label>
      </div>
      {campaigns.length > 0 && (
        <div className="flex min-w-0 flex-wrap items-center gap-1.5" role="group" aria-label={ar ? 'حالة الحملات المرتبطة' : 'Linked campaign status'}>
          <button type="button" aria-pressed={status === null} onClick={() => setStatus(null)} className={`rounded-lg border px-2 py-1.5 text-xs font-semibold ${status === null ? 'border-brand-500 bg-brand-primary-soft text-brand-600' : 'border-border text-text-secondary'}`}>{ar ? 'الكل' : 'All'} <span className="tnum">{campaigns.length}</span></button>
          {counts.map(({ state, count }) => (
            <button key={state} type="button" aria-pressed={status === state} onClick={() => setStatus(status === state ? null : state)} className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-semibold ${status === state ? 'border-brand-500' : 'border-border'} ${CAMPAIGN_TONE[campaignStatusTone(state)]}`}>
              {campaignStatusLabel(state, locale)} <span className="tnum">{count}</span>
            </button>
          ))}
        </div>
      )}
      {rows.length === 0 ? <p className="rounded-lg bg-surface-secondary p-3 text-center text-xs text-text-muted">{campaigns.length === 0 ? (ar ? 'لا حملات مرتبطة' : 'No linked campaigns') : (ar ? 'لا نتائج مطابقة' : 'No matching campaigns')}</p> : (
        <MetricTable key={String(status) + ':' + search} testId="client-campaigns-table" pageSize={Math.min(rows.length, 8)}
          head={[ar ? 'الحملة' : 'Campaign', ar ? 'الهدف' : 'Objective', ar ? 'الحالة' : 'Status']}
          values={rows.map((campaign) => [campaign.name, objectiveLabel(campaign.objective, locale), campaignStatusLabel(campaign.status, locale)])}
          rows={rows.map((campaign) => [
            <Link key="name" to={href(campaign)} title={campaign.name} className="block min-w-0 max-w-[24rem] truncate font-semibold text-brand-600 hover:underline">{campaign.name}</Link>,
            <span key="objective" className="whitespace-nowrap text-xs text-text-secondary">{objectiveLabel(campaign.objective, locale)}</span>,
            <span key="status" data-testid="client-linked-campaign-status" className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${CAMPAIGN_TONE[campaignStatusTone(campaign.status)]}`}>{campaignStatusLabel(campaign.status, locale)}</span>,
          ])}
        />
      )}
    </section>
  )
}

/**
 * SCOPE-DRIVES-PAGE-001 — the bar can move this page from one client to the next. The open section travels; everything typed or
 * opened for the client left behind (an editor, a dialog, a draft) does not, so nothing of one client is ever saved on another.
 */
export function ClientCommandCenterPage() {
  const { clientId = '' } = useParams()
  const [params] = useSearchParams()
  /* DELIVERY-TASK-001 — a weekly-delivery task links straight to this client's delivery tab. Only that tab is
     addressable: the others are a reader's own navigation, not something another page links to. */
  const [tab, setTab] = useState<Tab>(params.get('tab') === 'delivery' ? 'delivery' : 'overview')
  useClientFromPath(clientId)

  return <ClientCommandCenter key={clientId} clientId={clientId} chosenTab={tab} setTab={setTab} />
}

function ClientCommandCenter({ clientId, chosenTab, setTab }: { clientId: string; chosenTab: Tab; setTab: Dispatch<SetStateAction<Tab>> }) {
  const portalTo = usePortalPath()
  const t = useT()
  const lang = useUi((s) => s.locale)
  const ar = lang === 'ar'
  const locale = lang
  const [params] = useSearchParams()
  const [editing, setEditing] = useState(false)
  // CLIENT-CONTENT-APPROVAL-001 — read before any early return: hooks run in the same order every render.
  const canContent = useAuth((s) => s.hasPermission('content.view'))
  // WORKSPACE-SECTIONS-OFF-001 — the client's invoices tab follows the invoices section: closed for the member or the whole workspace.
  const invoicesOpen = useSectionAllowed()('/billing')
  const query = useQuery({ queryKey: ['app', 'client', clientId], queryFn: () => getClient(clientId) })
  /* CLIENT-UNIT-001 — a client's second project is what brings the «المشاريع» switch into view. */
  const addProject = useMutation({ mutationFn: (name: string) => createProject({ client_workspace_id: clientId, name }) })

  if (query.isPending) return <div className="mx-auto max-w-5xl"><div className="h-64 animate-pulse rounded-2xl bg-surface-secondary" /></div>

  // A client outside this membership's scope answers 403, and that is the common case now that the
  // same page serves the agency portal. It must READ as a boundary, not as a broken page — and the
  // `!query.data` arm matters as much as `isError`: between retries neither pending nor error is
  // true, and dereferencing the missing payload took the whole route down.
  if (query.isError || !query.data) {
    const status = toApiError(query.error).status
    const denied = status === 403 || status === 404

    return (
      <div className="mx-auto max-w-5xl">
        <Link to={portalTo('/clients')} className="mb-4 inline-flex items-center gap-1.5 text-sm font-semibold text-text-secondary hover:text-text-primary">
          <ArrowLeft size={15} className="rtl:rotate-180" /> {t('clients_portfolio')}
        </Link>
        {denied ? (
          <div data-testid="client-out-of-scope" className="rounded-2xl border border-border bg-surface p-8 text-center">
            <p className="font-heading text-lg font-bold text-text-primary">
              {lang === 'ar' ? 'هذا العميل خارج نطاقك' : 'This client is outside your access'}
            </p>
            <p className="mt-1.5 text-sm text-text-secondary">
              {lang === 'ar'
                ? 'عضويتك تشمل عملاء بعينهم. اطلب الوصول ممن يملك صلاحية أوسع.'
                : 'Your membership covers specific clients. Ask someone with wider access to grant it.'}
            </p>
          </div>
        ) : (
          <div className="rounded-2xl border border-danger/30 bg-[var(--negative-background)] p-6 text-center text-sm text-danger">
            {t('error_generic')}
          </div>
        )}
      </div>
    )
  }

  const d = query.data

  // Only tabs whose backend is live AND the user is permitted to see are shown — never a placeholder tab.
  const TABS: { key: Tab; label: string; count?: number }[] = [
    { key: 'overview', label: t('tab_overview') },
    // CLIENT-UNIT-001 — the project is hidden until the client has a second one; one project IS the client.
    // PROJECT-LIFECYCLE-001 §8 — shown whenever there is more than one project OR an archived one to find.
    ...(d.projects.length > 1 || d.projects.some((p) => p.status === 'archived') ? [{ key: 'projects' as Tab, label: t('tab_projects') }] : []),
    { key: 'campaigns', label: t('tab_campaigns') },
    ...(d.can.view_analytics ? [{ key: 'analytics' as Tab, label: t('tab_analytics') }] : []),
    ...(d.can.view_reports ? [{ key: 'reports' as Tab, label: t('tab_reports') }] : []),
    { key: 'requests', label: t('tab_requests'), count: d.overview?.open_requests ?? 0 },
    ...(d.can.view_reports ? [{ key: 'delivery' as Tab, label: lang === 'ar' ? 'الجدولة الدورية' : 'Periodic delivery' }] : []),
    ...(invoicesOpen ? [{ key: 'billing' as Tab, label: lang === 'ar' ? 'الاشتراكات' : 'Billing' }] : []),
    { key: 'messages' as Tab, label: lang === 'ar' ? 'المحادثات' : 'Conversations' },
    ...(canContent ? [{ key: 'approvals' as Tab, label: lang === 'ar' ? 'للاعتماد' : 'Approvals' }] : []),
    ...(d.can.manage_settings || d.can.manage_team ? [{ key: 'portal' as Tab, label: lang === 'ar' ? 'بوابة العميل' : 'Client portal' }] : []),
    ...(d.can.manage_team ? [{ key: 'team' as Tab, label: lang === 'ar' ? 'فريق الوكالة' : 'Agency team' }] : []),
    ...(d.can.manage_files ? [{ key: 'files' as Tab, label: t('tab_files') }] : []),
    { key: 'activity', label: t('tab_activity') },
    { key: 'settings', label: t('tab_settings') },
  ]
  // A section this client does not have (its only project is not a list) opens on the overview.
  const tab: Tab = TABS.some((item) => item.key === chosenTab) ? chosenTab : 'overview'

  /*
   * AGENCY-FIT-001 — the client's main screen is one screen.
   *
   * The name, the status chips and the tab strip are three short rows; the overview is the four counts, the budget and
   * the project actions. «تعديل التصنيف» opens its editor in a layer instead of growing the page, and the back link and
   * the edit button ride in the title row. The other tabs are documents and lists of their own (campaigns, billing,
   * conversations, the files…) and let the page flow, as the team page's access center does.
   */
  const bar = (
    <div className="flex min-w-0 flex-col gap-2">
      {d.is_archived && (
        <div className="rounded-xl border border-warning/40 bg-warning/10 px-4 py-2 text-sm text-warning">{t('cc_archived_banner')}</div>
      )}
      <div className="flex flex-wrap items-center gap-2 text-xs" data-testid="client-chips">
        <span className="rounded-full bg-brand-primary-soft px-2.5 py-1 font-semibold text-brand-700">{labelOf(CLIENT_STATUS_LABELS, d.classification.client_status, lang)}</span>
        {d.classification.service_level && <span className="rounded-full bg-surface-secondary px-2.5 py-1 font-semibold text-text-secondary">{labelOf(SERVICE_LEVEL_LABELS, d.classification.service_level, lang)}</span>}
        {d.classification.industry && <span className="rounded-full bg-surface-secondary px-2.5 py-1 font-semibold text-text-secondary">{labelOf(INDUSTRY_LABELS, d.classification.industry, lang)}</span>}
        {d.classification.priority && d.classification.priority !== 'normal' && <span className="rounded-full bg-warning/15 px-2.5 py-1 font-semibold text-warning">{t('cc_priority')}: {labelOf(PRIORITY_LABELS, d.classification.priority, lang)}</span>}
        {d.classification.owner_name && <span className="rounded-full bg-surface-secondary px-2.5 py-1 font-semibold text-text-secondary">{t('cc_owner')}: {d.classification.owner_name}</span>}
      </div>
      <ClientSections tabs={TABS} tab={tab} onSelect={setTab} ar={ar} />
    </div>
  )

  return (
    <FitPage
      testid="client-command-center"
      introTestid="client-intro"
      fit={tab === 'overview'}
      title={d.name}
      actions={
        <>
          <Link to={portalTo('/clients')} className="inline-flex items-center gap-1.5 text-sm font-semibold text-text-secondary hover:text-text-primary"><ArrowLeft size={15} className="rtl:rotate-180" /> {t('clients_portfolio')}</Link>
          {d.can.update && (
            <button onClick={() => setEditing((v) => !v)} className="flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-sm font-semibold text-text-secondary hover:text-text-primary"><Pencil size={14} /> {t('cc_edit_classification')}</button>
          )}
        </>
      }
      toolbar={bar}
    >
      <DetailPanel open={editing && d.can.update} onClose={() => setEditing(false)} title={t('cc_edit_classification')} closeLabel={ar ? 'إغلاق' : 'Close'} testid="client-classification-panel">
        {d.can.update && <ClassificationEditor clientId={d.id} current={d.classification} onClose={() => setEditing(false)} />}
      </DetailPanel>

      <div className="flex min-h-0 flex-1 flex-col gap-2.5">
          {tab === 'overview' && (
            /*
              UX-KPI-PRESENTATION-001 — the shared card, and the same grid every other row uses; AGENCY-FIT-001 — the compact one.
            */
            <KpiStrip testid="client-counts">
              {[[t('col_projects'), d.overview.projects, FolderKanban, 'brand'], [t('col_active_campaigns'), d.overview.active_campaigns, Megaphone, 'success'], [t('col_draft_campaigns'), d.overview.draft_campaigns, Building2, 'neutral'], [t('col_open_requests'), d.overview.open_requests, Inbox, 'warning']].map(([label, val, icon, tone]) => (
                <KpiMini key={String(label)} label={label as string} value={String(val)} icon={icon as typeof Building2} tone={tone as 'brand'} />
              ))}
            </KpiStrip>
          )}

          {tab === 'overview' && d.budget && <ClientBudgetCard budget={d.budget} ar={ar} clientName={d.name} limit={3} />}

          {tab === 'overview' && (
            <div className="flex flex-wrap items-center gap-2" data-testid="client-project-actions">
              {d.projects.length === 1 && (
                <Link to={portalTo(`/projects/${d.projects[0].id}/integrations`)} data-testid="client-sources-link" className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-sm font-semibold text-text-secondary hover:text-text-primary">
                  {ar ? 'المنصات المربوطة' : 'Connected platforms'}
                </Link>
              )}
              {d.can.update && (
                <button
                  type="button"
                  data-testid="client-add-project"
                  disabled={addProject.isPending}
                  onClick={async () => {
                    const name = await promptDialog({ title: ar ? 'مشروع جديد' : 'New project', label: ar ? 'اسم المشروع' : 'Project name' })
                    if (name) addProject.mutate(name)
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-sm font-semibold text-text-secondary hover:text-text-primary"
                >
                  <Plus size={14} /> {ar ? 'مشروع جديد' : 'New project'}
                </button>
              )}
            </div>
          )}

          {tab === 'projects' && <ClientProjectsTab projects={d.projects} ar={ar} portalTo={portalTo} />}

          {tab === 'campaigns' && <ClientLinkedCampaigns campaigns={d.campaigns} locale={locale} href={(c) => portalTo(`/campaigns/${c.project_id}/${c.id}${params.has('from') && params.has('to') ? `?from=${encodeURIComponent(params.get('from')!)}&to=${encodeURIComponent(params.get('to')!)}` : ''}`)} />}

          {tab === 'requests' && (
            <ul className="min-w-0 divide-y divide-border rounded-xl border border-border bg-surface px-2.5">
              {d.requests.length === 0 && <li className="p-3 text-center text-xs text-text-muted">{ar ? 'لا طلبات مرتبطة' : 'No linked requests'}</li>}
              {d.requests.map((r) => (
                <li key={r.id} className="flex min-w-0 flex-wrap items-center justify-between gap-2 px-2 py-2 text-sm">
                  <Link to={portalTo(`/requests/${r.id}`)} className="font-mono font-semibold text-brand-600 hover:underline" dir="ltr">{r.reference}</Link>
                  <span className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-text-secondary">{ar ? r.service : r.service_en}<span className="rounded-full bg-surface-secondary px-2 py-0.5">{ar ? r.status_label : r.status_label_en}</span></span>
                </li>
              ))}
            </ul>
          )}

          {tab === 'analytics' && d.can.view_analytics && <TabAnalytics clientId={d.id} projectId={d.projects.length === 1 ? d.projects[0].id : null} />}

          {tab === 'reports' && d.can.view_reports && <TabReports d={d} />}

          {tab === 'billing' && invoicesOpen && <TabBilling clientId={d.id} canManage={d.can.manage_settings} />}
          {tab === 'delivery' && d.can.view_reports && <TabDelivery clientId={d.id} projects={d.projects} />}
          {tab === 'approvals' && canContent && <TabContentApprovals d={d} />}
          {tab === 'portal' && <TabPortal d={d} />}
          {tab === 'messages' && <TabMessages clientId={d.id} />}
          {tab === 'team' && d.can.manage_team && <TabTeam d={d} onOpenPortal={d.can.manage_settings || d.can.manage_team ? () => setTab('portal') : undefined} />}

          {tab === 'files' && d.can.manage_files && <TabFiles clientId={d.id} />}

          {tab === 'activity' && <TabActivity clientId={d.id} />}

          {tab === 'settings' && <TabSettings d={d} />}
      </div>
    </FitPage>
  )
}
