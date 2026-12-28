import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useUi } from '@/stores/ui'
import { xPostSource } from './embedSource'

/** The width X lays a post out at. The tile draws it at this size and scales it down, so the picture is in view. */
const POST_WIDTH = 550

/** Below this the post cannot be read: a list thumbnail keeps the ad's own words. */
const MIN_TILE = 120

/**
 * X-POST-EMBED-001 — an X post as a card's cover, for a post whose picture X hands to nobody.
 *
 * X's own embedded post is drawn, whole and unaltered, scaled to the tile. The ad's words stay under it until X has answered,
 * so a slow or refused frame never leaves an empty box. It is a picture here: the card keeps the press.
 */
export function XPostTile({ src, className, fallback, testid }: { src: string; className: string; fallback: ReactNode; testid?: string }) {
  const locale = useUi((s) => s.locale)
  const theme = useUi((s) => s.theme)
  const box = useRef<HTMLSpanElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [loaded, setLoaded] = useState(false)

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => setSize((was) => (was.width === el.clientWidth && was.height === el.clientHeight ? was : { width: el.clientWidth, height: el.clientHeight }))
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(el)

    return () => observer.disconnect()
  }, [])

  const scale = size.width / POST_WIDTH

  return (
    <span ref={box} data-testid={testid} data-cover="x-post" className={`relative block overflow-hidden rounded-lg ${className}`}>
      <span className="absolute inset-0 block">{fallback}</span>
      {size.width >= MIN_TILE && (
        <iframe
          data-testid="x-post-tile"
          src={xPostSource(src, locale, theme)}
          title={locale === 'ar' ? 'منشور إكس' : 'X post'}
          aria-hidden
          tabIndex={-1}
          loading="lazy"
          referrerPolicy="strict-origin-when-cross-origin"
          onLoad={() => setLoaded(true)}
          className={`pointer-events-none absolute left-0 top-0 max-w-none origin-top-left border-0 bg-surface transition-opacity ${loaded ? 'opacity-100' : 'opacity-0'}`}
          style={{ width: POST_WIDTH, height: Math.ceil(size.height / scale), transform: `scale(${scale})`, colorScheme: 'normal' }}
        />
      )}
    </span>
  )
}
