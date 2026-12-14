import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Play, Share2 } from 'lucide-react'
import { localStill } from '@/features/content/providerMedia'
import { compact } from '@/features/influencers/compact'
import { toApiError } from '@/lib/api/client'
import { fetchCreator } from './api'
import { AudienceSection } from './Audience'
import { ContentPopup, type Piece } from './ContentPopup'
import { AddToList, Contact, Face, Partnership, PlatformDot, Skeletons } from './parts'

/** A tile of one's content: its picture, a play mark, and the figure it did best on. */
function Tile({ piece, ar, onOpen }: { piece: Piece; ar: boolean; onOpen: () => void }) {
  const still = localStill(piece.thumbnail)
  const figure = piece.stats.views ?? piece.stats.impressions ?? null

  return (
    <button type="button" className="cn-tile" data-testid={`piece-${piece.id}`} onClick={onOpen} aria-label={piece.title ?? piece.brand ?? (ar ? 'محتوى' : 'Content')}>
      {still ? <img src={still} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span className="cn-tile-text">{piece.brand ?? piece.title ?? ''}</span>}
      <i aria-hidden><Play size={15} /></i>
      {piece.provider && <span className="cn-tile-mark"><PlatformDot platform={piece.provider} ar={ar} size={13} /></span>}
      {figure !== null && <b className="tnum" dir="ltr">{compact(figure)}</b>}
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
    [ar ? 'المشاهدات' : 'View Count', creator.views_28d, null],
    [ar ? 'شريحة العائدين' : 'Returning User Rate Percentile', creator.returning_rate === null ? null : `${creator.returning_rate}%`, null],
    [ar ? 'مشاهدات القصص' : 'Story Views', metrics?.story_views ?? null, null],
    [ar ? 'مشاهدات سبوتلايت' : 'Spotlight Views', metrics?.spotlight_views ?? null, null],
    [ar ? 'متوسط المشاهدة' : 'Avg View Time', metrics?.avg_view_time === undefined ? null : `${metrics.avg_view_time}s`, null],
  ].filter(([, v]) => v !== null) as Array<[string, number | string, number | null]>

  const posts: Piece[] = accounts.flatMap((a) => a.posts.map((p) => ({
    id: p.id, provider: a.provider, embed: p.embed ?? null, thumbnail: p.thumbnail_url, url: p.url, title: p.caption, brand: null,
    ad: p.ad === true, published_at: p.published_at,
    stats: { views: p.views, reach: p.reach ?? null, likes: p.likes, comments: p.comments, shares: p.shares, saves: p.saves ?? null },
  }))).sort((a, b) => (b.published_at ?? '').localeCompare(a.published_at ?? ''))
  // Work published with them first, then their own posts that call themselves advertisements.
  const ads: Piece[] = [
    ...(query.data.ads ?? []).map((d): Piece => ({
      id: d.id, provider: d.provider, embed: d.embed, thumbnail: null, url: d.url, title: d.title, brand: d.brand, ad: true, published_at: d.published_at, stats: d.figures,
    })),
    ...posts.filter((p) => p.ad),
  ]
  const families = [...new Set(posts.map((p) => p.provider as string))]
  const shown = posts.filter((p) => platform === '' || p.provider === platform).slice(0, 12)

  return (
    <div className="flex flex-col gap-4" data-testid="cn-profile">
      <p className="cn-small cn-dim"><button type="button" className="cn-dim" onClick={onBack}>{ar ? 'اكتشف' : 'Discover'}</button> › {creator.name}</p>
      <header className="cn-box flex flex-wrap items-center gap-4">
        <Face url={creator.avatar_url} name={creator.name} large />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 className="cn-title truncate">{creator.name}</h2>
          {creator.handle && <p className="cn-dim"><span dir="ltr">@{creator.handle}</span></p>}
          <p className="flex flex-wrap items-center gap-3">{creator.platforms.map((p) => <PlatformDot key={p} platform={p} ar={ar} size={24} />)}</p>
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

      {figures.length > 0 && (
        <section className="flex flex-col gap-2">
          <div className="cn-metrics">
            {figures.map(([label, value, change]) => (
              <div key={label} className="cn-metric">
                <p className="cn-label">{label}</p>
                <b className="tnum" dir="ltr">{typeof value === 'number' ? compact(value) : value}</b>
                {change !== null && <span className="cn-change tnum" data-down={change < 0 ? 'yes' : 'no'} dir="ltr">{change > 0 ? '+' : ''}{change}% · 28d</span>}
              </div>
            ))}
          </div>
          <p className="cn-tiny cn-dim">
            {creator.source === 'connected' ? (ar ? 'من الحساب المرتبط' : 'From the connected account') : (ar ? 'مُدخلة أو مستوردة' : 'Entered or imported')}
            {metrics?.as_of && <span className="tnum" dir="ltr"> · {metrics.as_of}</span>}
          </p>
        </section>
      )}

      {ads.length > 0 && (
        <section className="cn-box" data-testid="cn-ads">
          <h2 className="cn-h3">{ar ? 'آخر الإعلانات' : 'Latest ads'}</h2>
          <div className="cn-reel mt-2">
            {ads.slice(0, 12).map((piece, at) => <Tile key={piece.id} piece={piece} ar={ar} onOpen={() => setOpen({ pieces: ads, at })} />)}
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
          <div className="cn-reel mt-2">
            {shown.map((piece, at) => <Tile key={piece.id} piece={piece} ar={ar} onOpen={() => setOpen({ pieces: shown, at })} />)}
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
        <ContentPopup pieces={open.pieces} at={open.at} creator={creator} ar={ar} canManage={canManage}
          onMove={(at) => setOpen((o) => o && { ...o, at })} onClose={() => setOpen(null)} />
      )}
    </div>
  )
}
