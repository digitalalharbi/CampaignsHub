import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { AccountMenu } from './UserMenu'
import { renderWithProviders, signOut } from '@/test/utils'
import { useAuth } from '@/stores/auth'

vi.mock('@/features/auth/memberships', async (orig) => ({
  ...(await orig<typeof import('@/features/auth/memberships')>()),
  fetchMemberships: vi.fn(() => new Promise(() => {})),
}))

/*
 * MENU-RAIL-FIT-001 — Owner 2026-12-06 12:33 Riyadh, /agency/dashboard with the rail collapsed: «تسجيل الخروج» was not on
 * screen. Read in his browser: a 724px window, the avatar button 476–530px, a menu of 591px held to the 522px above the
 * button's foot (max-height) while 194px below it went unused — the last 69px, the sign-out, sat under an inner scroll.
 */
const MENU_HEIGHT = 591
const GAP = 8

function frame(vh: number, button: { top: number; bottom: number }) {
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: vh })
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1084 })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.getAttribute('aria-haspopup') === 'menu') {
      return { top: button.top, bottom: button.bottom, left: 1029, right: 1074, width: 45, height: button.bottom - button.top, x: 1029, y: button.top, toJSON: () => ({}) } as DOMRect
    }
    return { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect
  })
  Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
    configurable: true,
    get(this: HTMLElement) { return this.dataset.testid === 'account-menu-floating' ? MENU_HEIGHT : 0 },
  })
}

function openMenu(collapsed: boolean) {
  renderWithProviders(<AccountMenu variant="sidebar" collapsed={collapsed} />, { route: '/agency/dashboard', locale: 'ar' })
  fireEvent.click(screen.getByRole('button', { expanded: false }))
  const menu = screen.getByTestId('account-menu-floating')
  const top = parseFloat(menu.style.top)
  const maxHeight = parseFloat(menu.style.maxHeight)
  return { menu, top, maxHeight, foot: top + Math.min(MENU_HEIGHT, maxHeight) }
}

describe('the sidebar account menu fits the screen (MENU-RAIL-FIT-001)', () => {
  beforeEach(() => {
    useAuth.getState().setUser({ id: 'u1', name: 'Agency Owner', email: 'agency@test.dev', tenant_id: 't1', permissions: [], created_at: null } as never)
  })
  afterEach(() => {
    vi.restoreAllMocks()
    delete (HTMLElement.prototype as { scrollHeight?: number }).scrollHeight
    signOut()
  })

  it('beside a collapsed rail it uses the room below the button, so sign-out shows without an inner scroll', () => {
    frame(724, { top: 476, bottom: 530 })
    const { menu, top, maxHeight, foot } = openMenu(true)
    expect(maxHeight).toBeGreaterThanOrEqual(MENU_HEIGHT)
    expect(top).toBeGreaterThanOrEqual(GAP)
    expect(foot).toBeLessThanOrEqual(724 - GAP)
    expect(menu.textContent).toContain('تسجيل الخروج')
  })

  it('still grows up from the button when the room above is enough', () => {
    frame(900, { top: 776, bottom: 830 })
    const { top, foot } = openMenu(true)
    expect(foot).toBe(830)
    expect(top).toBe(830 - MENU_HEIGHT)
  })

  it('above the expanded card it stays inside the screen', () => {
    frame(724, { top: 476, bottom: 530 })
    const { top, maxHeight, foot } = openMenu(false)
    expect(maxHeight).toBeGreaterThanOrEqual(MENU_HEIGHT)
    expect(top).toBeGreaterThanOrEqual(GAP)
    expect(foot).toBeLessThanOrEqual(724 - GAP)
  })

  it('on a screen shorter than the menu it fills the screen and scrolls inside, never past an edge', () => {
    frame(400, { top: 330, bottom: 384 })
    const { top, maxHeight } = openMenu(true)
    expect(top).toBe(GAP)
    expect(maxHeight).toBe(400 - 2 * GAP)
  })
})
