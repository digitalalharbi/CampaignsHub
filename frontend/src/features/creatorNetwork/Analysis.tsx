import { Eye, Heart, MessageCircle, Play, Repeat2, Timer, type LucideIcon } from 'lucide-react'
import { localStill } from '@/features/content/providerMedia'
import { compact } from '@/features/influencers/compact'
import type { Piece } from './ContentPopup'
import { isNew, judge, type Measure, type MeasureKey, type Tone } from './score'
import { PlatformDot } from './parts'

export const MEASURES: Record<MeasureKey, { ar: string; en: string; Icon: LucideIcon }> = {
  views: { ar: 'المشاهدات', en: 'Views', Icon: Eye },
  watch: { ar: 'متوسط المشاهدة', en: 'Avg watch', Icon: Timer },
  likes: { ar: 'معدل الإعجاب', en: 'Like rate', Icon: Heart },
  comments: { ar: 'معدل التعليق', en: 'Comment rate', Icon: MessageCircle },
  shares: { ar: 'معدل المشاركة', en: 'Share rate', Icon: Repeat2 },
}

const SAY: Record<Tone, { ar: string; en: string }> = {
  good: { ar: 'أعلى من معتاده', en: 'Above usual' },
  fair: { ar: 'مثل معتاده', en: 'As usual' },
  low: { ar: 'أقل من معتاده', en: 'Below usual' },
}

/** A small rate keeps two decimals: 3 comments in 16,000 views is 0.02%, never «0.0%». */
export const percent = (value: number): string => `${value >= 10 ? value.toFixed(1) : value >= 1 ? value.toFixed(1) : value.toFixed(2)}%`

export const figure = (m: Pick<Measure, 'key'>, value: number): string => (m.key === 'views' ? compact(value) : m.key === 'watch' ? `${value.toFixed(1)}s` : percent(value))

/** The reason behind a colour, in the measured numbers themselves. */
export function because(m: Measure, ar: boolean): string {
  const name = ar ? MEASURES[m.key].ar : MEASURES[m.key].en
  const basis = m.count !== null && m.views !== null ? (ar ? `${m.count.toLocaleString('en-US')} من ${m.views.toLocaleString('en-US')} مشاهدة = ` : `${m.count.toLocaleString('en-US')} of ${m.views.toLocaleString('en-US')} views = `) : ''

  return `${name}: ${basis}${figure(m, m.value)}${ar ? `، والمعتاد ${figure(m, m.usual)}` : `, usual ${figure(m, m.usual)}`}`
}

export const toneOfScore = (score: number): Tone => (score >= 55 ? 'good' : score >= 45 ? 'fair' : 'low')

export function Ring({ score, ar, size = 48 }: { score: number; ar: boolean; size?: number }) {
  return (
    <svg viewBox="0 0 42 42" width={size} height={size} className="cn-ring shrink-0" data-tone={toneOfScore(score)} role="img" aria-label={`${ar ? 'التقييم' : 'Score'} ${score}`}>
      <circle cx="21" cy="21" r="17.5" className="cn-ring-track" />
      <circle cx="21" cy="21" r="17.5" className="cn-ring-fill" pathLength={100} strokeDasharray={`${Math.min(100, score)} 100`} transform="rotate(-90 21 21)" />
      <text x="21" y="21" textAnchor="middle" dominantBaseline="central">{score}</text>
    </svg>
  )
}

/** The coloured squares: the figure, and in two words how it compares. */
export function Verdicts({ measures, ar }: { measures: Measure[]; ar: boolean }) {
  return (
    <div className="cn-verdicts">
      {measures.map((m) => {
        const { Icon } = MEASURES[m.key]

        return (
          <div key={m.key} data-tone={m.tone} title={because(m, ar)}>
            <Icon size={16} aria-hidden />
            <span>{ar ? MEASURES[m.key].ar : MEASURES[m.key].en}</span>
            {/* An arrow as well as a colour, and the words for whoever sees neither. */}
            <b className="tnum"><i aria-hidden>{m.tone === 'good' ? '▲' : m.tone === 'low' ? '▼' : '●'}</i> <bdi dir="ltr">{figure(m, m.value)}</bdi></b>
            <small className="sr-only">{ar ? SAY[m.tone].ar : SAY[m.tone].en}</small>
            <em>{ar ? 'المعتاد' : 'Usual'} <bdi className="tnum" dir="ltr">{figure(m, m.usual)}</bdi></em>
          </div>
        )
      })}
    </div>
  )
}

/** One line saying what stands out. */
export function headline(measures: Measure[], ar: boolean): string {
  const sorted = [...measures].sort((a, b) => b.ratio - a.ratio)
  const best = sorted[0]
  const worst = sorted[sorted.length - 1]
  const name = (m: Measure) => (ar ? MEASURES[m.key].ar : MEASURES[m.key].en.toLowerCase())
  if (best.tone === 'good' && worst.tone === 'low') return ar ? `قوّته في ${name(best)}، وضعفه في ${name(worst)}` : `Strong on ${name(best)}, weak on ${name(worst)}`
  if (best.tone === 'good') return ar ? `${name(best)} أعلى من معتاده` : `${name(best)} above usual`
  if (worst.tone === 'low') return ar ? `${name(worst)} أقل من معتاده` : `${name(worst)} below usual`

  return ar ? 'أداؤه مثل معتاده' : 'Performing as usual'
}

