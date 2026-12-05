import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { PlatformWorkspacesPage } from './PlatformWorkspacesPage'
import { renderWithProviders, signOut } from '@/test/utils'

vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  fetchTenants: vi.fn(),
  enterWorkspaceAsOwner: vi.fn(),
}))

vi.mock('@/lib/api/client', async (orig) => ({
  ...(await orig<typeof import('@/lib/api/client')>()),
  getData: vi.fn(),
  deleteData: vi.fn(),
}))

import { enterWorkspaceAsOwner, fetchTenants, type PlatformTenant } from './api'
import { deleteData, getData } from '@/lib/api/client'

const tenant = (over: Partial<PlatformTenant> = {}): PlatformTenant => ({
  id: 't-acme', name: 'Acme', slug: 'acme', status: 'active', account_type: 'agency', subscription_plan: null,
  onboarding_completed: true, people: 4, client_workspaces: 2, created_at: null, ...over,
})
const refused = (errors: Record<string, string[]>) => ({
  isAxiosError: true,
  response: { status: 422, data: { message: 'Refused', errors } },
})

/** PLATFORM-OWNER-ACCESS-001 — «اختر المساحة»: the admin panel, then every workspace, entered as its owner. */
describe('PlatformWorkspacesPage', () => {
  const assign = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('location', { ...window.location, assign })
    vi.mocked(fetchTenants).mockResolvedValue({ tenants: [tenant(), tenant({ id: 't-b', name: 'Beta', slug: 'beta', account_type: 'advertiser' })], meta: { total: 2 } })
    vi.mocked(getData).mockResolvedValue({ tokens: [] })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    signOut()
  })

  it('lists the admin panel and every workspace, and enters one straight away inside a confirmed window', async () => {
    vi.mocked(enterWorkspaceAsOwner).mockResolvedValue({
      support_session_id: 's1', tenant: { id: 't-acme', name: 'Acme' }, mode: 'full', expires_at: '2026-12-05T20:00:00Z', landing_path: '/agency/dashboard',
    })
    renderWithProviders(<PlatformWorkspacesPage />, { locale: 'ar' })

    expect(screen.getByTestId('owner-workspaces-admin')).toHaveTextContent('لوحة الإدارة')
    fireEvent.click(await screen.findByTestId('owner-enter-acme'))
    expect(screen.getByTestId('owner-enter-beta')).toBeInTheDocument()

    await waitFor(() => expect(enterWorkspaceAsOwner).toHaveBeenCalledWith('t-acme', undefined))
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/agency/dashboard'))
  })

  it('asks for the password once when the server has no confirmation for this browser yet', async () => {
    vi.mocked(enterWorkspaceAsOwner)
      .mockRejectedValueOnce(refused({ current_password: ['Confirm with your password.'] }))
      .mockResolvedValueOnce({ support_session_id: 's1', tenant: { id: 't-acme', name: 'Acme' }, mode: 'full', expires_at: '', landing_path: '/agency/dashboard' })
    renderWithProviders(<PlatformWorkspacesPage />, { locale: 'en' })

    fireEvent.click(await screen.findByTestId('owner-enter-acme'))
    fireEvent.change(await screen.findByTestId('owner-password'), { target: { value: 'secret-pass' } })
    fireEvent.click(screen.getByTestId('owner-enter-confirm'))

    await waitFor(() => expect(enterWorkspaceAsOwner).toHaveBeenLastCalledWith('t-acme', 'secret-pass'))
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/agency/dashboard'))
  })

  it('sends the owner to account security when the account has no authenticator app', async () => {
    vi.mocked(enterWorkspaceAsOwner).mockRejectedValue(refused({ two_step: ['two_step_required'] }))
    renderWithProviders(<PlatformWorkspacesPage />, { locale: 'ar' })

    fireEvent.click(await screen.findByTestId('owner-enter-acme'))
    expect(await screen.findByTestId('owner-two-step-required')).toHaveTextContent('تطبيق مصادقة')
    expect(screen.queryByTestId('owner-password-form')).not.toBeInTheDocument()
    expect(assign).not.toHaveBeenCalled()
  })
  it('MCP-PLATFORM-SCOPE-001: shows the chat connector address, then the connection and a way to end it', async () => {
    renderWithProviders(<PlatformWorkspacesPage />, { locale: 'ar' })
    expect(await screen.findByTestId('owner-connector-address')).toHaveTextContent('mcp.campaignshub.io')
    expect(screen.queryByTestId('owner-connector-revoke')).toBeNull()
  })

  it('MCP-PLATFORM-SCOPE-001: a platform connection is listed and disconnecting ends it', async () => {
    vi.mocked(getData).mockResolvedValue({ tokens: [{ id: '9', name: 'Claude', platform: true, last_used_at: null }, { id: '3', name: 'Old', platform: false, last_used_at: null }] })
    vi.mocked(deleteData).mockResolvedValue({ tokens: [] })
    renderWithProviders(<PlatformWorkspacesPage />, { locale: 'ar' })

    expect(await screen.findByTestId('owner-connector-on')).toHaveTextContent('Claude')
    expect(screen.getByTestId('owner-connector-on')).not.toHaveTextContent('Old')
    fireEvent.click(screen.getByTestId('owner-connector-revoke'))
    await waitFor(() => expect(deleteData).toHaveBeenCalledWith('/me/mcp-tokens/9'))
    expect(deleteData).toHaveBeenCalledTimes(1)
    expect(await screen.findByTestId('owner-connector-address')).toBeInTheDocument()
  })
})
