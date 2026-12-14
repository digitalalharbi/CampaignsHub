/**
 * CONTENT-COVER-001 — Owner 2026-12-14: «the card must show the video's cover or the picture».
 *
 * Our own picture where we hold one; otherwise the platform's own player, which draws the cover itself. The player is inert
 * on a card (no pointer, no tab stop) so the card's own tap opens it large. With neither, the caller's placeholder.
 */
export function Cover({ still, embed, children }: { still: string | null; embed?: string | null; children: React.ReactNode }) {
  if (still) return <img src={still} alt="" loading="lazy" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover" />
  if (embed) {
    return (
      <iframe src={embed} title="" aria-hidden tabIndex={-1} loading="lazy" scrolling="no" data-testid="cover-player"
        sandbox="allow-scripts allow-same-origin" referrerPolicy="strict-origin-when-cross-origin"
        className="pointer-events-none absolute inset-0 h-full w-full border-0" />
    )
  }

  return <>{children}</>
}
