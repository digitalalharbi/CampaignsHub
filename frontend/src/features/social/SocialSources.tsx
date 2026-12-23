import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocation } from 'react-router-dom'
import { Check, RefreshCw } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Skeleton } from '@/components/ui/States'
import { QueryFailure } from '@/components/ui/QueryFailure'
import { ProviderMark } from '@/components/ProviderMark'
import { PlatformCategory, PlatformName, latest } from '@/features/integrations/PlatformCategory'
import { fetchRoster } from '@/features/influencers/api'
import { localStill } from '@/features/content/providerMedia'
import { toApiError } from '@/lib/api/client'
import { platformLabel } from '@/lib/platforms'
import { CreatorLink } from './CreatorLink'
import { externalRedirect } from './externalRedirect'
import {
  assignCreator, disconnectSocial, fetchSocial, fetchSocialPosts, startSocialLink, syncSocial,
  type SocialProfile,
} from './api'
import { Num } from '@/components/ui/Num'

const count = (value: number | null) => (value === null ? '—' : value.toLocaleString('en-US'))

/**
 * SOCIAL-ACCOUNTS-001 — «حسابات السوشل ميديا» and «المؤثرون وUGC» on the project's «المنصات».
 *
 * One row per platform; the profiles themselves are cards under the two categories: a creator's profile (assigned to
 * someone on the existing roster) sits with the creators, every other with the social accounts. A platform whose keys
 * are not entered says «غير متاح» and offers nothing.
 */
