import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ContentScoreCard } from './ContentScoreCard'

/** CONTENT-CREATIVE-SIDE-001 — one card, two readings of the same score; the reader's choice is kept. */
const ad = {
  provider: 'meta', impressions: 43_265, video_views: 41_758, video_p50: 2_386, video_p100: 1_272, clicks: 1_125,
  add_to_cart: 25, purchases: 3, orders: 4, spend: 178.73, revenue: 179.66,
}

describe('the content scorecard with its creative side', () => {
  afterEach(() => window.localStorage.clear())

  it('opens on the figures and turns to the creative reading with the same score', () => {
    render(<ContentScoreCard ad={ad} ar />)

    expect(screen.getByTestId('content-score').dataset.score).toBe('52')
    expect(screen.getByTestId('content-score-line').textContent).toBe('يطلعون قبل ما توصل الرسالة')
    expect(screen.queryByTestId('creative-parts')).toBeNull()

    fireEvent.click(screen.getByTestId('score-view-creative'))

    expect(screen.getByTestId('content-score').dataset.score).toBe('52')
    expect(screen.getByTestId('content-score-line').textContent).toBe('الرسالة متأخرة — قدّم العرض بأول 5 ثواني وقصّره لـ15 ثانية')
    expect(screen.getByTestId('creative-part-hold').dataset.grade).toBe('weak')
    expect(screen.getByTestId('creative-part-hold').textContent).toContain('الرسالة')
    expect(screen.getByTestId('creative-strip-hook').dataset.grade).toBe('good')
    expect(window.localStorage.getItem('ch.content-score-view')).toBe('creative')
  })

  it('opens on the side the reader chose last', () => {
    window.localStorage.setItem('ch.content-score-view', 'creative')
    render(<ContentScoreCard ad={ad} ar={false} />)

    expect(screen.getByTestId('score-view-creative').getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByTestId('content-score-line').textContent).toBe('The message comes late — show the offer in the first 5 seconds and cut it to 15 seconds')
  })

  it('offers no toggle when nothing could be graded', () => {
    render(<ContentScoreCard ad={{ impressions: 300 }} ar />)

    expect(screen.queryByTestId('score-view-creative')).toBeNull()
  })
})
