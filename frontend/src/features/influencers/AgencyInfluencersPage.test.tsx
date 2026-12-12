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
  postData: posted,
}))

describe('INFL-ACCESS-001 — the agency door to influencers', () => {
  it('lets the owner open the section for their own account', async () => {
    roles.role = 'tenant-owner'
    renderWithProviders(<AgencyInfluencersPage />, { locale: 'ar' })

    fireEvent.click(await screen.findByRole('button', { name: 'افتح القسم' }))
    await waitFor(() => expect(posted).toHaveBeenCalledWith('/agency/influencers-access', {}))
  })

  it('offers a colleague no button', async () => {
    roles.role = 'account-manager'
    renderWithProviders(<AgencyInfluencersPage />, { locale: 'ar' })

    expect(await screen.findByText('مالك المساحة هو اللي يفتح هذا القسم.')).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })
})
