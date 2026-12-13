import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SocialSources } from './SocialSources'
import * as api from './api'
import * as influencers from '@/features/influencers/api'
import * as leave from './externalRedirect'

const platform = (over: Partial<api.SocialPlatform>): api.SocialPlatform => ({
  key: 'youtube', label: 'YouTube', label_ar: 'يوتيوب', available: true, linked: 0, needs_reconnect: false, connections: [], ...over,
})

const profile: api.SocialProfile = {
  id: 'p1', provider: 'youtube', handle: 'chan', name: 'Channel', avatar_url: null, url: null, followers: null,
  followers_change: null, posts_count: 2, influencer_id: null, connected: true, last_synced_at: null, last_error: null,
}

function mount() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/agency/integrations']}><SocialSources projectId="pr" ar /></MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('SOCIAL-ACCOUNTS-001 — the project’s social accounts', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.spyOn(influencers, 'fetchRoster').mockResolvedValue({ influencers: [], meta: { total: 0, page: 1, per_page: 25 }, can_manage: false })
    vi.spyOn(api, 'fetchSocial').mockResolvedValue({
      platforms: [platform({ linked: 1, connections: [{ id: 'c1', status: 'connected', last_error: null }] }), platform({ key: 'instagram_profile', available: false })],
      profiles: [profile],
    })
  })

  it('offers only a configured platform, and leaves for its consent screen', async () => {
    const start = vi.spyOn(api, 'startSocialLink').mockResolvedValue({ authorization_url: 'https://example.test/consent' })
    const go = vi.spyOn(leave, 'externalRedirect').mockImplementation(() => undefined)
    mount()

    expect(await screen.findByTestId('social-unavailable-instagram_profile')).toHaveTextContent('غير متاح')
    expect(screen.queryByTestId('social-link-instagram_profile')).toBeNull()
    fireEvent.click(screen.getByTestId('social-link-youtube'))

    await waitFor(() => expect(go).toHaveBeenCalledWith('https://example.test/consent'))
    expect(start).toHaveBeenCalledWith('pr', 'youtube', 'agency')
  })

  it('says a follower count the platform did not give as absent, and reads content on demand', async () => {
    const posts = vi.spyOn(api, 'fetchSocialPosts').mockResolvedValue([
      { id: 'x', kind: 'video', caption: 'First', url: null, thumbnail_url: null, published_at: null, views: 50, reach: null, likes: 4, comments: null, shares: null, saves: null },
    ])
    mount()

    const card = await screen.findByTestId('social-profile-p1')
    expect(card).toHaveTextContent('المتابعون: —')
    expect(posts).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('social-posts-p1'))

    expect(await screen.findByText('مشاهدات 50 · إعجابات 4')).toBeInTheDocument()
    expect(screen.queryByTestId('social-creator-p1')).toBeNull()
  })
})
