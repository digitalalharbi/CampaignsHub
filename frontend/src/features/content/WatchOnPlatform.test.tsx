import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { WatchOnPlatform } from './WatchOnPlatform'

describe('WatchOnPlatform — META-WATCH-ON-PLATFORM-001', () => {
  it('offers one link in a new tab when the ad has no film of our own', () => {
    render(<WatchOnPlatform preview={{ watch_url: 'https://fb.me/abc' }} ar hasFilm={false} />)
    const a = screen.getByTestId('watch-on-platform')
    expect(a).toHaveAttribute('href', 'https://fb.me/abc')
    expect(a).toHaveAttribute('target', '_blank')
    expect(a).toHaveAttribute('rel', 'noopener noreferrer')
    expect(a).toHaveTextContent('شاهد الإعلان على ميتا')
  })

  it('draws nothing without a link, or when we already play the film', () => {
    const { rerender } = render(<WatchOnPlatform preview={{ watch_url: null }} ar={false} hasFilm={false} />)
    expect(screen.queryByTestId('watch-on-platform')).toBeNull()
    rerender(<WatchOnPlatform preview={{ watch_url: 'https://fb.me/abc' }} ar={false} hasFilm />)
    expect(screen.queryByTestId('watch-on-platform')).toBeNull()
    rerender(<WatchOnPlatform preview={undefined} ar={false} hasFilm={false} />)
    expect(screen.queryByTestId('watch-on-platform')).toBeNull()
  })
})
