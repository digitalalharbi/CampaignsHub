import { describe, expect, it } from 'vitest'
import { contentKeyOf, groupByContent, readGroup, scoreGroup } from './contentGroups'
import { scoreContent } from './contentScore'

/**
 * CONTENT-GROUP-AGGREGATE-001 — Karam Alnakhil's «Abu Bilal» ads, read from the client link on 2026-12-02 (24 Nov – 2 Dec):
 * two films on Meta, TikTok and Snapchat. Hand-checked total: spend 874.13, revenue 6,782.39, 96 orders, score 67.
 */
const abuBilal = [
  { name: '17معمول و2تمرية أبو بلال مروج.MOV_24Nov 2026ــ Maamoul 17 Tamria 2 ــ Abu Bilal', provider: 'tiktok', impressions: 209_452, video_views: 204_317, clicks: 2_331, orders: 50, spend: 387.64, revenue: 3_670.23, reported: { video_p50: false, video_p100: false, add_to_cart: false, purchases: false } },
  { name: '24Nov 2026ــ Maamoul 17 Tamria 2 ــ Abu Bilal', provider: 'meta', impressions: 43_265, video_views: 41_758, video_p50: 2_386, video_p100: 1_272, clicks: 1_125, add_to_cart: 25, purchases: 3, orders: 4, spend: 178.73, revenue: 179.66 },
  { name: '24Nov 2026ــ Ajwa 2 Maamoul 8 ــ Abu Bilal', provider: 'meta', impressions: 47_759, video_views: 46_650, video_p50: 6_022, video_p100: 2_805, clicks: 5_561, add_to_cart: 73, purchases: 17, orders: 17, spend: 135.27, revenue: 1_213.66 },
  { name: '24Nov 2026ــ Maamoul 17 Tamria 2 ــ Abu Bilal', provider: 'snapchat', impressions: 28_401, video_views: 3_791, video_p50: 656, video_p100: 405, clicks: 172, add_to_cart: 37, purchases: 8, orders: 8, spend: 79.041919, revenue: 631.972866 },
  { name: '2 عجوة مع 8 معمول بالعجوة أبو بلال مروج.MOV_24Nov 2026ــ Ajwa 2 Maamoul 8 ــ Abu Bilal', provider: 'tiktok', impressions: 28_711, video_views: 27_547, clicks: 352, orders: 10, spend: 72.65, revenue: 526.78, reported: { video_p50: false, video_p100: false, add_to_cart: false, purchases: false } },
  { name: '24Nov 2026ــ Ajwa 2 Maamoul 8 ــ Abu Bilal', provider: 'snapchat', impressions: 9_161, video_views: 1_042, video_p50: 260, video_p100: 136, clicks: 43, add_to_cart: 14, purchases: 8, orders: 8, spend: 20.795238, revenue: 560.082735 },
]

describe('reading several ads as one content', () => {
  it('takes the content from the creator segment of the agency name', () => {
    expect(contentKeyOf('24Nov 2026ــ Maamoul 17 Tamria 2 ــ Abu Bilal')?.label).toBe('Abu Bilal')
    expect(contentKeyOf('17معمول و2تمرية.MOV_24Nov 2026ــ Maamoul 17 Tamria 2 ــ Abu Bilal')?.key).toBe('abu bilal')
    expect(contentKeyOf('18Nov 2026ــ Ajwa 20 ــ Paid Partnership Dastour ــ Story Ad')?.label).toBe('Dastour')
    expect(contentKeyOf('8Nov 2026ــ Maamoul 21 ــ UGC Bint Alnoor')?.label).toBe('Bint Alnoor')
    expect(contentKeyOf('كرم النخيل للعجوة')).toBeNull()
  })

  it('groups the same creator across platforms and leaves single ads out', () => {
    const groups = groupByContent([...abuBilal, { name: '8Nov 2026ــ Maamoul 21 ــ UGC Jumana', provider: 'meta', spend: 67.3 }])

    expect(groups).toHaveLength(1)
    expect(groups[0]!.label).toBe('Abu Bilal')
    expect(groups[0]!.items).toHaveLength(6)
    expect([...groups[0]!.providers].sort()).toEqual(['meta', 'snapchat', 'tiktok'])
  })

  it('adds the figures and grades rates taken from the sums, never an average of rates', () => {
    const g = readGroup(abuBilal)
    const c = Object.fromEntries(g.score.criteria.map((x) => [x.key, x]))

    expect(g.totals.spend).toBeCloseTo(874.13, 2)
    expect(g.totals.revenue).toBeCloseTo(6_782.39, 2)
    expect(g.totals.orders).toBe(96)
    expect(g.totals.roas).toBeCloseTo(7.759, 2)
    expect(c.hook!.value).toBeCloseTo(325_105 / 366_749, 4)
    // TikTok sends no half-watched count: its views stay out of «كمّلوا نصّه».
    expect(c.hold!.value).toBeCloseTo(9_324 / 93_241, 4)
    expect(c.completion!.value).toBeCloseTo(4_618 / 93_241, 4)
    expect(c.cart_order!.value).toBeCloseTo(36 / 149, 4)
    expect(c.hold!.grade).toBe('weak')
    expect(c.roas!.grade).toBe('good')
    expect(g.score.score).toBe(67)
    expect(g.score.weakest).toBe('hold')
  })

  it('reads one platform of the group the way it reads one ad', () => {
    const g = readGroup(abuBilal)
    const snap = g.platforms.find((p) => p.provider === 'snapchat')

    expect(snap?.ads).toBe(2)
    expect(scoreGroup([abuBilal[1]!]).score).toBe(scoreContent(abuBilal[1]!).score)
  })

  it('grades nothing under the impression floor', () => {
    expect(scoreGroup([{ impressions: 300, clicks: 4 }, { impressions: 400, clicks: 5 }]).score).toBeNull()
  })
})
