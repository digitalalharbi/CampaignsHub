import { afterEach, describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import { useAuth } from '@/stores/auth'
import { AgencyTeamPage } from './AgencyTeamPage'

/** The board itself is tested in AccessCenter.test.tsx; here, what the page puts around it. */
vi.mock('@/features/settings/access/AccessCenter', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/features/settings/access/AccessCenter')>()
  return { ...real, AccessCenter: ({ fitted }: { fitted?: boolean }) => <div data-testid="access-center" data-fitted={fitted ? 'true' : 'false'} /> }
})

/**
 * TEAM-PAGE-ONE-001 (Owner 2026-12-26: «بدائية ومعقدة جدا وغير واضحة ابدا») — the page was its own strip of counts, its own
 * tabs and a sentence of policy above a second board. For whoever runs the team it is now one title and the board.
 */
describe('/agency/team is one board', () => {
  afterEach(() => useAuth.setState({ user: null }))
  const runsTeam = () => useAuth.setState({ user: { id: 'u', name: 'Owner', email: 'o@a.dev', permissions: ['settings.manage', 'users.view'], is_platform_admin: false } as never })

  it('puts nothing between its title and the board: no second strip, no second tabs, no sentence', () => {
    runsTeam()
    renderWithProviders(<AgencyTeamPage />, { route: '/agency/team', locale: 'ar' })

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('الفريق')
    expect(screen.getAllByTestId('access-center')).toHaveLength(1)
    expect(screen.queryByTestId('team-intro-kpis')).toBeNull()
    expect(screen.queryByTestId('team-tabs')).toBeNull()
    expect(screen.queryByText(/عدم وجود عملاء محدّدين/)).toBeNull()
  })

  it('pages the members and the client coverage to the screen, and lets the roles and the log flow', () => {
    runsTeam()
    const { unmount } = renderWithProviders(<AgencyTeamPage />, { route: '/agency/team', locale: 'ar' })
    expect(screen.getByTestId('access-center')).toHaveAttribute('data-fitted', 'true')
    unmount()

    renderWithProviders(<AgencyTeamPage />, { route: '/agency/team?view=roles', locale: 'ar' })
    expect(screen.getByTestId('access-center')).toHaveAttribute('data-fitted', 'false')
  })
})
