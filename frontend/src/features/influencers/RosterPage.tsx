import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ExternalLink, MessageCircle, Search, Users } from 'lucide-react'
import { CreatorProfile } from './CreatorProfile'
import { compact } from './compact'
import { ProviderMark } from '@/components/ProviderMark'
import { Button } from '@/components/ui/Button'
import { localStill } from '@/features/content/providerMedia'
import { fetchRoster, type Influencer } from './api'
import { ErrorState, Skeleton } from '@/components/ui/States'
import { useUi } from '@/stores/ui'
import { Avatar } from './Avatar'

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

function followers(n: number | null, ar: boolean): string {
  if (n === null) return ar ? 'غير معروف' : 'Unknown'
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`

  return n.toLocaleString('en-US')
}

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
          {ar ? 'قائمة المؤثرين' : 'Creator roster'}
        </h1>
        <p className="mt-1 text-sm text-text-secondary">
          {ar
            ? 'كل من تعمل معه الوكالة. القائمة مشتركة على مستوى الوكالة — الاتفاقات والأجور هي المرتبطة بالعميل.'
            : 'Everyone the agency works with. The roster is agency-wide — it is the agreements and fees that belong to a client.'}
        </p>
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
          aria-label={ar ? 'ابحث في قائمة المؤثرين' : 'Search the creator roster'}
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
        <ul data-testid="creator-roster" className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
          {query.data.influencers.map((i) => (
            <CreatorCard key={i.id} creator={i} ar={ar} />
          ))}
        </ul>
      )}
    </div>
  )
}

function CreatorCard({ creator, ar }: { creator: Influencer; ar: boolean }) {
  // CREATOR-LIBRARY-001 — a connected account's figures replace the hand-entered one, and are said to be synced.
  const synced = creator.synced ?? null
  const [open, setOpen] = useState(false)
  const avatar = synced?.accounts.find((a) => a.avatar_url)?.avatar_url ?? null
  const reach = creator.contact_phone?.replace(/[^\d]/g, '') ?? ''

  return (
    <li data-testid={`creator-${creator.id}`} className="flex min-w-0 flex-col gap-2 rounded-2xl border border-border bg-surface p-3">
      <div className="flex items-center gap-2">
        {localStill(avatar)
          ? <img src={localStill(avatar) ?? undefined} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-10 shrink-0 rounded-full object-cover" />
          : <Avatar name={creator.name} platform={creator.primary_platform} size="sm" />}
        <div className="min-w-0 flex-1">
          <p title={creator.name} className="truncate font-heading text-sm font-bold text-text-primary">{creator.name}</p>
          {creator.handle && (
            <p className="truncate text-xs text-text-muted"><span dir="ltr">@{creator.handle}</span></p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-x-3 gap-y-1.5 text-xs">
        <Stat
          label={ar ? 'المتابعون' : 'Followers'}
          value={followers(synced?.followers ?? creator.followers, ar)}
          muted={(synced?.followers ?? creator.followers) === null}
        />
        {synced && synced.recent_views !== null && (
          <Stat label={ar ? 'مشاهدات 28 يومًا' : '28-day views'} value={compact(synced.recent_views)} />
        )}
        <Stat
          label={ar ? 'معدل التفاعل' : 'Engagement'}
          // Stored and shown as a percentage — never a ratio, which reads as a hundredth of itself.
          value={creator.engagement_rate === null ? (ar ? 'غير معروف' : 'Unknown') : `${creator.engagement_rate}%`}
          muted={creator.engagement_rate === null}
        />
        <Stat
          label={ar ? 'التعاونات' : 'Collaborations'}
          value={creator.collaborations_count.toLocaleString('en-US')}
        />
      </div>

      {synced && (
        <div className="flex flex-wrap items-center gap-1.5" data-testid={`creator-synced-${creator.id}`}>
          {synced.accounts.map((a) => <ProviderMark key={a.id} provider={a.provider} size={20} />)}
          <span className="rounded-full bg-success/15 px-2 py-0.5 text-xs font-semibold text-success">{ar ? 'مزامنة' : 'Synced'}</span>
        </div>
      )}

      {synced && synced.stills.some((s) => localStill(s)) && (
        <ul className="grid grid-cols-3 gap-1.5">
          {synced.stills.map((s) => localStill(s) && (
            <li key={s}><img src={s} alt="" loading="lazy" referrerPolicy="no-referrer" className="aspect-square w-full rounded-lg object-cover" /></li>
          ))}
        </ul>
      )}

      {creator.categories.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {creator.categories.map((c) => (
            <li key={c} className="rounded-full bg-brand-primary-soft px-2 py-0.5 text-[11px] font-semibold text-brand-700">
              {word(c, ar)}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-auto flex items-center justify-between gap-2 pt-1">
        <span className="inline-flex items-center gap-1.5 text-xs text-text-muted">
          <Users size={13} aria-hidden />
          {word(creator.status, ar)}
        </span>
        {creator.profile_url && (
          <a
            href={creator.profile_url}
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline"
          >
            <ExternalLink size={12} aria-hidden />
            {ar ? 'الحساب' : 'Profile'}
          </a>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={() => setOpen(true)} data-testid={`creator-details-${creator.id}`}>
          {ar ? 'التفاصيل' : 'Details'}
        </Button>
        {(reach !== '' || creator.contact_email) && (
          <a
            href={reach !== '' ? `https://wa.me/${reach}` : `mailto:${creator.contact_email}`}
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-text-primary hover:bg-surface-hover"
          >
            <MessageCircle size={13} aria-hidden />{ar ? 'تواصل' : 'Contact'}
          </a>
        )}
      </div>

      {open && <CreatorProfile creator={creator} ar={ar} onClose={() => setOpen(false)} />}
    </li>
  )
}

function Stat({ label, value, muted = false }: { label: string; value: string; muted?: boolean }) {
  return (
    <span className="flex flex-col">
      <span className="text-[11px] uppercase tracking-wide text-text-muted">{label}</span>
      <span className={`tnum font-bold ${muted ? 'font-normal text-text-muted' : 'text-text-primary'}`} dir="ltr">
        {value}
      </span>
    </span>
  )
}
