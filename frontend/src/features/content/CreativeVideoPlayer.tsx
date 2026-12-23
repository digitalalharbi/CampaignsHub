import { useCallback, useEffect, useRef, useState } from 'react'
import { Maximize2, Pause, Play, Volume2, VolumeX } from 'lucide-react'
import { aspectClass } from './adPreview'
import { formatClock } from './format'
import { useUi } from '@/stores/ui'
import { VideoPoster } from './VideoPoster'
import { PlatformEmbed } from './PlatformEmbed'
import { embedSource } from './embedSource'
import { ChoiceSelect } from '@/components/ui/Select'
import { Num } from '@/components/ui/Num'

/**
 * §15.4 — a video player, rather than a thumbnail with a play icon on it.
 *
 * ## Nothing plays until somebody asks
 *
 * `preload="metadata"` and no autoplay, ever. A library page is a grid of many videos; letting them
 * preload their streams turns opening a page into tens of megabytes on a phone, and letting them
 * autoplay turns it into tens of megabytes and a wall of noise. Metadata is enough to know the
 * duration and show the poster, which is all the card needs before a click.
 *
 * ## It stops when you look away
 *
 * `src` is attached only once the viewer presses play (`armed`), and the effect below pauses and
 * detaches on unmount and whenever the source changes. Without that, arrowing from one creative to
 * the next in the viewer leaves the previous video playing audio over the new one — §15.4 asks for
 * «إيقاف الفيديو عند الانتقال» and this is where it is enforced, not by a caller remembering to.
 *
 * ## Keyboard, and the reason for the guard
 *
 * Space/K toggle, arrows seek, M mutes, F is fullscreen — the shortcuts anybody who has used a video
 * player already knows. They are bound to the PLAYER, not the document: a global handler would eat
 * the space bar in the search box beside it, and swallow the arrow keys the viewer uses to move
 * between creatives.
 */

const SPEEDS = [0.5, 1, 1.5, 2]

const COPY = {
  ar: {
    play: 'تشغيل',
    pause: 'إيقاف مؤقت',
    mute: 'كتم الصوت',
    unmute: 'إلغاء الكتم',
    fullscreen: 'ملء الشاشة',
    speed: 'سرعة التشغيل',
    seek: 'موضع التشغيل',
    volume: 'مستوى الصوت',
    player: 'مشغل الفيديو',
    failed: 'تعذّر تشغيل الفيديو الآن',
  },
  en: {
    play: 'Play',
    pause: 'Pause',
    mute: 'Mute',
    unmute: 'Unmute',
    fullscreen: 'Fullscreen',
    speed: 'Playback speed',
    seek: 'Seek',
    volume: 'Volume',
    player: 'Video player',
    failed: 'The video cannot be played right now',
  },
}

