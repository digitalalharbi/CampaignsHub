import { useEffect, useRef } from 'react'
import { ChevronLeft, ChevronRight, ExternalLink, Send } from 'lucide-react'
import { BodyPortal } from '@/components/ui/BodyPortal'
import { localStill } from '@/features/content/providerMedia'
import { compact } from '@/features/influencers/compact'
import type { CreatorCard } from './api'
import { Funnel, ScoreCard, Tiles, ViewsChart, fromViews, percent } from './figures'
import { isNew } from './score'
import { AddToList, Contact, PlatformDot } from './parts'

export type StatKey = 'watch' | 'views' | 'likes' | 'comments' | 'shares' | 'saves' | 'reach' | 'impressions' | 'engagements' | 'clicks' | 'conversions'

/** One thing to watch: a creator's post, or work published with them. */
export interface Piece {
  id: string
  provider: string | null
  embed: string | null
  thumbnail: string | null
  url: string | null
  title: string | null
  brand: string | null
  ad: boolean
  published_at: string | null
  stats: Partial<Record<StatKey, number | null>>
}

const STATS: Array<[StatKey, string, string]> = [
  ['views', 'المشاهدات', 'Views'], ['impressions', 'الظهور', 'Impressions'], ['reach', 'الوصول', 'Reach'], ['likes', 'الإعجاب', 'Likes'],
  ['engagements', 'التفاعل', 'Engagements'], ['comments', 'التعليق', 'Comments'], ['shares', 'المشاركة', 'Shares'], ['saves', 'الحفظ', 'Saves'],
  ['clicks', 'النقرات', 'Clicks'], ['conversions', 'الطلبات', 'Conversions'],
]

export function ago(at: string | null, ar: boolean): string {
  if (!at) return ''
  const days = Math.round((new Date(at).getTime() - Date.now()) / 86_400_000)
  const say = new Intl.RelativeTimeFormat(ar ? 'ar-SA-u-nu-latn-ca-gregory' : 'en', { numeric: 'auto' })

  return Math.abs(days) < 45 ? say.format(days, 'day') : say.format(Math.round(days / 30), 'month')
}

