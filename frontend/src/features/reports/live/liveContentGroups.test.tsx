import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { ContentGroupStrip, coverOf } from './LiveContentGroups'
import { asContent, ContentTile } from './LiveContent'
import { ContentGroupDialog } from '@/features/content/ContentGroupDialog'
import type { ReportAd } from '../ReportAdsSection'
import type { LivePayload } from '../api'
import { ContentView } from './LiveViews'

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

  /** CONTENT-GROUPS-COVER-001 — Owner 2026-12-22: the group cards are the «كل المحتوى» card, cover included. */
  it('draws the cover of its highest-spending ad that has a picture, on the same card as one ad', () => {
    const pictured = (at: number, url: string) => ({ ...rows[at], preview: { state: 'available', kind: 'image', image_url: url, thumbnail_url: url, poster_url: url, unavailable: null } } as unknown as ReportAd)
    // rows[0] spent most and has no picture; rows[1] outspends rows[3].
    const list = [rows[0]!, pictured(1, 'https://cdn.test/meta.jpg'), rows[2]!, pictured(3, 'https://cdn.test/snap.jpg')]
    render(
      <>
        <ContentGroupStrip rows={list} currency="USD" ar onOpen={vi.fn()} />
        <ContentTile content={asContent(list[1]!)} locale="ar" currency="USD" onOpen={vi.fn()} />
      </>,
    )

    const card = screen.getByTestId('live-content-group')
    expect(coverOf(list)?.provider).toBe('meta')
    expect(card.querySelector('img')?.getAttribute('src')).toContain('meta.jpg')
    expect(card.className).toBe(screen.getByTestId('live-content-tile').className)
  })

  it('states the absence, never an empty card, when no ad has a picture', () => {
    render(<ContentGroupStrip rows={rows} currency="USD" ar onOpen={vi.fn()} />)

    expect(screen.getByTestId('live-content-group-poster-absent')).toBeInTheDocument()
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

/** CONTENT-GROUPS-SETTING-001 / CONTENT-PICK-LAYOUT-001 — the content tab of a live link, as the server sends it. */
function contentPayload(sections: string[]): LivePayload {
  return {
    period: { from: '2026-11-04', to: '2026-12-02', days: 29 },
    currency: 'USD',
    totals: { spend: 941, conversions: 97, impressions: 381_000, clicks: 9_925, revenue: 6_782 },
    deltas: {},
    timeseries: [],
    platforms: [],
    campaigns: [],
    funnel: [],
    ads: [],
    ads_weakest: [],
    ads_groups: [],
    ads_roster: rows,
    report_sections: sections,
    creatives_in_scope: rows.length,
    freshness: [],
    available: { providers: ['meta', 'tiktok', 'snapchat'], campaigns: [], earliest: '2026-01-01', latest: '2026-12-02' },
    metrics: [],
    applied: { from: '2026-11-04', to: '2026-12-02', providers: [], campaigns: [] },
  } as unknown as LivePayload
}

const noop = () => undefined

function Content({ sections, onOpenGroup = vi.fn() }: { sections: string[]; onOpenGroup?: (items: ReportAd[], title: string) => void }) {
  return <ContentView whole={contentPayload(sections)} currency="USD" locale="ar" onOpenContent={noop} onOpenGroup={onOpenGroup} platform={null} onPlatform={noop} narrowed={{ state: 'pending' }} />
}

describe('«المحتوى في كل المنصات» follows its own switch (CONTENT-GROUPS-SETTING-001)', () => {
  it('draws the cards where the server named the section', async () => {
    render(<Content sections={['kpis', 'content_performance', 'content_groups']} />)

    expect(await screen.findByTestId('live-content-groups')).toBeInTheDocument()
  })

  it('draws no card where the operator switched it off, and keeps the content list and the pick', async () => {
    render(<Content sections={['kpis', 'content_performance']} />)

    expect(await screen.findByTestId('live-content-all')).toBeInTheDocument()
    expect(screen.queryByTestId('live-content-groups')).toBeNull()
    expect(screen.getByTestId('live-content-pick')).toBeInTheDocument()
  })
})

describe('picking ads for a total (CONTENT-PICK-LAYOUT-001)', () => {
  it('keeps each tile inside its grid cell, marks the picked ones and opens them as one', () => {
    const onOpenGroup = vi.fn()
    render(<Content sections={['kpis', 'content_performance']} onOpenGroup={onOpenGroup} />)

    fireEvent.click(screen.getByTestId('live-content-pick'))
    const cells = screen.getAllByTestId('live-content-pickable')
    expect(cells).toHaveLength(rows.length)
    // The cell is the grid item: it shrinks with the column (`min-w-0`) and its tile fills it (`grid`), on a phone too.
    for (const cell of cells) {
      expect(cell).toHaveClass('min-w-0')
      expect(cell).toHaveClass('grid')
    }

    fireEvent.click(within(cells[0]!).getByTestId('live-content-tile'))
    fireEvent.click(within(cells[1]!).getByTestId('live-content-tile'))
    expect(cells[0]!.dataset.picked).toBe('true')
    expect(screen.getByTestId('live-content-pick-bar')).toHaveTextContent('2 محدد')

    fireEvent.click(screen.getByTestId('live-content-pick-total'))
    expect(onOpenGroup).toHaveBeenCalledTimes(1)
    expect(onOpenGroup.mock.calls[0]![0]).toHaveLength(2)
  })

  it('shows the totals at once while each ad is still being read; only the grade waits', () => {
    render(<ContentGroupDialog title="Abu Bilal" items={rows.slice(0, 6) as unknown as Record<string, unknown>[]} currency="USD" ar loading onClose={() => {}} />)

    expect(screen.getByTestId('content-group-totals')).toHaveTextContent('874')
    expect(screen.getByTestId('content-group-loading')).toBeInTheDocument()
    expect(screen.queryByTestId('content-score')).toBeNull()
  })
})
