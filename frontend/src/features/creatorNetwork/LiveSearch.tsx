/**
 * CREATOR-DISCOVERY-API-001 — Owner 2026-12-14: «connect the platforms directly, not an import». Search a platform's own
 * creator API, open a creator with their figures, audience and latest content, and keep them on the roster.
 *
 * The figures are the platform's; one it does not give is left out. A platform that is not ready says what it needs.
 */
import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Search } from 'lucide-react'
import { toApiError } from '@/lib/api/client'
import { compact } from '@/features/influencers/compact'
import { fetchLiveProfile, fetchLiveSources, keepLiveCreator, searchLive, type CreatorCard, type LiveCreator, type LiveFilters, type LivePlatform, type LiveSource } from './api'
import { ContentPopup, type Piece } from './ContentPopup'
import { AudienceSection, Tiles, ViewsChart, percent } from './figures'
import { ContentCard } from './Profile'
import { Card, Face, PlatformDot } from './parts'
import { Num } from '@/components/ui/Num'

type Go = (next: Record<string, string>) => void

/** The platform's own reason when there is one, never only «the data is invalid». */
const why = (error: unknown): string => { const e = toApiError(error); return e.errors?.platform?.[0] ?? e.message }

const NAMES: Record<LivePlatform, { ar: string; en: string }> = {
  snapchat: { ar: 'سناب', en: 'Snapchat' }, tiktok: { ar: 'تيك توك', en: 'TikTok' }, instagram: { ar: 'إنستغرام', en: 'Instagram' }, youtube: { ar: 'يوتيوب', en: 'YouTube' },
}
const STATES = { ready: { ar: 'جاهز', en: 'Ready' }, needs_connect: { ar: 'يحتاج ربط', en: 'Connect' }, needs_keys: { ar: 'يحتاج مفاتيح', en: 'Needs keys' } }
const COUNTRIES = ['SA', 'AE', 'KW', 'QA', 'BH', 'OM', 'EG']
const family = (p: LivePlatform): string => (p === 'instagram' ? 'meta' : p)

const asCard = (c: LiveCreator): CreatorCard => ({
  id: c.handle ?? '', name: c.name ?? c.handle ?? '', handle: c.handle, country: c.country, categories: [], avatar_url: c.avatar_url,
  platforms: [family(c.platform)], partnership: null, followers: c.followers, views_28d: null, returning_rate: null, stills: [],
  source: 'connected', updated_at: null, email: null, phone: null,
})

export function LiveSearch({ ar, canManage, go, platform, handle }: { ar: boolean; canManage: boolean; go: Go; platform: string | null; handle: string | null }) {
  const sources = useQuery({ queryKey: ['creator-network', 'live', 'sources'], queryFn: fetchLiveSources, retry: false })
  const list = sources.data ?? []
  const current = list.find((s) => s.platform === platform) ?? list.find((s) => s.state === 'ready') ?? list[0]

  if (sources.isError) return <p role="alert">{why(sources.error)}</p>
  if (!current) return <p className="cn-small cn-dim">…</p>
  if (handle) return <LiveProfileView key={`${current.platform}/${handle}`} ar={ar} canManage={canManage} go={go} platform={current.platform} handle={handle} />

  return (
    <div className="flex flex-col gap-4" data-testid="cn-live">
      <div className="flex flex-wrap gap-2" role="group" aria-label={ar ? 'المنصة' : 'Platform'}>
        {list.map((s) => {
          const name = `${ar ? NAMES[s.platform].ar : NAMES[s.platform].en} · ${ar ? STATES[s.state].ar : STATES[s.state].en}`

          return (
            <button key={s.platform} type="button" data-testid={`live-${s.platform}`} aria-label={name} title={name} aria-pressed={s.platform === current.platform} onClick={() => go({ view: 'live', platform: s.platform })}
              className={`relative grid h-12 w-12 place-items-center rounded-xl border ${s.platform === current.platform ? 'border-brand-600 bg-brand-600/10' : 'border-border'}`}>
              <PlatformDot platform={family(s.platform)} ar={ar} size={24} />
              <span aria-hidden className={`absolute end-1.5 top-1.5 h-2 w-2 rounded-full ${s.state === 'ready' ? 'bg-success' : 'bg-warning'}`} />
            </button>
          )
        })}
      </div>
      {current.state === 'ready'
        ? <LiveResults key={current.platform} ar={ar} go={go} platform={current.platform} />
        : <Setup ar={ar} source={current} />}
    </div>
  )
}

