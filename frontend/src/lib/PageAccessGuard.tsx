import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useSectionAllowed, usePageClosed } from '@/lib/accessSections'
import { analyticsNavGroup } from '@/layouts/analyticsNav'

/**
 * PM-TWO-JOBS-001 — a page the member may not open is never drawn: its address sends him to his portal's dashboard.
 *
 * The rail already hides such pages (`useSectionAllowed`), but a bookmark, a typed address or a link inside another page
 * still opened them, and the reader met a screen of «ليس لديك صلاحية» or «تعذّر التحميل» (Owner 2026-11-29: the project
 * manager opened /agency/integrations and /agency/settings/workspace). The server keeps refusing every request; this only
 * stops the dead screen.
 *
 * ROLE-CONTROL-FULL-001 — a role may hide one analytics view (`?tab=`) and keep the others: the guard reads the view, and an
 * analytics address whose view is hidden opens the first view the role keeps, rather than the dashboard.
 */
export function PageAccessGuard({ portal }: { portal: 'agency' | 'app' }) {
  const { pathname, search } = useLocation()
  const analytics = /^\/(agency|app)\/analytics\/?$/.test(pathname)
  const closed = usePageClosed(analytics ? `${pathname}${search}` : pathname)
  const allowed = useSectionAllowed()
  if (!closed) return <Outlet />
  if (analytics) {
    const open = analyticsNavGroup(`/${portal}`).leaves.find((leaf) => allowed(leaf.to))
    if (open && `${pathname}${search}` !== open.to) return <Navigate to={open.to} replace />
  }
  return <Navigate to={`/${portal}/dashboard`} replace />
}
