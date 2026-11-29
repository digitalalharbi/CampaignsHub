import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { getData, putData } from '@/lib/api/client'
import { useUi } from '@/stores/ui'
import { attributionLine } from './reportFooter'

/**
 * ATTRIBUTION-WINDOW-DEFAULT-001 — the attribution window, inside the report settings.
 *
 * The window belongs to the PROJECT, not to one link: every report, page and summary of the project reads
 * the same figures, and a link measured under its own window would contradict the page beside it. So this
 * control shows the project's window and changes it for the whole project, and says so.
 *
 * Default: 7 days click, 1 day view, impression time, Riyadh days. Only the click window can change
 * (1, 7 or 28 days). TikTok and ChatGPT follow each account's own setting; Google its conversion action.
 */
export interface AttributionWindowState {
  click_days: number
  view_days: number
  report_time: string
  timezone: string
  is_default: boolean
  default_click_days: number
  choices: number[]
  platforms: Array<{ provider: string; window: string; source: 'requested' | 'platform' }>
}

const key = (projectId: string) => ['attribution-window', projectId]

const getAttributionWindow = (projectId: string) => getData<AttributionWindowState>(`/projects/${projectId}/attribution-window`)
const updateAttributionWindow = (projectId: string, clickDays: number | null) =>
  putData<AttributionWindowState>(`/projects/${projectId}/attribution-window`, { click_days: clickDays })

export function AttributionWindowControl({ projectId }: { projectId: string }) {
  const ar = useUi((s) => s.locale) === 'ar'
  const qc = useQueryClient()
  const state = useQuery({ queryKey: key(projectId), queryFn: () => getAttributionWindow(projectId) })
  const save = useMutation({
    mutationFn: (clickDays: number | null) => updateAttributionWindow(projectId, clickDays),
    onSuccess: (next) => qc.setQueryData(key(projectId), next),
  })

  const data = save.data ?? state.data
  if (!data) return null

  const days = (n: number) => (ar ? (n === 1 ? 'يوم' : n === 28 ? '28 يوم' : `${n} أيام`) : `${n} day${n === 1 ? '' : 's'}`)
  const value = data.is_default ? 'default' : String(data.click_days)

  return (
    <div data-testid="attribution-window-control" className="rounded-xl border border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <b className="text-sm font-semibold">{ar ? 'نافذة الإسناد' : 'Attribution window'}</b>
        <select
          data-testid="attribution-window-select"
          value={value}
          disabled={save.isPending}
          onChange={(e) => save.mutate(e.target.value === 'default' ? null : Number(e.target.value))}
          className="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm"
        >
          <option value="default">
            {ar ? `الافتراضي: ${days(data.default_click_days)} نقر + يوم مشاهدة` : `Default: ${days(data.default_click_days)} click + 1 day view`}
          </option>
          {data.choices.filter((n) => n !== data.default_click_days).map((n) => (
            <option key={n} value={String(n)}>
              {ar ? `${days(n)} نقر + يوم مشاهدة` : `${days(n)} click + 1 day view`}
            </option>
          ))}
        </select>
      </div>
      <p className="mt-1.5 text-xs text-text-secondary" data-testid="attribution-window-platforms">
        {attributionLine(data.platforms, ar ? 'ar' : 'en')}
      </p>
      <p className="mt-1 text-xs text-text-muted">
        {ar
          ? 'حسب وقت الظهور وبتوقيت الرياض. التغيير يطبَّق على كل تقارير المشروع وصفحاته، ويظهر بعد المزامنة القادمة.'
          : 'By impression time, in Riyadh days. A change applies to every report and page of the project and shows after the next sync.'}
      </p>
      {save.isError && (
        <p className="mt-1 text-xs text-danger" role="alert">{ar ? 'تعذّر الحفظ.' : 'Could not save.'}</p>
      )}
    </div>
  )
}
