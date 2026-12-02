import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { ContentGroupStrip } from './LiveContentGroups'
import { ContentGroupDialog } from '@/features/content/ContentGroupDialog'
import type { ReportAd } from '../ReportAdsSection'

/** CONTENT-GROUP-AGGREGATE-001 — the live link's roster rows, figures nested under `metrics` as the server sends them. */
const row = (name: string, provider: string, metrics: Record<string, unknown>): ReportAd => ({ name, provider, content_key: `${provider}-${name}`, metrics } as unknown as ReportAd)

const rows = [
  row('17معمول و2تمرية.MOV_24Nov 2026ــ Maamoul 17 Tamria 2 ــ Abu Bilal', 'tiktok', { impressions: 209_452, video_views: 204_317, clicks: 2_331, orders: 50, spend: 387.64, revenue: 3_670.23, reported: { video_p50: false, video_p100: false, add_to_cart: false, purchases: false } }),
  row('24Nov 2026ــ Maamoul 17 Tamria 2 ــ Abu Bilal', 'meta', { impressions: 43_265, video_views: 41_758, video_p50: 2_386, video_p100: 1_272, clicks: 1_125, add_to_cart: 25, purchases: 3, orders: 4, spend: 178.73, revenue: 179.66 }),
  row('24Nov 2026ــ Ajwa 2 Maamoul 8 ــ Abu Bilal', 'meta', { impressions: 47_759, video_views: 46_650, video_p50: 6_022, video_p100: 2_805, clicks: 5_561, add_to_cart: 73, purchases: 17, orders: 17, spend: 135.27, revenue: 1_213.66 }),
  row('24Nov 2026ــ Maamoul 17 Tamria 2 ــ Abu Bilal', 'snapchat', { impressions: 28_401, video_views: 3_791, video_p50: 656, video_p100: 405, clicks: 172, add_to_cart: 37, purchases: 8, orders: 8, spend: 79.041919, revenue: 631.972866 }),
  row('2 عجوة.MOV_24Nov 2026ــ Ajwa 2 Maamoul 8 ــ Abu Bilal', 'tiktok', { impressions: 28_711, video_views: 27_547, clicks: 352, orders: 10, spend: 72.65, revenue: 526.78, reported: { video_p50: false, video_p100: false, add_to_cart: false, purchases: false } }),
  row('24Nov 2026ــ Ajwa 2 Maamoul 8 ــ Abu Bilal', 'snapchat', { impressions: 9_161, video_views: 1_042, video_p50: 260, video_p100: 136, clicks: 43, add_to_cart: 14, purchases: 8, orders: 8, spend: 20.795238, revenue: 560.082735 }),
  row('8Nov 2026ــ Maamoul 21 ــ UGC Jumana', 'meta', { spend: 67.3, impressions: 14_067, clicks: 341 }),
]

describe('one content across platforms on a live link', () => {
  it('draws the creator as one card and opens it with all its ads', () => {
    const onOpen = vi.fn()
    render(<ContentGroupStrip rows={rows} currency="USD" ar onOpen={onOpen} />)

    const cards = screen.getAllByTestId('live-content-group')
    expect(cards).toHaveLength(1)
    expect(cards[0]).toHaveTextContent('Abu Bilal')
    expect(cards[0]).toHaveTextContent('6 إعلانات')
    expect(cards[0]).toHaveTextContent('7.76×')
    fireEvent.click(cards[0]!)
    expect(onOpen).toHaveBeenCalledWith(expect.arrayContaining([rows[0]]), 'Abu Bilal')
    expect(onOpen.mock.calls[0]![0]).toHaveLength(6)
  })

  it('reads the group on the same scorecard: 67 with the message weak', () => {
    render(<ContentGroupDialog title="Abu Bilal" items={rows.slice(0, 6) as unknown as Record<string, unknown>[]} currency="USD" ar onClose={() => {}} />)

    expect(screen.getByTestId('content-group').dataset.score).toBe('67')
    expect(screen.getByTestId('content-score').dataset.score).toBe('67')
    expect(screen.getByTestId('content-score-line')).toHaveTextContent('يطلعون قبل ما توصل الرسالة')
    expect(screen.getByTestId('content-group-totals')).toHaveTextContent('874')
    expect(screen.getByTestId('content-group-totals')).toHaveTextContent('96')
    expect(screen.getByTestId('content-group-platform-tiktok')).toBeInTheDocument()
    expect(screen.getByTestId('content-group-platform-snapchat')).toBeInTheDocument()
  })

  it('draws nothing when no creator runs more than one ad', () => {
    const { container } = render(<ContentGroupStrip rows={rows.slice(6)} currency="USD" ar onOpen={vi.fn()} />)

    expect(container).toBeEmptyDOMElement()
  })
})
