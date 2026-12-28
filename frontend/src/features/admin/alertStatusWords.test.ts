import { describe, expect, it } from 'vitest'
import { sayAlertStatus } from './alertStatusWords'

describe('sayAlertStatus (ADMIN-ALERT-STATUS-WORDS-001)', () => {
  it('says a known status code in words', () => {
    expect(sayAlertStatus('Shhsjs · البريد · الحالة «expired» · الجمعة 25 ديسمبر 15:22', true))
      .toBe('Shhsjs · البريد · الحالة: انتهت صلاحيته · الجمعة 25 ديسمبر 15:22')
    expect(sayAlertStatus('Ana · email · status «blocked_global_cap»', false)).toBe('Ana · email · status: over the overall sending limit')
  })

  it('leaves an unknown word, and any other quote, as sent', () => {
    expect(sayAlertStatus('A · الحالة «weird_one»', true)).toBe('A · الحالة «weird_one»')
    expect(sayAlertStatus('ميسر أرسلت الحالة «failed»، والدفعة عندنا «pending».', true)).toBe('ميسر أرسلت الحالة «failed»، والدفعة عندنا «pending».')
    expect(sayAlertStatus('سألنا ميسر مباشرة وردّت بالحالة «failed».', true)).toBe('سألنا ميسر مباشرة وردّت بالحالة «failed».')
  })
})
