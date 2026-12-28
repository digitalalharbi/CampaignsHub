import { useState } from 'react'
import { Play } from 'lucide-react'
import { useUi } from '@/stores/ui'
import { EMBED_HOSTS, isXPost, withAutoplay, xPostSource } from './embedSource'

/**
 * MEDIA-PLATFORM-EMBED-001 — the platform's own player, for a film that lives as a public post.
 *
 * A TikTok Spark ad runs an organic post and a Google video ad is a YouTube video: neither platform hands this product a
 * file it can always hold, so the server names the platform's official embed player (`preview.embed_url`) and it is played
 * here. Only the hosts the server writes are accepted; anything else draws nothing.
 *
 * Like the film player, nothing loads before somebody asks: with a cover, the cover and a play button are drawn and the
 * platform's frame is mounted on the click, already playing. Without a cover the frame is mounted at once, not playing,
 * so the platform draws its own cover.
 */

/** A TikTok post is a story; a YouTube video keeps its own landscape frame unless the ad said otherwise. */
function isPortrait(url: string, aspect: 'vertical' | 'square' | 'horizontal' | null | undefined): boolean {
  if (aspect === 'vertical') return true
  if (aspect === 'horizontal' || aspect === 'square') return false

  return url.startsWith(EMBED_HOSTS[0])
}

export function PlatformEmbed({
  src,
  poster = null,
  aspect = null,
  autoplay = false,
  title,
  className = '',
}: {
  src: string
  poster?: string | null
  aspect?: 'vertical' | 'square' | 'horizontal' | null
  /** Mount the platform's frame at once and playing — the reader already pressed play on a film that failed. */
  autoplay?: boolean
  title?: string
  className?: string
}) {
  const { locale, theme } = useUi()
  const ar = locale === 'ar'
  const [armed, setArmed] = useState(autoplay || !poster)
  const portrait = isPortrait(src, aspect)
  const frame = portrait ? 'h-full max-h-full aspect-[9/16] max-w-full' : 'w-full max-w-full aspect-video max-h-full'

  // X-POST-EMBED-001 — a post, not a film: nothing to press, no black stage, and its own height to scroll.
  if (isXPost(src)) {
    return (
      <div className={`flex h-full w-full items-center justify-center ${className}`}>
        <iframe
          data-testid="platform-embed"
          src={xPostSource(src, locale, theme)}
          title={title ?? (ar ? 'منشور إكس' : 'X post')}
          allow="encrypted-media; fullscreen; picture-in-picture"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          className="h-full w-full max-w-[550px] rounded-lg border-0"
          style={{ colorScheme: 'normal' }}
        />
      </div>
    )
  }

  if (!armed && poster) {
    return (
      <button
        type="button"
        data-testid="platform-embed-cover"
        onClick={() => setArmed(true)}
        aria-label={ar ? 'تشغيل' : 'Play'}
        className={`relative flex h-full w-full items-center justify-center overflow-hidden rounded-lg bg-black ${className}`}
      >
        <img src={poster} alt="" className="max-h-full max-w-full object-contain" />
        <span className="absolute inset-0 flex items-center justify-center bg-black/30 transition hover:bg-black/40">
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-white/90 text-slate-900">
            <Play className="h-7 w-7 translate-x-0.5" aria-hidden />
          </span>
        </span>
      </button>
    )
  }

  return (
    <div className={`flex h-full w-full items-center justify-center ${className}`}>
      <iframe
        data-testid="platform-embed"
        src={withAutoplay(src, autoplay || Boolean(poster))}
        title={title ?? (ar ? 'مشغّل المنصة' : 'Platform player')}
        allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        loading="lazy"
        className={`rounded-lg border-0 bg-black ${frame}`}
      />
    </div>
  )
}
