import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocation } from 'react-router-dom'
import { useLatestSearchParams } from '@/lib/url/latestSearchParams'
import {
  fetchConnectionHub, removeConnection,
  type ConnectableProvider, type HubConnection,
} from './api'
import { IntegrationNetwork, IntegrationWorkspace } from './IntegrationNetwork'
import { ConnectionHub, HubSummary, isGone, sourceNeedsAction } from './ConnectionHub'
import { ConnectionDrawer, type DrawerTab } from './ConnectionDrawer'
import { ConnectionFlow } from './ConnectionFlow'
import { IntegrationAudit, findingsOf } from './IntegrationAudit'
import { ProjectLinkFlow } from './ProjectLinkFlow'
import { AllClientsIntegrations } from './AllClientsIntegrations'
import { SourcePlatformRows } from './SourcePlatformRows'
import { PlatformCategory, PlatformName, latest } from './PlatformCategory'
import { SocialSources } from '@/features/social/SocialSources'
import { useNavigate } from 'react-router-dom'
import { usePortalPath } from '@/app/portalPath'
import { listProjects } from '@/features/projects/api'
import { StoresPanel } from '@/features/commerce/StoresPanel'
import { listStoreProviders } from '@/features/commerce/api'
import { listMeasurementProviders } from '@/features/measurement/api'
import { fetchSocial } from '@/features/social/api'
import { PropertiesPanel } from '@/features/measurement/PropertiesPanel'
import { Button } from '@/components/ui/Button'
import { FitPage } from '@/components/fit/FitPage'
import { Pager } from '@/components/fit/Pager'
import { useFitRows } from '@/components/fit/useFitRows'
import { useColumns } from '@/components/fit/useColumns'
import { useTabParam } from '@/components/fit/useTabParam'
import { Skeleton } from '@/components/ui/States'
import { Check, Plus, Plug, Layers3, ShieldCheck, Megaphone, ShoppingBag, Users, Globe, Sparkles } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { ProviderMark } from '@/components/ProviderMark'
import { PLATFORM_ORDER, canonicalPlatform, platformLabel, sortByPlatform } from '@/lib/platforms'
import { useUi } from '@/stores/ui'
import { useProject } from '@/stores/project'
import { useAgencyClient } from '@/stores/agencyClient'
import { accounts as countedAccounts, campaigns as countedCampaigns } from '@/lib/counted'

type Bilingual = { ar: string; en: string }
const RECONNECT_COPY: { reconnected: Bilingual; untouched: Bilingual; reasons: Record<string, Bilingual> } = {
  reconnected: { ar: 'تمت إعادة الربط، وبقيت حساباتك وارتباطاتها كما هي.', en: 'Reconnected through the primary app. Your accounts and their links are unchanged.' },
  untouched: { ar: 'لم يتغيّر شيء: اتصالك الحالي ما زال يعمل بمصادقته السابقة.', en: 'Nothing changed: your existing connection keeps working with its previous authorisation.' },
  reasons: {
    denied: { ar: 'لم تتم الموافقة على الصلاحيات.', en: 'The permissions were not approved.' },
    permissions_missing: { ar: 'لم تُمنح صلاحية قراءة الإعلانات المطلوبة.', en: 'The required ads-read permission was not granted.' },
    accounts_missing: { ar: 'المصادقة الجديدة لا ترى كل الحسابات الإعلانية المرتبطة حاليًا. اختر نفس الحسابات عند الموافقة.', en: 'The new authorisation cannot see every ad account currently linked. Select the same accounts when approving.' },
    app_mismatch: { ar: 'تعذّر التأكد من أن الرمز صادر عن التطبيق الأساسي.', en: 'Could not confirm the token was issued by the primary app.' },
    token_exchange_failed: { ar: 'رفضت ميتا رمز التفويض. أعد المحاولة.', en: 'Meta rejected the authorisation code. Try again.' },
    meta_unreachable: { ar: 'تعذّر الوصول إلى ميتا الآن. أعد المحاولة لاحقًا.', en: 'Meta could not be reached. Try again later.' },
    target_app_changed: { ar: 'تغيّر التطبيق الأساسي أثناء العملية. ابدأ من جديد.', en: 'The primary app changed meanwhile. Start again.' },
    invalid_state: { ar: 'انتهت صلاحية رابط الموافقة أو استُخدم سابقًا.', en: 'The approval link expired or was already used.' },
    reconnect_failed: { ar: 'تعذّرت إعادة المصادقة.', en: 'The reconnect could not be completed.' },
  },
}

/**
 * INTEG-PROJECT-SPACE-001 — the project's space has three tabs, in this order:
 * «المصادر» (its linked sources and their controls), «المنصات» (what can be linked, one press each) and
 * «التدقيق» (what needs an action, and this project's own log). `connection-hub` names the whole space.
 */
export const HUB_SECTIONS: Array<{ key: 'sources' | 'platforms' | 'audit'; ar: string; en: string }> = [
  { key: 'sources', ar: 'المصادر', en: 'Sources' },
  { key: 'platforms', ar: 'المنصات', en: 'Platforms' },
  { key: 'audit', ar: 'التدقيق', en: 'Audit' },
]

