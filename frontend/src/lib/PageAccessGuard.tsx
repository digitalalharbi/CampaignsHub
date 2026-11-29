import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { usePageClosed } from '@/lib/accessSections'

/**
 * PM-TWO-JOBS-001 — a page the member may not open is never drawn: its address sends him to his portal's dashboard.
 *
 * The rail already hides such pages (`useSectionAllowed`), but a bookmark, a typed address or a link inside another page
 * still opened them, and the reader met a screen of «ليس لديك صلاحية» or «تعذّر التحميل» (Owner 2026-11-29: the project
 * manager opened /agency/integrations and /agency/settings/workspace). The server keeps refusing every request; this only
 * stops the dead screen.
 */
export function PageAccessGuard({ portal }: { portal: 'agency' | 'app' }) {
  const { pathname } = useLocation()
  const closed = usePageClosed(pathname)
  if (closed) return <Navigate to={`/${portal}/dashboard`} replace />
  return <Outlet />
}
