import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { CreativeCard } from '@/features/content/api'
import { ContentGallery, type GalleryItem } from './ContentGallery'

vi.mock('@/features/content/AdPoster', () => ({ AdPoster: ({ name }: { name: string }) => <span>{`poster:${name}`}</span> }))

const item = (id: string, name: string, spend: number, clicks: number): GalleryItem => ({
  card: { id, name, provider: 'snapchat', campaign_name: 'Camp', preview: null } as unknown as CreativeCard,
  spend: { value: spend, text: `$${spend}` },
  impressions: { value: spend * 10, text: `${spend * 10}` },
  clicks: { value: clicks, text: `${clicks}` },
  ctr: { value: clicks / 100, text: `${clicks}%` },
})

const items = [item('a', 'Alpha', 10, 90), item('b', 'Beta', 50, 5), item('c', 'Gamma', 30, 40)]

const order = () => screen.getAllByTestId(/^gallery-card-/).map((el) => el.getAttribute('data-testid'))

describe('ContentGallery', () => {
  it('orders by spend first and re-orders by the chosen figure', () => {
    render(<ContentGallery items={items} ar={false} view="gallery" onView={() => undefined} onOpen={() => undefined} />)
    expect(order()).toEqual(['gallery-card-b', 'gallery-card-c', 'gallery-card-a'])

    fireEvent.click(screen.getByRole('button', { name: 'Clicks' }))
    expect(order()).toEqual(['gallery-card-a', 'gallery-card-c', 'gallery-card-b'])
  })

  it('searches by name and opens the card that is pressed', () => {
    const onOpen = vi.fn()
    render(<ContentGallery items={items} ar={false} view="gallery" onView={() => undefined} onOpen={onOpen} />)

    fireEvent.change(screen.getByLabelText('Search content'), { target: { value: 'gam' } })
    expect(order()).toEqual(['gallery-card-c'])

    fireEvent.click(screen.getByTestId('gallery-card-c'))
    expect(onOpen).toHaveBeenCalledWith(items[2].card)
  })

  it('draws no gallery in table view', () => {
    render(<ContentGallery items={items} ar={false} view="table" onView={() => undefined} onOpen={() => undefined} />)
    expect(screen.queryByTestId('content-gallery')).toBeNull()
  })
})