function Setup({ ar, source }: { ar: boolean; source: LiveSource }) {
  const agency = useLocation().pathname.startsWith('/agency')
  const keys = source.state === 'needs_keys'

  return (
    <div className="cn-box cn-empty" data-testid="live-setup">
      <PlatformDot platform={family(source.platform)} ar={ar} size={28} />
      <p className="cn-h3">{keys ? (ar ? 'أدخل مفاتيح التطبيق' : 'Enter the app keys') : (ar ? 'اربط الحساب' : 'Connect the account')}</p>
      <p className="cn-small cn-dim">{keys
        ? (ar ? 'لوحة إدارة المنصة › التكاملات' : 'Platform admin › Integrations')
        : source.platform === 'tiktok'
          ? (ar ? 'أضف صلاحية TikTok One للتطبيق، ثم أعد ربط تيك توك' : 'Add the TikTok One permission to the app, then reconnect TikTok')
          : (ar ? 'التكاملات › المنصات' : 'Integrations › Platforms')}</p>
      {!keys && agency && <Link className="cn-btn cn-btn-main" to="/agency/integrations?section=platforms">{ar ? 'فتح التكاملات' : 'Open integrations'}</Link>}
    </div>
  )
}

function LiveResults({ ar, go, platform }: { ar: boolean; go: Go; platform: LivePlatform }) {
  const [term, setTerm] = useState('')
  const [country, setCountry] = useState('SA')
  const [min, setMin] = useState(0)
  // Nothing is asked until «بحث»: each search spends the app's quota with the platform.
  const [asked, setAsked] = useState<LiveFilters | null>(null)
  const results = useInfiniteQuery({
    queryKey: ['creator-network', 'live', platform, asked],
    queryFn: ({ pageParam }) => searchLive(platform, { ...asked, page: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next ?? undefined,
    enabled: asked !== null,
    retry: false,
    staleTime: 5 * 60_000,
  })
  const creators = results.data?.pages.flatMap((p) => p.creators) ?? []
  const region = new Intl.DisplayNames([ar ? 'ar' : 'en'], { type: 'region' })

  return (
    <>
      <form role="search" className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); setAsked({ q: term.trim(), country, min_followers: min }) }}>
        <input className="min-w-0 flex-[1_1_220px] rounded-lg border border-border bg-surface px-3 py-2 text-sm" value={term} onChange={(e) => setTerm(e.target.value)} placeholder={ar ? 'اسم أو مجال' : 'Name or niche'} aria-label={ar ? 'ابحث في المنصة' : 'Search the platform'} />
        <select className="rounded-lg border border-border bg-surface px-2 py-2 text-sm" value={country} onChange={(e) => setCountry(e.target.value)} aria-label={ar ? 'الدولة' : 'Country'}>
          {COUNTRIES.map((c) => <option key={c} value={c}>{region.of(c)}</option>)}
        </select>
        <select className="rounded-lg border border-border bg-surface px-2 py-2 text-sm" value={min} onChange={(e) => setMin(Number(e.target.value))} aria-label={ar ? 'المتابعون' : 'Followers'}>
          <option value={0}>{ar ? 'كل الأحجام' : 'Any size'}</option>
          {[10_000, 100_000, 500_000, 1_000_000].map((n) => <option key={n} value={n}>{`+${compact(n)}`}</option>)}
        </select>
        <button type="submit" className="cn-btn cn-btn-main"><Search size={15} aria-hidden />{ar ? 'بحث' : 'Search'}</button>
      </form>
      {results.isError && <p role="alert" className="text-sm text-danger">{why(results.error)}</p>}
      {asked !== null && results.isFetching && creators.length === 0 && <p className="cn-small cn-dim">…</p>}
      {results.isSuccess && creators.length === 0 && <p className="cn-small cn-dim">{ar ? 'لا نتائج' : 'No results'}</p>}
      <div className="cn-grid">
        {creators.filter((c) => c.handle).map((c) => <Card key={c.handle} creator={asCard(c)} ar={ar} canManage={false} onOpen={(id) => go({ view: 'live', platform, handle: id })} />)}
      </div>
      {results.hasNextPage && <button type="button" className="cn-btn self-center" disabled={results.isFetchingNextPage} onClick={() => void results.fetchNextPage()}>{ar ? 'المزيد' : 'More'}</button>}
    </>
  )
}

