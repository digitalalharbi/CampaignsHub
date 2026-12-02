import { Eye, Heart, MousePointerClick, PlaySquare, ShoppingCart, TrendingUp, UserPlus, Zap, type LucideIcon } from 'lucide-react'
import { Num } from '@/components/ui/Num'
import { diagnosis, scoreContent, type ContentScore, type Criterion, type Grade } from './contentScore'
import { creativeView } from './contentCreative'
import { CreativeStrip, CreativeTiles, ScoreViewToggle } from './CreativeSide'
import { useScoreView } from './useScoreView'

/**
 * CONTENT-SCORE-001 — the scorecard drawn: a ring for the score, one coloured tile per criterion with a short name and
 * its figure, and a single diagnosis line. No paragraphs. Not enough data → a grey ring and no verdict.
 */
const ICONS: Record<Criterion['key'], LucideIcon> = {
  hook: Zap,
  hold: Eye,
  completion: PlaySquare,
  ctr: MousePointerClick,
  cart_order: ShoppingCart,
  roas: TrendingUp,
  click_lead: UserPlus,
  engagement: Heart,
}

const TONE: Record<Grade, string> = {
  good: 'border-success/40 text-success',
  ok: 'border-warning/40 text-warning',
  weak: 'border-danger/40 text-danger',
  na: 'border-border text-text-muted',
}

const RING: Record<'good' | 'ok' | 'weak' | 'none', string> = {
  good: 'var(--color-success, #1D9E75)',
  ok: 'var(--color-warning, #EF9F27)',
  weak: 'var(--color-danger, #E24B4A)',
  none: 'var(--color-border, #888780)',
}

const fmt = (key: Criterion['key'], v: number): string => (key === 'roas' ? `${v.toFixed(1)}×` : `${(v * 100).toFixed(v < 0.1 ? 1 : 0)}%`)

const show = (c: Criterion): string => (c.value === null ? '—' : fmt(c.key, c.value))

/** CONTENT-SCORE-003 — the normal band beside the figure, so 6% reads against 20–30%. */
const band = (c: Criterion): string => (c.key === 'roas' ? `${c.norm[0]}–${c.norm[1]}×` : `${fmt(c.key, c.norm[0]).replace('%', '')}–${fmt(c.key, c.norm[1])}`)

/**
 * CONTENT-GROUP-AGGREGATE-001 — `score` draws a reading made elsewhere (several ads read as one content, `scoreGroup`) in the
 * same card; without it the card grades the one ad it is given.
 */
export function ContentScoreCard({ ad, ar, score }: { ad: Record<string, unknown>; ar: boolean; score?: ContentScore }) {
  const s = score ?? scoreContent(ad)
  const shown = s.criteria.filter((c) => c.grade !== 'na')
  const tone = s.score === null ? 'none' : s.score >= 75 ? 'good' : s.score >= 50 ? 'ok' : 'weak'
  const circumference = 2 * Math.PI * 22
  // CONTENT-CREATIVE-SIDE-001 — the same score read as parts of the ad; nothing is recomputed.
  const [view, setView] = useScoreView()
  const creative = creativeView(s)
  const creativeLine = creative.verdict ? (ar ? creative.verdict.ar : creative.verdict.en) : null
  const line = view === 'creative' ? creativeLine : diagnosis(s, ar)

  return (
    <section data-testid="content-score" data-score={s.score ?? ''} className="flex items-center gap-3 rounded-xl border border-border p-3">
      <svg width="56" height="56" viewBox="0 0 56 56" role="img" aria-label={s.score === null ? (ar ? 'بيانات غير كافية' : 'Not enough data') : `${s.score}/100`} className="shrink-0">
        <circle cx="28" cy="28" r="22" fill="none" stroke="currentColor" className="text-border" strokeWidth="6" />
        {s.score !== null && (
          <circle cx="28" cy="28" r="22" fill="none" stroke={RING[tone]} strokeWidth="6" strokeLinecap="round"
            strokeDasharray={`${(s.score / 100) * circumference} ${circumference}`} transform="rotate(-90 28 28)" />
        )}
        <text x="28" y="33" textAnchor="middle" fontSize="15" fontWeight="700" fill="currentColor" className="tnum text-text-primary">{s.score ?? '—'}</text>
      </svg>
      <div className="grid min-w-0 flex-1 gap-1.5">
        {shown.length > 0 && view === 'creative' ? (
          <>
            <CreativeTiles parts={creative.parts} ar={ar} />
            <CreativeStrip strip={creative.strip} ar={ar} />
          </>
        ) : shown.length > 0 ? (
          <ul className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
            {shown.map((c) => {
              const Icon = ICONS[c.key]

              return (
                <li key={c.key} data-testid={`content-score-${c.key}`} data-grade={c.grade} className={`flex flex-col items-center rounded-lg border px-1 py-1 ${TONE[c.grade]}`}>
                  <Icon size={15} aria-hidden />
                  <span className="text-[10px] font-semibold leading-tight text-text-secondary">{ar ? c.ar : c.en}</span>
                  <span className="tnum text-xs font-bold"><Num>{show(c)}</Num></span>
                <span data-testid={`content-score-norm-${c.key}`} className="tnum text-[9px] leading-tight text-text-muted">{ar ? 'الطبيعي' : 'Norm'} <Num>{band(c)}</Num></span>
                </li>
              )
            })}
          </ul>
        ) : (
          <span className="text-xs font-semibold text-text-muted">{ar ? 'بيانات غير كافية للتقييم' : 'Not enough data to grade'}</span>
        )}
        <div className="flex min-w-0 items-center gap-2">
          {line && <span data-testid="content-score-line" className="min-w-0 flex-1 text-xs font-bold leading-snug text-text-primary">{line}</span>}
          {shown.length > 0 && <span className="ms-auto"><ScoreViewToggle view={view} onChange={setView} ar={ar} /></span>}
        </div>
      </div>
    </section>
  )
}
