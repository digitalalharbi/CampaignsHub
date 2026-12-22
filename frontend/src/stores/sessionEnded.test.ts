import { describe, expect, it } from 'vitest'
import { isAuthProbe, isStepUp, signInAgainHref } from './sessionEnded'

/** SESSION-ENDED-001 — which 401s mean a lapsed session, and where signing in again leads. */
describe('the session-ended signal', () => {
  it('ignores the sign-in flow itself, where a 401 is the expected «not yet»', () => {
    expect(isAuthProbe('/auth/me')).toBe(true)
    expect(isAuthProbe('/api/v1/auth/login')).toBe(true)
    expect(isAuthProbe('https://api.campaignshub.io/api/v1/me/memberships')).toBe(true)
    expect(isAuthProbe('/sanctum/csrf-cookie')).toBe(true)
    expect(isAuthProbe('/projects/abc/campaigns')).toBe(false)
    expect(isAuthProbe('/authors')).toBe(false)
  })

  it('treats a second-step challenge and a shared report’s password as a step, not an ended session', () => {
    expect(isStepUp('/funding', { meta: { two_factor_required: true } })).toBe(true)
    expect(isStepUp('/reports/shared/abc/live', { errors: { password_required: [true] } })).toBe(true)
    expect(isStepUp('/api/v1/reports/shared/abc', null)).toBe(true)
    expect(isStepUp('/funding', { message: 'Unauthenticated.' })).toBe(false)
    expect(isStepUp('/funding', null)).toBe(false)
  })

  it('brings the reader back to the page they were on', () => {
    expect(signInAgainHref({ pathname: '/agency/budgets', search: '?month=2026-12' })).toBe(
      `/login?redirect=${encodeURIComponent('/agency/budgets?month=2026-12')}`,
    )
  })
})
