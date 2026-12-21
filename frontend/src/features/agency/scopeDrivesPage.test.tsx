import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { Route, Routes, useLocation, useParams } from 'react-router-dom'
import { renderWithProviders, signInWith, signOut } from '@/test/utils'
import { useProject } from '@/stores/project'
import { useAgencyClient } from '@/stores/agencyClient'
import { useClientFromPath, useProjectFromPath } from '@/features/projects/useProjectFromUrl'
import { resetClientProjectAutoPick, useClientProjectAutoSelect } from './clientProject'
import { ClientScopeChip } from './ClientScopeChip'
import { addressForScope, useAgencyListScope } from './scopeAddress'

vi.mock('@/features/projects/api', async (orig) => ({
  ...(await (orig() as Promise<Record<string, unknown>>)), listClientWorkspaces: vi.fn(), listProjects: vi.fn(),
}))

import { listClientWorkspaces, listProjects } from '@/features/projects/api'

const pick = { clientId: 'c2', projectId: 'p2' }

/** SCOPE-DRIVES-PAGE-001 — Production 2026-12-21: the bar read one client over another client's page. */
describe('where a choice on the bar takes a page whose address names a client, a project or a record', () => {
  it.each([
    ['/agency/clients/c1', '', '/agency/clients/c2'],
    ['/agency/clients/c1', '?tab=delivery&from=2026-12-01&to=2026-12-21', '/agency/clients/c2?from=2026-12-01&to=2026-12-21'],
    ['/agency/clients', '', '/agency/clients/c2'],
    ['/agency/projects/p1/integrations', '', '/agency/projects/p2/integrations'],
    ['/agency/projects/p1/team', '', '/agency/projects/p2/team'],
    ['/agency/projects/p1', '', '/agency/clients/c2'],
    ['/agency/campaigns/p1/x', '?from=2026-12-01&tab=settings', '/agency/campaigns?from=2026-12-01'],
    ['/agency/content/ad-9', '', '/agency/content'],
    ['/agency/requests/r1', '', '/agency/requests'],
    ['/agency/forms/f1', '', '/agency/forms'],
    ['/agency/budgets', '?project=p1&month=2026-11', '/agency/budgets?month=2026-11'],
  ])('%s%s opens %s', (path, search, to) => {
    expect(addressForScope(path, search, pick)).toBe(to)
  })

  it.each(['/agency/dashboard', '/agency/campaigns', '/agency/analytics', '/agency/content', '/agency/content/groups', '/agency/requests', '/agency/budgets', '/agency/clients/c2', '/agency/projects/p2/team', '/agency/settings/workspace', '/app/campaigns/p1/x'])('%s stays: it already follows the choice', (path) => {
    expect(addressForScope(path, '', pick)).toBeNull()
  })

  it('«كل العملاء» leaves a client\'s own pages for the list', () => {
    const all = { clientId: null, projectId: null }
    expect(addressForScope('/agency/clients/c1', '', all)).toBe('/agency/clients')
    expect(addressForScope('/agency/projects/p1/team', '', all)).toBe('/agency/clients')
    expect(addressForScope('/agency/clients', '', all)).toBeNull()
  })
})

function Where() {
  const { pathname } = useLocation()
  const scope = useAgencyListScope()
  return <><p data-testid="where">{pathname}</p><p data-testid="scope">{`${scope.clientId}|${scope.projectId}|${scope.onlyProjectId}`}</p></>
}
function ClientPage() { useClientFromPath(useParams().clientId ?? ''); return null }
function CampaignPage() { useProjectFromPath(useParams().projectId); return null }
function Shell() {
  useClientProjectAutoSelect()
  return (
    <>
      <ClientScopeChip /><Where />
      <Routes>
        <Route path="/agency/clients/:clientId" element={<ClientPage />} />
        <Route path="/agency/campaigns/:projectId/:campaignId" element={<CampaignPage />} />
        <Route path="*" element={null} />
      </Routes>
    </>
  )
}
const choose = async (testid: string) => {
  fireEvent.click(await screen.findByTestId('client-scope-chip'))
  fireEvent.click(await screen.findByTestId(testid))
}

describe('the bar and the page name the same client', () => {
  beforeEach(() => {
    localStorage.clear()
    resetClientProjectAutoPick()
    signInWith(['clients.view'])
    vi.mocked(listClientWorkspaces).mockResolvedValue([{ id: 'c1', name: 'One' }, { id: 'c2', name: 'Two' }, { id: 'c3', name: 'Pair' }] as never)
    vi.mocked(listProjects).mockResolvedValue([
      { id: 'p1', client_workspace_id: 'c1', name: 'One' }, { id: 'p2', client_workspace_id: 'c2', name: 'Two' },
      { id: 'p3', client_workspace_id: 'c3', name: 'Pair A' }, { id: 'p4', client_workspace_id: 'c3', name: 'Pair B' },
    ] as never)
    useAgencyClient.setState({ currentClientId: 'c1' })
    useProject.setState({ currentProjectId: 'p1' })
  })
  afterEach(() => { signOut(); useAgencyClient.setState({ currentClientId: null }); useProject.setState({ currentProjectId: null }) })

  it('a choice on a client\'s page opens the chosen client', async () => {
    renderWithProviders(<Shell />, { route: '/agency/clients/c1' })
    await choose('client-scope-client-c2')

    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/agency/clients/c2'))
    expect(useAgencyClient.getState().currentClientId).toBe('c2')
    expect(useProject.getState().currentProjectId).toBe('p2')
  })

  it('a choice on a campaign\'s page is kept, not put back to the campaign\'s own client', async () => {
    renderWithProviders(<Shell />, { route: '/agency/campaigns/p1/x' })
    await waitFor(() => expect(screen.getByTestId('scope')).toHaveTextContent('c1|null|p1'))
    await choose('client-scope-client-c2')

    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/agency/campaigns'))
    expect(useAgencyClient.getState().currentClientId).toBe('c2')
    expect(useProject.getState().currentProjectId).toBe('p2')
  })

  it('a client\'s page opened from a link names that client on the bar', async () => {
    renderWithProviders(<Shell />, { route: '/agency/clients/c2' })

    await waitFor(() => expect(useAgencyClient.getState().currentClientId).toBe('c2'))
    await waitFor(() => expect(useProject.getState().currentProjectId).toBe('p2'))
    expect(screen.getByTestId('client-scope-current')).toHaveTextContent('Two')
  })

  it('a list reads the client, and the project only where the client has several', async () => {
    renderWithProviders(<Shell />, { route: '/agency/tasks' })
    await waitFor(() => expect(screen.getByTestId('scope')).toHaveTextContent('c1|null|p1'))
    await choose('client-scope-project-p4')

    await waitFor(() => expect(screen.getByTestId('scope')).toHaveTextContent('c3|p4|p4'))
    expect(screen.getByTestId('where')).toHaveTextContent('/agency/tasks')
  })

  it('outside the agency portal nothing narrows', () => {
    renderWithProviders(<Where />, { route: '/app/tasks' })
    expect(screen.getByTestId('scope')).toHaveTextContent('null|null|null')
  })
})
