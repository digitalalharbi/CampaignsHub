import { describe, expect, it } from 'vitest'
import { changePairs, consoleActionLabel } from './consoleWords'

describe('changePairs (ADMIN-AUDIT-WORDS-001)', () => {
  it('says a visit’s request, its mode, its end and its expiry in words', () => {
    const pairs = changePairs(null, { method: 'GET', path: 'me/access', ip: '50.60.104.66', mode: 'full', ended_reason: 'replaced', expires_at: '2026-12-28T20:44:36+00:00' }, true)
    const said = Object.fromEntries(pairs.map((p) => [p.label, p.text]))

    expect(said['الطريقة']).toBe('قراءة')
    expect(said['الصفحات']).toBe('me/access')
    expect(said['عنوان الجهاز']).toBe('50.60.104.66')
    expect(said['النوع']).toBe('دخول كامل')
    expect(said['سبب الإنهاء']).toBe('بدأ دخول آخر')
    expect(said['ينتهي']).not.toContain('T20:44')
    expect(said['ينتهي']).not.toContain('+00:00')
  })

  it('keeps a value with no known word as stored', () => {
    const [pair] = changePairs({ status: 'weird' }, { status: 'active' }, false)
    expect(pair.text).toBe('weird → Active')
  })
})

describe('changePairs (ADMIN-AUDIT-WORDS-002)', () => {
  it('says an agent\'s change request and a sign-in method in words', () => {
    const said = Object.fromEntries(changePairs(null, { agent: 'budget_guard', action: 'pause', status: 'pending', count: 11 }, true).map((p) => [p.label, p.text]))

    expect(said['الوكيل']).toBe('حارس الميزانية')
    expect(said['الإجراء']).toBe('إيقاف')
    expect(said['الحالة']).toBe('بانتظار القرار')
    expect(said['العدد']).toBe('11')
    expect(Object.fromEntries(changePairs(null, { method: 'totp' }, true).map((p) => [p.label, p.text]))['الطريقة']).toBe('تطبيق المصادقة')
  })
})

describe('consoleActionLabel (ADMIN-AUDIT-WORDS-002)', () => {
  it('names an agent change request, not the family «الوكلاء»', () => {
    expect(consoleActionLabel('agents.proposal.created', true)).toBe('طلب تغيير من وكيل')
    expect(consoleActionLabel('agents.proposal.executed', true)).toBe('تنفيذ طلب تغيير')
  })
})

describe('changePairs (ADMIN-AUDIT-WORDS-003)', () => {
  it('says a change sent to an ad platform in words', () => {
    const said = Object.fromEntries(changePairs(null, { level: 'ad_set', action: 'budget', provider: 'snapchat', account: 'Acme Self Service' }, true).map((p) => [p.label, p.text]))

    expect(consoleActionLabel('campaign.provider_write', true)).toBe('تغيير على منصة الإعلانات')
    expect(said['المستوى']).toBe('مجموعة')
    expect(said['الإجراء']).toBe('الميزانية')
    expect(said['المنصة']).not.toBe('snapchat')
    expect(said['الحساب الإعلاني']).toBe('Acme Self Service')
  })
})
