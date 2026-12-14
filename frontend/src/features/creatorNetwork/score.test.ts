import { describe, expect, it } from 'vitest'
import { because } from './Analysis'
import type { Piece } from './ContentPopup'
import { judge } from './score'

const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString()

const piece = (id: string, views: number | null, comments: number | null, age = 30, provider = 'tiktok_account'): Piece => ({
  id, provider, embed: null, thumbnail: null, url: null, title: id, brand: null, ad: false, published_at: day(age), stats: { views, comments },
})

/** Nothing on screen may say more than was measured. */
describe('a post against its creator’s usual', () => {
  const settled = [piece('a', 1000, 10), piece('b', 1000, 10), piece('c', 1000, 10)]

  it('reads 50 as usual and judges nothing from fewer than three posts', () => {
    expect(judge(settled[0], settled)?.score).toBe(50)
    expect(judge(settled[0], settled.slice(0, 2))).toBeNull()
  })

  it('never compares across platforms', () => {
    const other = piece('y', 1000, 10, 30, 'youtube')

    expect(judge(other, [...settled, other])).toBeNull()
  })

  it('does not judge the views of a post under a week old, nor let such posts make the usual', () => {
    const fresh = piece('n', 50, 1, 2)
    const judged = judge(fresh, [...settled, fresh])

    expect(judged?.measures.map((m) => m.key)).toEqual(['comments'])
    expect(judge(settled[0], [...settled, fresh])?.measures.find((m) => m.key === 'views')?.usual).toBe(1000)
  })

  it('never reads a missing figure as zero, and states its reason in the measured numbers', () => {
    const bare = [piece('a', 100, null), piece('b', 200, null), piece('c', 300, null)]
    expect(judge(bare[2], bare)?.measures.map((m) => m.key)).toEqual(['views'])

    const tiny = piece('t', 16000, 3)
    const rate = judge(tiny, [...settled, tiny])!.measures.find((m) => m.key === 'comments')!
    expect(because(rate, false)).toBe('Comment rate: 3 of 16,000 views = 0.02%, usual 1.0%')
  })
})
