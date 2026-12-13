import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Navigate, useNavigate } from 'react-router-dom'
import { Handshake } from 'lucide-react'
import { CreatorNetworkPage } from '@/features/creatorNetwork/CreatorNetworkPage'
import { fetchMemberships } from '@/features/auth/memberships'
import { ensureCsrfCookie, postData } from '@/lib/api/client'
import { features } from '@/lib/features'
import { useUi } from '@/stores/ui'

/**
 * CREATOR-NETWORK-001 — the agency's «المؤثرون» is Discover itself (Owner 2026-12-14). The server decides who may read it.
 *
 * INFL-ACCESS-001 stays: the collaborations side is its own portal, entered by whoever holds it, and opened by the
 * workspace owner for their own account.
 */
export function AgencyInfluencersPage() {
  const ar = useUi((s) => s.locale) === 'ar'
  const navigate = useNavigate()
  const client = useQueryClient()
  const state = useQuery({ queryKey: ['memberships'], queryFn: () => fetchMemberships(), staleTime: 60_000 })
  const open = useMutation({
    mutationFn: async () => {
      await ensureCsrfCookie()
      await postData('/agency/influencers-access', {})
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['memberships'] })
      navigate('/influencers')
    },
  })

  if (!features.influencersUgc) return <Navigate to="/agency/dashboard" replace />

  const holds = state.data?.memberships.some((m) => m.portal === 'influencers') ?? false
  const isOwner = state.data?.memberships.some((m) => m.portal === 'agency' && m.role === 'tenant-owner') ?? false

  return (
    <div className="w-full">
      <CreatorNetworkPage
        extra={(holds || isOwner) && (
          <button type="button" className="cn-nav" disabled={open.isPending} onClick={() => (holds ? navigate('/influencers') : open.mutate())}>
            <Handshake size={15} aria-hidden />{ar ? 'التعاونات' : 'Collaborations'}
          </button>
        )}
      />
      {open.isError && (
        <p role="alert" className="mt-3 text-sm text-danger">{ar ? 'ما انفتح القسم. جرّب مرة ثانية.' : 'The section did not open. Try again.'}</p>
      )}
    </div>
  )
}
