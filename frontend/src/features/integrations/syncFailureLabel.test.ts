import { describe, expect, it } from 'vitest'
import { syncFailureLabel } from './syncFailureLabel'

describe('syncFailureLabel — INTEG-THROTTLE-STATUS-001', () => {
  it('says a platform throttle is waited out, not a failed link', () => {
    const text = syncFailureLabel('provider_rate_limited', true)
    expect(text).toContain('تمهّل')
    expect(text).not.toContain('فشلت')
    expect(syncFailureLabel('provider_rate_limited', false)).toContain('slow down')
  })

  it('names what an ad-set grain failure left undone', () => {
    expect(syncFailureLabel('entity_grain_failed', true)).toContain('أرقام الحملات')
  })

  it('still calls an unknown category the generic sentence', () => {
    expect(syncFailureLabel('something_new', true)).toBe('فشلت آخر مزامنة')
    expect(syncFailureLabel(null, false)).toBe('Last sync failed')
  })
})
