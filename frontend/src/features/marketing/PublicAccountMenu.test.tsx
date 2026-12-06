import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { PublicHeader } from './PublicHeader'
import { renderWithProviders, signInWith, signOut } from '@/test/utils'

const signOutCompletely = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('@/features/auth/signOut', () => ({ signOutCompletely }))

/** PUBLIC-ACCOUNT-MENU-001 — the public header shows the signed-in account and lets it leave. */
describe('PublicAccountMenu', () => {
  afterEach(() => { signOut(); signOutCompletely.mockClear() })

  it('is absent for a visitor', () => {
    signOut()
    renderWithProviders(<PublicHeader primaryAction={{ to: '/register', label: 'Create account' }} />, { locale: 'ar' })
    expect(screen.queryByTestId('public-account-menu')).toBeNull()
  })

  it('shows the account, its dashboard, switching and sign-out for a signed-in reader', () => {
    signInWith([])
    renderWithProviders(<PublicHeader primaryAction={{ to: '/app/dashboard', label: 'الرئيسية' }} />, { locale: 'ar' })
    fireEvent.click(screen.getByTestId('public-account-toggle'))
    expect(screen.getByText('Tester')).toBeTruthy()
    expect(screen.getByText('t@test.dev')).toBeTruthy()
    expect(screen.getByRole('menuitem', { name: 'الرئيسية' }).getAttribute('href')).toBe('/dashboard')
    // PUBLIC-SWITCH-ACCOUNT-001 — the account chooser, never `/switch` (which forwards one workspace to the dashboard).
    expect(screen.getByRole('menuitem', { name: 'تبديل الحساب' }).getAttribute('href')).toBe('/login?switch=1')
    expect(screen.getByTestId('public-sign-out').textContent).toContain('تسجيل الخروج')
  })

  it('signs out completely and returns to the public homepage, without a confirmation step', async () => {
    signInWith([])
    renderWithProviders(<PublicHeader />, { locale: 'en' })
    fireEvent.click(screen.getByTestId('public-account-toggle'))
    fireEvent.click(screen.getByTestId('public-sign-out'))
    await waitFor(() => expect(signOutCompletely).toHaveBeenCalledTimes(1))
    expect((signOutCompletely.mock.calls[0] as unknown[])[1]).toBe('/')
  })

  it('keeps the menu open when a mouse clicks the avatar the hover already opened', () => {
    signInWith([])
    renderWithProviders(<PublicHeader />, { locale: 'ar' })
    const root = screen.getByTestId('public-account-menu')
    const toggle = screen.getByTestId('public-account-toggle')
    fireEvent.pointerEnter(root, { pointerType: 'mouse' })
    expect(screen.queryByTestId('public-switch-account')).not.toBeNull()
    fireEvent.pointerDown(toggle, { pointerType: 'mouse' })
    fireEvent.click(toggle)
    expect(screen.queryByTestId('public-switch-account')).not.toBeNull()
  })

  it('toggles on touch', () => {
    signInWith([])
    renderWithProviders(<PublicHeader />, { locale: 'ar' })
    const toggle = screen.getByTestId('public-account-toggle')
    fireEvent.pointerDown(toggle, { pointerType: 'touch' })
    fireEvent.click(toggle)
    expect(screen.queryByTestId('public-switch-account')).not.toBeNull()
    fireEvent.pointerDown(toggle, { pointerType: 'touch' })
    fireEvent.click(toggle)
    expect(screen.queryByTestId('public-switch-account')).toBeNull()
  })

  it('closes on Escape', () => {
    signInWith([])
    renderWithProviders(<PublicHeader />, { locale: 'en' })
    fireEvent.click(screen.getByTestId('public-account-toggle'))
    expect(screen.queryByTestId('public-sign-out')).not.toBeNull()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByTestId('public-sign-out')).toBeNull()
  })
})
