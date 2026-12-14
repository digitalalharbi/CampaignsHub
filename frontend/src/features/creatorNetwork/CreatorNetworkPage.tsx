import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { Bookmark, Compass, List, Radio, SendHorizontal, Upload, Wand2, X } from 'lucide-react'
import { localStill } from '@/features/content/providerMedia'
import { compact } from '@/features/influencers/compact'
import { toApiError } from '@/lib/api/client'
import { LiveSearch } from './LiveSearch'
import { useUi } from '@/stores/ui'
import {
  createList, deleteList, fetchCreators, fetchDiscover, fetchList, fetchLists, fetchSearches, importCreators, removeFromList, saveSearch,
  type CreatorCard, type Filters,
} from './api'
import { categoryLook } from './categories'
import { COLUMNS, parseCreators } from './csv'
import { Card, Face, PLATFORMS, PlatformDot, Skeletons, platformName } from './parts'
import { Profile } from './Profile'
import './network.css'

type Go = (next: Record<string, string>) => void

const FILTER_KEYS = ['q', 'platform', 'category', 'country', 'min_followers', 'min_views', 'partnership'] as const

function filtersFrom(params: URLSearchParams): Filters {
  const out: Record<string, string | number | boolean> = {}
  for (const key of FILTER_KEYS) {
    const value = params.get(key)
    if (value === null || value === '') continue
    out[key] = key === 'min_followers' || key === 'min_views' ? Number(value) : key === 'partnership' ? true : value
  }

  return out as Filters
}

const asParams = (f: Filters): Record<string, string> =>
  Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined && v !== '' && v !== false && v !== 0).map(([k, v]) => [k, v === true ? '1' : String(v)]))

/**
 * CREATOR-NETWORK-001 — the creator network inside the influencers section: discover, search, a creator, lists, import.
 * Where the reader is lives in the address, so Back and a shared link work.
 */
export function CreatorNetworkPage({ extra }: { extra?: ReactNode } = {}) {
  const ar = useUi((s) => s.locale) === 'ar'
  const [params, setParams] = useSearchParams()
  const go: Go = (next) => setParams(next)
  const view = params.get('view') ?? 'discover'
  const discover = useQuery({ queryKey: ['creator-network', 'discover'], queryFn: fetchDiscover, retry: false })
  const searches = useQuery({ queryKey: ['creator-network', 'searches'], queryFn: fetchSearches, retry: false })
  const canManage = discover.data?.can_manage ?? false

  const searching = view === 'search'
  const nav = (key: string, label: string, icon: ReactNode) => (
    <button type="button" className="cn-nav" aria-current={view === key || (key === 'discover' && (searching || view === 'all')) ? 'page' : undefined} onClick={() => go(key === 'discover' ? {} : { view: key })} data-testid={`cn-nav-${key}`}>
      {icon}{label}
    </button>
  )

  return (
    <div className="cn" data-testid="creator-network">
      <nav className="cn-side" aria-label={ar ? 'شبكة صنّاع المحتوى' : 'Creator network'}>
        {nav('discover', ar ? 'اكتشف' : 'Discover', <Compass size={15} aria-hidden />)}
        {nav('live', ar ? 'المنصات' : 'Platforms', <Radio size={15} aria-hidden />)}
        {nav('lists', ar ? 'القوائم' : 'Lists', <List size={15} aria-hidden />)}
        {canManage && nav('import', ar ? 'استيراد' : 'Import', <Upload size={15} aria-hidden />)}
        {extra}
      </nav>
      <div className="cn-main">
        {(view === 'discover' || searching) && (
          <DiscoverView ar={ar} data={discover.data} error={discover.error} canManage={canManage} go={go} filters={filtersFrom(params)} searching={searching}
            saved={searches.data ?? []} typed={(next) => setParams(next, { replace: true })} />
        )}
        {view === 'all' && <ResultsView ar={ar} canManage={canManage} go={go} filters={filtersFrom(params)} title={params.get('title') ?? (ar ? 'كل المبدعين' : 'All creators')} />}
        {view === 'creator' && <Profile id={params.get('id') ?? ''} ar={ar} canManage={canManage} onBack={() => go({})} />}
        {view === 'live' && <LiveSearch ar={ar} canManage={canManage} go={go} platform={params.get('platform')} handle={params.get('handle')} />}
        {view === 'lists' && <ListsView ar={ar} canManage={canManage} go={go} open={params.get('list')} />}
        {view === 'import' && <ImportView ar={ar} go={go} />}
      </div>
    </div>
  )
}

