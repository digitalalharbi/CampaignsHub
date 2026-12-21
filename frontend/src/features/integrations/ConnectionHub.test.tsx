import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { IntegrationsPage } from './IntegrationsPage'
import type { ConnectionHub as Hub, HubConnection } from './api'
import { renderWithProviders } from '@/test/utils'
import { useProject } from '@/stores/project'

/**
 * INTEGRATION-DATASOURCE-WIZARD-001 §§17, 22, 26 — the Connection Hub.
 *
 * What these defend is not a layout. It is that a row is one AUTHORISATION, that it says how many
 * of the reachable accounts were actually chosen, and that the authorisation and the data are two
 * facts neither of which can hide the other — the collapse that left a Production card announcing
 * «المزامنة جارية الآن» above an action area with no Reconnect button.
 */

const hub = vi.hoisted(() => ({ data: { connections: [], connectable: [] } as Hub }))
const started = vi.hoisted(() => ({ calls: [] as Array<{ provider: string; projectId?: string | null; workspaceId?: string | null; appProfile?: string }> }))
const reconnects = vi.hoisted(() => ({ ids: [] as string[] }))
const listCalls = vi.hoisted(() => ({ queries: [] as Array<Record<string, unknown>> }))
const estate = vi.hoisted(() => ({ projects: [] as Array<{ project_id: string; project_name: string; providers: string[]; accounts: number; last_synced_at: string | null; needs_attention: number }> }))
const metaApps = vi.hoisted(() => ({ saas: false, testWorkspace: false }))

vi.mock('./api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./api')>()
  return {
    ...actual,
    fetchConnectionHub: () => Promise.resolve(hub.data),
    fetchEstate: () => Promise.resolve({ projects: estate.projects }),
    listConnectors: () => Promise.resolve([]),
    listAccounts: (query: Record<string, unknown>) => {
      listCalls.queries.push(query)
      return Promise.resolve({
        accounts: [], summary: { total: 0, linked: 0, unlinked: 0 },
        meta: { total: 0, per_page: 10, current_page: 1, last_page: 1 },
      })
    },
    getAccountLogs: () => Promise.resolve({ runs: [] }),
    fetchMetaApps: () => Promise.resolve(metaApps.testWorkspace
      ? { default: 'saas', test_workspace: true, apps: [{ key: 'live', available: false }, { key: 'saas', available: metaApps.saas, reason: metaApps.saas ? null : 'not_configured' }] }
      : { default: 'live', apps: [{ key: 'live', available: true }, { key: 'saas', available: metaApps.saas }] }),
    // META-MULTI-APP-001 — a Meta connection reconnects atomically through its own endpoint, not through a fresh authorisation.
    startMetaReconnect: (connectionId: string) => {
      reconnects.ids.push(connectionId)
      return Promise.resolve({ authorization_url: 'https://platform.test/meta-reconnect', app_profile: 'live' as const, keeps_own_app: false, reason: null })
    },
    startPlatformOAuth: (provider: string, workspaceId?: string | null, projectId?: string | null, appProfile?: string | null) => {
      started.calls.push({ provider, projectId, workspaceId, ...(appProfile && appProfile !== 'live' ? { appProfile } : {}) })
      return Promise.resolve({ authorization_url: `https://platform.test/${provider}` })
    },
  }
})

vi.mock('@/features/commerce/StoresPanel', () => ({ StoresPanel: () => <div data-testid="stores-stub" /> }))
vi.mock('@/features/measurement/PropertiesPanel', () => ({ PropertiesPanel: () => <div data-testid="properties-stub" /> }))

vi.mock('@/features/projects/api', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listClientWorkspaces: () => Promise.resolve([]),
  listProjects: () => Promise.resolve([{ id: 'p-1', name: 'Razah', client_workspace_id: 'ws-1' }]),
}))

/** The platform step of the project's own journey: mark the platform, press «التالي». */
async function pickPlatform(key: string) {
  fireEvent.click(await screen.findByTestId(`link-platform-${key}`))
  fireEvent.click(screen.getByTestId('link-next'))
}

