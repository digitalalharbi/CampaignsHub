import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { AgencyTeamPage } from './AgencyTeamPage'
import type { AgencyTeam } from './api'
import { renderWithProviders } from '@/test/utils'

vi.mock('./api', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>)
  return { ...actual, fetchAgencyTeam: vi.fn(), grantClientScopes: vi.fn(), withdrawClientScope: vi.fn() }
})

import { fetchAgencyTeam } from './api'

/** TEAM-CLIENT-COVERAGE-001 — «من يتابع كل عميل، والعميل بلا مدير مشروع يظهر بعلامة». */
describe('team page client coverage', () => {
  beforeEach(() => vi.clearAllMocks())

  const team: AgencyTeam = {
    members: [
      { id: 'm1', role: 'member', status: 'active', user: { id: 'u1', name: 'سارة', email: 's@a.dev' }, client_scope_ids: ['c1'], clients: [{ id: 'c1', name: 'الاتفاق' }], is_client_scoped: true, has_unrestricted_permission: false, is_self: false },
      { id: 'm2', role: 'owner', status: 'active', user: { id: 'u2', name: 'خالد', email: 'k@a.dev' }, client_scope_ids: [], clients: [], is_client_scoped: false, has_unrestricted_permission: true, is_self: false },
    ],
    can_manage: true,
    assignable_clients: [],
    coverage: [
      { id: 'c1', name: 'الاتفاق', managers: ['سارة'], followers: ['سارة'], has_manager: true },
      { id: 'c2', name: 'عجمان', managers: [], followers: [], has_manager: false },
    ],
  }

  it('names who reaches each client and flags the one without a project manager, first', async () => {
    vi.mocked(fetchAgencyTeam).mockResolvedValue(team)
    renderWithProviders(<AgencyTeamPage />, { route: '/agency/team', locale: 'ar' })

    const tab = await screen.findByRole('tab', { name: /متابعة العملاء/ })
    expect(tab).toHaveTextContent('2')
    fireEvent.click(tab)

    const section = await screen.findByTestId('team-coverage')
    expect(within(section).getByTestId('coverage-flag-c2')).toHaveTextContent('بلا مدير مشروع')
    expect(within(section).queryByTestId('coverage-flag-c1')).not.toBeInTheDocument()
    // سارة is named for الاتفاق and خالد holds every client: two reach it; عجمان has خالد only.
    expect(within(section).getByTestId('coverage-reach-c1')).toHaveTextContent('يصل إليه 2')
    expect(within(section).getByTestId('coverage-reach-c2')).toHaveTextContent('يصل إليه 1')
    const rows = within(section).getAllByTestId(/^coverage-c\d+$/)
    expect(rows[0].dataset.testid).toBe('coverage-c2')
  })

  it('draws nothing when an older backend sends no coverage', async () => {
    vi.mocked(fetchAgencyTeam).mockResolvedValue({ ...team, coverage: undefined })
    renderWithProviders(<AgencyTeamPage />, { route: '/agency/team', locale: 'ar' })

    await waitFor(() => expect(screen.getByTestId('team-intro')).toBeInTheDocument())
    expect(screen.queryByTestId('team-coverage')).not.toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: /متابعة العملاء/ })).not.toBeInTheDocument()
  })
})
