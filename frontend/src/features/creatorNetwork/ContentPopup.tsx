import { useEffect, useRef } from 'react'
import { Bookmark, ChevronLeft, ChevronRight, Eye, ExternalLink, Heart, MessageCircle, MousePointerClick, Radio, Repeat2, Send, ShoppingBag, Sparkles, X, type LucideIcon } from 'lucide-react'
import { localStill } from '@/features/content/providerMedia'
import { compact } from '@/features/influencers/compact'
import { Among, Funnel, Ring, Verdicts, basisLine, because, headline, toneOfScore } from './Analysis'
import type { CreatorCard } from './api'
import { isNew, judge } from './score'
import { AddToList, Contact, Face, Partnership, PlatformDot } from './parts'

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

const STATS: Array<{ key: StatKey; ar: string; en: string; Icon: LucideIcon }> = [
  { key: 'views', ar: 'مشاهدة', en: 'Views', Icon: Eye },
  { key: 'impressions', ar: 'ظهور', en: 'Impressions', Icon: Eye },
  { key: 'reach', ar: 'وصول', en: 'Reach', Icon: Radio },
  { key: 'likes', ar: 'إعجاب', en: 'Likes', Icon: Heart },
  { key: 'engagements', ar: 'تفاعل', en: 'Engagements', Icon: Heart },
  { key: 'comments', ar: 'تعليق', en: 'Comments', Icon: MessageCircle },
  { key: 'shares', ar: 'مشاركة', en: 'Shares', Icon: Repeat2 },
  { key: 'saves', ar: 'حفظ', en: 'Saves', Icon: Bookmark },
  { key: 'clicks', ar: 'نقرة', en: 'Clicks', Icon: MousePointerClick },
  { key: 'conversions', ar: 'طلب', en: 'Conversions', Icon: ShoppingBag },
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

/** The content on one side, playing; who made it and what it did on the other. Arrows and keys move to the next. */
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
    window.addEventListener('keydown', key)

    return () => window.removeEventListener('keydown', key)
  }, [ar, at, pieces.length, onMove, onClose])

  if (!piece) return null

  const still = localStill(piece.thumbnail)
  const judged = judge(piece, all)
  const request = requestLink(creator, piece, ar)
  const Prev = ar ? ChevronRight : ChevronLeft
  const Next = ar ? ChevronLeft : ChevronRight

  return (
    <div className="cn-overlay" onClick={onClose}>
      <div className="cn-player" role="dialog" aria-modal="true" aria-label={ar ? 'المحتوى' : 'Content'} data-testid="content-popup" onClick={(e) => e.stopPropagation()}>
        <div className="cn-screen">
          {piece.embed ? (
            <iframe key={piece.id} src={piece.embed} title={piece.title ?? creator.name} allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowFullScreen
              sandbox="allow-scripts allow-same-origin allow-popups allow-presentation" referrerPolicy="strict-origin-when-cross-origin" />
          ) : still ? (
            <img src={still} alt="" referrerPolicy="no-referrer" />
          ) : (
            <p className="cn-small">{ar ? 'المعاينة على المنصة' : 'Preview on the platform'}</p>
          )}
          {pieces.length > 1 && (
            <>
              <button type="button" className="cn-step" data-side="prev" aria-label={ar ? 'السابق' : 'Previous'} disabled={at === 0} onClick={() => onMove(at - 1)}><Prev size={18} aria-hidden /></button>
              <button type="button" className="cn-step" data-side="next" aria-label={ar ? 'التالي' : 'Next'} disabled={at === pieces.length - 1} onClick={() => onMove(at + 1)}><Next size={18} aria-hidden /></button>
            </>
          )}
        </div>

        <div className="cn-about">
          <div className="flex items-center gap-3">
            <Face url={creator.avatar_url} name={creator.name} />
            <div className="min-w-0 flex-1">
              <p className="cn-h3 truncate">{creator.name}</p>
              <p className="cn-small cn-dim truncate">
                {creator.handle && <bdi dir="ltr">@{creator.handle}</bdi>}
                {creator.followers !== null && <> · <bdi className="tnum">{compact(creator.followers)}</bdi> {ar ? 'متابع' : 'followers'}</>}
              </p>
            </div>
            <button ref={close} type="button" className="cn-x" aria-label={ar ? 'إغلاق' : 'Close'} onClick={onClose}><X size={18} aria-hidden /></button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {piece.provider && <PlatformDot platform={piece.provider} ar={ar} size={20} />}
            {piece.ad && <span className="cn-pill"><Sparkles size={12} aria-hidden />{ar ? 'إعلان' : 'Ad'}{piece.brand && ` · ${piece.brand}`}</span>}
            <Partnership creator={creator} ar={ar} />
          </div>

          {judged && (
            <div className="cn-panel">
              <div className="flex items-center gap-3">
                <Ring score={judged.score} ar={ar} size={72} />
                <p className="cn-acard-say" data-tone={toneOfScore(judged.score)}>{headline(judged.measures, ar)}<span className="cn-tiny cn-dim block">{ar ? '50 تعني معتاده' : '50 is their usual'} · {basisLine(judged.measures, ar)}</span></p>
              </div>
              <Verdicts measures={judged.measures} ar={ar} />
              <div>
                <p className="cn-label">{ar ? 'لماذا' : 'Why'}</p>
                <ul className="cn-why">{judged.measures.map((m) => <li key={m.key} data-tone={m.tone}>{because(m, ar)}</li>)}</ul>
              </div>
              {isNew(piece) && <p className="cn-tiny cn-dim">{ar ? 'أقل من أسبوع: المشاهدات لم تكتمل فلا يُحكم عليها' : 'Under a week old: views are not judged yet'}</p>}
            </div>
          )}

          <dl className="cn-stats">
            {STATS.filter((s) => piece.stats[s.key] !== null && piece.stats[s.key] !== undefined).map(({ key, Icon, ar: nameAr, en }) => (
              <div key={key}>
                <span aria-hidden><Icon size={17} /></span>
                <dd className="tnum" title={(piece.stats[key] as number).toLocaleString('en-US')}><bdi dir="ltr">{compact(piece.stats[key] as number)}</bdi></dd>
                <dt>{ar ? nameAr : en}</dt>
              </div>
            ))}
          </dl>

          {/* Said plainly rather than left to be assumed: retention is not something these platforms give for this content. */}
          {piece.stats.views != null && (
            <p className="cn-tiny cn-dim" data-testid="retention-note">
              {piece.stats.watch != null
                ? <>{ar ? 'متوسط وقت المشاهدة' : 'Average watch time'} <bdi className="tnum" dir="ltr">{piece.stats.watch.toFixed(1)}s</bdi> · </>
                : null}
              {ar ? 'نسبة من أكملوا المقطع أو شاهدوا نصفه لا تعطيها المنصة لهذا المحتوى.' : 'The platform does not give completion or half-watched shares for this content.'}
            </p>
          )}
          <Funnel piece={piece} ar={ar} />
          <Among pieces={all} current={piece.id} ar={ar} />

          <div className="flex flex-wrap gap-2">
            {canManage && <AddToList creatorId={creator.id} ar={ar} />}
            <Contact creator={creator} ar={ar} />
          </div>

          {piece.title && <p className="cn-small cn-caption">{piece.title}</p>}
          {piece.published_at && <p className="cn-tiny cn-dim">{ar ? 'نُشر' : 'Posted'} {ago(piece.published_at, ar)}</p>}

          <div className="mt-auto flex flex-col gap-2">
            {piece.url && <a className="cn-btn" href={piece.url} target="_blank" rel="noreferrer noopener"><ExternalLink size={14} aria-hidden />{ar ? 'افتح على المنصة' : 'Open on the platform'}</a>}
            {request && <a className="cn-btn cn-btn-main cn-wide" data-testid="request-use" href={request} target="_blank" rel="noreferrer noopener"><Send size={14} aria-hidden />{ar ? 'طلب استخدام المحتوى' : 'Request to use'}</a>}
          </div>
        </div>
      </div>
    </div>
  )
}