/**
 * INTEG-PROJECT-SPACE-001 (Owner 2026-11-06) — «شاشة التكاملات هي مساحة المشروع المحدد».
 *
 * The centre is the SELECTED project's own space. Switching the project in the sidebar remounts it
 * (`key`), and every query it makes carries the project id — so nothing of the previous project is
 * rendered, or even held in a cache entry this project reads. With no project selected there is a simple
 * project chooser and nothing else: never a mixed list of everybody's accounts.
 */
export function IntegrationsPage() {
  const currentProjectId = useProject((s) => s.currentProjectId)
  const setProject = useProject((s) => s.setCurrentProjectId)
  const setClient = useAgencyClient((s) => s.setCurrentClientId)
  const inAgency = useLocation().pathname.startsWith('/agency')
  const ar = useUi((s) => s.locale) === 'ar'
  const [params, setParams] = useLatestSearchParams()
  // INTEGRATIONS-ALL-CLIENTS-001 — the agency's second view: every client at once. It lives in the address (`?view=all`) and on THIS page:
  // changing the client in the side menu never navigates away from it.
  const all = inAgency && params.get('view') === 'all'
  const setView = (next: 'client' | 'all') => setParams((p) => { const n = new URLSearchParams(p); if (next === 'all') n.set('view', 'all'); else n.delete('view'); return n }, { replace: true })

  /* A project opens on its sources: the tab of the previous project (kept in the address now) is not carried over to the next. */
  const lastProject = useRef(currentProjectId)
  useEffect(() => {
    if (lastProject.current === currentProjectId) return
    lastProject.current = currentProjectId
    setParams((p) => { const next = new URLSearchParams(p); next.delete('section'); return next }, { replace: true })
  }, [currentProjectId, setParams])

  /*
   * AGENCY-FIT-001 — the two views are a control in the page's own title row (every body is a fitted page that
   * seats it there), not a block of their own above it.
   */
  const viewSwitch = inAgency ? (
    <div role="tablist" aria-label={ar ? 'عرض التكاملات' : 'Integrations view'} className="flex w-fit gap-1 rounded-[13px] border border-border bg-surface-secondary p-1" data-testid="integrations-view">
      {([['client', ar ? 'المشروع المحدد' : 'Selected project'], ['all', ar ? 'كل المشاريع' : 'All projects']] as const).map(([key, label]) => (
        <button
          key={key}
          type="button"
          role="tab"
          aria-selected={(key === 'all') === all}
          onClick={() => setView(key)}
          data-testid={`integrations-view-${key}`}
          className={`whitespace-nowrap rounded-[10px] px-3 py-1 text-base font-semibold transition-colors ${(key === 'all') === all ? 'bg-surface text-text-primary shadow-sm' : 'text-text-secondary hover:text-text-primary'}`}
        >
          {label}
        </button>
      ))}
    </div>
  ) : undefined

  return all
    ? <AllClientsIntegrations viewSwitch={viewSwitch} onPick={(clientId, projectId) => { setClient(clientId); setProject(projectId); setView('client') }} />
    : currentProjectId === null ? <ProjectChooser viewSwitch={viewSwitch} /> : <ProjectSpace key={currentProjectId} projectId={currentProjectId} viewSwitch={viewSwitch} />
}

const isAdPlatform = (key: string): boolean => (PLATFORM_ORDER as readonly string[]).includes(canonicalPlatform(key))

/** A project card in the chooser is this tall, and the grid's gap is 8px. */
const CHOOSER_CARD = 68
const CHOOSER_GAP = 8