export function SocialSources({ projectId, ar, category = 'all', onInspect, selectedId, detailProfileId }: { projectId: string; ar: boolean; category?: 'all' | 'social' | 'creators'; onInspect?: (id: string) => void; selectedId?: string; detailProfileId?: string }) {
  const queryClient = useQueryClient()
  const portal = useLocation().pathname.startsWith('/agency') ? 'agency' : 'app'
  const query = useQuery({ queryKey: ['social', projectId], queryFn: () => fetchSocial(projectId), retry: false })
  const link = useMutation({
    mutationFn: (provider: string) => startSocialLink(projectId, provider, portal),
    onSuccess: (r) => externalRedirect(r.authorization_url),
  })

  if (query.isLoading) return <Skeleton className="h-24 w-full" />
  if (query.isError) {
    return (
      <QueryFailure error={query.error} ar={ar} testId="social-failure" onRetry={() => void query.refetch()}
        fallbackTitle={ar ? 'تعذّر تحميل الحسابات.' : 'The accounts could not be loaded.'} />
    )
  }

  const platforms = query.data?.platforms ?? []
  const profiles = query.data?.profiles ?? []
  const connectionOf = (p: SocialProfile) => platforms.find((x) => x.key === p.provider)?.connections ?? []
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['social', projectId] })
  const card = (p: SocialProfile) => (
    <ProfileCard key={p.id} projectId={projectId} profile={p} ar={ar} connectionIds={connectionOf(p).map((c) => c.id)} onChanged={refresh} />
  )
  if (detailProfileId !== undefined) {
    const profile = profiles.find((p) => p.id === detailProfileId)
    return profile ? <ul className="grid min-w-0 gap-2">{card(profile)}</ul> : null
  }

  const profileRow = (p: SocialProfile) => onInspect ? (
    <li key={p.id} className={`flex min-w-0 items-center gap-2 rounded-xl border px-3 py-2 ${selectedId === p.id ? 'border-brand-600 bg-brand-primary-soft' : 'border-border bg-surface'}`}>
      <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-start" onClick={() => onInspect(p.id)} aria-pressed={selectedId === p.id} data-testid={`social-inspect-${p.id}`}>
        <ProviderMark provider={p.provider} size={26} />
        <span className="min-w-0 flex-1"><b className="block truncate text-base text-text-primary" title={p.name ?? p.handle ?? platformLabel(p.provider, ar)}>{p.name ?? p.handle ?? platformLabel(p.provider, ar)}</b><span className="block truncate text-sm text-text-muted">{platformLabel(p.provider, ar)}</span></span>
      </button>
      <span className="tnum rounded-full bg-surface-secondary px-2 py-1 text-sm text-text-secondary">{count(p.followers)} {ar ? 'متابع' : 'followers'}</span>
      <Badge tone={!p.connected || p.last_error ? 'warning' : 'success'}>{!p.connected || p.last_error ? (ar ? 'يحتاج إجراء' : 'Needs action') : (ar ? 'مرتبط' : 'Linked')}</Badge>
    </li>
  ) : card(p)
  const creators = profiles.filter((p) => p.influencer_id !== null)
  const accounts = profiles.filter((p) => p.influencer_id === null)

  return (
    <>
      {category !== 'creators' && <>
      <PlatformCategory id="social" title={ar ? 'حسابات السوشل ميديا' : 'Social accounts'}>
        {platforms.map((platform) => (
          <li key={platform.key} className="flex min-w-0 flex-wrap items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2" data-testid={`social-platform-${platform.key}`}>
            <ProviderMark provider={platform.key} size={26} />
            <PlatformName name={platformLabel(platform.key, ar)} updated={latest(profiles.filter((p) => p.provider === platform.key).map((p) => p.last_synced_at))} ar={ar} testId={`social-updated-${platform.key}`} />
            {platform.linked > 0 && <span className="tnum rounded-full bg-surface-secondary px-2 py-0.5 text-xs font-bold text-text-secondary">{count(platform.linked)}</span>}
            {platform.needs_reconnect
              ? <Badge tone="warning">{ar ? 'يحتاج إعادة الربط' : 'Needs reconnecting'}</Badge>
              : platform.linked > 0 && <Badge tone="success"><Check size={12} aria-hidden /> {ar ? 'متصل' : 'Connected'}</Badge>}
            {platform.available ? (
              <Button size="sm" variant={platform.linked > 0 && !platform.needs_reconnect ? 'secondary' : 'primary'} disabled={link.isPending}
                onClick={() => link.mutate(platform.key)} data-testid={`social-link-${platform.key}`}>
                {platform.needs_reconnect ? (ar ? 'إعادة الربط' : 'Reconnect') : (ar ? 'ربط' : 'Link')}
              </Button>
            ) : (
              <span data-testid={`social-unavailable-${platform.key}`}><Badge tone="neutral">{ar ? 'غير متاح' : 'Unavailable'}</Badge></span>
            )}
          </li>
        ))}
      </PlatformCategory>
      {link.isError && <p role="alert" className="text-sm text-danger">{toApiError(link.error).message}</p>}
      {accounts.length > 0 && <ul className="grid grid-cols-1 gap-2" data-testid="social-accounts">{accounts.map(profileRow)}</ul>}

      </>}
      {category !== 'social' && <section className="flex min-w-0 flex-col gap-2 rounded-2xl border border-border bg-surface-secondary/40 p-3" data-testid="hub-category-creators">
        <h2 className="text-base font-bold text-text-primary">{ar ? 'المؤثرون وUGC' : 'Creators and UGC'}</h2>
        <CreatorLink projectId={projectId} platforms={platforms} ar={ar} />
        {creators.length > 0
          ? <ul className="grid grid-cols-1 gap-2">{creators.map(profileRow)}</ul>
          : <p className="rounded-2xl border border-dashed border-border px-4 py-3 text-xs text-text-secondary">{ar ? 'اربط حساب المؤثر ثم اختره من القائمة على بطاقته' : 'Link the creator’s account, then choose them on its card'}</p>}
      </section>}
    </>
  )
}

