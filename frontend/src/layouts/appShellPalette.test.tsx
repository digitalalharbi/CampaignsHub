import { describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import { AppShell } from './AppShell'

vi.mock('@/features/projects/api', () => ({
  listClientWorkspaces: vi.fn().mockResolvedValue([]),
  listProjects: vi.fn().mockResolvedValue([]),
}))
vi.mock('@/features/campaigns/api', () => ({ listCampaigns: vi.fn().mockResolvedValue({ campaigns: [] }) }))

describe('advertiser shell — NAV-PALETTE-APP-001', () => {
  it('draws one working search entry in the top bar, not a second look-alike box', () => {
    renderWithProviders(<AppShell />, { route: '/app/dashboard' })
    expect(screen.getAllByTestId('palette-open')).toHaveLength(1)
    expect(screen.queryByPlaceholderText('Search…')).not.toBeInTheDocument()
  })
})
