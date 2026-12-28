import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AdPoster } from './AdPoster'
import type { CreativePreview } from './api'
import { PlatformEmbed } from './PlatformEmbed'
import { CreativeVideoPlayer } from './CreativeVideoPlayer'
import { embedSource, withAutoplay } from './embedSource'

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

describe('X-POST-EMBED-001 — an X post X gives no picture for is drawn by X itself', () => {
  const POST = 'https://platform.twitter.com/embed/Tweet.html?id=2137319646659584201'
  const preview = {
    state: 'unavailable', kind: 'other', image_url: null, video_url: null, thumbnail_url: null, embed_url: POST,
    text: { headline: 'Tweet 2137319646659584201', body: 'احجز مكانك وخلك على الموعد!' },
  } as unknown as CreativePreview
  const width = (px: number) => vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(px)
  afterEach(() => vi.restoreAllMocks())

  it('is an address the server may name, and a look-alike is not', () => {
    expect(embedSource(POST)).toBe(POST)
    expect(embedSource('https://platform.twitter.com.evil.example/embed/Tweet.html?id=1')).toBeNull()
  })

  it('opens whole in the viewer, with no autoplay and no play button', () => {
    render(<PlatformEmbed src={POST} />)
    const src = new URL(screen.getByTestId('platform-embed').getAttribute('src') as string)
    expect(src.searchParams.get('id')).toBe('2137319646659584201')
    expect(src.searchParams.get('dnt')).toBe('true')
    expect(src.searchParams.has('autoplay')).toBe(false)
  })

  it('is the card cover, over the ad words, shown once X has answered', () => {
    width(275)
    render(<AdPoster preview={preview} name="Tweet" provider="x" forClient testid="p" />)
    const frame = screen.getByTestId('x-post-tile')
    expect(frame.className).toContain('opacity-0')
    expect(frame.style.transform).toBe('scale(0.5)')
    expect(screen.getByText('احجز مكانك وخلك على الموعد!')).toBeInTheDocument()

    fireEvent.load(frame)
    expect(frame.className).toContain('opacity-100')
  })

  it('leaves a small list thumbnail and a post with no address on their words', () => {
    width(48)
    const { unmount } = render(<AdPoster preview={preview} name="Tweet" provider="x" />)
    expect(screen.queryByTestId('x-post-tile')).toBeNull()
    unmount()

    width(275)
    render(<AdPoster preview={{ ...preview, embed_url: null }} name="Tweet" provider="x" />)
    expect(screen.queryByTestId('x-post-tile')).toBeNull()
  })
})
