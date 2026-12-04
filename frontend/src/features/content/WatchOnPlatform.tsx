import type { CreativePreview } from './api'

/**
 * META-WATCH-ON-PLATFORM-001 — «شاهد الإعلان على ميتا».
 *
 * Meta refuses the video nodes without a Page permission, so an ad whose film we cannot play still shows its
 * cover. The platform's own shareable preview is a page, not a file: it is offered as one link, opens in a new
 * tab, and is drawn only where there is no film of our own to play. No link, no button.
 */
export function WatchOnPlatform({ preview, ar, hasFilm }: { preview: Pick<CreativePreview, 'watch_url'> | null | undefined; ar: boolean; hasFilm: boolean }) {
  const href = preview?.watch_url ?? null
  if (!href || hasFilm) return null

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      data-testid="watch-on-platform"
      className="inline-flex items-center gap-1.5 self-start rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-fg hover:bg-surface-secondary"
    >
      <span aria-hidden>▶</span>
      {ar ? 'شاهد الإعلان على ميتا' : 'Watch the ad on Meta'}
    </a>
  )
}