function ProjectChooser({ viewSwitch }: { viewSwitch?: ReactNode }) {
  const ar = useUi((s) => s.locale) === 'ar'
  const choose = useProject((s) => s.setCurrentProjectId)
  const setClient = useAgencyClient((s) => s.setCurrentClientId)
  const inAgency = useLocation().pathname.startsWith('/agency')
  const projects = useQuery({ queryKey: ['projects'], queryFn: () => listProjects(), retry: false })
  const [search, setSearch] = useState('')
  // The agency's switcher may already have narrowed to one client: the chooser offers that client's projects.
  const client = useAgencyClient((s) => s.currentClientId)
  const shown = (projects.data ?? [])
    .filter((p) => !inAgency || client === null || p.client_workspace_id === client)
    .filter((p) => p.name.toLowerCase().includes(search.trim().toLowerCase()))
  /* AGENCY-FIT-001 — a page of whole rows of cards that fit the screen. */
  const cols = useColumns([[1280, 3], [640, 2]])
  const fit = useFitRows({ rowHeight: CHOOSER_CARD + CHOOSER_GAP, reserve: 0, min: 1, max: 12, fallback: 1000 })
  const perPage = fit.locked ? Math.max(1, fit.rows * cols) : 1000
  const [page, setPage] = useState(1)
  const pages = Math.max(1, Math.ceil(shown.length / perPage))
  const current = Math.min(page, pages)
  useEffect(() => { setPage(1) }, [search])
  const pageRows = shown.slice((current - 1) * perPage, current * perPage)

  return (
    <FitPage
      testid="hub-project-chooser"
      dir={ar ? 'rtl' : 'ltr'}
      introTestid="integrations-intro"
      title={ar ? 'التكاملات' : 'Integrations'}
      info={ar ? 'اختر مشروعًا' : 'Choose a project'}
      actions={viewSwitch}
      toolbar={
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={ar ? 'بحث' : 'Search'}
          aria-label={ar ? 'بحث' : 'Search'}
          className="w-full max-w-sm rounded-xl border border-border bg-surface px-3 py-2 text-sm text-text-primary outline-none"
          data-testid="hub-project-search"
        />
      }
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col" dir={ar ? 'rtl' : 'ltr'}>
      <div ref={fit.ref as never} className="min-h-0 flex-1">
      {projects.isLoading ? <Skeleton className="h-32 w-full" /> : (
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {pageRows.map((p) => (
            <li key={p.id} className="min-w-0">
              <button
                type="button"
                onClick={() => {
                  // The agency's sidebar switcher is client → project: it is told the client too, so it shows this choice.
                  if (inAgency) setClient(p.client_workspace_id)
                  choose(p.id)
                }}
                style={{ height: CHOOSER_CARD }}
                className="flex w-full min-w-0 items-center justify-between gap-3 rounded-2xl border border-border bg-surface px-4 text-start transition-colors hover:bg-surface-hover"
                data-testid={`hub-choose-${p.id}`}
              >
                <span className="flex min-w-0 flex-col gap-1">
                  <span className="truncate text-base font-bold text-text-primary">{p.name}</span>
                  <span className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-text-secondary">
                    <span className="tnum rounded-full bg-surface-secondary px-2 py-0.5" data-testid={`hub-card-accounts-${p.id}`}>
                      {countedAccounts(p.summary?.accounts ?? 0, ar ? 'ar' : 'en')}
                    </span>
                    <span className="tnum rounded-full bg-surface-secondary px-2 py-0.5" data-testid={`hub-card-campaigns-${p.id}`}>
                      {countedCampaigns(p.summary?.campaigns ?? 0, ar ? 'ar' : 'en')}
                    </span>
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-1">
                  {sortByPlatform((p.summary?.providers ?? []).filter(isAdPlatform), (key) => key).map((key) => <ProviderMark key={key} provider={key} size={18} />)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {!projects.isLoading && shown.length === 0 && (
        <p className="rounded-2xl border border-dashed border-border px-6 py-8 text-center text-xs text-text-secondary" data-testid="hub-project-none">
          {ar ? 'لا مشروع' : 'No project'}
        </p>
      )}
      </div>
      {fit.locked && <Pager testid="hub-project-pager" page={current} pages={pages} onPage={setPage} total={shown.length} ar={ar} hideWhenSingle />}
      </div>
    </FitPage>
  )
}

function ProjectSpace({ projectId: currentProjectId, viewSwitch }: { projectId: string; viewSwitch?: ReactNode }) {
  const ar = useUi((s) => s.locale) === 'ar'
  const queryClient = useQueryClient()
  // AGENCY-FIT-001 — the tab is in the address (`?section=`), so a reload, Back and a link land on the same one.
  const [tab, setTab] = useTabParam<'sources' | 'platforms' | 'audit'>(['sources', 'platforms', 'audit'], 'sources', 'section')
  const project = useQuery({ queryKey: ['projects'], queryFn: () => listProjects(), retry: false }).data?.find((p) => p.id === currentProjectId) ?? null
  const projectName = project?.name ?? null
  const [category, setCategory] = useState<'all' | 'ads' | 'stores' | 'social' | 'creators' | 'measurement'>('ads')
  const visible = (key: typeof category) => category === 'all' || category === key

  /*
   * WHICH project «إدارة الحسابات» edits, and why the reader's own comes first.
   *
   * A selection belongs to a PROJECT, so managing one needs a project in hand — and the first
   * version of this took the connection's own first bound project, which is how a reader managing
   * the agency's Google authorisation was silently pointed at another client's project and answered
   * 403 by the server. An authorisation is LENT to many clients; the one being edited is the one the
   * reader is standing in, never whichever happens to sort first.
   *
   * With no project in hand a single-client authorisation is unambiguous and is used. Anything else
   * is a real question, and the flow asks it rather than guessing.
   */
  const manageDestination = (connection: HubConnection): string | null =>
    currentProjectId ?? (connection.projects.length === 1 ? connection.projects[0]!.id : null)

  const hub = useQuery({ queryKey: ['connection-hub', currentProjectId, 'live'], queryFn: () => fetchConnectionHub(currentProjectId), retry: false })
  /*
   * STORE-RELINK-WORDING-001 — the stores panel's own query (same key, one request): a store whose platform withdrew its
   * authorisation asks «إعادة الربط» on its card, so «تحتاج إجراء» counts it beside the ad sources.
   */
  const stores = useQuery({ queryKey: ['commerce-stores', currentProjectId], queryFn: () => listStoreProviders(currentProjectId), retry: false })
  const measurement = useQuery({ queryKey: ['measurement-properties', currentProjectId], queryFn: () => listMeasurementProviders(currentProjectId), retry: false, enabled: Boolean(currentProjectId) })
  const social = useQuery({ queryKey: ['social', currentProjectId], queryFn: () => fetchSocial(currentProjectId), retry: false, enabled: Boolean(currentProjectId) })

  /*
   * «Manage link» on a SELECTED account: its own connection, edited for the project it feeds.
   * Both come from the account row, so nothing here guesses a client.
   */
  /*
   * The return from a consent screen lands HERE, carrying what it left with.
   *
   * `?connection=` and `?project=` are written by the OAuth callback (§17). Without them the return
   * was «something is connected» on a list, and the reader had to find their own way back to the
   * account picker — the maze this flow replaced. With them the browser reopens the same flow, on
   * the same authorisation, with the client already decided, and the reader continues where they
   * left off as though the provider had never been in the way.
   */
  const [params, setParams] = useLatestSearchParams()
  const returning = params.get('connection')

  const [flow, setFlow] = useState<
    { mode: 'connect' | 'manage' | 'reauthorise'; provider: ConnectableProvider | null; connection: HubConnection | null; projectId: string | null } | null
  >(null)
  const [drawer, setDrawer] = useState<{ id: string; tab: DrawerTab } | null>(null)
  const [dismissed, setDismissed] = useState(false)
  const [other, setOther] = useState<{ kind: 'stores' | 'measurement' | 'social' | 'creators'; provider?: string; id?: string } | null>(null)
  const closeInspector = () => { setDrawer(null); setDismissed(true) }
  const openInspector = (id: string, tab: DrawerTab = 'overview') => { setDismissed(false); setDrawer({ id, tab }); setOther(null) }
  const [menu, setMenu] = useState<HubConnection | null>(null)
  const [removing, setRemoving] = useState<HubConnection | null>(null)
  /*
   * INTEG-PROJECT-LINK-001 — linking from the centre IS the project's journey: the same flow the
   * project page opens, with the project fixed, ending on that project's page.
   */
  const [linking, setLinking] = useState<{ projectId: string; provider: ConnectableProvider | null } | null>(null)
  // One way in: this project's own journey. There is no project to pick — the space IS the project.
  const startLink = (provider: ConnectableProvider | null = null) => setLinking({ projectId: currentProjectId, provider })
  const navigate = useNavigate()
  const to = usePortalPath()

  const connections = hub.data?.connections ?? []

  /*
   * Resume once, then clean the address.
   *
   * Left in place, a reload would reopen the flow for ever on a connection the reader has already
   * finished with — and the OAuth outcome banner below would announce the same success twice.
   */
  useEffect(() => {
    if (returning === null) return

    const connection = connections.find((c) => c.id === returning)
    if (connection === undefined) return

    // A project in the address is never believed (INTEG-PROJECT-LINK-001): project journeys return to the project page.
    setFlow({ mode: 'connect', provider: null, connection, projectId: null })
    setParams((current) => {
      const next = new URLSearchParams(current)
      next.delete('connection')
      next.delete('project')
      return next
    }, { replace: true })
  }, [returning, connections, setParams])

  const close = () => {
    setFlow(null)
    void queryClient.invalidateQueries({ queryKey: ['connection-hub'] })
    void queryClient.invalidateQueries({ queryKey: ['connectors'] })
  }

  /*
   * Re-authorise — ONE way in, whichever control was pressed (the row, the menu, the drawer, the
   * audit finding). It renews the grant through the centre's own flow and leaves the selection alone.
   */
  const reauthorise = (connection: HubConnection) => {
    closeInspector()
    setMenu(null)
    setFlow({ mode: 'reauthorise', provider: null, connection, projectId: manageDestination(connection) })
  }

  const manage = (connection: HubConnection) => {
    setMenu(null)
    setFlow({ mode: 'manage', provider: null, connection, projectId: manageDestination(connection) })
  }

  const live = connections.filter((c) => !isGone(c))
  // Stores/properties can include unassigned inventory. Only the bindings of THIS project belong on the map.
  const linkedStores = (stores.data ?? []).flatMap((provider) => provider.stores.filter((store) => store.project_id === currentProjectId).map((store) => ({
    id: `store:${store.id}`, provider: provider.key, name: store.name, needsAction: provider.state === 'error' || store.last_run?.status.toLowerCase() === 'failed',
  })))
  const linkedProperties = (measurement.data ?? []).flatMap((provider) => provider.properties.filter((property) => property.is_selected && property.project_id === currentProjectId).map((property) => ({
    id: `measurement:${property.id}`, provider: provider.key, name: property.name, needsAction: provider.state === 'error',
  })))
  const linkedProfiles = (social.data?.profiles ?? []).map((profile) => ({
    id: `${profile.influencer_id === null ? 'social' : 'creators'}:${profile.id}`, provider: profile.provider,
    name: profile.name ?? profile.handle ?? platformLabel(profile.provider, ar), needsAction: !profile.connected || Boolean(profile.last_error),
  }))
  const extraProviders = new Set([...linkedStores, ...linkedProperties].map((source) => canonicalPlatform(source.provider)))
  const mappedConnections = live.filter((connection) => !extraProviders.has(canonicalPlatform(connection.provider)))
  const networkSources = [
    ...mappedConnections.map((connection) => ({
      id: connection.id, provider: connection.provider, name: platformLabel(connection.provider, ar), needsAction: sourceNeedsAction(connection) || findingsOf(connection).length > 0,
    })),
    ...linkedStores, ...linkedProperties, ...linkedProfiles,
  ]
  const incompleteNetwork = hub.isError || stores.isError || measurement.isError || social.isError || stores.isLoading || measurement.isLoading || social.isLoading
  const openNetwork = (id: string) => {
    const destination = id.split(':')[0]
    if (destination === 'store' || destination === 'measurement' || destination === 'social' || destination === 'creators') {
      const kind = destination === 'store' ? 'stores' : destination
      setCategory(kind)
      setOther({ kind, id: id.slice(destination.length + 1) })
      closeInspector()
      if (tab === 'audit') setTab('platforms')
    } else {
      if (tab !== 'audit') setCategory('ads')
      openInspector(id)
    }
  }

  // META-MULTI-APP-001 — the answer to an atomic Meta reconnect, in the reader's language. A refusal changed nothing.
  const outcome = params.get('outcome')
  const reconnectReason = params.get('reason') ?? ''
  const reconnectBanner = outcome === 'reconnected' || outcome === 'reconnect_failed'
    ? (outcome === 'reconnected' ? RECONNECT_COPY.reconnected : RECONNECT_COPY.reasons[reconnectReason] ?? RECONNECT_COPY.reasons.reconnect_failed)[ar ? 'ar' : 'en']
    : null

  // The reference's inspector belongs beside the entire diagram + rows, not below the diagram.
  // Keep the drawer interaction on narrow screens. No auto-opening mobile overlay.
  const wide = useColumns([[1150, 2]]) === 2 && typeof window.matchMedia === 'function'
  const defaultAd = wide && !dismissed && tab !== 'audit' && (category === 'ads' || category === 'all') ? mappedConnections[0] : undefined
  const activeDrawer = drawer ?? (defaultAd ? { id: defaultAd.id, tab: 'overview' as const } : null)
  const open = activeDrawer === null ? null : connections.find((c) => c.id === activeDrawer.id) ?? null
  const inlineInspector = wide && open !== null && activeDrawer !== null
  const inspector = open !== null && activeDrawer !== null && (
    <ConnectionDrawer
      inline={inlineInspector}
      connection={open}
      projectId={currentProjectId}
      tab={activeDrawer.tab}
      onTab={(tab) => openInspector(open.id, tab)}
      onClose={closeInspector}
      onManageAccounts={(connection, projectId) => {
        closeInspector()
        setFlow({ mode: 'manage', provider: null, connection, projectId: projectId ?? manageDestination(connection) })
      }}
      onReauthorise={reauthorise}
    />
  )
  const categoryCounts = {
    all: (hub.data?.connectable ?? []).filter((p) => p.kind === 'advertising').length + (stores.data?.length ?? 0) + (measurement.data?.length ?? 0) + (social.data?.platforms?.length ?? 0) + linkedProfiles.filter((p) => p.id.startsWith('creators:')).length,
    ads: (hub.data?.connectable ?? []).filter((p) => p.kind === 'advertising').length,
    stores: stores.data?.length ?? 0,
    social: social.data?.platforms?.length ?? 0,
    creators: linkedProfiles.filter((p) => p.id.startsWith('creators:')).length,
    measurement: measurement.data?.length ?? 0,
  }
  const chooseCategory = (key: typeof category) => {
    setCategory(key); setDrawer(null); setDismissed(false); setOther(null)
  }
  const filters = (
    <div className="flex min-w-0 flex-wrap gap-1.5" role="group" aria-label={ar ? 'فئات المنصات' : 'Platform categories'} data-testid="hub-platform-categories">
      {([['ads', Megaphone, ar ? 'الإعلانات' : 'Ads'], ['social', Users, ar ? 'السوشل ميديا' : 'Social'], ['creators', Sparkles, ar ? 'المؤثرون' : 'Creators'], ['stores', ShoppingBag, ar ? 'المتاجر' : 'Stores'], ['measurement', Globe, ar ? 'القياس' : 'Measurement'], ['all', Layers3, ar ? 'الكل' : 'All']] as const).map(([key, Icon, title]) => (
        <button key={key} type="button" aria-pressed={category === key} onClick={() => chooseCategory(key)} data-testid={`hub-platform-category-${key}`}
          className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-sm font-semibold ${category === key ? 'border-brand-600 bg-brand-600 text-white' : 'border-border bg-surface text-text-secondary hover:bg-surface-hover'}`}>
          <Icon size={14} aria-hidden /> {title}<span className="tnum rounded-full bg-background/25 px-1.5 py-0.5 text-xs">{categoryCounts[key]}</span>
        </button>
      ))}
    </div>
  )
  const selectedOther = other?.kind === category ? other : null
  const firstOther = category === 'stores' ? linkedStores[0] : category === 'measurement' ? linkedProperties[0] : category === 'social' || category === 'creators' ? linkedProfiles.find((p) => p.id.startsWith(category + ':')) : undefined
  const otherId = selectedOther?.id ?? (selectedOther?.provider || !wide || !firstOther ? undefined : firstOther.id.slice(firstOther.id.indexOf(':') + 1))
  const otherProvider = selectedOther?.provider
  const storePanel = <StoresPanel projectId={currentProjectId} sourceId={category === 'stores' ? otherId : undefined} providerKey={category === 'stores' ? otherProvider : undefined} compact={wide && category === 'stores'}
    onRelink={(store) => startLink({ key: store.key, label: store.label, label_ar: platformLabel(store.key, true), kind: 'commerce', has_parent: false, auth: 'oauth' })} />
  const propertyPanel = <PropertiesPanel projectId={currentProjectId} sourceId={category === 'measurement' ? otherId : undefined} providerKey={category === 'measurement' ? otherProvider : undefined} compact={wide && category === 'measurement'} />
  const sideStores = wide && tab !== 'audit' && category === 'stores' && (otherId !== undefined || otherProvider !== undefined)
  const sideProperties = wide && tab !== 'audit' && category === 'measurement' && (otherId !== undefined || otherProvider !== undefined)
  const sideSocial = wide && tab !== 'audit' && (category === 'social' || category === 'creators') && otherId !== undefined
  const side = inlineInspector ? inspector : sideStores ? storePanel : sideProperties ? propertyPanel : sideSocial ? <SocialSources projectId={currentProjectId} ar={ar} detailProfileId={otherId} /> : null
  const selectOther = (provider: string, kind: 'commerce' | 'measurement') => { closeInspector(); const target = kind === 'commerce' ? 'stores' : 'measurement'; setCategory(target); setOther({ kind: target, provider }) }
  const inspectSocial = (id: string) => {
    if (category !== 'creators' && category !== 'social') return
    closeInspector(); setOther({ kind: category, id })
  }
  const summary = <HubSummary connections={connections} campaigns={project?.summary?.campaigns ?? null} projectId={currentProjectId} networkAttention={networkSources.filter((source) => source.needsAction).length} integrated />
  const catalogue = (onlyUnlinked: boolean) => (
    <PlatformCategory id="ads" title={ar ? (onlyUnlinked ? 'ربط منصة' : 'الحسابات الإعلانية') : (onlyUnlinked ? 'Link a platform' : 'Ad accounts')}>
      {hub.isLoading && <li><Skeleton className="h-12 w-full" /></li>}
      {sortByPlatform((hub.data?.connectable ?? []).filter((p) => p.kind === 'advertising'), (p) => p.key).filter((provider) => !onlyUnlinked || !live.some((c) => c.provider === provider.key)).map((provider) => {
        const mine = live.filter((c) => c.provider === provider.key)
        const linked = mine.reduce((n, c) => n + c.selected_accounts, 0)
        const attention = mine.some(sourceNeedsAction)
        const selected = mine.some((c) => c.id === open?.id)
        return (
          <li key={provider.key} className={`flex min-w-0 flex-wrap items-center gap-2 rounded-xl border px-2.5 py-1.5 ${selected ? 'border-brand-600 bg-brand-primary-soft' : linked === 0 ? 'border-dashed border-border bg-background' : attention ? 'border-warning/40 bg-surface' : 'border-border bg-surface'}`} data-testid={`hub-platform-${provider.key}`}>
            {mine[0] ? <button type="button" onClick={() => openInspector(mine[0]!.id)} aria-pressed={selected} className="flex min-w-0 flex-1 items-center gap-2 text-start">
              <ProviderMark provider={provider.key} size={26} /><PlatformName name={platformLabel(provider.key, ar)} updated={latest(mine.map((c) => c.last_success_at))} ar={ar} testId={`hub-platform-updated-${provider.key}`} />
            </button> : <><ProviderMark provider={provider.key} size={26} /><PlatformName name={platformLabel(provider.key, ar)} updated={null} ar={ar} testId={`hub-platform-updated-${provider.key}`} /></>}
            {linked > 0 && <span className="tnum rounded-full bg-surface-secondary px-2 py-0.5 text-sm font-bold text-text-secondary" data-testid={`hub-platform-linked-${provider.key}`}>{linked.toLocaleString('en-US')}</span>}
            {linked > 0 ? (attention
              ? <span data-testid={`hub-platform-attention-${provider.key}`}><Badge tone="warning">{ar ? 'يحتاج إجراء' : 'Needs action'}</Badge></span>
              : <span data-testid={`hub-platform-connected-${provider.key}`}><Badge tone="success"><Check size={12} aria-hidden /> {ar ? 'متصل' : 'Connected'}</Badge></span>) : <Badge tone="neutral">{ar ? 'غير مربوط' : 'Not linked'}</Badge>}
            <Button size="sm" variant={linked > 0 ? 'secondary' : 'primary'} onClick={() => startLink(provider)} data-testid={`hub-platform-link-${provider.key}`}>
              {linked > 0 ? (ar ? 'إعادة الربط' : 'Re-link') : (ar ? 'ربط' : 'Link')}
            </Button>
          </li>
        )
      })}
    </PlatformCategory>
  )

  return (
    <FitPage
      testid="connection-hub"
      dir={ar ? 'rtl' : 'ltr'}
      introTestid="integrations-intro"
      title={ar ? 'التكاملات' : 'Integrations'}
      fit={false}
      /*
        UX-PAGE-HERO-001 — the page's one shared head. It carries the ONE connect entry (with nothing
        connected the sources section's empty state carries it instead, so the button is never drawn
        twice), and the figures are the compact strip under it.
      */
      actions={<>
        {projectName && <span className="min-w-0 max-w-[12rem] truncate rounded-full border border-border px-2 py-1 text-sm font-semibold text-text-secondary" title={projectName}>{projectName}</span>}
        {viewSwitch}
        {live.length === 0 && tab === 'sources' && visible('ads') ? null : (
          <Button onClick={() => startLink()} data-testid="hub-connect">
            <Plus size={15} /> {ar ? 'ربط' : 'Link'}
          </Button>
        )}
      </>}
      toolbar={
        <div role="tablist" aria-label={ar ? 'التكاملات' : 'Integrations'} data-testid="hub-sections" className="flex min-w-0 w-fit max-w-full gap-1 overflow-x-auto rounded-[13px] border border-border bg-surface-secondary p-1">
          {HUB_SECTIONS.map((section) => (
            <button
              key={section.key}
              type="button"
              role="tab"
              aria-selected={tab === section.key}
              data-testid={`hub-section-link-${section.key}`}
              onClick={() => setTab(section.key)}
              className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 py-1 text-base font-semibold transition-colors ${tab === section.key ? 'bg-surface text-text-primary' : 'text-text-secondary hover:text-text-primary'}`}
            >
              {section.key === 'sources' ? <Plug size={14} aria-hidden /> : section.key === 'platforms' ? <Layers3 size={14} aria-hidden /> : <ShieldCheck size={14} aria-hidden />}
              {ar ? section.ar : section.en}
            </button>
          ))}
        </div>
      }
    >
    <div className="flex min-h-0 flex-1 flex-col" dir={ar ? 'rtl' : 'ltr'}>
      {reconnectBanner !== null && (
        <div
          role="status"
          data-testid="meta-reconnect-banner"
          data-outcome={outcome}
          className={`mb-3 rounded-lg p-3 text-sm ${outcome === 'reconnected' ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger'}`}
        >
          {reconnectBanner}
          {outcome === 'reconnect_failed' && (
            <span className="mt-1 block text-xs text-text-secondary">{RECONNECT_COPY.untouched[ar ? 'ar' : 'en']}</span>
          )}
        </div>
      )}

      <IntegrationWorkspace inspector={side}>
        {hub.data ? <IntegrationNetwork sources={networkSources} scope={projectName ?? (ar ? 'المشروع المحدد' : 'Selected project')} label={incompleteNetwork ? (ar ? 'المصادر المتاحة حتى الآن' : 'Sources available so far') : (ar ? 'التفويضات والحسابات المرتبطة' : 'Authorisations and linked accounts')} ar={ar} onOpen={openNetwork} summary={summary} selectedId={open?.id ?? (otherId && category !== 'all' && category !== 'ads' ? `${category === 'stores' ? 'store' : category}:${otherId}` : null)} /> : <Skeleton className="h-40 w-full" />}
        {tab !== 'audit' && <>
          {filters}
          <div className="flex min-w-0 flex-col gap-2" data-testid={tab === 'platforms' ? 'hub-platforms' : undefined}>
          {tab === 'sources' && visible('ads') && <>
            <ConnectionHub
              pageSize={7}
              projectId={currentProjectId}
              selectedId={open?.id}
              onConnect={() => startLink()}
              onOpen={(connection, t) => openInspector(connection.id, t ?? 'overview')}
              onAction={(connection) => setMenu(connection)}
              onRemove={(connection) => setRemoving(connection)}
              onReauthorise={reauthorise}
              onRelink={(connection) => startLink((hub.data?.connectable ?? []).find((p) => p.key === connection.provider) ?? null)}
            />
            {(hub.data?.connectable ?? []).some((p) => p.kind === 'advertising' && !live.some((c) => c.provider === p.key)) && catalogue(true)}
          </>}
          {tab === 'platforms' && visible('ads') && catalogue(false)}
          {visible('stores') && <PlatformCategory id="stores" title={ar ? 'المتاجر الإلكترونية' : 'Online stores'}>
            <SourcePlatformRows kind="commerce" projectId={currentProjectId} ar={ar} onLink={startLink} onInspect={selectOther} selectedProvider={category === 'stores' ? otherProvider ?? linkedStores.find((p) => p.id === `store:${otherId}`)?.provider : undefined} />
          </PlatformCategory>}
          {(visible('social') || visible('creators')) && <SocialSources projectId={currentProjectId} ar={ar} category={category === 'social' || category === 'creators' ? category : 'all'} onInspect={sideSocial ? inspectSocial : undefined} selectedId={sideSocial ? otherId : undefined} />}
          {visible('measurement') && <PlatformCategory id="measurement" title={ar ? 'المواقع وأدوات القياس' : 'Sites and measurement'}>
            <SourcePlatformRows kind="measurement" projectId={currentProjectId} ar={ar} onLink={startLink} onInspect={selectOther} selectedProvider={category === 'measurement' ? otherProvider ?? linkedProperties.find((p) => p.id === `measurement:${otherId}`)?.provider : undefined} />
          </PlatformCategory>}
          </div>
          {visible('stores') && !sideStores && storePanel}
          {visible('measurement') && !sideProperties && propertyPanel}
        </>}
        {tab === 'audit' && <IntegrationAudit
          connections={mappedConnections}
          networkSources={networkSources}
          incomplete={incompleteNetwork}
          onOpenSource={openNetwork}
          projectId={currentProjectId}
          loading={hub.isLoading || stores.isLoading || measurement.isLoading || social.isLoading}
          onReauthorise={reauthorise}
          onManage={manage}
          onOpen={(connection) => openInspector(connection.id)}
        />}
      </IntegrationWorkspace>

      {linking !== null && (
        <ProjectLinkFlow
          projectId={linking.projectId}
          provider={linking.provider}
          onClose={() => { setLinking(null); close() }}
          onReturn={() => {
            const { projectId } = linking
            setLinking(null)
            close()
            navigate(to(`/projects/${projectId}/integrations`))
          }}
        />
      )}

      {flow !== null && (
        <ConnectionFlow
          mode={flow.mode}
          provider={flow.provider}
          connection={flow.connection}
          projectId={flow.projectId}
          onClose={close}
          onDone={close}
        />
      )}

      {!inlineInspector && inspector}

      {menu !== null && (
        <ActionMenu
          ar={ar}
          onClose={() => setMenu(null)}
          onOpen={(tab) => { openInspector(menu.id, tab); setMenu(null) }}
          onManageAccounts={() => manage(menu)}
          onReauthorise={menu.status_profile?.auth === 'api_key' ? undefined : () => reauthorise(menu)}
          onRemove={() => { setRemoving(menu); setMenu(null) }}
        />
      )}

      {removing !== null && (
        <RemoveSourceDialog
          connection={removing}
          ar={ar}
          onClose={() => setRemoving(null)}
          onRemoved={() => {
            setRemoving(null)
            void queryClient.invalidateQueries({ queryKey: ['connection-hub'] })
            void queryClient.invalidateQueries({ queryKey: ['connectors'] })
            void queryClient.invalidateQueries({ queryKey: ['accounts'] })
          }}
        />
      )}
    </div>
    </FitPage>
  )
}


/**
 * The row's «…» — every act a connected source admits, in one list, each said as what it does.
 *
 * They are gathered rather than spread across the row because most of them are rare, and a row that
 * shows seven buttons is a row nobody can scan. The two that are easy to confuse — «تحديث الحسابات
 * المتاحة» and «إعادة المصادقة» — sit next to each other with the difference stated, which is the
 * confusion support transcripts are full of: an account made last week is missing, so somebody
 * re-authorises instead of re-reading the catalogue.
 */
function ActionMenu({ ar, onClose, onOpen, onManageAccounts, onReauthorise, onRemove }: {
  ar: boolean
  onClose: () => void
  onOpen: (tab: DrawerTab) => void
  onManageAccounts: () => void
  /** Absent for an API-key source: it has no consent screen to return to. */
  onReauthorise?: () => void
  onRemove: () => void
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center" role="dialog" aria-modal="true">
      <div className="w-full max-w-sm rounded-2xl border border-border bg-surface p-2 shadow-2xl" data-testid="hub-action-menu">
        <MenuItem testId="action-details" onClick={() => onOpen('overview')}>
          {ar ? 'عرض التفاصيل' : 'View details'}
        </MenuItem>
        <MenuItem testId="action-manage" onClick={onManageAccounts}>
          {ar ? 'تعديل الاختيار' : 'Edit the selection'}
        </MenuItem>
        {onReauthorise !== undefined && (
          <MenuItem testId="action-reauthorise" onClick={onReauthorise}>
            {ar ? 'إعادة المصادقة' : 'Re-authorise'}
          </MenuItem>
        )}
        <MenuItem testId="action-history" onClick={() => onOpen('history')}>
          {ar ? 'سجل المزامنة' : 'Sync history'}
        </MenuItem>
        <MenuItem testId="action-settings" onClick={() => onOpen('settings')}>
          {ar ? 'المزامنة وإعدادات الاتصال' : 'Sync and connection settings'}
        </MenuItem>
        <div className="my-1 border-t border-border" />
        {/* INTEG-SOURCE-REMOVAL-001 — takes the source off this page for good; its stored figures stay. */}
        <MenuItem testId="action-remove" onClick={onRemove}>
          {ar ? 'إزالة المصدر' : 'Remove source'}
        </MenuItem>
        <MenuItem testId="action-close" onClick={onClose}>
          {ar ? 'إغلاق' : 'Close'}
        </MenuItem>
      </div>
    </div>
  )
}

function MenuItem({ onClick, testId, children }: { onClick: () => void; testId: string; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      className="w-full rounded-xl px-3 py-2.5 text-start text-sm font-semibold text-text-primary transition-colors hover:bg-surface-hover"
    >
      {children}
    </button>
  )
}

/**
 * INTEG-SOURCE-REMOVAL-001 — the confirmation: two buttons and one line.
 *
 * «إزالة» sounds like deletion, and the fear that stops people pressing it is losing a client's history —
 * so the one line says the history stays and the source can be linked again.
 */
function RemoveSourceDialog({ connection, ar, onClose, onRemoved }: {
  connection: HubConnection
  ar: boolean
  onClose: () => void
  onRemoved: () => void
}) {
  const remove = useMutation({ mutationFn: () => removeConnection(connection.id), onSuccess: onRemoved })
  // The short platform name, as the row is titled — never the API's own title.
  const name = platformLabel(connection.provider, ar)

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center" role="dialog" aria-modal="true">
      <div className="w-full max-w-sm rounded-2xl border border-border bg-surface p-5 shadow-2xl" data-testid="remove-source-dialog">
        <h2 className="text-base font-bold text-text-primary">{ar ? `إزالة ${name}؟` : `Remove ${name}?`}</h2>
        <p className="mt-2 text-xs text-text-secondary">
          {ar
            ? 'يبقى السجل، ويمكن ربطه من جديد.'
            : 'Its history stays, and it can be linked again.'}
        </p>
        {remove.isError && (
          <p className="mt-2 text-xs text-danger" data-testid="remove-source-error">
            {ar ? 'تعذّرت الإزالة، حاول مرة أخرى.' : 'Could not remove it. Try again.'}
          </p>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} data-testid="remove-source-keep">{ar ? 'إبقاء' : 'Keep'}</Button>
          <Button loading={remove.isPending} onClick={() => remove.mutate()} data-testid="remove-source-confirm">
            {ar ? 'إزالة المصدر' : 'Remove source'}
          </Button>
        </div>
      </div>
    </div>
  )
}