function LiveProfileView({ ar, canManage, go, platform, handle }: { ar: boolean; canManage: boolean; go: Go; platform: LivePlatform; handle: string }) {
  const [open, setOpen] = useState<number | null>(null)
  const client = useQueryClient()
  const query = useQuery({ queryKey: ['creator-network', 'live', platform, 'profile', handle], queryFn: () => fetchLiveProfile(platform, handle), retry: false, staleTime: 5 * 60_000 })
  const keep = useMutation({
    mutationFn: () => keepLiveCreator(platform, handle),
    onSuccess: (kept) => { void client.invalidateQueries({ queryKey: ['creator-network', 'discover'] }); go({ view: 'creator', id: kept.id }) },
  })
  const back = <p className="cn-small cn-dim"><button type="button" className="cn-dim" onClick={() => go({ view: 'live', platform })}>{ar ? NAMES[platform].ar : NAMES[platform].en}</button> › <Num>@{handle}</Num></p>

  if (query.isPending) return <>{back}<p className="cn-small cn-dim">…</p></>
  if (query.isError) return <>{back}<p role="alert" className="text-sm text-danger">{why(query.error)}</p></>

  const p = query.data
  const posts: Piece[] = p.posts.map((x) => ({
    id: x.id, provider: family(platform), embed: x.embed, thumbnail: x.thumbnail_url, url: x.url, title: x.title, brand: null, ad: false, published_at: x.published_at,
    stats: { views: x.views, likes: x.likes, comments: x.comments, shares: x.shares },
  }))
  const tiles = ([
    [ar ? 'المتابعون' : 'Followers', p.followers === null ? null : compact(p.followers)],
    [ar ? 'معدل التفاعل' : 'Engagement', p.engagement_rate === null ? null : percent(p.engagement_rate)],
    [ar ? 'وسيط المشاهدات' : 'Median views', p.median_views === null ? null : compact(p.median_views)],
    [ar ? 'الإعجابات' : 'Likes', p.likes === null ? null : compact(p.likes)],
    [ar ? 'المنشورات' : 'Posts', p.posts_count === null ? null : compact(p.posts_count)],
  ] as Array<[string, string | null]>).filter((t): t is [string, string] => t[1] !== null)

  return (
    <div className="flex flex-col gap-4" data-testid="live-profile">
      {back}
      <header className="flex flex-wrap items-center gap-3 rounded-xl border border-border p-3">
        <Face url={p.avatar_url} name={p.name ?? handle} large />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 className="break-words text-lg font-bold text-text-primary" dir="auto">{p.name ?? handle}</h2>
          <p className="flex items-center gap-2 text-xs text-text-muted"><PlatformDot platform={family(platform)} ar={ar} size={18} />{p.url ? <a href={p.url} target="_blank" rel="noreferrer"><Num>@{p.handle ?? handle}</Num></a> : <Num>@{p.handle ?? handle}</Num>}</p>
          {p.bio && <p className="line-clamp-2 text-xs text-text-secondary" dir="auto">{p.bio}</p>}
        </div>
        {canManage && <button type="button" className="cn-btn cn-btn-main" disabled={keep.isPending} onClick={() => keep.mutate()}><Plus size={15} aria-hidden />{ar ? 'أضف لقائمتي' : 'Add to roster'}</button>}
      </header>
      {keep.isError && <p role="alert" className="text-sm text-danger">{why(keep.error)}</p>}
      <Tiles items={tiles.map(([label, value]) => ({ key: label, label, value }))} />
      <ViewsChart posts={posts} ar={ar} height={220} />
      {posts.length > 0 && (
        <section>
          <h4 className="mb-2 text-sm font-bold text-text-primary">{ar ? 'آخر المحتوى' : 'Latest content'}</h4>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-4">
            {posts.map((piece, at) => <ContentCard key={piece.id} piece={piece} all={posts} ar={ar} onOpen={() => setOpen(at)} />)}
          </div>
        </section>
      )}
      {p.audience && !Array.isArray(p.audience) && <AudienceSection audience={p.audience} ar={ar} />}
      {open !== null && <ContentPopup pieces={posts} at={open} all={posts} creator={asCard(p)} ar={ar} canManage={false} onMove={setOpen} onClose={() => setOpen(null)} />}
    </div>
  )
}
