import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/Button'
import { fetchRoster } from '@/features/influencers/api'
import { toApiError } from '@/lib/api/client'
import { platformLabel } from '@/lib/platforms'
import { creatorLink, type SocialPlatform } from './api'

const FIELD = 'min-w-0 rounded-lg border border-border bg-surface px-2 py-1.5 text-xs text-text-primary'

/** SOCIAL-CREATOR-LINK-001 — a link to send to a creator, who connects their own account from their own phone. */
export function CreatorLink({ projectId, platforms, ar }: { projectId: string; platforms: SocialPlatform[]; ar: boolean }) {
  const roster = useQuery({ queryKey: ['influencers', 'roster', 'social-picker'], queryFn: () => fetchRoster({}), retry: false })
  const [creator, setCreator] = useState('')
  const [provider, setProvider] = useState('')
  const [copied, setCopied] = useState(false)
  const link = useMutation({ mutationFn: () => creatorLink(projectId, provider, creator), onSuccess: () => setCopied(false) })
  const open = platforms.filter((p) => p.available)

  if (!roster.data?.can_manage || roster.data.influencers.length === 0 || open.length === 0) return null

  const url = link.data?.url

  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-3" data-testid="creator-link">
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label={ar ? 'المؤثر' : 'Creator'} value={creator} onChange={(e) => { setCreator(e.target.value); link.reset() }} className={FIELD}>
          <option value="">{ar ? 'المؤثر' : 'Creator'}</option>
          {roster.data.influencers.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
        </select>
        <select aria-label={ar ? 'المنصة' : 'Platform'} value={provider} onChange={(e) => { setProvider(e.target.value); link.reset() }} className={FIELD}>
          <option value="">{ar ? 'المنصة' : 'Platform'}</option>
          {open.map((p) => <option key={p.key} value={p.key}>{platformLabel(p.key, ar)}</option>)}
        </select>
        <Button size="sm" disabled={creator === '' || provider === '' || link.isPending} onClick={() => link.mutate()} data-testid="creator-link-make">
          {ar ? 'رابط للمؤثر' : 'Creator link'}
        </Button>
      </div>
      {url && (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <input readOnly value={url} dir="ltr" aria-label={ar ? 'الرابط' : 'Link'} className={`${FIELD} flex-1`} onFocus={(e) => e.target.select()} />
          <Button size="sm" variant="secondary" onClick={() => void navigator.clipboard?.writeText(url).then(() => setCopied(true))}>
            {copied ? (ar ? 'نُسخ' : 'Copied') : (ar ? 'نسخ' : 'Copy')}
          </Button>
          <span className="text-xs text-text-muted">{ar ? 'مرة واحدة · 7 أيام' : 'One use · 7 days'}</span>
        </div>
      )}
      {link.isError && <p role="alert" className="text-xs text-danger">{toApiError(link.error).message}</p>}
    </div>
  )
}
