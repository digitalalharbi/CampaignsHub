import { describe, expect, it } from 'vitest'
import { attentionLabel, planLabel, workspacePlanLabel } from './labels'

describe('ADMIN-PLAN-WORDS-001 — a workspace\'s plan as the reader names it', () => {
  it('says the subscription\'s own plan, not the code the workspace registered under', () => {
    const t = { subscription_plan: 'salla-subscribed', plan: { code: 'agency-2026-11', name: 'Agency', name_ar: 'الوكالة', complimentary: false } }

    expect(workspacePlanLabel(t, true)).toBe('الوكالة')
    expect(workspacePlanLabel(t, false)).toBe('Agency')
  })

  it('marks a complimentary subscription, and falls back to the stored code in words', () => {
    expect(workspacePlanLabel({ subscription_plan: 'trial', plan: { code: 'team', name: 'Team', name_ar: null, complimentary: true } }, true)).toBe('Team · مجاني')
    expect(workspacePlanLabel({ subscription_plan: 'salla-subscribed', plan: null }, true)).toBe('اشتراك عبر سلة')
    expect(planLabel('trial', true)).toBe('تجربة')
    expect(planLabel('zid-active', true)).toBe('عبر زد')
  })
})

describe('TIME-COUNTED-001 — a single to-do item in the singular', () => {
  it('says «رسالة غير مقروءة» for one and the plural for more', () => {
    expect(attentionLabel('platform_inbox_unread', 1, true)).toBe('رسالة غير مقروءة في الوارد')
    expect(attentionLabel('platform_inbox_unread', 3, true)).toBe('رسائل غير مقروءة في الوارد')
    expect(attentionLabel('unknown_key', 1, true)).toBe('unknown_key')
  })
})
