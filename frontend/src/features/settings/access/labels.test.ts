import { describe, expect, it } from 'vitest'
import { actionLabel } from './labels'

/** A stored event code never reaches the screen (Production 2026-12-25: «user.phone_confirmation_requested» in the member's log). */
describe('actionLabel', () => {
  it('names the account events in words', () => {
    expect(actionLabel('user.phone_confirmation_requested', true)).toBe('طلب رمز تأكيد الجوال')
    expect(actionLabel('user.whatsapp_opted_in', false)).toBe('Turned on WhatsApp messages')
    expect(actionLabel('settings.team.invited', true)).toBe('أُرسلت الدعوة')
  })

  it('reads an unnamed code as a change to the account, never the code', () => {
    expect(actionLabel('user.something_new', true)).toBe('تغيير على الحساب')
    expect(actionLabel('x.y', false)).not.toContain('x.y')
  })
})
