import { useState } from 'react'
import { PlatformDot, platformName } from '@/features/creatorNetwork/parts'
import { Tiles } from '@/features/creatorNetwork/figures'
import { Bars, Donut, Split } from './Overview'
import { useQuery } from '@tanstack/react-query'
import { BarChart3, ExternalLink, MessageCircle, Search } from 'lucide-react'
import { Link } from 'react-router-dom'
import { CreatorProfile } from './CreatorProfile'
import { compact } from './compact'
import { localStill } from '@/features/content/providerMedia'
import { fetchRoster, type Influencer } from './api'
import { ErrorState, Skeleton } from '@/components/ui/States'
import { useUi } from '@/stores/ui'

/**
 * `/influencers/roster` — everyone the agency works with (INFL-001).
 *
 * Tenant-wide on purpose: a creator is not owned by a client, so an account manager confined to
 * three clients still sees the whole roster. Hiding it would only make them re-add people the agency
 * already has terms with. What IS confined is the money and the client relationship, and those live
 * on the collaboration, not here.
 *
 * Contact details and private notes arrive only for someone who may manage the roster — the server
 * omits the keys entirely, so there is nothing here to leak by rendering.
 */

/** Latin digits everywhere, and a compact form so a six-figure following stays readable in a card. */
/** The roster's stored words, said in the reader's language. One this list does not know is shown as it came. */
const WORDS: Record<string, [string, string]> = {
  active: ['نشط', 'Active'], inactive: ['غير نشط', 'Inactive'], paused: ['متوقف', 'Paused'], blocked: ['محظور', 'Blocked'],
  beauty: ['جمال', 'Beauty'], lifestyle: ['يوميات', 'Lifestyle'], food: ['طعام', 'Food'], comedy: ['كوميديا', 'Comedy'], tech: ['تقنية', 'Tech'],
  fashion: ['أزياء', 'Fashion'], travel: ['سفر', 'Travel'], sports: ['رياضة', 'Sports'], gaming: ['ألعاب', 'Gaming'], health: ['صحة', 'Health'],
}

const word = (key: string, ar: boolean): string => WORDS[key]?.[ar ? 0 : 1] ?? key

