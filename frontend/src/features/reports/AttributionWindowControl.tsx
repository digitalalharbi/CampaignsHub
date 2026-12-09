import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { getData, putData } from '@/lib/api/client'
import { useUi } from '@/stores/ui'
import { attributionLine } from './reportFooter'
import { days as countedDays } from '@/lib/counted'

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

/** The project's window and the one way to change it — shared by the report settings and the campaigns page's «الإسناد». */
export function useAttributionWindow(projectId: string) {
  const qc = useQueryClient()
  const state = useQuery({ queryKey: key(projectId), queryFn: () => getAttributionWindow(projectId) })
  const save = useMutation({
    mutationFn: (clickDays: number | null) => updateAttributionWindow(projectId, clickDays),
    onSuccess: (next) => qc.setQueryData(key(projectId), next),
  })

  return { data: save.data ?? state.data, save }
}

/**
 * The click-window choices as buttons (CAMPAIGNS-FILTERS-PILLS-001: no list anywhere): the default first, marked, then the
 * other windows the product can ask the platforms for.
 */
export function AttributionChoices({ data, onPick, disabled, testid }: {
  data: AttributionWindowState
  onPick: (clickDays: number | null) => void
  disabled: boolean
  testid: string
}) {
  const ar = useUi((s) => s.locale) === 'ar'
  const days = (n: number) => countedDays(n, ar ? 'ar' : 'en')
  const choices: Array<{ value: number | null; label: string }> = [
    { value: null, label: ar ? `نقرة ${days(data.default_click_days)} · الافتراضي` : `${days(data.default_click_days)} click · default` },
    ...data.choices.filter((n) => n !== data.default_click_days).map((n) => ({ value: n, label: ar ? `نقرة ${days(n)}` : `${days(n)} click` })),
  ]

  return (
    <div role="group" aria-label={ar ? 'نافذة النقر' : 'Click window'} className="flex flex-wrap gap-1.5" data-testid={testid}>
      {choices.map((c) => {
        const on = c.value === null ? data.is_default : !data.is_default && data.click_days === c.value
        return (
          <button key={c.value ?? 'default'} type="button" aria-pressed={on} disabled={disabled || on}
            onClick={() => onPick(c.value)} data-testid={`${testid}-${c.value ?? 'default'}`}
            className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${on ? 'border-brand-500 bg-brand-500/10 text-text-primary' : 'border-border text-text-secondary hover:text-text-primary'}`}>
            {c.label}
          </button>
        )
      })}
    </div>
  )
}

export function AttributionWindowControl({ projectId }: { projectId: string }) {
  const ar = useUi((s) => s.locale) === 'ar'
  const { data, save } = useAttributionWindow(projectId)
  if (!data) return null

  return (
    <div data-testid="attribution-window-control" className="rounded-xl border border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <b className="text-sm font-semibold">{ar ? 'نافذة الإسناد' : 'Attribution window'}</b>
        <AttributionChoices data={data} disabled={save.isPending} onPick={(n) => save.mutate(n)} testid="attribution-window-choice" />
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
