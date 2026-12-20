import { describe, expect, it } from 'vitest'
import { coalescePages } from './pagedPages'

type S = { id: string; type: string; range?: [number, number] }

describe('SAVED-REPORT-DECK-001 — a paged part is one block on the scrolling page', () => {
  it('draws the day-by-day ledger and the audience cards once, with their title once', () => {
    const pages: S[] = [
      { id: '__daily-0', type: '__daily', range: [0, 14] }, { id: '__daily-14', type: '__daily', range: [14, 28] },
      { id: '__audience_delivery:0', type: '__audience_delivery', range: [0, 6] }, { id: '__audience_delivery:6', type: '__audience_delivery', range: [6, 12] },
      { id: '__audience_targeting:0', type: '__audience_targeting', range: [0, 5] },
    ]
    const out = coalescePages(pages)

    expect(out.map((s) => s.id)).toEqual(['__daily-0', '__audience_delivery:0', '__audience_targeting:0'])
    expect(out.every((s) => s.range === undefined)).toBe(true)
  })

  it('leaves every other page — and a page without a range — as it is', () => {
    const pages: S[] = [{ id: 'x', type: 'cover' }, { id: '__evidence-0', type: '__evidence', range: [0, 1] }, { id: '__evidence-1', type: '__evidence', range: [1, 2] }, { id: '__daily-0', type: '__daily' }]

    expect(coalescePages(pages)).toEqual(pages)
  })
})