function connection(over: Partial<HubConnection> = {}): HubConnection {
  return {
    id: 'c-1',
    provider: 'meta',
    label: 'Meta Ads',
    label_ar: 'ميتا',
    connection_name: 'Meta',
    authorised_by: { name: 'Owner', email: 'owner@agency.test' },
    authorised_at: '2026-09-01T09:00:00+00:00',
    selected_accounts: 1,
    discovered_accounts: 17,
    connection_state: 'CONNECTED',
    sync_state: 'SUCCEEDED',
    needs_attention: false,
    last_success_at: '2026-09-30T09:00:00+00:00',
    next_sync_at: '2026-09-30T10:00:00+00:00',
    projects: [{ id: 'p-1', name: 'Razah' }],
    has_parent: true,
    discovery_blocked_reason: null,
    token_expires_at: null,
    ...over,
  }
}

describe('the Connection Hub', () => {
  beforeEach(() => {
    // INTEG-PROJECT-SPACE-001 — the centre is the SELECTED project's space; these read it standing in p-1.
    useProject.setState({ currentProjectId: 'p-1' })
    hub.data = { connections: [], connectable: [] }
    started.calls = []
    reconnects.ids = []
    listCalls.queries = []
    estate.projects = []
  })

  it('says nothing is connected, and offers the one thing that can be done about it', async () => {
    renderWithProviders(<IntegrationsPage />)

    expect(await screen.findByTestId('connection-hub-empty')).toHaveTextContent('No source yet')
    expect(screen.getByTestId('hub-connect-empty')).toBeInTheDocument()
  })

  /** INTEG-PROJECT-LINK-001 — the row counts LINKED accounts; the 17 the sign-in could see are not on the centre. */
  it('states the chosen accounts out of the reachable ones', async () => {
    hub.data = { connections: [connection()], connectable: [] }

    renderWithProviders(<IntegrationsPage />)

    expect(await screen.findByTestId('hub-accounts-c-1')).toHaveTextContent('1 account connected')
    expect(screen.getByTestId('connection-hub')).not.toHaveTextContent('17')
  })

  /** INTEG-UNIFIED-002 — by NAME. The workspace email is not an identity of the source and is not on the row. */
  it('names who added it (the workspace user) by name, never by workspace email', async () => {
    hub.data = { connections: [connection()], connectable: [] }

    renderWithProviders(<IntegrationsPage />)

    expect(await screen.findByTestId('hub-added-by-c-1')).toHaveTextContent('Added by: Owner')
    expect(screen.getByTestId('hub-row-c-1')).not.toHaveTextContent('owner@agency.test')
  })

  /** The identity this product actually holds, or an honest absence — never an invented email. */
  it('says the authoriser was not recorded rather than inventing one', async () => {
    hub.data = { connections: [connection({ authorised_by: null })], connectable: [] }

    renderWithProviders(<IntegrationsPage />)

    expect(await screen.findByTestId('hub-added-by-c-1')).toHaveTextContent('Added by: not recorded')
  })

  /**
   * §26, and the defect it exists for.
   *
   * A refused authorisation with a run open must show BOTH chips. On Production these shared one
   * field, the run won, and the card hid the only control that could fix it.
   */
  it('shows a refused authorisation and a running sync as two separate chips', async () => {
    hub.data = {
      connections: [connection({ connection_state: 'REAUTH_REQUIRED', sync_state: 'SYNCING' })],
      connectable: [],
    }

    renderWithProviders(<IntegrationsPage />)

    expect(await screen.findByTestId('hub-auth-c-1')).toHaveTextContent('Needs reconnecting')
    expect(screen.getByTestId('hub-sync-c-1')).toHaveTextContent('Syncing')
  })

  /** Null next-sync is «it is not going to», not a blank. */
  it('says the next sync is paused when the server states none', async () => {
    hub.data = {
      connections: [connection({ connection_state: 'REAUTH_REQUIRED', next_sync_at: null })],
      connectable: [],
    }

    renderWithProviders(<IntegrationsPage />)

    expect(await screen.findByTestId('hub-row-c-1')).toHaveTextContent('Paused')
  })

  /** INTEG-SOURCE-CARDS-001 / INTEG-CARDS-COMPACT-001 — each source a compact card: what it holds → «المطلوب» in its state's colour, the remedy beside it. */
  it('draws each source as a card that says what it needs, with the remedy at its foot', async () => {
    hub.data = {
      connections: [
        connection({ project_id: 'p-1' }),
        connection({ id: 'c-2', provider: 'snapchat', label: 'Snapchat Ads', connection_state: 'REAUTH_REQUIRED', project_id: 'p-1' }),
      ],
      connectable: [],
    }

    renderWithProviders(<IntegrationsPage />)

    const working = await screen.findByTestId('hub-required-c-1')
    expect(working).toHaveAttribute('data-need', 'none')
    expect(working).toHaveTextContent('Nothing now')
    expect(working.className).toMatch(/bg-success/)
    expect(screen.queryByTestId('hub-foot-c-1')).toBeNull()

    const expired = screen.getByTestId('hub-required-c-2')
    expect(expired).toHaveAttribute('data-need', 'reauth')
    expect(expired).toHaveTextContent('Re-authorise')
    expect(expired.className).toMatch(/bg-warning/)
    expect(within(screen.getByTestId('hub-foot-c-2')).getByTestId('hub-reauth-c-2')).toBeInTheDocument()
    expect(within(screen.getByTestId('hub-sentence-c-2')).getByTestId('hub-accounts-c-2')).toBeInTheDocument()
  })

  it('opens the drawer on the accounts when the count is pressed', async () => {
    hub.data = { connections: [connection()], connectable: [] }

    renderWithProviders(<IntegrationsPage />)

    fireEvent.click(await screen.findByTestId('hub-accounts-c-1'))

    expect(await screen.findByTestId('connection-drawer')).toBeInTheDocument()
    expect(screen.getByTestId('drawer-tab-accounts')).toHaveAttribute('aria-current', 'page')
    expect(screen.getByTestId('drawer-tab-accounts')).toHaveTextContent('Selected accounts')
    // No way to widen it: the discovered ones are the wizard's, not the drawer's.
    expect(screen.queryByTestId('drawer-only-selected')).toBeNull()
    expect(screen.queryByTestId('drawer-account-search')).toBeNull()
  })

  /**
   * INTEGRATIONS-CENTRE-001 — the drawer never reads the inventory, only the SELECTED accounts.
   *
   * Every `GET /accounts` the drawer makes carries `link=linked` and this connection's id.
   */
  it('lists only the selected accounts of the connection and never the whole inventory', async () => {
    hub.data = { connections: [connection()], connectable: [] }

    renderWithProviders(<IntegrationsPage />)

    fireEvent.click(await screen.findByTestId('hub-accounts-c-1'))
    await screen.findByTestId('selected-accounts-empty')

    const drawerQueries = listCalls.queries.filter((q) => q.connection === 'c-1')
    expect(drawerQueries.length).toBeGreaterThan(0)
    for (const query of listCalls.queries) {
      expect(query).toMatchObject({ link: 'linked' })
      expect(query.connection ?? query.project).toBeDefined()
    }
  })

  /** Discovery and search are the wizard's: the drawer's own button opens it in manage mode. */
  it('opens the wizard in manage mode from «Edit the selection»', async () => {
    hub.data = { connections: [connection()], connectable: [] }

    renderWithProviders(<IntegrationsPage />)

    fireEvent.click(await screen.findByTestId('hub-accounts-c-1'))
    fireEvent.click(await screen.findByTestId('drawer-edit-selection'))

    expect(await screen.findByTestId('connection-flow')).toHaveTextContent('Edit the selection')
    expect(screen.queryByTestId('connection-drawer')).toBeNull()
  })

  /** The all-discovered panel and its toggle are gone from the page, in both languages. */
  it.each(['en', 'ar'] as const)('has no all-discovered-accounts section (%s)', async (locale) => {
    hub.data = { connections: [connection()], connectable: [] }

    renderWithProviders(<IntegrationsPage />, { locale })

    await screen.findByTestId('hub-row-c-1')
    expect(screen.queryByTestId('toggle-account-inventory')).toBeNull()
    expect(screen.queryByTestId('inventory-list')).toBeNull()
    expect(document.body.textContent).not.toMatch(/جميع الحسابات المكتشفة|Every discovered account|All discovered accounts/)
    // Nothing on the page itself asks the server for accounts at all until a drawer is opened.
    expect(listCalls.queries).toEqual([])
  })

  /**
   * A platform pressed on «المنصات» is not a second connect flow: it opens the project's one journey
   * with the platform already chosen, so the next press goes to the provider with this project on the state.
   */
  it('links a platform for the project from the platforms tab, through the same flow', async () => {
    hub.data = {
      connections: [connection()],
      connectable: [{ key: 'meta', label: 'Meta Ads', label_ar: 'ميتا', kind: 'advertising', has_parent: true, auth: 'oauth' }],
    }

    renderWithProviders(<IntegrationsPage />)

    fireEvent.click(await screen.findByTestId('hub-section-link-platforms'))
    // One account of this project reads Meta already: the count is on the platform, and the press re-links.
    expect(await screen.findByTestId('hub-platform-linked-meta')).toHaveTextContent('1')
    fireEvent.click(screen.getByTestId('hub-platform-link-meta'))

    expect(await screen.findByTestId('connection-flow')).toHaveTextContent('Connect')
    expect(await screen.findByTestId('flow-project-fixed')).toHaveTextContent('Razah')
    expect(screen.queryByTestId('flow-destination')).toBeNull()
    fireEvent.click(screen.getByTestId('flow-authorise'))

    await waitFor(() => expect(started.calls).toEqual([{ provider: 'meta', projectId: 'p-1', workspaceId: 'ws-1' }]))
    // The platform was named by the press: the platform step is not asked again.
    expect(screen.queryByTestId('project-link-flow')).toBeNull()
  })

  /** One connect entry per surface: with rows it is in the head, without rows it is in the empty state. */
  it('has exactly one connect button, with and without connections', async () => {
    const { unmount } = renderWithProviders(<IntegrationsPage />)
    await screen.findByTestId('hub-connect-empty')
    expect(screen.queryByTestId('hub-connect')).toBeNull()
    expect(screen.getAllByRole('button', { name: 'Link' })).toHaveLength(1)
    unmount()

    hub.data = { connections: [connection()], connectable: [] }
    renderWithProviders(<IntegrationsPage />)
    await screen.findByTestId('hub-connect')
    expect(screen.queryByTestId('hub-connect-empty')).toBeNull()
    expect(screen.getAllByRole('button', { name: 'Link' })).toHaveLength(1)
  })

  it('keeps the source hover surface rounded and the keyboard focus frame inset when collapsed and expanded', async () => {
    hub.data = { connections: [connection()], connectable: [] }
    renderWithProviders(<IntegrationsPage />)

    const row = await screen.findByTestId('hub-row-c-1')
    const header = screen.getByTestId('hub-row-header-c-1')
    const open = screen.getByTestId('hub-open-c-1')
    const expand = screen.getByTestId('hub-expand-c-1')
    const panel = screen.getByTestId('hub-detail-c-1')

    expect(row).toHaveClass('rounded-xl')
    expect(header).toHaveClass('rounded-t-[inherit]', 'rounded-b-[inherit]', 'hover:bg-surface-hover')
    expect(open).toHaveClass('rounded-lg', 'focus-visible:outline-2', 'focus-visible:-outline-offset-2', 'focus-visible:outline-brand-600')
    open.focus()
    expect(open).toHaveFocus()
    expect(expand).toHaveAttribute('aria-expanded', 'false')
    expect(panel).toHaveAttribute('hidden')

    fireEvent.click(expand)
    expect(expand).toHaveAttribute('aria-expanded', 'true')
    expect(header).toHaveClass('rounded-t-[inherit]')
    expect(header).not.toHaveClass('rounded-b-[inherit]')
    expect(panel).toHaveClass('rounded-b-[inherit]')
    expect(panel).not.toHaveAttribute('hidden')

    fireEvent.click(expand)
    expect(header).toHaveClass('rounded-b-[inherit]')
    expect(panel).toHaveAttribute('hidden')
  })

  it('carries both truths into the drawer header', async () => {
    hub.data = {
      connections: [connection({ connection_state: 'REAUTH_REQUIRED', sync_state: 'FAILED' })],
      connectable: [],
    }

    renderWithProviders(<IntegrationsPage />)

    fireEvent.click(await screen.findByTestId('hub-open-c-1'))

    expect(await screen.findByTestId('drawer-auth')).toHaveTextContent('Needs reconnecting')
    expect(screen.getByTestId('drawer-sync')).toHaveTextContent('Sync failed')
  })

  /** Discovery is not a drawer act any more: no refresh-the-catalogue here, and re-authorising stays. */
  it('keeps catalogue refresh out of the drawer', async () => {
    hub.data = { connections: [connection()], connectable: [] }

    renderWithProviders(<IntegrationsPage />)

    fireEvent.click(await screen.findByTestId('hub-open-c-1'))
    fireEvent.click(await screen.findByTestId('drawer-tab-settings'))

    expect(screen.queryByTestId('drawer-refresh')).toBeNull()
    expect(screen.getByTestId('drawer-reauthorise')).toBeInTheDocument()
  })

  /**
   * The single OAuth path. Re-authorising goes through the connection flow, which starts OAuth with
   * the connection's client workspace and project — the state the callback needs to find THIS
   * connection again instead of opening a second one for the same accounts.
   */
  it('re-authorises through the flow, carrying the workspace and the project', async () => {
    hub.data = { connections: [connection({ connection_state: 'REAUTH_REQUIRED' })], connectable: [] }

    renderWithProviders(<IntegrationsPage />)

    fireEvent.click(await screen.findByTestId('hub-open-c-1'))
    fireEvent.click(await screen.findByTestId('drawer-tab-settings'))
    fireEvent.click(screen.getByTestId('drawer-reauthorise'))

    // Not straight to the provider: the flow opens first, on its sign-in stage.
    expect(await screen.findByTestId('connection-flow')).toHaveTextContent('Reconnect')
    expect(started.calls).toEqual([])
    expect(await screen.findByTestId('flow-step-login')).toHaveTextContent('selected accounts and their clients are untouched')

    await waitFor(() => expect(screen.getByTestId('flow-authorise')).toBeEnabled())
    fireEvent.click(screen.getByTestId('flow-authorise'))

    // A Meta connection is renewed ATOMICALLY: through its own reconnect endpoint, never as a fresh authorisation that could open a second connection.
    await waitFor(() => expect(reconnects.ids).toEqual(['c-1']))
    expect(started.calls).toEqual([])
  })

  /** Disconnecting states how many accounts stop syncing before it will go. */
  it('states the consequence of disconnecting before doing it', async () => {
    hub.data = { connections: [connection({ selected_accounts: 3 })], connectable: [] }

    renderWithProviders(<IntegrationsPage />)

    fireEvent.click(await screen.findByTestId('hub-open-c-1'))
    fireEvent.click(await screen.findByTestId('drawer-tab-settings'))
    fireEvent.click(screen.getByTestId('drawer-disconnect'))

    expect(screen.getByTestId('drawer-disconnect')).toHaveTextContent('3 accounts stop syncing')
  })

  /** A refused authorisation is not offered a «Sync now» whose only outcome is the same refusal. */
  it('offers no sync while the authorisation is refused', async () => {
    hub.data = { connections: [connection({ connection_state: 'REAUTH_REQUIRED' })], connectable: [] }

    renderWithProviders(<IntegrationsPage />)

    fireEvent.click(await screen.findByTestId('hub-open-c-1'))
    fireEvent.click(await screen.findByTestId('drawer-tab-settings'))

    expect(screen.getByTestId('drawer-reauth-note')).toBeInTheDocument()
    expect(screen.queryByTestId('drawer-sync-now')).toBeNull()
  })
})

