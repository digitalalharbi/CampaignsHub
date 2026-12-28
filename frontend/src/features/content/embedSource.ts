/** MEDIA-PLATFORM-EMBED-001 — the platform embed players the server may name, and how one is started. */

/** X-POST-EMBED-001 — X's own embedded post, the page its widgets load. Not a player: it draws the post, picture included. */
export const X_POST_HOST = 'https://platform.twitter.com/embed/Tweet.html?id='

export const EMBED_HOSTS = ['https://www.tiktok.com/player/v1/', 'https://www.youtube-nocookie.com/embed/', X_POST_HOST]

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

/** Whether this address is an X post rather than a film player. */
export function isXPost(url: string | null | undefined): url is string {
  return typeof url === 'string' && url.startsWith(X_POST_HOST)
}

/** The X post in the reader's language and theme, without the thread above it and without X personalising from the visit. */
export function xPostSource(url: string, locale: string, theme: string): string {
  const next = new URL(url)
  next.searchParams.set('lang', locale === 'ar' ? 'ar' : 'en')
  next.searchParams.set('theme', theme === 'dark' ? 'dark' : 'light')
  next.searchParams.set('hideThread', 'true')
  next.searchParams.set('dnt', 'true')

  return next.toString()
}
