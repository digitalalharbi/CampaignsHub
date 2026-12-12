/** MEDIA-PLATFORM-EMBED-001 — the platform embed players the server may name, and how one is started. */

export const EMBED_HOSTS = ['https://www.tiktok.com/player/v1/', 'https://www.youtube-nocookie.com/embed/']

/** The embed address when it is one of the platform players the server writes, or null. */
export function embedSource(url: string | null | undefined): string | null {
  if (typeof url !== 'string') return null

  return EMBED_HOSTS.some((host) => url.startsWith(host)) ? url : null
}

/** The address with the autoplay switch both players read set explicitly (TikTok plays by default otherwise). */
export function withAutoplay(url: string, autoplay: boolean): string {
  const next = new URL(url)
  next.searchParams.set('autoplay', autoplay ? '1' : '0')

  return next.toString()
}