/**
 * §§23–25 — three stages, a destination decided before the provider, and a receipt at the end.
 */
describe('the connection flow', () => {
  beforeEach(() => {
    // INTEG-PROJECT-SPACE-001 — the centre is the SELECTED project's space; these read it standing in p-1.
    useProject.setState({ currentProjectId: 'p-1' })
    hub.data = {
      connections: [],
      connectable: [{ key: 'meta', label: 'Meta Ads', label_ar: 'ميتا', kind: 'advertising', has_parent: true, auth: 'oauth' }],
    }
    started.calls = []
  })

  it('offers only the platforms this install can actually start', async () => {
    renderWithProviders(<IntegrationsPage />)

    fireEvent.click(await screen.findByTestId('hub-connect-empty'))

    expect(await screen.findByTestId('link-platform-meta')).toBeInTheDocument()
    // Only what the install can start: one platform on offer, one row.
    expect(screen.getAllByTestId(/^link-platform-row-/)).toHaveLength(1)
  })

  /**
   * Project-First (INTEG-UNIFIED-002): the client is settled in the picker, BEFORE the platform, and
   * rides into the flow. Clearing it there still holds the provider's door shut.
   */
  it('will not leave for the provider until a client is chosen', async () => {
    renderWithProviders(<IntegrationsPage />)

    fireEvent.click(await screen.findByTestId('hub-connect-empty'))
    // The space IS the project: it is stated on the journey and never asked for.
    expect(await screen.findByTestId('link-project')).toHaveTextContent('Razah')
    expect(screen.queryByTestId('picker-project')).toBeNull()
    await pickPlatform('meta')

    // The project is stated, not asked: there is no project picker inside the flow.
    expect(await screen.findByTestId('flow-project-fixed')).toHaveTextContent('Razah')
    expect(screen.queryByTestId('flow-destination')).toBeNull()
    await waitFor(() => expect(screen.getByTestId('flow-authorise')).toBeEnabled())
  })

  /** The destination rides the OAuth state, which is why it is asked before the provider. */
  it('carries the chosen client into the authorisation request', async () => {
    renderWithProviders(<IntegrationsPage />)

    fireEvent.click(await screen.findByTestId('hub-connect-empty'))
    await pickPlatform('meta')
    // INTEG-PROJECT-LINK-001 — the project was fixed in the picker; the flow states it and asks nothing.
    expect(await screen.findByTestId('flow-project-fixed')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('flow-authorise'))

    await waitFor(() => expect(started.calls).toEqual([{ provider: 'meta', projectId: 'p-1', workspaceId: 'ws-1' }]))
  })

  /** META-SAAS-APP-001 — the Meta app is chosen per connection, and only once the SaaS app is available. */
  it('offers the SaaS Meta app only when it is available, and sends the choice with the authorisation', async () => {
    metaApps.saas = true
    renderWithProviders(<IntegrationsPage />)

    fireEvent.click(await screen.findByTestId('hub-connect-empty'))
    await pickPlatform('meta')
    // INTEG-PROJECT-LINK-001 — the project was fixed in the picker; the flow states it and asks nothing.
    expect(await screen.findByTestId('flow-project-fixed')).toBeInTheDocument()
    expect(await screen.findByTestId('flow-meta-app-live')).toBeChecked()
    fireEvent.click(screen.getByTestId('flow-meta-app-saas'))
    fireEvent.click(screen.getByTestId('flow-authorise'))

    await waitFor(() => expect(started.calls).toEqual([{ provider: 'meta', projectId: 'p-1', workspaceId: 'ws-1', appProfile: 'saas' }]))
    metaApps.saas = false
  })

  it('shows no app choice while the SaaS app is not available', async () => {
    renderWithProviders(<IntegrationsPage />)

    fireEvent.click(await screen.findByTestId('hub-connect-empty'))
    await pickPlatform('meta')
    await screen.findByTestId('flow-authorise')
    expect(screen.queryByTestId('flow-meta-app')).not.toBeInTheDocument()
  })

  /** META-SAAS-APP-001 — the isolated test workspace connects through the SaaS app only, and says so when that app is not ready. */
  it('offers only the SaaS app in the test workspace, and explains when it is not ready', async () => {
    metaApps.testWorkspace = true
    renderWithProviders(<IntegrationsPage />)
    fireEvent.click(await screen.findByTestId('hub-connect-empty'))
    await pickPlatform('meta')
    expect(await screen.findByTestId('flow-meta-saas-not-ready')).toBeInTheDocument()
    expect(screen.queryByTestId('flow-meta-app-live')).not.toBeInTheDocument()
    metaApps.testWorkspace = false
  })

  it('in a ready test workspace the only choice is the SaaS app', async () => {
    metaApps.testWorkspace = true
    metaApps.saas = true
    renderWithProviders(<IntegrationsPage />)
    fireEvent.click(await screen.findByTestId('hub-connect-empty'))
    await pickPlatform('meta')
    expect(await screen.findByTestId('flow-meta-app-saas')).toBeChecked()
    expect(screen.queryByTestId('flow-meta-app-live')).not.toBeInTheDocument()
    expect(screen.queryByTestId('flow-meta-saas-not-ready')).not.toBeInTheDocument()
    metaApps.testWorkspace = false
    metaApps.saas = false
  })

  /** Three stages named before the reader leaves, so «how much more of this is there» has an answer. */
  it('names the three stages and marks the one the reader is on', async () => {
    renderWithProviders(<IntegrationsPage />)

    fireEvent.click(await screen.findByTestId('hub-connect-empty'))
    await pickPlatform('meta')

    const stepper = await screen.findByTestId('flow-stepper')
    expect(stepper).toHaveTextContent('Sign in')
    expect(stepper).toHaveTextContent('Organisation')
    expect(stepper).toHaveTextContent('Ad accounts')
    expect(screen.getByTestId('flow-stepper-login')).toHaveAttribute('aria-current', 'step')
  })

  /** A provider with no real hierarchy is not shown an organisation stage it will never be asked. */
  it('leaves the organisation stage out for a provider that has none', async () => {
    hub.data = {
      connections: [],
      connectable: [{ key: 'x', label: 'X Ads', label_ar: 'إكس', kind: 'advertising', has_parent: false, auth: 'oauth' }],
    }

    renderWithProviders(<IntegrationsPage />)

    fireEvent.click(await screen.findByTestId('hub-connect-empty'))
    await pickPlatform('x')

    await screen.findByTestId('flow-stepper')
    expect(screen.queryByTestId('flow-stepper-parent')).toBeNull()
  })

  /** What the product will read, said in our words before the consent screen says it in theirs. */
  /** META-REVIEW-COPY-001 — the promise matches the product: campaigns are created only on request, and PAUSED. */
  it('states what will be read, and that a campaign is created only on request and paused', async () => {
    renderWithProviders(<IntegrationsPage />)

    fireEvent.click(await screen.findByTestId('hub-connect-empty'))
    await pickPlatform('meta')

    const login = await screen.findByTestId('flow-step-login')
    expect(login).toHaveTextContent('creates a campaign only when you ask for it')
    expect(login).toHaveTextContent('PAUSED')
    expect(login).not.toHaveTextContent('never creates a campaign')
    expect(login).toHaveTextContent('No account is ever synced unless you choose it')
  })

  /** LINKEDIN-SCOPES-001 — only a grant PROVEN short asks for a reconnect; an unknown or full grant asks nothing. */
  it('asks a LinkedIn source whose grant lacks the post scope to reconnect, and no other', async () => {
    hub.data = {
      connections: [
        connection({ id: 'li-short', provider: 'linkedin', label: 'LinkedIn', label_ar: 'لينكدإن', project_id: 'p-1', missing_scopes: ['r_organization_social', 'rw_ads'] }),
        connection({ id: 'li-full', provider: 'linkedin', label: 'LinkedIn', label_ar: 'لينكدإن', project_id: 'p-1', missing_scopes: [] }),
      ],
      connectable: [],
    }

    renderWithProviders(<IntegrationsPage />)

    expect(await screen.findByTestId('hub-missing-scopes-li-short')).toHaveTextContent('Reconnect LinkedIn to allow reading posts')
    expect(screen.getByTestId('hub-reauth-li-short')).toHaveAttribute('data-due', 'true')
    expect(screen.queryByTestId('hub-missing-scopes-li-full')).toBeNull()
  })
})
