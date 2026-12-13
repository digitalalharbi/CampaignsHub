import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import { AgencyInfluencersPage } from './AgencyInfluencersPage'

const roles = vi.hoisted(() => ({ role: 'tenant-owner' }))
const posted = vi.hoisted(() => vi.fn(() => Promise.resolve({})))
vi.mock('@/features/auth/memberships', () => ({
  fetchMemberships: () => Promise.resolve({ memberships: [{ portal: 'agency', role: roles.role }] }),
}))
vi.mock('@/lib/features', () => ({ features: { influencersUgc: true } }))
vi.mock('@/lib/api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api/client')>()),
  ensureCsrfCookie: () => Promise.resolve(),
  getData: () => new Promise(() => {}),
  postData: posted,
}))

describe('CREATOR-NETWORK-001 — the agency page is Discover', () => {
  it('shows the network, and lets the owner open collaborations for their own account', async () => {
    roles.role = 'tenant-owner'
    renderWithProviders(<AgencyInfluencersPage />, { locale: 'ar' })

    expect(screen.getByTestId('creator-network')).toBeTruthy()
    fireEvent.click(await screen.findByRole('button', { name: 'التعاونات' }))
    await waitFor(() => expect(posted).toHaveBeenCalledWith('/agency/influencers-access', {}))
  })

  it('shows a colleague the network and no way into what they do not hold', async () => {
    roles.role = 'account-manager'
    renderWithProviders(<AgencyInfluencersPage />, { locale: 'ar' })

    expect(screen.getByTestId('creator-network')).toBeTruthy()
    await waitFor(() => expect(screen.queryByRole('button', { name: 'التعاونات' })).toBeNull())
  })
})
