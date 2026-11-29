import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { LoginPage } from './LoginPage'
import { rememberAccount } from './knownAccounts'
import { renderWithProviders, signOut } from '@/test/utils'
import { useAuth } from '@/stores/auth'

vi.mock('./api', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>)
  return {
    ...actual,
    login: vi.fn(),
    fetchSignInOptions: vi.fn().mockResolvedValue({ providers: [
      { provider: 'google', label: { en: 'Google', ar: 'Google' }, status: 'live', available: true },
    ], emailCode: false }),
    startOAuth: vi.fn(),
  }
})

vi.mock('./workspaceSwitch', () => ({ completeWorkspaceSwitch: vi.fn() }))
vi.mock('./postAuthDestination', async (orig) => ({
  ...(await orig<typeof import('./postAuthDestination')>()),
  resolvePostAuthOutcome: vi.fn().mockResolvedValue({ destination: '/agency/dashboard' }),
}))

import { login } from './api'
import { completeWorkspaceSwitch } from './workspaceSwitch'

const agencyUser = { id: 'u-2', name: 'Agency Owner', email: 'agency@campaignshub.io', tenant_id: 't', is_platform_admin: false, permissions: [], created_at: null }

/**
 * LOGIN-ACCOUNT-CHOOSER-001 (Owner, 2026-11-29) — the sign-in page opens on the saved accounts, the way Salla's does: choose an
 * account, then its password; «إضافة حساب آخر» opens the empty form. Switching from a live session never signs it out first.
 */
describe('LoginPage — the saved-account chooser', () => {
  beforeEach(() => {
    localStorage.clear()
    rememberAccount({ email: 'digital@smartcode.sa', name: 'Mohammed Alharbi', workspace_name: 'SMARTCODE' })
    rememberAccount({ email: 'agency@campaignshub.io', name: 'Agency Owner' })
    signOut()
  })
  afterEach(() => { signOut(); vi.clearAllMocks(); localStorage.clear() })

  it('opens on the accounts and «add another», with no form on screen', async () => {
    renderWithProviders(<LoginPage />, { route: '/login', locale: 'ar' })

    expect(screen.getByText('حيّاك في كمبينز هب')).toBeInTheDocument()
    expect(screen.getAllByTestId('login-known-account')).toHaveLength(2)
    expect(screen.getByTestId('account-workspace')).toHaveTextContent('SMARTCODE')
    expect(screen.getByTestId('login-add-account')).toHaveTextContent('إضافة حساب آخر')
    expect(screen.queryByTestId('login-identify')).toBeNull()
  })

  it('picking an account opens its password step, with the pencil back to the list', async () => {
    renderWithProviders(<LoginPage />, { route: '/login', locale: 'ar' })

    fireEvent.click(screen.getAllByTestId('login-known-account')[0])
    expect(screen.getByText('أدخل كلمة المرور')).toBeInTheDocument()
    expect(screen.getByTestId('login-chosen-account')).toHaveTextContent('agency@campaignshub.io')
    expect(screen.queryByTestId('login-email')).toBeNull()
    expect(screen.getByTestId('login-submit')).toBeDisabled()

    fireEvent.click(screen.getByTestId('login-change-account'))
    expect(screen.getAllByTestId('login-known-account')).toHaveLength(2)
  })

  it('signs the chosen account in with its own address', async () => {
    vi.mocked(login).mockResolvedValue(agencyUser as never)
    renderWithProviders(<LoginPage />, { route: '/login', locale: 'ar' })

    fireEvent.click(screen.getAllByTestId('login-known-account')[0])
    fireEvent.change(screen.getByPlaceholderText('أدخل كلمة المرور'), { target: { value: 'secret' } })
    fireEvent.click(screen.getByTestId('login-submit'))

    await waitFor(() => expect(login).toHaveBeenCalledWith(expect.objectContaining({ email: 'agency@campaignshub.io', password: 'secret' })))
  })

  it('«add another» opens the empty form, with the way back to the saved accounts', () => {
    renderWithProviders(<LoginPage />, { route: '/login', locale: 'ar' })

    fireEvent.click(screen.getByTestId('login-add-account'))
    expect(screen.getByTestId('login-email')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('login-back-to-accounts'))
    expect(screen.getByTestId('login-account-chooser')).toBeInTheDocument()
  })

  it('removing asks once, and the last removal leaves the plain form', () => {
    renderWithProviders(<LoginPage />, { route: '/login', locale: 'ar' })

    fireEvent.click(screen.getAllByTestId('login-known-account-remove')[0])
    fireEvent.click(screen.getByTestId('login-account-remove-yes'))
    expect(screen.getAllByTestId('login-known-account')).toHaveLength(1)
    fireEvent.click(screen.getByTestId('login-known-account-remove'))
    fireEvent.click(screen.getByTestId('login-account-remove-yes'))
    expect(screen.getByTestId('login-email')).toBeInTheDocument()
  })

  it('switching from a live session: no bounce away, the current account is marked, and success reloads clean', async () => {
    useAuth.setState({ user: { ...agencyUser, email: 'digital@smartcode.sa', name: 'Mohammed Alharbi' } as never, status: 'authenticated' })
    vi.mocked(login).mockResolvedValue(agencyUser as never)
    renderWithProviders(<LoginPage />, { route: '/login?switch=1&account=agency%40campaignshub.io', locale: 'ar' })

    // Straight to the named account's password; the live session is untouched until this succeeds.
    expect(screen.getByTestId('login-chosen-account')).toHaveTextContent('agency@campaignshub.io')
    expect(screen.getByTestId('login-back-to-work')).toBeInTheDocument()
    fireEvent.change(screen.getByPlaceholderText('أدخل كلمة المرور'), { target: { value: 'secret' } })
    fireEvent.click(screen.getByTestId('login-submit'))

    await waitFor(() => expect(completeWorkspaceSwitch).toHaveBeenCalledWith(expect.anything(), '/agency/dashboard'))
  })

  it('marks the signed-in account as current on the list', () => {
    useAuth.setState({ user: { ...agencyUser } as never, status: 'authenticated' })
    renderWithProviders(<LoginPage />, { route: '/login?switch=1', locale: 'ar' })

    expect(screen.getAllByTestId('account-current')).toHaveLength(1)
  })
})
