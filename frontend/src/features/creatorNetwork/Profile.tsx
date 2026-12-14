import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Share2 } from 'lucide-react'
import { compact } from '@/features/influencers/compact'
import { toApiError } from '@/lib/api/client'
import { countedAr, countedEn } from '@/lib/counted'
import { AnalysisCard, percent } from './Analysis'
import { fetchCreator } from './api'
import { AudienceSection } from './Audience'
import { Charts } from './Charts'
import { median, read } from './score'
import { ContentPopup, type Piece } from './ContentPopup'
import { AddToList, Contact, Face, Partnership, PlatformDot, Skeletons, platformName } from './parts'

type Change = { percent: number; days: number } | null

/** `instagram_profile`, `tiktok_account`… are filed under the platform a reader knows. */
const family = (provider: string): string => (provider.startsWith('instagram') || provider.startsWith('facebook') ? 'meta' : provider.split('_')[0])

/** CREATOR-NETWORK-001 — one creator. Only what exists is drawn: a missing figure has no card, never a zero. */
export function Profile({ id, ar, canManage, onBack }: { id: string; ar: boolean; canManage: boolean; onBack: () => void }) {
  const query = useQuery({ queryKey: ['creator-network', 'creator', id], queryFn: () => fetchCreator(id), retry: false })
  const [open, setOpen] = useState<{ pieces: Piece[]; at: number } | null>(null)
  const [platform, setPlatform] = useState('')
  const [copied, setCopied] = useState(false)

  if (query.isPending) return <Skeletons />
  if (query.isError) return <p role="alert">{toApiError(query.error).message}</p>

  const { creator, metrics, audience, accounts, work } = query.data
  const figures = [
    [ar ? 'المتابعون' : 'Followers', creator.followers, query.data.follower_change ?? null],
    [creator.source === 'connected' ? (ar ? 'مشاهدات منشورات آخر 28 يوم' : 'Views of the last 28 days’ posts') : (ar ? 'المشاهدات' : 'View Count'), creator.views_28d, null],
    [ar ? 'شريحة العائدين' : 'Returning User Rate Percentile', creator.returning_rate === null ? null : `${creator.returning_rate}%`, null],
    [ar ? 'مشاهدات القصص' : 'Story Views', metrics?.story_views ?? null, null],
    [ar ? 'مشاهدات سبوتلايت' : 'Spotlight Views', metrics?.spotlight_views ?? null, null],
    [ar ? 'متوسط المشاهدة' : 'Avg View Time', metrics?.avg_view_time === undefined ? null : `${metrics.avg_view_time}s`, null],
  ].filter(([, v]) => v !== null) as Array<[string, number | string, Change]>

  const posts: Piece[] = accounts.flatMap((a) => a.posts.map((p) => ({
    id: p.id, provider: a.provider, embed: p.embed ?? null, thumbnail: p.thumbnail_url, url: p.url, title: p.caption, brand: null,
    ad: p.ad === true, published_at: p.published_at,
    stats: { watch: p.avg_watch_ms ? p.avg_watch_ms / 1000 : null, views: p.views, reach: p.reach ?? null, likes: p.likes, comments: p.comments, shares: p.shares, saves: p.saves ?? null },
  }))).sort((a, b) => (b.published_at ?? '').localeCompare(a.published_at ?? ''))
  // Work published with them first, then their own posts that call themselves advertisements.
  const ads: Piece[] = [
    ...(query.data.ads ?? []).map((d): Piece => ({
      id: d.id, provider: d.provider, embed: d.embed, thumbnail: null, url: d.url, title: d.title, brand: d.brand, ad: true, published_at: d.published_at, stats: d.figures,
    })),
    ...posts.filter((p) => p.ad),
  ]
  // What their recent posts usually do, on the platform they post most on: rates from different platforms are not mixed.
  const main = [...new Set(posts.map((p) => p.provider))].sort((x, y) => posts.filter((p) => p.provider === y).length - posts.filter((p) => p.provider === x).length)[0]
  const mine = posts.filter((p) => p.provider === main)
  const where = main ? platformName(family(main), ar) : ''
  const usual = ([['views', ar ? 'وسيط المشاهدات' : 'Median views'], ['likes', ar ? 'وسيط معدل الإعجاب' : 'Median like rate'], ['shares', ar ? 'وسيط معدل المشاركة' : 'Median share rate']] as const).flatMap(([key, label]) => {
    const known = mine.map((p) => read(p, key)).filter((v): v is number => v !== null)
    if (known.length < 3) return []
    const value = median(known)

    return [[`${label} · ${where}`, key === 'views' ? compact(value) : percent(value), null] as [string, string, Change]]
  })
  const tiles = [...figures, ...usual]
  const families = [...new Set(posts.map((p) => p.provider as string))]
  const shown = posts.filter((p) => platform === '' || p.provider === platform).slice(0, 12)

  return (
    <div className="flex flex-col gap-4" data-testid="cn-profile">
      <p className="cn-small cn-dim"><button type="button" className="cn-dim" onClick={onBack}>{ar ? 'اكتشف' : 'Discover'}</button> › {creator.name}</p>
      {/* Who on one side, how they do on the other: the two share one box so neither leaves a gap. */}
      <header className="cn-head">
        <div className="cn-box flex flex-col justify-between gap-3">
          <div className="flex items-center gap-3">
        <Face url={creator.avatar_url} name={creator.name} large />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 className="cn-title break-words" dir="auto">{creator.name}</h2>
          {creator.handle && <p className="cn-dim"><span dir="ltr">@{creator.handle}</span></p>}
          <p className="flex flex-wrap items-center gap-3">{creator.platforms.map((p) => <PlatformDot key={p} platform={p} ar={ar} size={24} />)}</p>
          <Partnership creator={creator} ar={ar} />
        </div>
          </div>
        <div className="flex flex-wrap items-center gap-2">
          {canManage && <AddToList creatorId={creator.id} ar={ar} />}
          <button type="button" className="cn-btn" onClick={() => void navigator.clipboard?.writeText(window.location.href).then(() => setCopied(true))}>
            <Share2 size={14} aria-hidden />{copied ? (ar ? 'نُسخ الرابط' : 'Link copied') : (ar ? 'مشاركة' : 'Share')}
          </button>
          <Contact creator={creator} ar={ar} />
        </div>
        </div>
        {tiles.length > 0 && (
          <div className="cn-figures">
          <div className="cn-metrics">
            {tiles.map(([label, value, change]) => (
              <div key={label} className="cn-metric">
                <p className="cn-label">{label}</p>
                <b className="tnum" dir="ltr">{typeof value === 'number' ? compact(value) : value}</b>
                {change !== null && <span className="cn-change tnum" data-down={change.percent < 0 ? 'yes' : 'no'}><bdi dir="ltr">{change.percent > 0 ? '+' : ''}{change.percent}%</bdi> {ar ? `خلال ${countedAr(change.days, { one: 'يوم', two: 'يومان', few: 'أيام', many: 'يومًا' })}` : `over ${countedEn(change.days, 'day', 'days')}`}</span>}
              </div>
            ))}
          </div>
          <p className="cn-tiny cn-dim">
            {creator.source === 'connected' ? (ar ? 'من الحساب المرتبط' : 'From the connected account') : (ar ? 'مُدخلة أو مستوردة' : 'Entered or imported')}
            {metrics?.as_of && <span className="tnum" dir="ltr"> · {metrics.as_of}</span>}
          </p>
          </div>
        )}
      </header>

      <Charts posts={mine} ar={ar} />

      {ads.length > 0 && (
        <section className="cn-box" data-testid="cn-ads">
          <h2 className="cn-h3">{ar ? 'آخر الإعلانات' : 'Latest ads'}<span className="cn-tiny cn-dim ms-2">{ar ? 'تعاوناتك المنشورة، ومنشورات ذكر نصها أنها إعلان' : 'Your published work, and posts whose caption says ad'}</span></h2>
          <div className="cn-acards mt-2">
            {ads.slice(0, 12).map((piece, at) => <AnalysisCard key={piece.id} piece={piece} all={posts} ar={ar} onOpen={() => setOpen({ pieces: ads, at })} />)}
          </div>
        </section>
      )}

      {posts.length > 0 && (
        <section className="cn-box">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="cn-h3">{ar ? 'أحدث المحتوى' : 'Recent Content'}</h2>
            {families.length > 1 && (
              <div className="cn-chips">
                <button type="button" className="cn-chip" aria-pressed={platform === ''} onClick={() => setPlatform('')}>{ar ? 'الكل' : 'All'}</button>
                {families.map((f) => <button key={f} type="button" className="cn-chip" aria-pressed={platform === f} onClick={() => setPlatform(f)}><PlatformDot platform={f} ar={ar} size={14} /></button>)}
              </div>
            )}
          </div>
          <div className="cn-acards mt-2">
            {shown.map((piece, at) => <AnalysisCard key={piece.id} piece={piece} all={posts} ar={ar} onOpen={() => setOpen({ pieces: shown, at })} />)}
          </div>
        </section>
      )}

      {audience && <AudienceSection audience={audience} ar={ar} />}

      {work.length > 0 && (
        <section className="cn-box">
          <h2 className="cn-h3">{ar ? 'أداؤه معك' : 'Work with you'}</h2>
          <ul className="mt-2 flex flex-col gap-1">
            {work.map((w) => <li key={w.id} className="cn-small">{w.title}{w.brand && <span className="cn-dim"> · {w.brand}</span>}</li>)}
          </ul>
        </section>
      )}

      {open && (
        <ContentPopup pieces={open.pieces} at={open.at} all={posts} creator={creator} ar={ar} canManage={canManage}
          onMove={(at) => setOpen((o) => o && { ...o, at })} onClose={() => setOpen(null)} />
      )}
    </div>
  )
}
