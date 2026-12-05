import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { PlatformEmbed } from './PlatformEmbed'
import { CreativeVideoPlayer } from './CreativeVideoPlayer'
import { embedSource, withAutoplay } from './platformEmbed'

const TIKTOK = 'https://www.tiktok.com/player/v1/7432158890123456789'
const YOUTUBE = 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'

describe('MEDIA-PLATFORM-EMBED-001 — the platform plays the post itself', () => {
  it('accepts only the two platform players the server writes', () => {
    expect(embedSource(TIKTOK)).toBe(TIKTOK)
    expect(embedSource(YOUTUBE)).toBe(YOUTUBE)
    expect(embedSource('https://evil.example/player/v1/1')).toBeNull()
    expect(embedSource('javascript:alert(1)')).toBeNull()
    expect(embedSource(null)).toBeNull()
  })

  it('states autoplay explicitly, because TikTok plays by default otherwise', () => {
    expect(withAutoplay(TIKTOK, false)).toBe(`${TIKTOK}?autoplay=0`)
    expect(withAutoplay(TIKTOK, true)).toBe(`${TIKTOK}?autoplay=1`)
  })

  it('with a cover, loads nothing until play, then mounts the player already playing', () => {
    render(<PlatformEmbed src={TIKTOK} poster="/media/covers/ab/cover.jpg" />)
    expect(screen.queryByTestId('platform-embed')).toBeNull()

    fireEvent.click(screen.getByTestId('platform-embed-cover'))

    expect(screen.getByTestId('platform-embed')).toHaveAttribute('src', `${TIKTOK}?autoplay=1`)
  })

  it('without a cover, mounts the player at once so the platform draws its own cover, not playing', () => {
    render(<PlatformEmbed src={YOUTUBE} />)
    expect(screen.getByTestId('platform-embed')).toHaveAttribute('src', `${YOUTUBE}?autoplay=0`)
  })
})

describe('MEDIA-FILM-FRESH-001 — a film that will not play is never left as a black box', () => {
  it('hands over to the platform player, already playing, when our film fails', () => {
    const { container } = render(<CreativeVideoPlayer src="/api/v1/media/films/abc" poster="/media/covers/ab/c.jpg" embedUrl={TIKTOK} />)
    fireEvent.click(screen.getByRole('button', { name: /play|تشغيل/i }))
    fireEvent.error(container.querySelector('video') as HTMLVideoElement)

    expect(screen.getByTestId('platform-embed')).toHaveAttribute('src', `${TIKTOK}?autoplay=1`)
  })

  it('says it cannot be played, over its cover, when the platform has no player for it', () => {
    const { container } = render(<CreativeVideoPlayer src="/api/v1/media/films/abc" poster="/media/covers/ab/c.jpg" />)
    fireEvent.click(screen.getByRole('button', { name: /play|تشغيل/i }))
    fireEvent.error(container.querySelector('video') as HTMLVideoElement)

    expect(screen.getByTestId('video-player-failed')).toBeInTheDocument()
    expect(screen.queryByTestId('platform-embed')).toBeNull()
  })

  it('ignores an error before anybody pressed play (an unarmed player holds no source)', () => {
    const { container } = render(<CreativeVideoPlayer src="/api/v1/media/films/abc" poster="/media/covers/ab/c.jpg" embedUrl={TIKTOK} />)
    fireEvent.error(container.querySelector('video') as HTMLVideoElement)

    expect(screen.queryByTestId('platform-embed')).toBeNull()
    expect(screen.queryByTestId('video-player-failed')).toBeNull()
  })
})
