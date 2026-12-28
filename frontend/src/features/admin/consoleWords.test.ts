import { describe, expect, it } from 'vitest'
import { changePairs } from './consoleWords'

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