function Cards({ creators, ar, canManage, go }: { creators: CreatorCard[]; ar: boolean; canManage: boolean; go: Go }) {
  return (
    <div className="cn-grid">
      {creators.map((c) => <Card key={c.id} creator={c} ar={ar} canManage={canManage} onOpen={(id) => go({ view: 'creator', id })} />)}
    </div>
  )
}

type Example = { label: string; filters: Filters }

/** Ready-made searches. Each one is exactly the filters it applies, so an example never promises more than search does. */
const examples = (ar: boolean, industry?: string): Example[] => [
  { label: ar ? 'مبدعو تيك توك فوق 100K متابع' : 'TikTok creators over 100K followers', filters: { platform: 'tiktok', min_followers: 100_000 } },
  { label: ar ? 'مبدعو سناب فوق 100K مشاهدة' : 'Snapchat creators over 100K views', filters: { platform: 'snapchat', min_views: 100_000 } },
  { label: ar ? 'من لديهم خبرة شراكات' : 'Creators with partnership experience', filters: { partnership: true } },
  ...(industry ? [{ label: ar ? `مبدعون في ${industry}` : `Creators in ${industry}`, filters: { category: industry } }] : []),
]

/** The large box, and under it the platforms: the two ways to start. */
function AskBox({ ar, term, onTerm, onSearch }: { ar: boolean; term: string; onTerm: (v: string) => void; onSearch: () => void }) {
  return (
    <form className="cn-ask" role="search" onSubmit={(e) => { e.preventDefault(); onSearch() }}>
      <textarea value={term} onChange={(e) => onTerm(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); onSearch() } }}
        placeholder={ar ? 'صف ما تبحث عنه: اسم، مجال، دولة، منصة أو علامة…' : 'Describe what you want to find: a name, niche, country, platform or brand…'} aria-label={ar ? 'ابحث' : 'Search'} />
      <div className="cn-ask-foot">
        <button type="button" className="cn-ask-clear" data-on={term !== '' ? 'yes' : undefined} onClick={() => onTerm('')}><X size={14} aria-hidden />{ar ? 'مسح' : 'Clear'}</button>
        <button type="submit" className="cn-ask-go" data-on={term !== '' ? 'yes' : undefined} aria-label={ar ? 'بحث' : 'Search'}><SendHorizontal size={17} aria-hidden /></button>
      </div>
    </form>
  )
}

function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="cn-box cn-empty">
      <Bookmark size={22} aria-hidden />
      <p className="cn-h3">{title}</p>
      <div className="flex flex-wrap justify-center gap-2">{children}</div>
    </div>
  )
}

function useResults(filters: Filters) {
  return useInfiniteQuery({
    queryKey: ['creator-network', 'results', filters],
    queryFn: ({ pageParam }) => fetchCreators(filters, pageParam),
    initialPageParam: 1,
    getNextPageParam: (last) => last.next_page ?? undefined,
    retry: false,
  })
}

function Results({ ar, canManage, go, filters }: { ar: boolean; canManage: boolean; go: Go; filters: Filters }) {
  const results = useResults(filters)
  const creators = results.data?.pages.flatMap((p) => p.creators) ?? []
  if (results.isPending) return <Skeletons />
  if (results.isError) return <p role="alert">{toApiError(results.error).message}</p>
  if (creators.length === 0) return <Empty title={ar ? 'لا نتائج' : 'No results'} />

  return (
    <>
      <p className="cn-small cn-dim tnum">{(results.data.pages[0]?.total ?? 0).toLocaleString('en-US')} {ar ? 'مبدع' : 'creators'}</p>
      <Cards creators={creators} ar={ar} canManage={canManage} go={go} />
      {results.hasNextPage && <button type="button" className="cn-btn self-center" disabled={results.isFetchingNextPage} onClick={() => void results.fetchNextPage()}>{ar ? 'المزيد' : 'More'}</button>}
    </>
  )
}

