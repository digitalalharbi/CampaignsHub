import { useQuery } from '@tanstack/react-query'
import { listTasks } from './followupApi'

/** The follow-up list for the centre's tab and the page; refreshed every minute while shown. A 403 with `upgrade` is not retried. */
export function useFollowupTasks(status: 'open' | 'snoozed' | 'done' | 'all' = 'open', enabled = true, scope?: { client: string | null; project: string | null }) {
  const narrowed = scope !== undefined && (scope.client !== null || scope.project !== null)

  return useQuery({ queryKey: ['followup', 'tasks', status, ...(narrowed ? [scope.client, scope.project] : [])], queryFn: () => listTasks(status, false, narrowed ? scope : undefined), enabled, refetchInterval: enabled ? 60_000 : false, retry: false })
}
