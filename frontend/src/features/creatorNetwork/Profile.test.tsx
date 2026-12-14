import { fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Profile } from './Profile'
import * as api from './api'

const detail: api.CreatorDetail = {
  creator: {
    id: 'c1', name: 'Creator 1', handle: 'one', country: null, categories: [], avatar_url: null, platforms: ['youtube'],
    partnership: null, followers: 2100000, views_28d: null, returning_rate: null, stills: [], source: 'connected', updated_at: null, email: null, phone: '+966500000000',
  },
  metrics: null,
  audience: { gender: { female: 60, male: 40 }, countries: { SA: 90 }, age_gender: { '18-24': { female: 60, male: 40 } } },
  follower_change: { percent: -1.5, days: 20 },
  accounts: [{
    id: 'a1', provider: 'youtube', handle: 'one', name: 'One', avatar_url: null, url: null, followers: 2100000, synced_at: null,
    posts: [
      { id: 'p1', caption: 'تجربتي #إعلان', url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', thumbnail_url: null, published_at: '2026-12-12T00:00:00Z', views: 16000, likes: 143, comments: 3, shares: 57, embed: 'https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ', ad: true },
      { id: 'p2', caption: 'يوميات', url: null, thumbnail_url: null, published_at: '2026-12-10T00:00:00Z', views: null, likes: 5, comments: null, shares: null },
    ],
  }],
  ads: [],
  work: [],
}

/** CREATOR-ANALYSIS-001 — one creator's page: the ads apart, and a popup that plays them with their figures. */
describe('creator analysis', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.spyOn(api, 'fetchCreator').mockResolvedValue(detail)
  })

  const open = () => render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Profile id="c1" ar canManage={false} onBack={() => undefined} />
    </QueryClientProvider>,
  )

  it('plays an advertisement in a popup with the figures it has, and offers to ask for its use', async () => {
    open()

    fireEvent.click((await screen.findByTestId('cn-ads')).querySelector('button')!)

    const popup = screen.getByTestId('content-popup')
    expect(popup.querySelector('iframe')).toHaveAttribute('src', 'https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ')
    expect(popup).toHaveTextContent('16.0K')
    expect(popup).toHaveTextContent('مشاهدة')
    expect(popup).not.toHaveTextContent('حفظ')
    expect(screen.getByTestId('request-use').getAttribute('href')).toContain('https://wa.me/966500000000?text=')

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByTestId('content-popup')).toBeNull()
  })

  it('judges a post against the same creator and says so in the card and the popup', async () => {
    vi.spyOn(api, 'fetchCreator').mockResolvedValue({
      ...detail,
      accounts: [{ ...detail.accounts[0], posts: [1, 2, 3].map((n) => ({ id: `q${n}`, caption: `post ${n}`, url: null, thumbnail_url: null, published_at: `2026-12-0${n}T00:00:00Z`, views: n * 1000, likes: 10 * n, comments: n, shares: n })) }],
    })
    open()

    const card = await screen.findByTestId('piece-q3')
    expect(card).toHaveTextContent('أعلى من معتاده')
    expect(screen.getByTestId('piece-q1')).toHaveTextContent('أقل من معتاده')
    // A line, bars and the funnel, from the same three posts.
    expect(screen.getByTestId('cn-charts').querySelector('polyline')).not.toBeNull()
    expect(screen.getByTestId('from-views')).toHaveTextContent('1.0%')
    fireEvent.click(card)
    expect(screen.getByTestId('content-popup')).toHaveTextContent('50 تعني معتاده')
  })

  it('shows the follower change and the audience it was given', async () => {
    open()

    expect(await screen.findByText('-1.5%')).toBeInTheDocument()
    expect(screen.getByTestId('cn-profile')).toHaveTextContent('خلال 20 يوم')
    expect(screen.getByTestId('cn-audience')).toHaveTextContent('المملكة العربية السعودية')
    expect(screen.getByTestId('cn-audience')).toHaveTextContent('العمر والجنس')
  })
})
