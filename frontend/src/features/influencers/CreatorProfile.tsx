import { useQuery } from '@tanstack/react-query'
import { ExternalLink, X } from 'lucide-react'
import { fetchCreatorAccounts, type Influencer } from './api'
import { ProviderMark } from '@/components/ProviderMark'
import { Skeleton } from '@/components/ui/States'
import { localStill } from '@/features/content/providerMedia'
import { toApiError } from '@/lib/api/client'
import { platformLabel } from '@/lib/platforms'
import { compact } from './compact'
import { Num } from '@/components/ui/Num'

/**
 * CREATOR-LIBRARY-001 — one creator: the figures of each connected account, then their recent content.
 *
 * Audience breakdowns are not drawn: no connected platform read supplies them yet, and an empty chart would read as zero.
 */
export function CreatorProfile({ creator, ar, onClose }: { creator: Influencer; ar: boolean; onClose: () => void }) {
  const query = useQuery({ queryKey: ['influencers', 'accounts', creator.id], queryFn: () => fetchCreatorAccounts(creator.id), retry: false })
  const accounts = query.data?.accounts ?? []

  return (
    <div style={{ zIndex: 80 }} className="fixed inset-0 flex items-end justify-center bg-black/40 p-4 sm:items-center" role="dialog" aria-modal="true" aria-label={creator.name}>
      <div className="flex max-h-full w-full max-w-3xl flex-col gap-4 overflow-y-auto rounded-2xl border border-border bg-surface p-5" data-testid="creator-profile">
        <div className="flex items-center justify-between gap-3">
          <p className="truncate font-heading text-lg font-bold text-text-primary">{creator.name}</p>
          <button type="button" onClick={onClose} aria-label={ar ? 'إغلاق' : 'Close'} className="rounded-lg p-1.5 text-text-muted hover:bg-surface-hover"><X size={16} /></button>
        </div>

        {query.isPending && <Skeleton className="h-40" />}
        {query.isError && <p role="alert" className="text-sm text-danger">{toApiError(query.error).message}</p>}
        {query.data && accounts.length === 0 && (
          <p className="rounded-2xl border border-dashed border-border px-4 py-8 text-center text-sm text-text-muted">{ar ? 'لا حساب مرتبط بعد' : 'No connected account yet'}</p>
        )}

        {accounts.map((account) => (
          <section key={account.id} className="flex flex-col gap-2" data-testid={`creator-account-${account.id}`}>
            <div className="flex flex-wrap items-center gap-2">
              <ProviderMark provider={account.provider} size={24} />
              <span className="text-sm font-bold text-text-primary">{platformLabel(account.provider, ar)}</span>
              {account.handle && <Num className="text-xs text-text-muted">@{account.handle}</Num>}
              {account.url && (
                <a href={account.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline">
                  <ExternalLink size={12} aria-hidden />{ar ? 'الحساب' : 'Profile'}
                </a>
              )}
              <span className="ms-auto text-xs text-text-secondary">{ar ? 'المتابعون' : 'Followers'} <b className="tnum" dir="ltr">{compact(account.followers)}</b></span>
            </div>
            <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
              {account.posts.map((post) => (
                <li key={post.id} className="min-w-0 overflow-hidden rounded-xl bg-surface-secondary">
                  {localStill(post.thumbnail_url)
                    ? <img src={localStill(post.thumbnail_url) ?? undefined} alt="" loading="lazy" referrerPolicy="no-referrer" className="aspect-[9/14] w-full object-cover" />
                    : <div className="flex aspect-[9/14] items-center justify-center p-2 text-center text-xs text-text-muted">{post.caption ?? '—'}</div>}
                  <p className="tnum truncate px-2 py-1 text-xs text-text-secondary" title={post.caption ?? undefined}>
                    {post.views !== null ? `${ar ? 'مشاهدات' : 'Views'} ${compact(post.views)}` : post.likes !== null ? `${ar ? 'إعجابات' : 'Likes'} ${compact(post.likes)}` : '—'}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  )
}
