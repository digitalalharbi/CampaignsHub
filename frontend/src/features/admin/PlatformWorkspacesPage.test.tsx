import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { PlatformWorkspacesPage } from './PlatformWorkspacesPage'
import { renderWithProviders, signOut } from '@/test/utils'

vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  fetchTenants: vi.fn(),
  enterWorkspaceAsOwner: vi.fn(),
  setTenantStatus: vi.fn(),
  fetchTenant: vi.fn(),
}))

vi.mock('./TenantSubscriptionPanel', () => ({ TenantSubscriptionPanel: () => <div data-testid="tenant-subscription" /> }))
vi.mock('./AccountGrants', () => ({ AccountGrantsPanel: () => <div data-testid="account-grants" /> }))
vi.mock('./TenantLimitsPanel', () => ({ TenantLimitsPanel: () => <div data-testid="tenant-limits" /> }))
vi.mock('./TenantCapabilitiesPanel', () => ({ TenantCapabilitiesPanel: () => <div data-testid="tenant-capabilities" /> }))
vi.mock('./TenantAddonsPanel', () => ({ TenantAddonsPanel: () => <div data-testid="tenant-addons" /> }))
vi.mock('./TenantCreditsPanel', () => ({ TenantCreditsPanel: () => <div data-testid="tenant-credits" /> }))

vi.mock('@/lib/api/client', async (orig) => ({
  ...(await orig<typeof import('@/lib/api/client')>()),
  getData: vi.fn(),
  deleteData: vi.fn(),
}))

