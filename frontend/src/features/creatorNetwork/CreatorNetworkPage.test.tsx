import { fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CreatorNetworkPage } from './CreatorNetworkPage'
import * as api from './api'
import { number, parseCreators } from './csv'

const card: api.CreatorCard = {
  id: 'c1', name: 'Creator 1', handle: 'one', country: null, categories: [], avatar_url: null, platforms: ['snapchat'],
  partnership: null, followers: 1100000, views_28d: 20700000, returning_rate: null, stills: [], source: 'manual', updated_at: null, email: null, phone: null,
}

const mount = (route = '/influencers/network') => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[route]}><CreatorNetworkPage /></MemoryRouter>
  </QueryClientProvider>,
)

describe('CREATOR-NETWORK-001', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.spyOn(api, 'fetchSearches').mockResolvedValue([])
    vi.spyOn(api, 'fetchDiscover').mockResolvedValue({ total: 1, partnership: [], industries: [], content: [], popular: [card], can_manage: false })
  })

  it('draws a card with the figures it has and hides the one it lacks; an empty section is not drawn', async () => {
    mount()

    const drawn = await screen.findByTestId('cn-card-c1')
    expect(drawn).toHaveTextContent('1.1M')
    expect(drawn).toHaveTextContent('20.7M')
    expect(drawn).not.toHaveTextContent('%')
    expect(drawn).not.toHaveTextContent('تواصل')
    expect(screen.queryByText('مبدعون لديهم خبرة شراكات')).toBeNull()
    expect(screen.queryByTestId('cn-nav-import')).toBeNull()
  })

  it('searches by the platform pill the reader presses', async () => {
    const fetch = vi.spyOn(api, 'fetchCreators').mockResolvedValue({ creators: [], total: 0, next_page: null })
    mount('/influencers/network?view=search')

    fireEvent.click(await screen.findByRole('button', { name: 'تيك توك' }))

    expect(await screen.findByText('لا نتائج')).toBeInTheDocument()
    expect(fetch).toHaveBeenLastCalledWith({ platform: 'tiktok' }, 1)
  })

  it('runs an example search with exactly the filters it names', async () => {
    const fetch = vi.spyOn(api, 'fetchCreators').mockResolvedValue({ creators: [], total: 0, next_page: null })
    mount()

    fireEvent.click(await screen.findByRole('button', { name: /مبدعو تيك توك/ }))

    expect(await screen.findByText('لا نتائج')).toBeInTheDocument()
    expect(fetch).toHaveBeenLastCalledWith({ platform: 'tiktok', min_followers: 100000 }, 1)
  })

  it('reads a creators file written the way people write figures', () => {
    expect(number('1.1M')).toBe(1100000)
    expect(number('52.8%')).toBe(52.8)
    expect(number('abc')).toBeUndefined()

    const { rows, skipped } = parseCreators('الاسم,المعرف,المنصة,المتابعون\n"مبدع، 1",one,سناب,"21,200"\nبلا معرف,,tiktok,5')

    expect(rows).toEqual([{ name: 'مبدع، 1', handle: 'one', platform: 'snapchat', followers: 21200 }])
    expect(skipped).toBe(1)
  })
})
