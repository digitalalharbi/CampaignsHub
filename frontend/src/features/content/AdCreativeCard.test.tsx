import { describe, expect, it } from 'vitest'
import { readCopy } from './AdCreativeCard'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/** CONTENT-AD-CARD-001 — the copy reading is five ticks from the ad's own words, and nothing when it has none. */
describe('readCopy', () => {
  it('reads a short headline with an action, an offer and urgency', () => {
    const checks = readCopy({ headline: 'لا تفوت الكمية: 21 علبة ب199 ريال', body: null, cta: 'اطلب الآن' })
    const by = Object.fromEntries(checks.map((c) => [c.key, c.ok]))
    expect(by).toEqual({ length: true, action: true, offer: true, urgency: true })
  })

  it('marks a long headline and a missing offer or urgency', () => {
    const checks = readCopy({ headline: 'خاتم مغلف وجاهز للإهداء بتصميم فاخر يناسب كل المناسبات الخاصة', body: null, cta: null })
    const by = Object.fromEntries(checks.map((c) => [c.key, c.ok]))
    expect(by.length).toBe(false)
    expect(by.urgency).toBe(false)
  })

  it('draws nothing for an ad that carries no words', () => {
    expect(readCopy({ headline: null, body: null, cta: null })).toEqual([])
  })
})

/** ADS-MANAGER-CAMPAIGN-LINK-001 — «صفحة الحملة» names the project, so it never lands on «الصفحة غير موجودة». */
describe('ads manager campaign link', () => {
  it('carries the project id before the campaign id', () => {
    const src = readFileSync(resolve(__dirname, '../campaigns/AdsManager.tsx'), 'utf8')
    expect(src).toContain('/campaigns/${projectId}/${row.unifiedId}')
    expect(src).not.toMatch(/portal\(`\/campaigns\/\$\{row\.unifiedId\}`\)/)
  })
})