function ResultsView({ ar, canManage, go, filters, title }: { ar: boolean; canManage: boolean; go: Go; filters: Filters; title: string }) {
  return (
    <>
      <p className="cn-small cn-dim"><button type="button" onClick={() => go({})}>{ar ? 'اكتشف' : 'Discover'}</button> › {title}</p>
      <h2 className="cn-title">{title}</h2>
      <Results ar={ar} canManage={canManage} go={go} filters={filters} />
    </>
  )
}

const FOLLOWERS = [10_000, 100_000, 500_000, 1_000_000]

/** Discover is the search: the sections stand while nothing is asked, and results take their place as soon as it is. */
function DiscoverView({ ar, data, error, canManage, go, filters, searching, saved, typed }: {
  ar: boolean; data: Awaited<ReturnType<typeof fetchDiscover>> | undefined; error: unknown; canManage: boolean; go: Go
  filters: Filters; searching: boolean; saved: Array<{ id: string; title: string; filters: Filters }>; typed: Go
}) {
  const [term, setTerm] = useState(filters.q ?? '')
  const pushed = useRef(filters.q ?? '')
  const client = useQueryClient()
  const set = (patch: Filters) => go({ view: 'search', ...asParams({ ...filters, q: term.trim(), ...patch }) })
  const chosen = Object.keys(filters).length > 0

  // Typing searches by itself after a short pause; the address is replaced so Back does not walk through every letter.
  useEffect(() => {
    const q = term.trim()
    if (q === (filters.q ?? '')) return
    const timer = setTimeout(() => {
      pushed.current = q
      const next = asParams({ ...filters, q })
      typed(Object.keys(next).length > 0 ? { view: 'search', ...next } : {})
    }, 300)

    return () => clearTimeout(timer)
  }, [term, filters, typed])

  // A saved search, an example or Back changes the address from outside; the box follows it.
  useEffect(() => {
    if ((filters.q ?? '') !== pushed.current) { pushed.current = filters.q ?? ''; setTerm(filters.q ?? '') }
  }, [filters.q])

  const save = useMutation({
    mutationFn: () => saveSearch([filters.q, filters.platform && platformName(filters.platform, ar), filters.category, filters.country, filters.min_followers && `+${compact(filters.min_followers)}`].filter(Boolean).join(' · ') || (ar ? 'بحث' : 'Search'), filters),
    onSuccess: () => void client.invalidateQueries({ queryKey: ['creator-network', 'searches'] }),
  })

  const section = (title: string, hint: string, creators: CreatorCard[], more: Record<string, string>) => creators.length > 0 && (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2 className="cn-h2">{title}</h2><p className="cn-small cn-dim">{hint}</p></div>
        <button type="button" className="cn-btn" onClick={() => go({ view: 'all', title, ...more })}>{ar ? 'عرض المزيد' : 'See More'}</button>
      </div>
      <Cards creators={creators.slice(0, 6)} ar={ar} canManage={canManage} go={go} />
    </section>
  )
  const thumbs = data?.content.filter((c) => localStill(c.thumbnail_url)) ?? []

  return (
    <>
      <header className="cn-hero">
        <h2 className="cn-display">{ar ? 'اكتشف ' : 'Discover '}<span className="cn-wave">{ar ? 'صنّاع المحتوى' : 'creators'}</span></h2>
        <p className="cn-dim">{ar ? 'من كل المنصات في مكان واحد' : 'Every platform in one place'}{data && data.total > 0 && <span className="tnum"> · {data.total.toLocaleString('en-US')} {ar ? 'مبدع' : 'creators'}</span>}</p>
        <div className="cn-platforms" data-chosen={filters.platform ? 'yes' : undefined} role="group" aria-label={ar ? 'المنصة' : 'Platform'}>
          {PLATFORMS.map((p) => (
            <button key={p.key} type="button" className="cn-platform" data-platform={p.key} aria-label={platformName(p.key, ar)} title={platformName(p.key, ar)} aria-pressed={filters.platform === p.key}
              onClick={() => set({ platform: filters.platform === p.key ? '' : p.key })}><PlatformDot platform={p.key} ar={ar} size={22} /></button>
          ))}
        </div>
        <AskBox ar={ar} term={term} onTerm={setTerm} onSearch={() => set({ q: term.trim() })} />
        <div className="cn-chips cn-center">
          {examples(ar, data?.industries[0]?.name).map((x) => (
            <button key={x.label} type="button" className="cn-chip" onClick={() => { pushed.current = ''; setTerm(''); go({ view: 'search', ...asParams(x.filters) }) }}><Wand2 size={13} aria-hidden />{x.label}</button>
          ))}
        </div>
      </header>

      {searching ? (
        <>
          <div className="cn-chips" role="group" aria-label={ar ? 'المتابعون' : 'Followers'}>
            {FOLLOWERS.map((n) => <button key={n} type="button" className="cn-chip" aria-pressed={filters.min_followers === n} onClick={() => set({ min_followers: filters.min_followers === n ? 0 : n })}><span dir="ltr">+{compact(n)}</span></button>)}
            <button type="button" className="cn-chip" aria-pressed={filters.partnership === true} onClick={() => set({ partnership: !filters.partnership })}>{ar ? 'خبرة شراكات' : 'Partnership experience'}</button>
            {filters.category && <button type="button" className="cn-chip" aria-pressed onClick={() => set({ category: '' })}>{filters.category} ×</button>}
            {filters.min_views && <button type="button" className="cn-chip" aria-pressed onClick={() => set({ min_views: 0 })}><span dir="ltr">+{compact(filters.min_views)}</span> {ar ? 'مشاهدة' : 'views'} ×</button>}
            {chosen && <button type="button" className="cn-chip" disabled={save.isPending} onClick={() => save.mutate()}><Bookmark size={13} aria-hidden />{save.isSuccess ? (ar ? 'حُفظ' : 'Saved') : (ar ? 'حفظ البحث' : 'Save search')}</button>}
            {chosen && <button type="button" className="cn-chip" onClick={() => { pushed.current = ''; setTerm(''); go({}) }}><X size={13} aria-hidden />{ar ? 'مسح الكل' : 'Clear all'}</button>}
          </div>
          <Results ar={ar} canManage={canManage} go={go} filters={filters} />
        </>
      ) : (
        <>
          {saved.length > 0 && (
            <div className="cn-chips" aria-label={ar ? 'البحوث المحفوظة' : 'Searches'} role="group">
              {saved.map((x) => <button key={x.id} type="button" className="cn-chip" onClick={() => go({ view: 'search', ...asParams(x.filters) })}><Bookmark size={13} aria-hidden />{x.title}</button>)}
            </div>
          )}
          {error ? <p role="alert">{toApiError(error).message}</p> : null}
          {!data && !error && <Skeletons />}
          {data && data.total === 0 && (
            <Empty title={ar ? 'لا مبدعين بعد' : 'No creators yet'}>
              <button type="button" className="cn-btn cn-btn-main" onClick={() => go({ view: 'live' })}>{ar ? 'ابحث في المنصات' : 'Search the platforms'}</button>
              {canManage && <button type="button" className="cn-btn" onClick={() => go({ view: 'import' })}>{ar ? 'استيراد مبدعين' : 'Import creators'}</button>}
            </Empty>
          )}
          {data && data.total > 0 && (
            <>
              {data.industries.length > 0 && (
                <div className="cn-cats">
                  {data.industries.map((i) => {
                    const { Icon, tone } = categoryLook(i.name)

                    return (
                      <button key={i.name} type="button" className="cn-cat" data-tone={tone} onClick={() => go({ view: 'search', category: i.name })}>
                        <Icon className="cn-cat-mark" size={64} aria-hidden />
                        <span className="cn-cat-ico"><Icon size={20} aria-hidden /></span>
                        <span className="cn-h2 cn-clip">{i.name}</span>
                        <span className="cn-faces">
                          {i.creators.slice(0, 3).map((c) => <Face key={c.id} url={c.avatar_url} name={c.name} />)}
                          <b className="cn-count tnum">{(i.count ?? i.creators.length).toLocaleString('en-US')}</b>
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}
              {section(ar ? 'مبدعون لديهم خبرة شراكات' : 'Creators with brand partnership experience', ar ? 'عملوا معك سابقًا' : 'Creators who have worked with you', data.partnership, { partnership: '1' })}
              {thumbs.length > 0 && (
                <section className="flex flex-col gap-3">
                  <h2 className="cn-h2">{ar ? 'محتوى من المبدعين' : 'Content from creators'}</h2>
                  <div className="cn-strip">
                    {thumbs.slice(0, 8).map((c) => (
                      <button key={c.id} type="button" className="min-w-0 text-start" onClick={() => go({ view: 'creator', id: c.creator_id })}>
                        <img src={localStill(c.thumbnail_url) ?? undefined} alt="" loading="lazy" referrerPolicy="no-referrer" className="cn-still" />
                        <span className="cn-tiny block truncate">{c.creator}</span>
                        {c.views !== null && <span className="cn-tiny cn-dim tnum" dir="ltr">{compact(c.views)}</span>}
                      </button>
                    ))}
                  </div>
                </section>
              )}
              {data.industries.map((i) => <div key={i.name}>{section(ar ? `مبدعون في ${i.name}` : `Creators in ${i.name}`, ar ? 'يتوافق محتواهم مع المجال' : 'Creators whose content aligns with the industry', i.creators, { category: i.name })}</div>)}
              {section(ar ? 'المبدعون الأشهر' : 'Popular creators', ar ? 'الأكثر متابعة في شبكتك' : 'The most followed in your network', data.popular, {})}
            </>
          )}
        </>
      )}
    </>
  )
}

function ListsView({ ar, canManage, go, open }: { ar: boolean; canManage: boolean; go: Go; open: string | null }) {
  const client = useQueryClient()
  const [name, setName] = useState('')
  const lists = useQuery({ queryKey: ['creator-network', 'lists'], queryFn: fetchLists, retry: false })
  const list = useQuery({ queryKey: ['creator-network', 'list', open], queryFn: () => fetchList(open ?? ''), enabled: open !== null, retry: false })
  const refresh = () => void client.invalidateQueries({ queryKey: ['creator-network'] })
  const add = useMutation({ mutationFn: () => createList(name.trim()), onSuccess: () => { setName(''); refresh() } })
  const drop = useMutation({ mutationFn: deleteList, onSuccess: () => { refresh(); go({ view: 'lists' }) } })
  const take = useMutation({ mutationFn: (id: string) => removeFromList(open ?? '', id), onSuccess: refresh })

  if (open !== null) {
    return (
      <>
        <p className="cn-small cn-dim"><button type="button" onClick={() => go({ view: 'lists' })}>{ar ? 'القوائم' : 'Lists'}</button> › {list.data?.name}</p>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="cn-title">{list.data?.name}</h2>
          {canManage && <button type="button" className="cn-btn" disabled={drop.isPending} onClick={() => drop.mutate(open)}>{ar ? 'حذف القائمة' : 'Delete list'}</button>}
        </div>
        {list.isPending && <Skeletons />}
        {list.isError && <p role="alert">{toApiError(list.error).message}</p>}
        {list.data?.creators.length === 0 && <Empty title={ar ? 'القائمة فارغة' : 'This list is empty'}><button type="button" className="cn-btn" onClick={() => go({})}>{ar ? 'ابحث عن مبدعين' : 'Find creators'}</button></Empty>}
        <div className="cn-grid">
          {list.data?.creators.map((c) => (
            <div key={c.id} className="flex min-w-0 flex-col gap-2">
              <Card creator={c} ar={ar} canManage={false} onOpen={(id) => go({ view: 'creator', id })} />
              {canManage && <button type="button" className="cn-btn" onClick={() => take.mutate(c.id)}>{ar ? 'إزالة من القائمة' : 'Remove'}</button>}
            </div>
          ))}
        </div>
      </>
    )
  }

  return (
    <>
      <div><h2 className="cn-title">{ar ? 'المبدعون المحفوظون' : 'Saved Creators'}</h2><p className="cn-small cn-dim">{ar ? 'نظّم قوائم المبدعين' : 'Organize and manage your creator lists'}</p></div>
      <section className="cn-box flex flex-col gap-4">
        <h2 className="cn-h2">{ar ? 'القوائم المخصصة' : 'Custom Lists'}</h2>
        {canManage && (
          <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) add.mutate() }}>
            <input className="cn-field flex-1" value={name} onChange={(e) => setName(e.target.value)} placeholder={ar ? 'اسم القائمة' : 'List name'} aria-label={ar ? 'اسم القائمة' : 'List name'} />
            <button type="submit" className="cn-btn cn-btn-main" disabled={add.isPending || name.trim() === ''}>{ar ? 'قائمة جديدة' : 'New List'}</button>
          </form>
        )}
        {lists.data?.length === 0 && (
          <div className="cn-empty">
            <Bookmark size={22} aria-hidden />
            <p className="cn-h3">{ar ? 'لا توجد قوائم محفوظة بعد' : 'No saved lists yet'}</p>
            <button type="button" className="cn-btn" onClick={() => go({})}>{ar ? 'ابحث عن مبدعين' : 'Find creators'}</button>
          </div>
        )}
        <div className="cn-grid">
          {lists.data?.map((l, index) => (
            <button key={l.id} type="button" className="cn-cat" data-tone={index % 5} onClick={() => go({ view: 'lists', list: l.id })}>
              <Bookmark className="cn-cat-mark" size={64} aria-hidden />
              <span className="cn-cat-ico"><Bookmark size={20} aria-hidden /></span>
              <span className="cn-h2 cn-clip">{l.name}</span>
              <span className="cn-small tnum">{l.count.toLocaleString('en-US')} {ar ? 'مبدع' : 'creators'}</span>
            </button>
          ))}
        </div>
      </section>
    </>
  )
}

function ImportView({ ar, go }: { ar: boolean; go: Go }) {
  const client = useQueryClient()
  const [text, setText] = useState('')
  const parsed = parseCreators(text)
  const send = useMutation({ mutationFn: () => importCreators(parsed.rows.slice(0, 500)), onSuccess: () => void client.invalidateQueries({ queryKey: ['creator-network'] }) })
  const template = `data:text/csv;charset=utf-8,${encodeURIComponent(`﻿${COLUMNS.join(',')}\nمبدع 1,creator1,snapchat,1100000,20700000,52.8,,,,تجزئة,SA,\n`)}`

  return (
    <>
      <h2 className="cn-title">{ar ? 'استيراد مبدعين' : 'Import creators'}</h2>
      <section className="cn-box flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <a className="cn-btn" href={template} download="creators-template.csv">{ar ? 'تنزيل القالب' : 'Download template'}</a>
          <label className="cn-btn cn-btn-main cursor-pointer">
            {ar ? 'اختيار ملف CSV' : 'Choose a CSV file'}
            <input type="file" accept=".csv,text/csv,text/plain" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) void f.text().then((t) => { setText(t); send.reset() }) }} />
          </label>
        </div>
        <textarea className="cn-field" rows={6} dir="ltr" value={text} onChange={(e) => { setText(e.target.value); send.reset() }} placeholder={COLUMNS.join(',')} aria-label={ar ? 'الصق الصفوف' : 'Paste rows'} />
        {text !== '' && (
          <p className="cn-small tnum" data-testid="cn-import-preview">
            {ar ? 'جاهز' : 'Ready'}: {Math.min(500, parsed.rows.length)}
            {parsed.skipped > 0 && <span style={{ color: 'var(--cn-down)' }}> · {ar ? 'ناقص' : 'Incomplete'}: {parsed.skipped}</span>}
          </p>
        )}
        {parsed.rows.length > 0 && (
          <ul className="cn-small cn-dim">{parsed.rows.slice(0, 5).map((r, i) => <li key={i} className="flex items-center gap-1.5"><PlatformDot platform={r.platform} ar={ar} size={12} /><span className="truncate">{r.name} · <span dir="ltr">@{r.handle}</span></span></li>)}</ul>
        )}
        {send.isError && <p role="alert">{toApiError(send.error).message}</p>}
        {send.data
          ? <p className="cn-h3 tnum">{ar ? `أُضيف ${send.data.created} وحُدّث ${send.data.updated}` : `${send.data.created} added, ${send.data.updated} updated`} <button type="button" className="cn-btn" onClick={() => go({})}>{ar ? 'اكتشف' : 'Discover'}</button></p>
          : <button type="button" className="cn-btn cn-btn-main self-start" disabled={parsed.rows.length === 0 || send.isPending} onClick={() => send.mutate()}>{ar ? 'اعتماد الاستيراد' : 'Import'}</button>}
      </section>
    </>
  )
}