function ProfileCard({ projectId, profile, ar, connectionIds, onChanged }: {
  projectId: string
  profile: SocialProfile
  ar: boolean
  connectionIds: string[]
  onChanged: () => void
}) {
  const [open, setOpen] = useState(false)
  const posts = useQuery({ queryKey: ['social-posts', profile.id], queryFn: () => fetchSocialPosts(projectId, profile.id), enabled: open, retry: false })
  // A reader without the roster gets no list, and no control that would only be refused.
  const roster = useQuery({ queryKey: ['influencers', 'roster', 'social-picker'], queryFn: () => fetchRoster({}), retry: false })
  const sync = useMutation({ mutationFn: () => Promise.all(connectionIds.map((id) => syncSocial(projectId, id))) })
  const remove = useMutation({ mutationFn: () => Promise.all(connectionIds.map((id) => disconnectSocial(projectId, id))), onSuccess: onChanged })
  const assign = useMutation({ mutationFn: (id: string | null) => assignCreator(projectId, profile.id, id), onSuccess: onChanged })
  const change = profile.followers_change

  return (
    <li className="min-w-0 rounded-2xl border border-border bg-surface p-3" data-testid={`social-profile-${profile.id}`}>
      <div className="flex min-w-0 items-center gap-3">
        {profile.avatar_url
          ? <img src={profile.avatar_url} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-9 shrink-0 rounded-full object-cover" />
          : <ProviderMark provider={profile.provider} size={36} />}
        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-bold text-text-primary">{profile.name ?? profile.handle ?? platformLabel(profile.provider, ar)}</p>
          <p className="truncate text-xs text-text-muted">{platformLabel(profile.provider, ar)}{profile.handle && <> · <Num>@{profile.handle}</Num></>}</p>
        </div>
        {!profile.connected && <Badge tone="neutral">{ar ? 'مفصول' : 'Disconnected'}</Badge>}
      </div>

      <dl className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-sm text-text-secondary">
        <div>
          <dt className="inline text-text-muted">{ar ? 'المتابعون' : 'Followers'}: </dt>
          <dd className="tnum inline font-semibold">{count(profile.followers)}</dd>
          {change !== null && change !== 0 && <Num className={`tnum ms-1 font-semibold ${change > 0 ? 'text-success' : 'text-danger'}`}>{change > 0 ? '+' : ''}{change.toLocaleString('en-US')}</Num>}
        </div>
        <div><dt className="inline text-text-muted">{ar ? 'المنشورات' : 'Posts'}: </dt><dd className="tnum inline font-semibold">{count(profile.posts_count)}</dd></div>
      </dl>

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" onClick={() => setOpen((v) => !v)} data-testid={`social-posts-${profile.id}`} aria-expanded={open}>
          {ar ? 'المحتوى' : 'Content'}
        </Button>
        {profile.connected && (
          <>
            <Button size="sm" variant="secondary" onClick={() => sync.mutate()} disabled={sync.isPending || sync.isSuccess} data-testid={`social-sync-${profile.id}`}>
              <RefreshCw size={13} />{sync.isSuccess ? (ar ? 'في الطريق' : 'Queued') : (ar ? 'تحديث' : 'Refresh')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => remove.mutate()} disabled={remove.isPending} data-testid={`social-disconnect-${profile.id}`}>
              {ar ? 'فصل' : 'Disconnect'}
            </Button>
          </>
        )}
        {roster.data?.can_manage && (
          <select
            aria-label={ar ? 'المؤثر' : 'Creator'}
            value={profile.influencer_id ?? ''}
            disabled={assign.isPending}
            onChange={(e) => assign.mutate(e.target.value === '' ? null : e.target.value)}
            className="ms-auto max-w-[45%] rounded-lg border border-border bg-surface px-2 py-1 text-xs text-text-primary"
            data-testid={`social-creator-${profile.id}`}
          >
            <option value="">{ar ? 'بلا مؤثر' : 'No creator'}</option>
            {roster.data.influencers.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select>
        )}
      </div>

      {(sync.isError || remove.isError || assign.isError) && (
        <p role="alert" className="mt-1 text-xs text-danger">{toApiError(sync.error ?? remove.error ?? assign.error).message}</p>
      )}
      {profile.last_error && <p className="mt-1 text-xs text-warning">{ar ? 'تعذّرت آخر قراءة' : 'The last read failed'}</p>}

      {open && (
        <ul className="mt-2 flex max-h-64 flex-col gap-1.5 overflow-y-auto" data-testid={`social-content-${profile.id}`}>
          {posts.isLoading && <li><Skeleton className="h-10 w-full" /></li>}
          {posts.data?.length === 0 && <li className="text-xs text-text-muted">{ar ? 'لا محتوى بعد' : 'No content yet'}</li>}
          {posts.data?.map((post) => (
            <li key={post.id} className="flex min-w-0 items-center gap-2 rounded-xl bg-surface-secondary p-2">
              {post.thumbnail_url && <img src={localStill(post.thumbnail_url) ?? undefined} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-10 shrink-0 rounded-lg object-cover" />}
              <div className="min-w-0 flex-1">
                {post.url
                  ? <a href={post.url} target="_blank" rel="noreferrer" className="block truncate text-xs font-semibold text-text-primary">{post.caption ?? post.url}</a>
                  : <p className="truncate text-xs font-semibold text-text-primary">{post.caption ?? '—'}</p>}
                <p className="tnum truncate text-xs text-text-muted">
                  {([[ar ? 'مشاهدات' : 'Views', post.views], [ar ? 'إعجابات' : 'Likes', post.likes], [ar ? 'تعليقات' : 'Comments', post.comments], [ar ? 'مشاركات' : 'Shares', post.shares]] as const)
                    .filter(([, v]) => v !== null).map(([l, v]) => `${l} ${count(v)}`).join(' · ')}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}