/** The ask for permission to run it as an advertisement, written out for whichever way the creator can be reached. */
function requestLink(creator: CreatorCard, piece: Piece, ar: boolean): string | null {
  const phone = creator.phone?.replace(/[^\d]/g, '') ?? ''
  const text = `${ar ? 'السلام عليكم، نستأذنكم باستخدام هذا المحتوى في إعلان ممول' : 'Hello, may we use this content in a paid ad'}${piece.url ? `\n${piece.url}` : ''}`

  if (phone !== '') return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`
  if (creator.email) return `mailto:${creator.email}?subject=${encodeURIComponent(ar ? 'طلب استخدام محتوى' : 'Request to use content')}&body=${encodeURIComponent(text)}`

  return null
}

/** A campaign's published work carries delivery steps of its own; a post has its views and what came back. */
function funnelOf(piece: Piece, ar: boolean) {
  if (piece.stats.impressions == null) return fromViews([piece], ar)
  const steps = ([['impressions', 'الظهور', 'Impressions'], ['reach', 'الوصول', 'Reach'], ['engagements', 'التفاعل', 'Engagements'], ['clicks', 'النقرات', 'Clicks'], ['conversions', 'الطلبات', 'Conversions']] as Array<[StatKey, string, string]>)
    .filter(([k]) => piece.stats[k] != null)
  const first = piece.stats.impressions

  return steps.map(([k, nameAr, en], i) => {
    const value = piece.stats[k] as number
    const before = i === 0 ? null : (piece.stats[steps[i - 1][0]] as number)

    return { key: k as string, label: ar ? nameAr : en, value, share: before ? percent((value / before) * 100) : null, width: first ? Math.round(Math.sqrt(value / first) * 100) : 0 }
  })
}

/** The same panel an advertisement opens in: the content on top, playing, then what it did. */
export function ContentPopup({ pieces, at, all, creator, ar, canManage, onMove, onClose }: {
  pieces: Piece[]; at: number; all: Piece[]; creator: CreatorCard; ar: boolean; canManage: boolean; onMove: (at: number) => void; onClose: () => void
}) {
  const piece = pieces[at]
  const close = useRef<HTMLButtonElement>(null)

  useEffect(() => { close.current?.focus() }, [])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      // «Next» is where the reading goes: left in Arabic, right in English.
      if (e.key === (ar ? 'ArrowLeft' : 'ArrowRight') && at < pieces.length - 1) onMove(at + 1)
      if (e.key === (ar ? 'ArrowRight' : 'ArrowLeft') && at > 0) onMove(at - 1)
    }
    document.addEventListener('keydown', key)

    return () => document.removeEventListener('keydown', key)
  }, [ar, at, pieces.length, onMove, onClose])

  if (!piece) return null

  const still = localStill(piece.thumbnail)
  const request = requestLink(creator, piece, ar)
  const Prev = ar ? ChevronRight : ChevronLeft
  const Next = ar ? ChevronLeft : ChevronRight
  const tiles = STATS.filter(([k]) => piece.stats[k] != null).map(([k, nameAr, en]) => ({ key: k as string, label: ar ? nameAr : en, value: compact(piece.stats[k] as number) }))
  if (piece.stats.watch != null) tiles.push({ key: 'watch', label: ar ? 'مدة المشاهدة' : 'Watch time', value: `${piece.stats.watch.toFixed(1)}s` })

  return (
    <BodyPortal>
      <div role="dialog" aria-modal="true" aria-label={ar ? 'المحتوى' : 'Content'} data-testid="content-popup" dir={ar ? 'rtl' : 'ltr'}
        className="fixed inset-0 z-[70] flex items-end justify-center bg-black/60 sm:items-center sm:p-6" onClick={onClose}>
        <div className="flex h-full w-full max-w-2xl flex-col gap-3 overflow-y-auto border-border bg-surface p-4 sm:h-auto sm:max-h-[92dvh] sm:rounded-2xl sm:border [&>*]:shrink-0" onClick={(e) => e.stopPropagation()}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="truncate text-sm font-bold text-text-primary">{piece.title ?? piece.brand ?? creator.name}</h3>
              <p className="flex items-center gap-1.5 text-xs text-text-muted">
                {piece.provider && <PlatformDot platform={piece.provider} ar={ar} size={14} />}
                <span className="truncate">{creator.name}</span>
                {piece.published_at && <span>· {ago(piece.published_at, ar)}</span>}
                {piece.ad && <span className="font-bold text-warning">· {ar ? 'إعلان' : 'Ad'}</span>}
              </p>
            </div>
            <button ref={close} type="button" onClick={onClose} className="shrink-0 rounded-lg border border-border px-2.5 py-1 text-xs font-semibold text-text-muted hover:text-text-primary">{ar ? 'إغلاق' : 'Close'}</button>
          </div>

          <div className="relative flex h-[52vh] items-center justify-center overflow-hidden rounded-xl bg-black text-white">
            {piece.embed ? (
              <iframe key={piece.id} src={piece.embed} title={piece.title ?? creator.name} className="h-full w-full border-0" allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowFullScreen
                sandbox="allow-scripts allow-same-origin allow-popups allow-presentation" referrerPolicy="strict-origin-when-cross-origin" />
            ) : still ? (
              <img src={still} alt="" referrerPolicy="no-referrer" className="max-h-full max-w-full object-contain" />
            ) : (
              <p className="text-xs">{ar ? 'المعاينة على المنصة' : 'Preview on the platform'}</p>
            )}
            {pieces.length > 1 && (
              <>
                <button type="button" aria-label={ar ? 'السابق' : 'Previous'} disabled={at === 0} onClick={() => onMove(at - 1)} className="absolute start-2 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-black disabled:hidden"><Prev size={18} aria-hidden /></button>
                <button type="button" aria-label={ar ? 'التالي' : 'Next'} disabled={at === pieces.length - 1} onClick={() => onMove(at + 1)} className="absolute end-2 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-black disabled:hidden"><Next size={18} aria-hidden /></button>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {piece.url && <a className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-bold text-brand-600" href={piece.url} target="_blank" rel="noreferrer noopener"><ExternalLink size={14} aria-hidden />{ar ? 'افتح على المنصة' : 'Open on the platform'}</a>}
            {request && <a data-testid="request-use" className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-2.5 py-1.5 text-xs font-bold text-white" href={request} target="_blank" rel="noreferrer noopener"><Send size={14} aria-hidden />{ar ? 'طلب استخدام المحتوى' : 'Request to use'}</a>}
            <span className="cn ms-auto !flex !min-h-0 !border-0 !bg-transparent gap-2">
              {canManage && <AddToList creatorId={creator.id} ar={ar} />}
              <Contact creator={creator} ar={ar} />
            </span>
          </div>

          <Tiles items={tiles} />
          <ScoreCard piece={piece} all={all} ar={ar} />
          {isNew(piece) && piece.stats.views != null && <p className="text-xs text-text-muted">{ar ? 'جديد: المشاهدات لم تكتمل' : 'New: views still arriving'}</p>}
          <Funnel title={ar ? 'القمع التسويقي' : 'Funnel'} rows={funnelOf(piece, ar)} />
          {/* Said, not left to be assumed: these platforms give no completion share for this content. */}
          {piece.stats.views != null && <p data-testid="retention-note" className="text-xs text-text-muted">{ar ? 'نسبة المشاهدة: غير متاحة من المنصة لهذا المحتوى' : 'Video retention: not given by the platform'}</p>}
          <ViewsChart posts={all.filter((p) => p.provider === piece.provider)} ar={ar} />
        </div>
      </div>
    </BodyPortal>
  )
}
