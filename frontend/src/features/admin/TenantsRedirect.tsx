import { Navigate, useLocation } from 'react-router-dom'

/** ADMIN-WORKSPACES-002 — `/admin/tenants` was the second page about the same workspaces; its links land on the one page, search kept. */
export function TenantsRedirect() {
  const { search } = useLocation()

  return <Navigate to={`/admin/workspaces${search}`} replace />
}
