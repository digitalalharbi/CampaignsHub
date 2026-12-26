import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { AgencyTeamPage } from './AgencyTeamPage'
import type { AgencyTeam, AgencyTeamMember } from './api'
import { renderWithProviders } from '@/test/utils'

vi.mock('./api', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>)
  return {
    ...actual,
    fetchAgencyTeam: vi.fn(),
    grantClientScopes: vi.fn(),
    withdrawClientScope: vi.fn(),
  }
})

import { fetchAgencyTeam, grantClientScopes, withdrawClientScope } from './api'

function member(over: Partial<AgencyTeamMember> = {}): AgencyTeamMember {
  return {
    id: 'mem-1',
    role: 'member',
    status: 'active',
    user: { id: 'u1', name: 'Sam Rahal', email: 'sam@agency.dev' },
    client_scope_ids: ['c1'],
    clients: [{ id: 'c1', name: 'Alpha' }],
    is_client_scoped: true,
    has_unrestricted_permission: false,
    is_self: false,
    ...over,
  }
}

/** A reader who may see the team but not run its settings presses «العملاء» on a row to grant or withdraw one. */
async function openMember(id = 'mem-1') {
  fireEvent.click(await screen.findByTestId(`team-member-clients-${id}`))
}

function team(over: Partial<AgencyTeam> = {}): AgencyTeam {
  return {
    members: [member()],
    can_manage: true,
    assignable_clients: [{ id: 'c1', name: 'Alpha' }, { id: 'c2', name: 'Beta' }],
    ...over,
  }
}