import { enterWorkspaceAsOwner, fetchTenant, fetchTenants, setTenantStatus, type PlatformTenant } from './api'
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
  // ADMIN-WORKSPACES-002 — the tiles count the platform and filter the list; each row says who, how large and how used.
  it('draws the tiles from the platform counts and narrows the list by the pressed one', async () => {
    vi.mocked(fetchTenants).mockResolvedValue({
      tenants: [tenant({ owner: { name: 'Sara', email: 'sara@acme.test' }, projects: 3, ad_accounts: 2, last_active_at: new Date(Date.now() - 2 * 3600_000).toISOString() }),
        tenant({ id: 't-b', name: 'Beta', slug: 'beta', status: 'suspended', onboarding_completed: false, last_active_at: null })],
      meta: { total: 2, per_page: 25, counts: { all: 11, active: 10, suspended: 1, trial: 4, onboarding: 2 } },
    })
    renderWithProviders(<PlatformWorkspacesPage />, { locale: 'ar' })

    await screen.findByTestId('tenant-acme')
    expect(screen.getByTestId('ws-filter-all')).toHaveTextContent('11')
    expect(screen.getByTestId('ws-filter-suspended')).toHaveTextContent('1')
    expect(screen.getByTestId('ws-filter-all')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('tenant-acme')).toHaveTextContent('Sara')
    expect(screen.getByTestId('ws-figures-acme')).toHaveTextContent('3')
    expect(screen.getByTestId('ws-used-acme')).toHaveTextContent('قبل ساعتين')
    expect(screen.getByTestId('ws-used-beta')).toHaveTextContent('لم تُستخدم')
    expect(screen.getByTestId('ws-state-beta')).toHaveTextContent('موقوفة')
    expect(screen.getByTestId('tenant-reactivate-beta')).toBeInTheDocument()
    expect(screen.getByTestId('tenant-suspend-acme')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('ws-filter-suspended'))
    await waitFor(() => expect(fetchTenants).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'suspended', sort: 'name', page: 1 })))
    expect(screen.getByTestId('ws-filter-suspended')).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(screen.getByTestId('ws-filter-onboarding'))
    await waitFor(() => expect(fetchTenants).toHaveBeenLastCalledWith(expect.objectContaining({ onboarding: 'pending' })))
    fireEvent.click(screen.getByTestId('ws-sort-active'))
    await waitFor(() => expect(fetchTenants).toHaveBeenLastCalledWith(expect.objectContaining({ onboarding: 'pending', sort: 'active' })))
  })

  it('does not reactivate on one click: it asks why, then sends the reason', async () => {
    vi.mocked(fetchTenants).mockResolvedValue({ tenants: [tenant({ status: 'suspended' })], meta: { total: 1 } })
    vi.mocked(setTenantStatus).mockResolvedValue({ tenant: { id: 't-acme', status: 'active' }, public_intake_affected: false })
    renderWithProviders(<PlatformWorkspacesPage />, { locale: 'en' })

    fireEvent.click(await screen.findByTestId('tenant-reactivate-acme'))
    expect(setTenantStatus).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('tenant-status-confirm'))
    expect(screen.getByTestId('tenant-status-reason-pick-missing')).toBeInTheDocument()
    expect(setTenantStatus).not.toHaveBeenCalled()
    fireEvent.change(screen.getByTestId('tenant-status-reason'), { target: { value: 'The dispute is settled' } })
    fireEvent.click(screen.getByTestId('tenant-status-confirm'))
    await waitFor(() => expect(setTenantStatus).toHaveBeenCalledWith('t-acme', 'active', 'The dispute is settled'))
  })

  it('suspending still warns who loses access', async () => {
    vi.mocked(fetchTenants).mockResolvedValue({ tenants: [tenant()], meta: { total: 1 } })
    renderWithProviders(<PlatformWorkspacesPage />, { locale: 'en' })

    fireEvent.click(await screen.findByTestId('tenant-suspend-acme'))
    expect(screen.getByRole('dialog')).toHaveTextContent(/lose access/)
  })

  it('opens a workspace in parts, the plan first, from its name', async () => {
    vi.mocked(fetchTenant).mockResolvedValue({
      tenant: { ...tenant(), is_default_portal: false },
      people: [
        { user_id: '1', user_uuid: 'u1', mfa_enabled: true, name: 'Sara', email: 'sara@acme.test', portal: 'agency', role: 'member', roles: ['tenant-owner'], status: 'active' },
        { user_id: '2', user_uuid: 'u2', mfa_enabled: false, name: 'Omar', email: 'omar@acme.test', portal: 'agency', role: 'member', roles: ['finance'], status: 'suspended' },
      ],
      client_workspaces: 2,
      available_roles: [{ slug: 'finance', name: 'Finance', label: { ar: 'الحسابات', en: 'Accounts team' } }],
      pending_invitations: [{ id: 'i1', email: 'new@acme.test', role: 'finance', delivery_status: 'sent', expires_at: null }],
    })
    renderWithProviders(<PlatformWorkspacesPage />, { locale: 'en' })

    fireEvent.click(await screen.findByTestId('ws-open-acme'))
    expect(await screen.findByTestId('workspace-part-subscription')).toBeInTheDocument()
    expect(screen.getByTestId('account-grants')).toBeInTheDocument()
    expect(screen.getByTestId('workspace-facts')).toHaveTextContent('Active')

    fireEvent.click(screen.getByTestId('workspace-parts-people'))
    const people = await screen.findByTestId('workspace-people')
    expect(people).toHaveTextContent('sara@acme.test')
    // ADMIN-WORKSPACES-003 — the portal and roles in words: the workspace's own name for a role, else the product's, never the slug.
    expect(people).toHaveTextContent('Agency manager')
    expect(people).toHaveTextContent('Accounts team')
    expect(people).not.toHaveTextContent('tenant-owner')
    // ADMIN-CODES-ON-SCREEN-001 — a membership's state and an invitation's role in words, the codes in the title only.
    expect(screen.getByTestId('person-status-u2')).toHaveTextContent('Membership suspended')
    expect(screen.getByTestId('person-status-u2')).toHaveAttribute('title', 'suspended')
    expect(screen.getByTestId('invitation-role-i1')).toHaveTextContent('Accounts team')
    expect(people).toHaveTextContent('Agency')
    fireEvent.click(screen.getByTestId('workspace-parts-limits'))
    expect(screen.getByTestId('tenant-limits')).toBeInTheDocument()
    expect(screen.getByTestId('tenant-capabilities')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('workspace-parts-addons'))
    expect(screen.getByTestId('tenant-credits')).toBeInTheDocument()
  })
})