export function RosterPage() {
  const ar = useUi((s) => s.locale) === 'ar'
  const [term, setTerm] = useState('')
  const [submitted, setSubmitted] = useState('')

  const query = useQuery({
    queryKey: ['influencers', 'roster', submitted],
    queryFn: () => fetchRoster({ q: submitted || undefined }),
  })

  return (
    <div className="w-full">
      <header className="mb-5">
        <h1 className="font-heading text-3xl font-extrabold tracking-tight text-text-primary">
          {ar ? 'المؤثرون' : 'Creator roster'}
        </h1>
      </header>

      <form
        className="relative mb-4 w-full max-w-sm"
        onSubmit={(e) => { e.preventDefault(); setSubmitted(term.trim()) }}
      >
        <Search size={16} className="pointer-events-none absolute inset-y-0 my-auto ms-3 text-text-muted" aria-hidden />
        <input
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          placeholder={ar ? 'ابحث بالاسم أو المعرّف' : 'Search by name or handle'}
          aria-label={ar ? 'ابحث في المؤثرين' : 'Search the creator roster'}
          className="h-10 w-full rounded-lg border border-border bg-surface ps-9 pe-3 text-sm outline-none focus:border-brand-500"
        />
      </form>

      {query.isPending && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-40" />)}
        </div>
      )}

      {query.isError && (
        <ErrorState
          error={query.error}
          title={ar ? 'تعذّر تحميل القائمة.' : 'The roster could not be loaded.'}
          onRetry={() => void query.refetch()}
        />
      )}

      {query.data && query.data.influencers.length === 0 && (
        <p className="rounded-2xl border border-dashed border-border px-4 py-12 text-center text-sm text-text-muted">
          {submitted
            ? (ar ? 'لا نتائج تطابق بحثك.' : 'Nothing matches your search.')
            : (ar ? 'لا يوجد مؤثرون في القائمة بعد.' : 'No creators on the roster yet.')}
        </p>
      )}

      {query.data && query.data.influencers.length > 0 && (
        <div className="flex flex-col gap-3">
          <RosterFigures creators={query.data.influencers} ar={ar} />
          <ul data-testid="creator-roster" className="grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-4">
            {query.data.influencers.map((i) => (
              <CreatorCard key={i.id} creator={i} ar={ar} />
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

/** What the listed creators add up to. A sum says how many of them it was read from. */
function RosterFigures({ creators, ar }: { creators: Influencer[]; ar: boolean }) {
  const followed = creators.map((c) => c.synced?.followers ?? c.followers).filter((v): v is number => v !== null && v !== undefined)
  const rates = creators.map((c) => (c.engagement_rate === null ? null : Number(c.engagement_rate))).filter((v): v is number => v !== null && Number.isFinite(v))
  const of = (n: number) => (n === creators.length ? '' : ar ? ` (من ${n})` : ` (of ${n})`)
  const platforms = new Map<string, number>()
  creators.forEach((c) => { if (c.primary_platform) platforms.set(c.primary_platform, (platforms.get(c.primary_platform) ?? 0) + 1) })
  const top = [...creators].map((c) => ({ label: c.name, value: c.synced?.followers ?? c.followers ?? 0 })).filter((r) => r.value > 0).sort((x, y) => y.value - x.value).slice(0, 6)

  return (
    <>
      <Tiles items={[
        { key: 'creators', label: ar ? 'المؤثرون' : 'Creators', value: String(creators.length) },
        ...(followed.length ? [{ key: 'followers', label: `${ar ? 'المتابعون' : 'Followers'}${of(followed.length)}`, value: compact(followed.reduce((a, b) => a + b, 0)) }] : []),
        ...(rates.length ? [{ key: 'rate', label: `${ar ? 'متوسط التفاعل' : 'Avg engagement'}${of(rates.length)}`, value: `${(rates.reduce((a, b) => a + b, 0) / rates.length).toFixed(2)}%` }] : []),
        { key: 'work', label: ar ? 'التعاون' : 'Collaborations', value: String(creators.reduce((sum, c) => sum + c.collaborations_count, 0)) },
      ]} />
      <Split>
        <Donut title={ar ? 'المنصات' : 'Platforms'} rows={[...platforms].map(([name, value]) => ({ name: platformName(name, ar), value }))} testid="roster-platforms" />
        <Bars title={ar ? 'الأكثر متابعة' : 'Most followed'} name={ar ? 'المتابعون' : 'Followers'} rows={top} testid="roster-top" />
      </Split>
    </>
  )
}

function CreatorCard({ creator, ar }: { creator: Influencer; ar: boolean }) {
  // CREATOR-LIBRARY-001 — a connected account's figures replace the hand-entered one, and are said to be synced.
  const synced = creator.synced ?? null
  const [open, setOpen] = useState(false)
  const reach = creator.contact_phone?.replace(/[^\d]/g, '') ?? ''

  const still = synced?.stills.map((x) => localStill(x)).find(Boolean) ?? null
  const count = synced?.followers ?? creator.followers

  return (
    <li data-testid={`creator-${creator.id}`} className="flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-surface p-2 hover:border-brand-600">
      <button type="button" onClick={() => setOpen(true)} aria-label={creator.name} className="relative block aspect-[4/3] w-full overflow-hidden rounded-lg bg-surface-secondary">
        {still ? <img src={still} alt="" loading="lazy" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover" />
          : localStill(synced?.accounts.find((a) => a.avatar_url)?.avatar_url ?? null) ? <img src={localStill(synced?.accounts.find((a) => a.avatar_url)?.avatar_url ?? null) ?? undefined} alt="" loading="lazy" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover" />
          : <span aria-hidden className="absolute inset-0 grid place-items-center bg-gradient-to-br from-brand-500 to-info font-heading text-4xl font-extrabold text-white">{creator.name.trim().slice(0, 1)}</span>}
      </button>
      <p title={creator.name} className="truncate text-xs font-bold text-text-primary">{creator.name}</p>
      <p className="flex min-w-0 items-center gap-1.5 text-xs text-text-muted">
        {creator.primary_platform && <PlatformDot platform={creator.primary_platform} ar={ar} size={13} />}
        <span className="truncate">{word(creator.status, ar)}{creator.categories.length > 0 && ` · ${creator.categories.map((c) => word(c, ar)).join('، ')}`}</span>
      </p>
      <Tiles items={[
        { key: 'followers', label: ar ? 'المتابعون' : 'Followers', value: count === null ? '—' : compact(count) },
        { key: 'rate', label: ar ? 'التفاعل' : 'Engagement', value: creator.engagement_rate === null ? '—' : `${creator.engagement_rate}%` },
      ]} />
      <p className="mt-auto flex flex-wrap items-center gap-3 text-xs font-semibold">
        <Link to={`/influencers/network?view=creator&id=${creator.id}`} className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-2.5 py-1 text-white"><BarChart3 size={12} aria-hidden />{ar ? 'عرض الأداء' : 'Performance'}</Link>
        {synced && <span data-testid={`creator-synced-${creator.id}`} className="text-success">{ar ? 'محدّث' : 'Synced'}</span>}
        {creator.profile_url && <a href={creator.profile_url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-brand-600"><ExternalLink size={12} aria-hidden />{ar ? 'الحساب' : 'Profile'}</a>}
        {(reach !== '' || creator.contact_email) && <a href={reach !== '' ? `https://wa.me/${reach}` : `mailto:${creator.contact_email}`} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-text-secondary"><MessageCircle size={12} aria-hidden />{ar ? 'تواصل' : 'Contact'}</a>}
      </p>
      {open && <CreatorProfile creator={creator} ar={ar} onClose={() => setOpen(false)} />}
    </li>
  )
}
