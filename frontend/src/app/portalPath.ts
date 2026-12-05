import { useLocation } from 'react-router-dom'
import type { PortalKey } from '@/features/auth/memberships'

/**
 * Portal-relative routing (ADR 0002).
 *
 * Several operational surfaces — clients, projects, campaigns, reports, tasks, files — are ONE engine
 * serving more than one portal. The advertiser reaches them at `/app/clients`, an agency operator at
 * `/agency/clients`, and the rows underneath are already narrowed by that user's membership scope on
 * the server.
 *
 * Those shared pages therefore must not hard-code `/app/…` in their links: doing so throws an agency
 * operator out of their portal mid-journey, which reads as the portals being one system wearing two
 * hats. `usePortalPath()` resolves a suffix against whichever portal the current URL is in, so a link
 * written once stays inside the portal the user is actually in.
 */

const PORTAL_PREFIXES: readonly string[] = ['/app', '/agency', '/influencers', '/portal']

/** The portal segment of a path, or `/app` when the path is not under a portal (the historic default). */
export function portalBaseOf(pathname: string): string {
  const match = PORTAL_PREFIXES.find((p) => pathname === p || pathname.startsWith(`${p}/`))
  return match ?? '/app'
}

/** The portal key of a path — for labels and analytics, not for authorisation (the server decides that). */
export function portalKeyOf(pathname: string): PortalKey {
  return portalBaseOf(pathname).slice(1) as PortalKey
}

/** `/app` or `/agency` … for the route the component is currently rendered under. */
export function usePortalBase(): string {
  return portalBaseOf(useLocation().pathname)
}

/**
 * Is this screen really under `/app`? Not `usePortalBase() === '/app'`, which also answers yes for a path under no portal.
 *
 * ENSURE-PORTAL-SESSION-001 — asked by the shared screens before they request anything agency-scoped.
 */
export function useInAdvertiserPortal(): boolean {
  const { pathname } = useLocation()
  return pathname === '/app' || pathname.startsWith('/app/')
}

/**
 * Resolve a section path inside the current portal: `to('/clients')` → `/agency/clients`.
 * Absolute paths that already name a portal are returned untouched, so a deliberate cross-portal
 * link (rare, and always explicit) is still possible.
 */
export function usePortalPath(): (suffix: string) => string {
  const base = usePortalBase()
  return (suffix: string) => {
    if (PORTAL_PREFIXES.some((p) => suffix === p || suffix.startsWith(`${p}/`))) return suffix
    return `${base}${suffix.startsWith('/') ? suffix : `/${suffix}`}`
  }
}

/**
 * ADMIN-ACCOUNT-001 — personal settings (profile, password, security) for the platform console too.
 *
 * `/admin` is deliberately NOT in PORTAL_PREFIXES: it is the platform console, not a workspace portal, and the shared
 * workspace screens must never resolve into it. But personal settings belong to the PERSON wherever they sign in, so
 * they get their own resolver. Without it, «تغيير كلمة المرور» in the admin menu resolved to `/app/account/password`,
 * the advertiser guard refused the platform owner, and he was bounced to `/admin` — unable to change his own password.
 */
export function inAdminConsole(pathname: string): boolean {
  return pathname === '/admin' || pathname.startsWith('/admin/')
}

export function personalBaseOf(pathname: string): string {
  return inAdminConsole(pathname) ? '/admin' : portalBaseOf(pathname)
}

/** `usePortalPath`, but `/admin` counts — use ONLY for personal (`/account/…`) links. */
export function usePersonalPath(): (suffix: string) => string {
  const base = personalBaseOf(useLocation().pathname)
  return (suffix: string) => {
    if ([...PORTAL_PREFIXES, '/admin'].some((p) => suffix === p || suffix.startsWith(`${p}/`))) return suffix
    return `${base}${suffix.startsWith('/') ? suffix : `/${suffix}`}`
  }
}

/** Personal pages the platform console offers. Notifications and MCP are workspace-scoped on the server, so not here. */
export const ADMIN_PERSONAL_PAGES: readonly string[] = ['/account/profile', '/account/password', '/account/security', '/account/preferences']

/**
 * ROUTE-HOME-001 — «العودة إلى الصفحة الرئيسية» means the reader's OWN home, not the marketing page.
 *
 * The button linked to `/`, which is the public homepage. An agency operator who hit an error on
 * `/agency/analytics` pressed it and landed on the sales page (Owner, 2026-11-25). The current address already says
 * which portal the reader is in, so the way back is that portal's own landing page. Outside any portal, a signed-in
 * reader goes to `/dashboard`, which the legacy resolver sends into their own portal; only a guest gets `/`.
 */
const PORTAL_HOMES: ReadonlyArray<readonly [prefix: string, home: string]> = [
  ['/agency', '/agency/dashboard'],
  ['/app', '/app/dashboard'],
  ['/admin', '/admin'],
  ['/influencers', '/influencers'],
  ['/portal', '/portal'],
]

export function homeFor(pathname: string, signedIn: boolean): string {
  const portal = PORTAL_HOMES.find(([prefix]) => pathname === prefix || pathname.startsWith(`${prefix}/`))
  if (portal) return portal[1]
  return signedIn ? '/dashboard' : '/'
}
