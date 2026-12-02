import { describe, expect, it } from 'vitest'
import { creativeView } from './contentCreative'
import { scoreContent } from './contentScore'

/**
 * CONTENT-CREATIVE-SIDE-001 — the creative side reads the scorecard and never recomputes it. The three ads are Karam
 * Alnakhil's «Maamoul 17 Tamria 2 ــ Abu Bilal», read from the client link on 2026-12-02 (24 Nov – 2 Dec).
 */
const abuBilalMeta = {
  provider: 'meta', impressions: 43_265, video_views: 41_758, video_p50: 2_386, video_p100: 1_272, clicks: 1_125,
  add_to_cart: 25, purchases: 3, orders: 4, spend: 178.73, revenue: 179.66,
}
const abuBilalTikTok = {
  provider: 'tiktok', impressions: 209_452, video_views: 204_317, clicks: 2_331, orders: 50, spend: 387.64, revenue: 3_670.23,
  reported: { video_p50: false, video_p100: false, add_to_cart: false, purchases: false },
}
const abuBilalSnapchat = {
  provider: 'snapchat', impressions: 28_401, video_views: 3_791, video_p50: 656, video_p100: 405, clicks: 172,
  add_to_cart: 37, purchases: 8, orders: 8, spend: 79.041919, revenue: 631.972866,
}

describe('the creative side of the content scorecard', () => {
  it('keeps the score, grades and figures of the scorecard', () => {
    const s = scoreContent(abuBilalMeta)
    const v = creativeView(s)

    expect(s.score).toBe(52)
    expect(v.parts.map((p) => [p.key, p.grade, p.value])).toEqual(s.criteria.map((c) => [c.key, c.grade, c.value]))
  })

  it('names the part of the ad and the action for its grade', () => {
    const v = creativeView(scoreContent(abuBilalMeta))
    const part = Object.fromEntries(v.parts.map((p) => [p.key, p]))

    expect(part.hook.ar).toBe('الافتتاحية')
    expect(part.hook.action?.ar).toBe('البداية تشد')
    expect(part.hold.ar).toBe('الرسالة')
    expect(part.hold.action?.ar).toBe('قدّم العرض قبل ث5')
    expect(part.completion.action?.ar).toBe('قصّره لـ15 ثانية')
    expect(part.ctr.action?.ar).toBe('الدعوة تقنع')
    expect(part.cart_order.action?.ar).toBe('وضّح السعر والشحن')
    expect(part.roas.grade).toBe('na')
    expect(part.roas.action).toBeNull()
  })

  it('joins a late message and a long video into one verdict', () => {
    const v = creativeView(scoreContent(abuBilalMeta))

    expect(v.verdict?.ar).toBe('الرسالة متأخرة — قدّم العرض بأول 5 ثواني وقصّره لـ15 ثانية')
  })

  it('says what to do next when nothing is weak', () => {
    const s = scoreContent(abuBilalTikTok)

    expect(s.score).toBe(100)
    expect(creativeView(s).verdict?.ar).toBe('ممتاز جداً — كرّر نفس الأسلوب')
  })

  it('starts with the opening when the opening is the first weak part', () => {
    const s = scoreContent(abuBilalSnapchat)

    expect(s.score).toBe(36)
    expect(creativeView(s).verdict?.ar).toBe('البداية ما تشد — ابدأ بالمنتج أو السعر من أول ثانية')
  })

  it('colours the timeline from the graded stages and leaves the rest grey', () => {
    const v = creativeView(scoreContent(abuBilalTikTok))

    expect(v.strip.map((p) => [p.key, p.grade])).toEqual([['hook', 'good'], ['hold', 'na'], ['completion', 'na'], ['ctr', 'good']])
  })

  it('draws no timeline and no verdict without graded video or data', () => {
    expect(creativeView(scoreContent({ provider: 'google', impressions: 5_000, clicks: 300 })).strip).toEqual([])
    expect(creativeView(scoreContent({ impressions: 400 })).verdict).toBeNull()
  })
})
