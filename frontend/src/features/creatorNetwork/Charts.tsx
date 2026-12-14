import { compact } from '@/features/influencers/compact'
import { percent } from './Analysis'
import type { Piece, StatKey } from './ContentPopup'
import { read } from './score'

const W = 320
const H = 120

const dayOf = (p: Piece): string => (p.published_at ?? '').slice(5, 10)

/** Views per post in the order they were published: a line, a dot per post, its own figure on hover. */
function ViewsLine({ posts, ar }: { posts: Piece[]; ar: boolean }) {
  const top = Math.max(...posts.map((p) => p.stats.views as number))
  const x = (i: number) => 8 + (i * (W - 16)) / (posts.length - 1)
  const y = (v: number) => H - 8 - (v / top) * (H - 20)
  const points = posts.map((p, i) => `${x(i)},${y(p.stats.views as number)}`).join(' ')

  return (
    <div className="cn-box">
      <p className="cn-label">{ar ? 'المشاهدات لكل منشور' : 'Views per post'}<b className="tnum ms-2"><bdi dir="ltr">{compact(top)}</bdi></b></p>
      <svg viewBox={`0 0 ${W} ${H}`} className="cn-plot" role="img" aria-label={posts.map((p) => `${dayOf(p)}: ${p.stats.views}`).join('، ')} preserveAspectRatio="none">
        {[0.25, 0.5, 0.75].map((g) => <line key={g} x1="0" x2={W} y1={y(top * g)} y2={y(top * g)} className="cn-rule-line" />)}
        <polygon points={`${x(0)},${H - 8} ${points} ${x(posts.length - 1)},${H - 8}`} className="cn-area" />
        <polyline points={points} className="cn-line" />
        {posts.map((p, i) => <circle key={p.id} cx={x(i)} cy={y(p.stats.views as number)} r="3.5" className="cn-point"><title>{`${dayOf(p)} · ${(p.stats.views as number).toLocaleString('en-US')}`}</title></circle>)}
      </svg>
      <p className="cn-axis tnum" style={{ direction: 'ltr' }}><span>{dayOf(posts[0])}</span><span>{dayOf(posts[posts.length - 1])}</span></p>
    </div>
  )
}

/** How much of each post's audience answered it, one bar a post. */
function RateBars({ posts, ar }: { posts: Piece[]; ar: boolean }) {
  const rates = posts.map((p) => ({ p, v: read(p, 'likes') })).filter((r): r is { p: Piece; v: number } => r.v !== null)
  if (rates.length < 3) return null
  const top = Math.max(...rates.map((r) => r.v))
  if (top <= 0) return null

  return (
    <div className="cn-box">
      <p className="cn-label">{ar ? 'معدل الإعجاب لكل منشور' : 'Like rate per post'}<b className="tnum ms-2"><bdi dir="ltr">{percent(top)}</bdi></b></p>
      <div className="cn-among" style={{ direction: 'ltr' }}>
        {rates.map(({ p, v }) => <span key={p.id} data-on="yes" title={`${dayOf(p)} · ${percent(v)}`} style={{ height: `${Math.max(4, (v / top) * 100)}%` }} />)}
      </div>
      <p className="cn-axis tnum" style={{ direction: 'ltr' }}><span>{dayOf(rates[0].p)}</span><span>{dayOf(rates[rates.length - 1].p)}</span></p>
    </div>
  )
}

/**
 * From a view to an answer. Every bar is a share of the VIEWS, not of the bar above it: liking is not a step on the way to
 * sharing, and drawing it as one would mislead. Only posts that carry both figures are summed.
 */
function FromViews({ posts, ar }: { posts: Piece[]; ar: boolean }) {
  const rows = ([['likes', 'إعجاب', 'Likes'], ['comments', 'تعليق', 'Comments'], ['shares', 'مشاركة', 'Shares'], ['saves', 'حفظ', 'Saves']] as Array<[StatKey, string, string]>)
    .flatMap(([key, nameAr, en]) => {
      const both = posts.filter((p) => p.stats.views && p.stats[key] != null)
      if (both.length === 0) return []
      const views = both.reduce((s, p) => s + (p.stats.views as number), 0)
      const count = both.reduce((s, p) => s + (p.stats[key] as number), 0)

      return [{ key, label: ar ? nameAr : en, count, share: (count / views) * 100 }]
    })
  if (rows.length === 0) return null
  const views = posts.reduce((s, p) => s + (p.stats.views ?? 0), 0)
  const widest = Math.max(...rows.map((r) => r.share))

  return (
    <div className="cn-box" data-testid="from-views">
      <p className="cn-label">{ar ? 'القمع: من المشاهدة إلى التفاعل' : 'From views to engagement'}</p>
      <div className="cn-pyramid">
        <div style={{ width: '100%' }}><span>{ar ? 'مشاهدة' : 'Views'}</span><b className="tnum" dir="ltr">{compact(views)}</b></div>
        {rows.map((r) => (
          <div key={r.key} style={{ width: `${Math.max(38, (r.share / widest) * 88)}%` }}>
            <span>{r.label}</span><b className="tnum" dir="ltr">{compact(r.count)}</b><small className="tnum" dir="ltr">{percent(r.share)}</small>
          </div>
        ))}
      </div>
      <p className="cn-tiny cn-dim mt-2">{ar ? 'كل نسبة من إجمالي المشاهدات' : 'Each share is of all views'}</p>
    </div>
  )
}

/** The creator's recent posts on one platform, drawn: a line, bars, and the funnel. */
export function Charts({ posts, ar }: { posts: Piece[]; ar: boolean }) {
  const seen = posts.filter((p) => p.stats.views != null && p.stats.views > 0 && p.published_at).sort((a, b) => (a.published_at as string).localeCompare(b.published_at as string)).slice(-20)
  if (seen.length < 3) return null

  return (
    <section className="cn-charts" data-testid="cn-charts">
      <ViewsLine posts={seen} ar={ar} />
      <RateBars posts={seen} ar={ar} />
      <FromViews posts={seen} ar={ar} />
    </section>
  )
}
