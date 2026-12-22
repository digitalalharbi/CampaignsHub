import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { fetchMemberships, type PortalKey } from './memberships'
import { PortalDeniedCard } from './PortalDeniedCard'
import { PortalEntryChoice } from './PortalEntryChoice'
import { usePortalEntry } from './usePortalEntry'
import { useUi } from '@/stores/ui'
import { useAuth } from '@/stores/auth'

/**
 * The entry gate for a portal route tree (LOGIN-002).
 *
 * A COURTESY, not the security boundary: every portal's endpoints are gated server-side by
 * `portal:<name>`, and the data narrowing happens in the queries. What this adds is an honest answer
 * instead of a screen of failed requests — someone who does not hold the portal is told which one
 * they are looking at and offered the portals they DO hold.
 *
 * It asks the server which memberships exist rather than reading an account type off the user, so a
 * person who holds two portals passes both gates and editing anything in the browser changes
 * nothing.
 *
 * `/app` had no gate at all until this existed, so an agency operator could open the advertiser tree
 * and meet a rail filtered down to whatever the two portals happened to share — coherent-looking and
 * wrong. Hiding menu items was doing the work a guard should do.
 */
/*
 * There is no `fallback` prop, deliberately.
 *
 * One was declared (`fallback = '/switch'`) and never read: this guard does not redirect, it renders
 * a refusal with `AccessRecovery` beneath it — which is the whole point of ACCESS-EXIT-001, since
 * `/switch` was the dead end people were being sent to. A prop that names a destination this
 * component never navigates to is a promise to the caller that nothing keeps.
 */
export function RequirePortal({ portal }: { portal: PortalKey }) {
  const ar = useUi((s) => s.locale) === 'ar'
  const isAdmin = useAuth((s) => s.user?.is_platform_admin === true)
  const state = useQuery({ queryKey: ['memberships'], queryFn: () => fetchMemberships(), staleTime: 60_000 })
  const entry = usePortalEntry(portal, state.data)
  const { pathname, search, hash } = useLocation()

  if (state.isLoading || entry.kind === 'moving') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-brand-600" aria-label={ar ? 'جارٍ التحميل' : 'Loading'} />
      </div>
    )
  }

  // A failed probe is not proof of absence — let the user through and let the API answer honestly.
  // Fail-OPEN here on purpose: the server is fail-closed, so a network blip must not lock someone
  // out of a portal they legitimately hold.
  const holds = state.data ? state.data.memberships.some((m) => m.portal === portal) : true

  if (entry.kind === 'choose') return <PortalEntryChoice portal={portal} current={entry.current} targets={entry.targets} />

  if (holds) return <Outlet />

  const held = state.data?.memberships ?? []

  /*
   * ADMIN-NO-WORKSPACE-001 — Owner 2026-11-26: admin@ opened /app/dashboard and met «البوابة غير متاحة لحسابك» with
   * «أكمل إعداد الحساب», as if he were a stranger with no account. The platform admin holds no workspace by design; his
   * place is /admin, which is what the server's own `destination` already says. Send him there instead of a wall.
   */
  if (held.length === 0 && (state.data?.platform_admin === true || isAdmin)) {
    return <Navigate to="/admin" replace />
  }

  /*
   * MAIL-LINK-PORTAL-001 — Owner 2026-11-21: «افتح أداء المحتوى» and «افتح التقرير» in a digest opened a wall, and the
   * wall's one button opened the home page, so the link led nowhere clear. Every mail link is written under `/app/…`, and
   * an agency member holds no advertiser membership. The agency tree serves the same pages at the same paths
   * (`analytics`, `reports`, `campaigns/:p/:c`, `alerts`, …), so a reader who holds the agency portal and not this one is
   * taken to the SAME page there, with its query (`?project=…&tab=…&days=…`) and hash intact. Nothing is widened: the
   * agency guard and the server still decide what that page shows.
   */
  const sibling = portal === 'app' && held.some((m) => m.portal === 'agency') ? 'agency' : null
  if (sibling !== null) {
    const rest = pathname.startsWith(`/${portal}`) ? pathname.slice(portal.length + 1) : ''
    return <Navigate to={`/${sibling}${rest === '' ? '/dashboard' : rest}${search}${hash}`} replace />
  }

  // ACCESS-EXIT-001 and PORTAL-DENIED-001 — one card for every gate, with its exits.
  return <PortalDeniedCard portal={portal} testId={`${portal}-portal-denied`} memberships={held} />
}