describe('AgencyTeamPage', () => {
  beforeEach(() => vi.clearAllMocks())

  /**
   * The distinction the whole model turns on. If the page let "no clients" read as "everything",
   * an administrator would grant far more than they meant to, and never know.
   */
  it('never presents an absence of scopes as unrestricted access', async () => {
    vi.mocked(fetchAgencyTeam).mockResolvedValue(
      team({ members: [member({ client_scope_ids: [], clients: [], is_client_scoped: false })] }),
    )
    renderWithProviders(<AgencyTeamPage />, { route: '/agency/team', locale: 'en' })

    await waitFor(() => expect(screen.getByTestId('scope-none')).toBeInTheDocument())
    expect(screen.getByTestId('scope-none')).toHaveTextContent('No clients')
    expect(screen.queryByTestId('scope-unrestricted')).not.toBeInTheDocument()
  })

  it('marks unrestricted access, and offers nothing to add to it', async () => {
    vi.mocked(fetchAgencyTeam).mockResolvedValue(
      team({ members: [member({ client_scope_ids: [], clients: [], is_client_scoped: false, has_unrestricted_permission: true })] }),
    )
    renderWithProviders(<AgencyTeamPage />, { route: '/agency/team', locale: 'en' })

    await waitFor(() => expect(screen.getByTestId('scope-unrestricted')).toHaveTextContent('Every client'))
    expect(screen.queryByTestId('team-member-clients-mem-1')).not.toBeInTheDocument()
  })

  /** Granting sends ONLY the new client, so the ones already held survive the call — and it is a press, not a list. */
  it('grants one client without resending the ones already held', async () => {
    vi.mocked(fetchAgencyTeam).mockResolvedValue(team())
    vi.mocked(grantClientScopes).mockResolvedValue({ member: member() })
    renderWithProviders(<AgencyTeamPage />, { route: '/agency/team', locale: 'en' })

    await openMember()
    const chips = screen.getByTestId('team-member-chips-mem-1')
    expect(chips.querySelector('select, [role="combobox"]')).toBeNull()
    fireEvent.click(within(chips).getByRole('button', { name: /Beta/ }))

    await waitFor(() => expect(grantClientScopes).toHaveBeenCalledWith('mem-1', ['c2']))
    expect(withdrawClientScope).not.toHaveBeenCalled()
  })

  /** A client they already hold reads pressed; pressing it is the withdrawal, never a second grant. */
  it('shows a held client pressed, and pressing it withdraws exactly that one', async () => {
    vi.mocked(fetchAgencyTeam).mockResolvedValue(
      team({ members: [member({ client_scope_ids: ['c1', 'c2'], clients: [{ id: 'c1', name: 'Alpha' }, { id: 'c2', name: 'Beta' }] })] }),
    )
    vi.mocked(withdrawClientScope).mockResolvedValue({ member: member() })
    renderWithProviders(<AgencyTeamPage />, { route: '/agency/team', locale: 'en' })

    await openMember()
    const chips = screen.getByTestId('team-member-chips-mem-1')
    expect(within(chips).getByRole('button', { name: /Alpha/ })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(within(chips).getByRole('button', { name: /Alpha/ }))

    await waitFor(() => expect(withdrawClientScope).toHaveBeenCalledWith('mem-1', 'c1'))
    expect(grantClientScopes).not.toHaveBeenCalled()
  })

  /** A client outside the reader's own access is counted, not named, and not something they can withdraw. */
  it('counts a client it cannot name, and does not offer to remove it', async () => {
    vi.mocked(fetchAgencyTeam).mockResolvedValue(
      team({ members: [member({ client_scope_ids: ['c9'], clients: [{ id: 'c9', name: null }] })] }),
    )
    renderWithProviders(<AgencyTeamPage />, { route: '/agency/team', locale: 'en' })

    await waitFor(() => expect(screen.getByTestId('scope-named')).toHaveTextContent('A client outside your access'))
    await openMember()
    const chips = screen.getByTestId('team-member-chips-mem-1')
    expect(within(chips).queryAllByRole('button', { pressed: true })).toHaveLength(0)
  })

  /** Widening your own ceiling is self-promotion; the server refuses it, so the UI must not offer it. */
  it('offers no scope controls on the operator’s own row', async () => {
    vi.mocked(fetchAgencyTeam).mockResolvedValue(team({ members: [member({ is_self: true })] }))
    renderWithProviders(<AgencyTeamPage />, { route: '/agency/team', locale: 'en' })

    await waitFor(() => expect(screen.getByTestId('team-member-role-mem-1')).toBeInTheDocument())
    expect(screen.queryByTestId('team-member-clients-mem-1')).not.toBeInTheDocument()
  })

  it('offers no controls at all to a view-only operator', async () => {
    vi.mocked(fetchAgencyTeam).mockResolvedValue(team({ can_manage: false }))
    renderWithProviders(<AgencyTeamPage />, { route: '/agency/team', locale: 'en' })

    await waitFor(() => expect(screen.getByTestId('team-member-role-mem-1')).toBeInTheDocument())
    expect(screen.queryByTestId('team-member-clients-mem-1')).not.toBeInTheDocument()
  })

  /**
   * The role reads as a name, not as the column's value.
   *
   * The chip printed `member.role` raw, so an otherwise Arabic page showed «member» beside
   * «account_manager» — identifiers among sentences. A lookup against the `roles` table would not
   * have helped: a membership stores `account_manager` while the Access role carrying that meaning
   * is slugged `account-manager`, so the two never meet.
   */
  it('names the membership role instead of printing its slug', async () => {
    vi.mocked(fetchAgencyTeam).mockResolvedValue(team({
      members: [
        member({ id: 'mem-1', role: 'member' }),
        member({ id: 'mem-2', role: 'account_manager', user: { id: 'u2', name: 'Noor', email: 'noor@agency.dev' } }),
      ],
    }))

    renderWithProviders(<AgencyTeamPage />, { locale: 'en' })

    expect(await screen.findByTestId('team-member-role-mem-1')).toHaveTextContent('Member')
    expect(screen.getByTestId('team-member-role-mem-2')).toHaveTextContent('Account manager')
    expect(screen.queryByText('account_manager')).not.toBeInTheDocument()
  })

  /** A role the product does not know shows as itself — worth seeing, not worth hiding. */
  it('shows an unrecognised role as itself', async () => {
    vi.mocked(fetchAgencyTeam).mockResolvedValue(team({
      members: [member({ id: 'mem-9', role: 'auditor' })],
    }))

    renderWithProviders(<AgencyTeamPage />, { locale: 'en' })

    expect(await screen.findByTestId('team-member-role-mem-9')).toHaveTextContent('auditor')
  })
})