export const basisLine = (measures: Measure[], ar: boolean): string => {
  const posts = Math.min(...measures.map((m) => m.posts))

  return ar ? `مقارنة بـ ${posts} من منشوراته على المنصة نفسها` : `Against ${posts} of their posts on the same platform`
}

/** A large card for one piece of content: the picture, the ring, the squares. It fills its row, alone or in company. */
export function AnalysisCard({ piece, all, ar, onOpen }: { piece: Piece; all: Piece[]; ar: boolean; onOpen: () => void }) {
  const still = localStill(piece.thumbnail)
  const judged = judge(piece, all)
  const plain = ([['views', ar ? 'مشاهدة' : 'Views'], ['impressions', ar ? 'ظهور' : 'Impressions'], ['engagements', ar ? 'تفاعل' : 'Engagements'], ['clicks', ar ? 'نقرة' : 'Clicks'], ['conversions', ar ? 'طلب' : 'Conversions']] as const)
    .filter(([k]) => piece.stats[k] !== null && piece.stats[k] !== undefined)

  return (
    <button type="button" className="cn-acard" data-testid={`piece-${piece.id}`} onClick={onOpen} aria-label={piece.title ?? piece.brand ?? (ar ? 'محتوى' : 'Content')}>
      <span className="cn-acard-media">
        {still ? <img src={still} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span className="cn-acard-text">{piece.brand ?? piece.title ?? ''}</span>}
        <i aria-hidden><Play size={20} /></i>
        {piece.provider && <span className="cn-acard-mark"><PlatformDot platform={piece.provider} ar={ar} size={14} /></span>}
      </span>
      <span className="cn-acard-body">
        <span className="flex items-center gap-3">
          {judged && <Ring score={judged.score} ar={ar} />}
          <span className="min-w-0 flex-1">
            <span className="cn-acard-title">{piece.title ?? piece.brand}</span>
            {judged && <span className="cn-acard-say" data-tone={toneOfScore(judged.score)}>{headline(judged.measures, ar)}</span>}
            {judged && <span className="cn-tiny cn-dim block">{basisLine(judged.measures, ar)}</span>}
            {isNew(piece) && <span className="cn-tiny cn-dim block">{ar ? 'أقل من أسبوع: المشاهدات لم تكتمل فلا يُحكم عليها' : 'Under a week old: views are not judged yet'}</span>}
          </span>
        </span>
        {judged ? <Verdicts measures={judged.measures} ar={ar} /> : plain.length > 0 && (
          <span className="cn-verdicts">
            {plain.map(([k, label]) => (
              <span key={k}><span>{label}</span><b className="tnum"><bdi dir="ltr">{compact(piece.stats[k] as number)}</bdi></b></span>
            ))}
          </span>
        )}
      </span>
    </button>
  )
}

/** Where this one stands among their recent posts, by views. */
export function Among({ pieces, current, ar }: { pieces: Piece[]; current: string; ar: boolean }) {
  const known = pieces.filter((p) => p.stats.views).slice(0, 14).reverse()
  if (known.length < 3 || !known.some((p) => p.id === current)) return null
  const top = Math.max(...known.map((p) => p.stats.views as number))

  return (
    <div className="cn-panel">
      <p className="cn-label">{ar ? 'بين منشوراته · المشاهدات' : 'Among their posts · views'}</p>
      <div className="cn-among">
        {known.map((p) => (
          <span key={p.id} title={compact(p.stats.views as number)} data-on={p.id === current ? 'yes' : 'no'} style={{ height: `${Math.max(6, ((p.stats.views as number) / top) * 100)}%` }} />
        ))}
      </div>
    </div>
  )
}

const STEPS = [['impressions', 'الظهور', 'Impressions'], ['reach', 'الوصول', 'Reach'], ['views', 'المشاهدة', 'Views'], ['engagements', 'التفاعل', 'Engagements'], ['clicks', 'النقرات', 'Clicks'], ['conversions', 'الطلبات', 'Conversions']] as const

/** The funnel, of the steps that were measured; each says what share of the one above it remains. */
export function Funnel({ piece, ar }: { piece: Piece; ar: boolean }) {
  const steps = STEPS.filter(([k]) => piece.stats[k] !== null && piece.stats[k] !== undefined)
  if (steps.length < 2) return null
  const first = piece.stats[steps[0][0]] as number

  return (
    <div className="cn-panel" data-testid="funnel">
      <p className="cn-label">{ar ? 'القمع' : 'Funnel'}</p>
      {steps.map(([key, nameAr, en], i) => {
        const value = piece.stats[key] as number
        const before = i === 0 ? 0 : (piece.stats[steps[i - 1][0]] as number)

        return (
          <div key={key} className="cn-funnel">
            <span>{ar ? nameAr : en}</span>
            <span className="cn-track"><i style={{ width: `${first ? Math.max(2, (value / first) * 100) : 0}%` }} /></span>
            <b className="tnum"><bdi dir="ltr">{compact(value)}</bdi></b>
            <small className="tnum" dir="ltr">{before ? `${Math.round((value / before) * 1000) / 10}%` : ''}</small>
          </div>
        )
      })}
    </div>
  )
}