export function CreativeVideoPlayer({
  src,
  poster,
  durationHint,
  aspect = null,
  bound = 'viewport',
  className = '',
  onMeasured,
  embedUrl = null,
}: {
  src: string
  /**
   * MEDIA-PLATFORM-EMBED-001 — the platform's own player for the same post. A film that will not play (the platform
   * refused a fresh link) hands over to it, already playing, instead of leaving a black box.
   */
  embedUrl?: string | null
  poster?: string | null
  /** The platform's own reported duration, shown before the file has loaded its metadata. */
  durationHint?: number | null
  /**
   * CONTENT-PREVIEW-SHAPES-001 — the frame the ad actually ran in.
   *
   * The player was `aspect-video` for everything. A 9:16 story — the shape most of this product's
   * video is bought in — was therefore drawn in a landscape box: measured on a live story creative,
   * 768×432 for an asset the API reports as `vertical`, so the film the client paid for appeared as
   * a letterboxed sliver with black either side. The poster beside it had been reading the shape
   * from `aspectClass()` all along; the player simply never asked.
   *
   * Null keeps the old landscape frame, which is the right default for an unknown shape and for
   * every caller that has nothing better to say.
   */
  aspect?: 'vertical' | 'square' | 'horizontal' | null
  /**
   * CREATIVE-PREVIEW-POPUP-001 — who decides how tall the film may be.
   *
   * `viewport` is the standing behaviour: the caps below are read against the window, which is
   * right on a page where the player is the tallest thing present. In the review dialog the film
   * shares a fixed stage with the figures and the trend, and a window-sized cap overflowed it —
   * a 9:16 capped at 70vh inside a 58vh stage, and `aspect-video w-full` measured 769x432 in a
   * 418px one. `container` hands the ceiling to whatever box the caller supplies, so the frame
   * is bounded on BOTH axes and no shape can spill or be clipped by the stage's overflow.
   */
  bound?: 'viewport' | 'container'
  className?: string
  /** The film's own size once its metadata is read — for a stage whose provider never stated one. */
  onMeasured?: (width: number, height: number) => void
}) {
  const { locale } = useUi()
  const t = COPY[locale === 'ar' ? 'ar' : 'en']

  const videoRef = useRef<HTMLVideoElement>(null)
  const shellRef = useRef<HTMLDivElement>(null)

  const [armed, setArmed] = useState(false)
  const [firstFrameFailed, setFirstFrameFailed] = useState(false)
  useEffect(() => setFirstFrameFailed(false), [src])
  // MEDIA-FILM-FRESH-001 — the film the reader asked for would not load.
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [src])
  const [playing, setPlaying] = useState(false)
  const [muted, setMuted] = useState(false)
  const [volume, setVolume] = useState(1)
  const [speed, setSpeed] = useState(1)
  const [current, setCurrent] = useState(0)
  const [duration, setDuration] = useState(durationHint ?? 0)

  /*
   * Pause and detach whenever the source changes or the player unmounts.
   *
   * Returning to `armed = false` is deliberate: the next creative starts from its poster, in the
   * same state this one did, rather than inheriting a half-played timeline from the last video.
   */
  useEffect(() => {
    const video = videoRef.current

    return () => {
      if (video) {
        video.pause()
        video.removeAttribute('src')
        video.load()
      }
      setArmed(false)
      setPlaying(false)
      setCurrent(0)
    }
  }, [src])

  const toggle = useCallback(() => {
    const video = videoRef.current
    if (!video) return

    if (!armed) {
      setArmed(true)
      return
    }

    if (video.paused) void Promise.resolve(video.play()).catch(() => setPlaying(false))
    else video.pause()
  }, [armed])

  const seekBy = useCallback((delta: number) => {
    const video = videoRef.current
    if (!video || !Number.isFinite(video.duration)) return
    video.currentTime = Math.min(Math.max(video.currentTime + delta, 0), video.duration)
  }, [])

  /*
   * Once armed, start playing — the click that armed it WAS the request to play, and requiring a
   * second click to actually start reads as a broken button.
   *
   * `play()` is wrapped rather than awaited directly: it returns a Promise in modern browsers and
   * `undefined` in older ones (and in jsdom), so calling `.catch` on the result throws a TypeError
   * and takes the whole player down with it. `Promise.resolve` normalises both. The rejection it
   * catches is the ordinary one — a browser refusing to play un-muted media without a gesture it
   * recognises — and the right response is to show the play control again, not to raise an error.
   */
  useEffect(() => {
    if (!armed) return
    const video = videoRef.current
    if (video) void Promise.resolve(video.play()).catch(() => setPlaying(false))
  }, [armed])

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const keys = [' ', 'k', 'K', 'ArrowRight', 'ArrowLeft', 'm', 'M', 'f', 'F']
    if (!keys.includes(event.key)) return

    // Only once we know we handle it: a blanket `preventDefault` here would stop the viewer's own
    // arrow-key navigation between creatives from ever running.
    event.preventDefault()
    event.stopPropagation()

    if (event.key === ' ' || event.key.toLowerCase() === 'k') toggle()
    if (event.key === 'ArrowRight') seekBy(5)
    if (event.key === 'ArrowLeft') seekBy(-5)
    if (event.key.toLowerCase() === 'm') {
      const video = videoRef.current
      if (video) {
        video.muted = !video.muted
        setMuted(video.muted)
      }
    }
    if (event.key.toLowerCase() === 'f') void shellRef.current?.requestFullscreen?.()
  }

  const progress = duration > 0 ? (current / duration) * 100 : 0

  const embed = embedSource(embedUrl)
  if (failed && embed) {
    return <PlatformEmbed src={embed} poster={null} aspect={aspect} autoplay className={className} />
  }
  if (failed) {
    return (
      <div data-testid="video-player-failed" className={`relative flex items-center justify-center overflow-hidden rounded-lg bg-black ${className}`}>
        {poster && <img src={poster} alt="" className="max-h-full max-w-full object-contain opacity-60" />}
        <p className="absolute inset-x-0 bottom-3 text-center text-xs font-medium text-white">{t.failed}</p>
      </div>
    )
  }

  return (
    <div
      ref={shellRef}
      role="group"
      aria-label={t.player}
      tabIndex={0}
      onKeyDown={onKeyDown}
      className={`relative overflow-hidden rounded-lg bg-black focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${className}`}
    >
      <video
        ref={videoRef}
        // Attached only after the viewer asks: an unarmed player holds no `src`, so it opens no
        // connection and downloads nothing at all.
        src={armed ? src : undefined}
        poster={poster ?? undefined}
        preload="metadata"
        playsInline
        // The platform's own controls on touch: a hand-built scrubber is worse than the native one
        // at the size a thumb actually is, and fullscreen on iOS is only reliable through them.
        controls={armed}
        controlsList="nodownload"
        /*
         * A vertical film is capped by the VIEWPORT, the way the still beside it already was.
         *
         * Honouring 9:16 at full width made the frame taller than the window: 768px wide came out
         * 1,365px tall on the detail page, so the reader met a black column and had to scroll to
         * find the controls. The image branch had solved this with `max-h-[60vh]`; the player had
         * no cap because a landscape frame never needed one. Height leads for a vertical asset and
         * the aspect ratio computes the width, which keeps the shape exact while it fits.
         */
        className={
          bound === 'container'
            ? // The stage IS the box, so the frame is measured against it on both axes and the file's
              // OWN shape fills it — truer than an aspect bucket, which only knows three shapes and
              // guesses landscape whenever the platform reported nothing.
              'bg-black h-full w-full object-contain'
            : `bg-black ${aspectClass(aspect) ?? 'aspect-video'} ${
                aspect === 'vertical' ? 'mx-auto max-h-[70vh] w-auto' : 'w-full'
              }`
        }
        onError={() => {
          if (armed) setFailed(true)
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          setDuration(e.currentTarget.duration)
          if (e.currentTarget.videoWidth > 0 && e.currentTarget.videoHeight > 0) onMeasured?.(e.currentTarget.videoWidth, e.currentTarget.videoHeight)
          e.currentTarget.playbackRate = speed
          e.currentTarget.volume = volume
        }}
        onVolumeChange={(e) => {
          setMuted(e.currentTarget.muted)
          setVolume(e.currentTarget.volume)
        }}
      />

      {/*
        CREATIVE-VIEWER-FORMATS-001 — a film with no still is not a black box before it plays.

        The viewer drew `<video>` with no source until Play, and with no `poster` there was nothing
        to paint: a Snapchat top snap or a collection's film hero opened as a black rectangle under a
        play button (measured on the live link, «May 11 … AD9»). Its own first frame is the cover —
        the same metadata-only frame the content grid draws — laid under the play button, and gone
        the moment the reader plays. A browser that cannot decode it leaves the black box it had.
      */}
      {!armed && !poster && !firstFrameFailed && (
        <VideoPoster
          src={src}
          testid="video-player-first-frame"
          cover="video-first-frame"
          onUnavailable={() => setFirstFrameFailed(true)}
          className="absolute inset-0 h-full w-full bg-black object-contain"
        />
      )}

      {!armed && (
        <button
          type="button"
          onClick={toggle}
          aria-label={t.play}
          className="absolute inset-0 flex items-center justify-center bg-black/30 transition hover:bg-black/40"
        >
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-white/90 text-slate-900 shadow-lg">
            <Play className="h-7 w-7 translate-x-0.5" aria-hidden />
          </span>
        </button>
      )}

      {armed && (
        <div className="flex flex-wrap items-center gap-2 bg-slate-900 px-3 py-2 text-xs text-white">
          <button type="button" onClick={toggle} aria-label={playing ? t.pause : t.play} className="p-1">
            {playing ? <Pause className="h-4 w-4" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}
          </button>

          {/* Latin digits, in both languages — the contract's rule, and the only way a duration
              beside an English metric name reads as one sentence. */}
          <Num className="tabular-nums">
            {formatClock(current)} / {formatClock(duration)}
          </Num>

          <label className="flex min-w-24 flex-1 items-center gap-2">
            <span className="sr-only">{t.seek}</span>
            <input
              type="range"
              min={0}
              max={100}
              value={Number.isFinite(progress) ? progress : 0}
              onChange={(e) => {
                const video = videoRef.current
                if (video && Number.isFinite(video.duration)) {
                  video.currentTime = (Number(e.target.value) / 100) * video.duration
                }
              }}
              className="w-full accent-primary"
            />
          </label>

          <button
            type="button"
            aria-label={muted ? t.unmute : t.mute}
            onClick={() => {
              const video = videoRef.current
              if (video) {
                video.muted = !video.muted
                setMuted(video.muted)
              }
            }}
            className="p-1"
          >
            {muted ? <VolumeX className="h-4 w-4" aria-hidden /> : <Volume2 className="h-4 w-4" aria-hidden />}
          </button>

          <label className="flex items-center gap-1">
            <span className="sr-only">{t.volume}</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              onChange={(e) => {
                const video = videoRef.current
                if (video) {
                  video.volume = Number(e.target.value)
                  video.muted = Number(e.target.value) === 0
                }
              }}
              className="w-16 accent-primary"
            />
          </label>

          <label className="flex items-center gap-1">
            <span className="sr-only">{t.speed}</span>
            <ChoiceSelect
              value={speed}
              onChange={(e) => {
                const rate = Number(e.target.value)
                setSpeed(rate)
                const video = videoRef.current
                if (video) video.playbackRate = rate
              }}
              className="rounded bg-slate-800 px-1 py-0.5 text-white"
              dir="ltr"
            >
              {SPEEDS.map((rate) => (
                <option key={rate} value={rate}>
                  {rate}×
                </option>
              ))}
            </ChoiceSelect>
          </label>

          <button
            type="button"
            aria-label={t.fullscreen}
            onClick={() => void shellRef.current?.requestFullscreen?.()}
            className="p-1"
          >
            <Maximize2 className="h-4 w-4" aria-hidden />
          </button>
        </div>
      )}
    </div>
  )
}
