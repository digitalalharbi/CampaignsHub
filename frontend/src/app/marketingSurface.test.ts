import { afterEach, describe, expect, it } from 'vitest'
import { isMarketingSurface, mayHoldSession } from './providers'

/**
 * MKT-SPEED-A11Y-001 — a first visit to a marketing page does not ask `GET /auth/me`, whose 401 the browser logs as a console
 * error (Lighthouse «Best Practices», campaignshub.io, 2026-12-06). A browser that has signed in before still asks, so a signed-in
 * reader keeps the dashboard button and the account menu.
 */
describe('isMarketingSurface', () => {
  it('names the homepage, the services catalogue and the info pages', () => {
    expect(isMarketingSurface('/')).toBe(true)
    expect(isMarketingSurface('/services')).toBe(true)
    expect(isMarketingSurface('/services/launch_manage')).toBe(true)
    expect(isMarketingSurface('/privacy')).toBe(true)
    expect(isMarketingSurface('/contact')).toBe(true)
  })

  it('never names sign-in, a portal or a report link, which keep their own probe', () => {
    for (const path of ['/login', '/register', '/switch', '/app/dashboard', '/agency/dashboard', '/admin', '/portal', '/r/abc', '/requests/new']) {
      expect(isMarketingSurface(path)).toBe(false)
    }
  })
})

describe('mayHoldSession', () => {
  afterEach(() => {
    window.localStorage.clear()
    document.cookie = 'XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/'
  })

  it('is false for a browser that never signed in here', () => {
    expect(mayHoldSession()).toBe(false)
  })

  it('is true once an account was saved on this browser', () => {
    window.localStorage.setItem('campaignshub.known-accounts', JSON.stringify([{ email: 'a@b.co', name: 'A', isAdmin: false, workspace: '', lastUsedAt: 1 }]))
    expect(mayHoldSession()).toBe(true)
  })

  it('is true while the API session cookie pair is present', () => {
    document.cookie = 'XSRF-TOKEN=abc; path=/'
    expect(mayHoldSession()).toBe(true)
  })
})
