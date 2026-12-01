import { describe, expect, it } from 'vitest'
import { sizedCover } from './sizedCover'

describe('sizedCover (COVER-THUMB-001)', () => {
  it('asks our own cached cover for a card-sized copy', () => {
    expect(sizedCover('/media/covers/80/80bd.png', 640)).toBe('/media/covers/80/80bd.png?w=640')
  })

  it('leaves every other source as it is', () => {
    expect(sizedCover('https://scontent.example/x.jpg', 640)).toBe('https://scontent.example/x.jpg')
    expect(sizedCover('data:image/png;base64,AAAA', 640)).toBe('data:image/png;base64,AAAA')
    expect(sizedCover('/demo/creative-sample.jpg', 640)).toBe('/demo/creative-sample.jpg')
    expect(sizedCover('/media/covers/80/80bd.png?w=320', 640)).toBe('/media/covers/80/80bd.png?w=320')
  })
})
