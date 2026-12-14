import { fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/utils'
import { LiveSearch } from './LiveSearch'
import { fetchLiveProfile, fetchLiveSources, searchLive } from './api'

vi.mock('./api', async (original) => ({ ...(await original<typeof import('./api')>()), fetchLiveSources: vi.fn(), searchLive: vi.fn(), fetchLiveProfile: vi.fn() }))

const creator = { platform: 'tiktok' as const, handle: 'sara', name: 'Sara', avatar_url: null, url: null, bio: null, country: 'SA', followers: 5000, posts_count: null, likes: null, median_views: null, engagement_rate: null }

describe('LiveSearch', () => {
  beforeEach(() => {
    vi.mocked(fetchLiveSources).mockResolvedValue([{ platform: 'snapchat', state: 'needs_keys' }, { platform: 'tiktok', state: 'ready' }])
    vi.mocked(searchLive).mockResolvedValue({ creators: [creator], next: null })
  })

  it('asks the platform only when told to, and opens what it found', async () => {
    const go = vi.fn()
    renderWithProviders(<LiveSearch ar={false} canManage go={go} platform={null} handle={null} />, { locale: 'en' })

    fireEvent.click(await screen.findByRole('button', { name: /^Search$/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Sara' }))

    expect(searchLive).toHaveBeenCalledTimes(1)
    expect(go).toHaveBeenCalledWith({ view: 'live', platform: 'tiktok', handle: 'sara' })
  })

  it('says what a platform still needs', async () => {
    renderWithProviders(<LiveSearch ar={false} canManage go={vi.fn()} platform="snapchat" handle={null} />, { locale: 'en' })

    await waitFor(() => expect(screen.getByTestId('live-setup')).toHaveTextContent('Enter the app keys'))
  })

  it('draws a profile and leaves out a figure the platform did not give', async () => {
    vi.mocked(fetchLiveProfile).mockResolvedValue({ ...creator, posts: [], audience: [] })
    renderWithProviders(<LiveSearch ar={false} canManage go={vi.fn()} platform="tiktok" handle="sara" />, { locale: 'en' })

    const profile = await screen.findByTestId('live-profile')
    expect(profile).toHaveTextContent('5.0K')
    expect(profile).not.toHaveTextContent('Median views')
    expect(screen.getByRole('button', { name: 'Add to roster' })).toBeInTheDocument()
  })
})
