import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Play, Share2 } from 'lucide-react'
import { localStill } from '@/features/content/providerMedia'
import { compact } from '@/features/influencers/compact'
import { toApiError } from '@/lib/api/client'
import { countedAr, countedEn } from '@/lib/counted'
import { fetchCreator } from './api'
import { judge, median, read } from './score'
import { ContentPopup, ago, type Piece } from './ContentPopup'
import { AudienceSection, Funnel, Tiles, ViewsChart, fromViews, percent } from './figures'
import { AddToList, Contact, Face, Partnership, PlatformDot, Skeletons } from './parts'

type Change = { percent: number; days: number } | null

/** A content card as the library's: the picture, its name, and two figures. */
function ContentCard({ piece, all, ar, onOpen }: { piece: Piece; all: Piece[]; ar: boolean; onOpen: () => void }) {
  const still = localStill(piece.thumbnail)
  const judged = judge(piece, all)
  const main = piece.stats.views ?? piece.stats.impressions
  const figures = [
    main != null && { key: 'main', label: piece.stats.views != null ? (ar ? 'المشاهدات' : 'Views') : (ar ? 'الظهور' : 'Impressions'), value: compact(main) },
    judged && { key: 'score', label: ar ? 'التقييم' : 'Score', value: String(judged.score) },
  ].filter((f): f is { key: string; label: string; value: string } => !!f)

  return (
    <button type="button" data-testid={`piece-${piece.id}`} onClick={onOpen} className="flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-surface p-2 text-start hover:border-brand-600">
      <span className="relative block aspect-[4/5] w-full overflow-hidden rounded-lg bg-surface-secondary">
        {still ? <img src={still} alt="" loading="lazy" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover" />
          : <span className="absolute inset-0 grid place-items-center p-2 text-center text-xs font-bold text-text-muted">{piece.brand ?? piece.title}</span>}
        <span aria-hidden className="absolute inset-0 m-auto grid h-9 w-9 place-items-center rounded-full bg-black/55 text-white"><Play size={16} /></span>
      </span>
      <span className="truncate text-xs font-bold text-text-primary">{piece.title ?? piece.brand}</span>
      <span className="flex items-center gap-1 text-xs text-text-muted">{piece.provider && <PlatformDot platform={piece.provider} ar={ar} size={13} />}{ago(piece.published_at, ar)}{piece.ad && <b className="text-warning">· {ar ? 'إعلان' : 'Ad'}</b>}</span>
      {figures.length > 0 && <span className="grid grid-cols-2 gap-1.5 [&>*]:only:col-span-2">
        {figures.map((f) => <span key={f.key} className="rounded-lg bg-surface-secondary p-1.5 text-center"><span className="block truncate text-xs font-semibold text-text-muted">{f.label}</span><span className="tnum block text-sm font-bold text-text-primary"><bdi dir="ltr">{f.value}</bdi></span></span>)}
      </span>}
    </button>
  )
}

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
    [creator.source === 'connected' ? (ar ? 'مشاهدات 28 يوم' : '28-day views') : (ar ? 'المشاهدات' : 'View Count'), creator.views_28d, null],
    [ar ? 'العائدون' : 'Returning', creator.returning_rate === null ? null : `${creator.returning_rate}%`, null],
    [ar ? 'القصص' : 'Stories', metrics?.story_views ?? null, null],
    [ar ? 'سبوتلايت' : 'Spotlight', metrics?.spotlight_views ?? null, null],
    [ar ? 'مدة المشاهدة' : 'Watch time', metrics?.avg_view_time === undefined ? null : `${metrics.avg_view_time}s`, null],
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
  const usual = ([['views', ar ? 'معتاد المشاهدة' : 'Usual views'], ['likes', ar ? 'معتاد الإعجاب' : 'Usual like rate'], ['shares', ar ? 'معتاد المشاركة' : 'Usual share rate']] as const).flatMap(([key, label]) => {
    const known = mine.map((p) => read(p, key)).filter((v): v is number => v !== null)
    if (known.length < 3) return []
    const value = median(known)

    return [[label, key === 'views' ? compact(value) : percent(value), null] as [string, string, Change]]
  })
  const tiles = [...figures, ...usual]
  const families = [...new Set(posts.map((p) => p.provider as string))]
  const everything = [...ads.filter((a) => !posts.some((p) => p.id === a.id)), ...posts]
  const shown = (platform === 'ads' ? ads : everything.filter((p) => platform === '' || p.provider === platform)).slice(0, 12)

  return (
    <div className="flex flex-col gap-4" data-testid="cn-profile">
      <p className="cn-small cn-dim"><button type="button" className="cn-dim" onClick={onBack}>{ar ? 'اكتشف' : 'Discover'}</button> › {creator.name}</p>
      <header className="flex flex-wrap items-center gap-3 rounded-xl border border-border p-3">
        <Face url={creator.avatar_url} name={creator.name} large />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 className="break-words text-lg font-bold text-text-primary" dir="auto">{creator.name}</h2>
          <p className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
            {creator.handle && <bdi dir="ltr">@{creator.handle}</bdi>}
            {creator.platforms.map((p) => <PlatformDot key={p} platform={p} ar={ar} size={18} />)}
          </p>
          <Partnership creator={creator} ar={ar} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canManage && <AddToList creatorId={creator.id} ar={ar} />}
          <button type="button" className="cn-btn" onClick={() => void navigator.clipboard?.writeText(window.location.href).then(() => setCopied(true))}>
            <Share2 size={14} aria-hidden />{copied ? (ar ? 'نُسخ الرابط' : 'Link copied') : (ar ? 'مشاركة' : 'Share')}
          </button>
          <Contact creator={creator} ar={ar} />
        </div>
      </header>

      <Tiles items={tiles.map(([label, value, change]) => ({
        key: label, label, value: typeof value === 'number' ? compact(value) : value,
        note: change && (
          <dd className={`tnum text-xs font-bold ${change.percent < 0 ? 'text-danger' : 'text-success'}`}>
            <bdi dir="ltr">{change.percent > 0 ? '+' : ''}{change.percent}%</bdi> {ar ? `خلال ${countedAr(change.days, { one: 'يوم', two: 'يومان', few: 'أيام', many: 'يومًا' })}` : `over ${countedEn(change.days, 'day', 'days')}`}
          </dd>
        ),
      }))} />

      <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(320px,100%),1fr))]">
        <ViewsChart posts={mine} ar={ar} height={220} />
        <Funnel testid="from-views" title={ar ? 'القمع التسويقي' : 'Funnel'} rows={fromViews(mine, ar)} />
      </div>

      {/* One grid for everything they published, so a lone advertisement never stands beside a hole; a chip narrows it. */}
      {(posts.length > 0 || ads.length > 0) && (
        <section data-testid="cn-content">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-text-primary">{ar ? 'المحتوى' : 'Content'}</h4>
            <div className="cn-chips">
              <button type="button" className="cn-chip" aria-pressed={platform === ''} onClick={() => setPlatform('')}>{ar ? 'الكل' : 'All'}</button>
              {ads.length > 0 && <button type="button" data-testid="cn-ads" className="cn-chip" aria-pressed={platform === 'ads'} onClick={() => setPlatform('ads')} title={ar ? 'تعاوناتك المنشورة، ومنشورات يذكر نصها أنها إعلان' : 'Your published work, and posts whose caption says ad'}>{ar ? 'الإعلانات' : 'Ads'} <span className="tnum">{ads.length}</span></button>}
              {families.length > 1 && families.map((f) => <button key={f} type="button" className="cn-chip" aria-pressed={platform === f} onClick={() => setPlatform(f)}><PlatformDot platform={f} ar={ar} size={14} /></button>)}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-4">
            {shown.map((piece, at) => <ContentCard key={piece.id} piece={piece} all={posts} ar={ar} onOpen={() => setOpen({ pieces: shown, at })} />)}
          </div>
        </section>
      )}

      {audience && <AudienceSection audience={audience} ar={ar} />}

      {work.length > 0 && (
        <section className="rounded-xl border border-border p-3">
          <h4 className="mb-2 text-sm font-bold text-text-primary">{ar ? 'أداؤه معك' : 'Work with you'}</h4>
          <ul className="flex flex-col gap-1">
            {work.map((w) => <li key={w.id} className="text-xs text-text-secondary">{w.title}{w.brand && <span className="text-text-muted"> · {w.brand}</span>}</li>)}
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
