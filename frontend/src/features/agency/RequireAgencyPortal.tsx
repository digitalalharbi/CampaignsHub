import { Outlet } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { fetchMemberships } from '@/features/auth/memberships'
import { PortalDeniedCard } from '@/features/auth/PortalDeniedCard'
import { PortalEntryChoice } from '@/features/auth/PortalEntryChoice'
import { usePortalEntry } from '@/features/auth/usePortalEntry'
import { useUi } from '@/stores/ui'

/**
 * The agency portal's entry gate (ADR 0002).
 *
 * This is a COURTESY, not the security boundary: every agency endpoint is gated server-side by
 * `portal:agency`, and the client-scope narrowing happens in the database queries. What this adds is
 * an honest answer instead of a screen of failed requests — someone who does not hold an agency
 * membership is told so, and offered the portals they DO hold.
 *
 * It asks the server which memberships exist rather than reading an account type off the user, so a
 * user who holds both an advertiser and an agency membership passes, and editing anything in the
 * browser changes nothing.
 */
export function RequireAgencyPortal() {
  const ar = useUi((s) => s.locale) === 'ar'
  const state = useQuery({ queryKey: ['memberships'], queryFn: () => fetchMemberships(), staleTime: 60_000 })
  const entry = usePortalEntry('agency', state.data)

  if (state.isLoading || entry.kind === 'moving') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-brand-600" aria-label={ar ? 'جارٍ التحميل' : 'Loading'} />
      </div>
    )
  }

  // A failed probe is not proof of absence — let the user through and let the API answer honestly.
  const holdsAgency = state.data ? state.data.memberships.some((m) => m.portal === 'agency') : true
  const held = state.data?.memberships ?? []

  if (!holdsAgency) {
    // ACCESS-EXIT-001 and PORTAL-DENIED-001 — one card for every gate, with its exits.
    return <PortalDeniedCard portal="agency" testId="agency-portal-denied" memberships={held} />
  }

  if (entry.kind === 'choose') return <PortalEntryChoice portal="agency" current={entry.current} targets={entry.targets} />

  return <Outlet />
}
