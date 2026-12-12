import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Navigate, useNavigate } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { fetchMemberships } from '@/features/auth/memberships'
import { ensureCsrfCookie, postData } from '@/lib/api/client'
import { features } from '@/lib/features'
import { useUi } from '@/stores/ui'
import { PageIntro } from '@/components/ui/PageIntro'

/**
 * INFL-ACCESS-001 — the agency rail's door to the influencers section: somebody who holds it goes straight in, the workspace
 * owner opens it for their own account, and anybody else is told who can. The server decides; this only words it.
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
  if (state.isLoading) {
    return <Loader2 className="mx-auto mt-16 h-6 w-6 animate-spin text-brand-600" aria-label={ar ? 'جارٍ التحميل' : 'Loading'} />
  }
  if (state.data?.memberships.some((m) => m.portal === 'influencers')) return <Navigate to="/influencers" replace />

  const isOwner = state.data?.memberships.some((m) => m.portal === 'agency' && m.role === 'tenant-owner') ?? false

  return (
    <div className="mx-auto w-full max-w-2xl">
      <PageIntro
        title={ar ? 'المؤثرون' : 'Influencers'}
        purpose={isOwner
          ? (ar ? 'افتح القسم لحسابك. ما يتغيّر شيء عند باقي الفريق.' : 'Open the section for your account. Nothing changes for the rest of the team.')
          : (ar ? 'مالك المساحة هو اللي يفتح هذا القسم.' : 'The workspace owner opens this section.')}
      />
      {isOwner && (
        <button
          type="button"
          onClick={() => open.mutate()}
          disabled={open.isPending}
          className="mt-5 inline-flex h-11 items-center justify-center rounded-xl bg-brand-600 px-6 text-sm font-bold text-white disabled:opacity-60"
        >
          {ar ? 'افتح القسم' : 'Open the section'}
        </button>
      )}
      {open.isError && (
        <p role="alert" className="mt-3 text-sm text-danger">{ar ? 'ما انفتح القسم. جرّب مرة ثانية.' : 'The section did not open. Try again.'}</p>
      )}
    </div>
  )
}
