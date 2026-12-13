import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Trash2 } from 'lucide-react'
import { getData, putData, toApiError } from '@/lib/api/client'
import { useAuth } from '@/stores/auth'
import { useProject } from '@/stores/project'
import { useUi } from '@/stores/ui'
import { ProjectChooser } from '@/features/projects/ProjectChooser'
import { PageIntro } from '@/components/ui/PageIntro'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { EmptyState, Skeleton } from '@/components/ui/States'
import { PLATFORM_ORDER, platformLabel } from '@/lib/platforms'

/**
 * AGENT-GOALS-001 — the client's own targets per project, which the agents judge every campaign against.
 *
 * The API already existed with no screen. The list is saved whole (an omitted row is a removed one), so every field a row
 * arrived with goes back untouched, including the ones this screen does not edit.
 */
export interface GoalRule {
  platform: string | null
  kpi: string
  direction: 'max' | 'min'
  target_value: number
  min_spend_to_judge: number | null
  special_days?: Array<{ date: string; label?: string | null }>
  forbidden_words?: string[]
  notes?: string | null
}

interface GoalsPayload {
  rules: GoalRule[]
  limits: { max_increase_percent: number; daily_budget_ceiling: number | null }
  kpis: string[]
}

const KPI_LABEL: Record<string, { ar: string; en: string }> = {
  cpa: { ar: 'تكلفة النتيجة', en: 'CPA' },
  roas: { ar: 'معدل العائد', en: 'ROAS' },
  cpl: { ar: 'تكلفة العميل المحتمل', en: 'CPL' },
  cpi: { ar: 'تكلفة التثبيت', en: 'CPI' },
  cpc: { ar: 'تكلفة النقرة', en: 'CPC' },
  cpm: { ar: 'تكلفة الألف ظهور', en: 'CPM' },
  ctr: { ar: 'معدل النقر %', en: 'CTR %' },
  conversion_rate: { ar: 'معدل التحويل %', en: 'Conversion rate %' },
}

/** The engine keeps a ratio (0.02); a person types a percentage (2). */
const PERCENT = new Set(['ctr', 'conversion_rate'])
const HIGHER_IS_BETTER = new Set(['roas', 'ctr', 'conversion_rate'])
const shown = (kpi: string, value: number) => (PERCENT.has(kpi) ? Number((value * 100).toFixed(4)) : value)
const stored = (kpi: string, value: number) => (PERCENT.has(kpi) ? Number((value / 100).toFixed(6)) : value)

interface Draft { platform: string; kpi: string; direction: 'max' | 'min'; target: string; minSpend: string; rest: Partial<GoalRule> }

const toDraft = (r: GoalRule): Draft => ({
  platform: r.platform ?? '',
  kpi: r.kpi,
  direction: r.direction,
  target: String(shown(r.kpi, r.target_value)),
  minSpend: r.min_spend_to_judge === null ? '' : String(r.min_spend_to_judge),
  rest: { special_days: r.special_days, forbidden_words: r.forbidden_words, notes: r.notes },
})

const field = 'h-10 w-full rounded-lg border border-border bg-surface px-2 text-sm text-text-primary outline-none focus-visible:ring-2 focus-visible:ring-brand-600'

export function GoalsPage() {
  const ar = useUi((s) => s.locale) === 'ar'
  const projectId = useProject((s) => s.currentProjectId)
  const title = ar ? 'أهداف العميل' : 'Client goals'
  const purpose = ar ? 'الأرقام اللي نقيس عليها كل حملة.' : 'The figures every campaign is judged against.'

  if (!projectId) {
    return <div className="space-y-6"><PageIntro title={title} purpose={purpose} /><ProjectChooser purpose="goals" /></div>
  }

  return <ProjectGoals key={projectId} projectId={projectId} ar={ar} title={title} purpose={purpose} />
}

function ProjectGoals({ projectId, ar, title, purpose }: { projectId: string; ar: boolean; title: string; purpose: string }) {
  const client = useQueryClient()
  const mayEdit = useAuth((s) => s.hasPermission('ai.manage'))
  const goals = useQuery({ queryKey: ['agent-rules', projectId], queryFn: () => getData<GoalsPayload>(`/projects/${projectId}/agent-rules`), retry: false })
  const [rows, setRows] = useState<Draft[]>([])
  const [raise, setRaise] = useState('')
  const [ceiling, setCeiling] = useState('')
  const [dirty, setDirty] = useState(false)

  useEffect(() => {
    if (!goals.data || dirty) return
    setRows(goals.data.rules.map(toDraft))
    setRaise(String(goals.data.limits.max_increase_percent))
    setCeiling(goals.data.limits.daily_budget_ceiling === null ? '' : String(goals.data.limits.daily_budget_ceiling))
  }, [goals.data, dirty])

  const save = useMutation({
    mutationFn: () => putData<GoalsPayload>(`/projects/${projectId}/agent-rules`, {
      rules: rows.map((r): GoalRule => ({
        ...r.rest,
        platform: r.platform === '' ? null : r.platform,
        kpi: r.kpi,
        direction: r.direction,
        target_value: stored(r.kpi, Number(r.target)),
        min_spend_to_judge: r.minSpend === '' ? null : Number(r.minSpend),
      })),
      limits: { max_increase_percent: raise === '' ? null : Number(raise), daily_budget_ceiling: ceiling === '' ? null : Number(ceiling) },
    }),
    onSuccess: (data) => {
      client.setQueryData(['agent-rules', projectId], data)
      setDirty(false)
    },
  })

  const edit = (i: number, patch: Partial<Draft>) => { setDirty(true); setRows((all) => all.map((r, at) => (at === i ? { ...r, ...patch } : r))) }
  const keys = rows.map((r) => `${r.platform}|${r.kpi}`)
  const repeated = keys.length !== new Set(keys).size
  const incomplete = rows.some((r) => !(Number(r.target) > 0))

  if (goals.isLoading) return <div className="space-y-4"><PageIntro title={title} purpose={purpose} /><Skeleton className="h-40" /></div>
  if (goals.isError) {
    return <div className="space-y-4"><PageIntro title={title} purpose={purpose} /><p role="alert" className="text-sm text-danger">{toApiError(goals.error).message}</p></div>
  }

  const kpis = goals.data?.kpis ?? []

  return (
    <div className="space-y-4" data-testid="goals-page">
      <PageIntro title={title} purpose={purpose} />

      <Card>
        {rows.length === 0 && <EmptyState title={ar ? 'لا أهداف بعد' : 'No goals yet'} />}
        <ul className="space-y-3">
          {rows.map((r, i) => (
            <li key={i} className="grid grid-cols-1 items-end gap-2 rounded-xl border border-border p-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_1fr_1fr_auto]" data-testid="goal-row">
              <label className="text-xs text-text-secondary">{ar ? 'المنصة' : 'Platform'}
                <select className={field} disabled={!mayEdit} value={r.platform} onChange={(e) => edit(i, { platform: e.target.value })}>
                  <option value="">{ar ? 'كل المنصات' : 'All platforms'}</option>
                  {PLATFORM_ORDER.map((p) => <option key={p} value={p}>{platformLabel(p, ar)}</option>)}
                </select>
              </label>
              <label className="text-xs text-text-secondary">{ar ? 'المقياس' : 'Metric'}
                <select className={field} disabled={!mayEdit} value={r.kpi} onChange={(e) => edit(i, { kpi: e.target.value, direction: HIGHER_IS_BETTER.has(e.target.value) ? 'min' : 'max' })}>
                  {kpis.map((k) => <option key={k} value={k}>{KPI_LABEL[k]?.[ar ? 'ar' : 'en'] ?? k}</option>)}
                </select>
              </label>
              <label className="text-xs text-text-secondary">{r.direction === 'max' ? (ar ? 'لا يزيد عن' : 'At most') : (ar ? 'لا يقل عن' : 'At least')}
                <input className={field} disabled={!mayEdit} inputMode="decimal" type="number" min="0" step="any" value={r.target} onChange={(e) => edit(i, { target: e.target.value })} />
              </label>
              <label className="text-xs text-text-secondary">{ar ? 'نحكم بعد صرف' : 'Judge after spending'}
                <input className={field} disabled={!mayEdit} inputMode="decimal" type="number" min="0" step="any" value={r.minSpend} onChange={(e) => edit(i, { minSpend: e.target.value })} />
              </label>
              <label className="text-xs text-text-secondary">{ar ? 'الاتجاه' : 'Direction'}
                <select className={field} disabled={!mayEdit} value={r.direction} onChange={(e) => edit(i, { direction: e.target.value as 'max' | 'min' })}>
                  <option value="max">{ar ? 'أقل أفضل' : 'Lower is better'}</option>
                  <option value="min">{ar ? 'أعلى أفضل' : 'Higher is better'}</option>
                </select>
              </label>
              {mayEdit && (
                <button type="button" aria-label={ar ? 'حذف الهدف' : 'Remove goal'} onClick={() => { setDirty(true); setRows((all) => all.filter((_, at) => at !== i)) }} className="h-10 rounded-lg border border-border px-3 text-text-secondary hover:bg-surface-hover">
                  <Trash2 size={15} aria-hidden />
                </button>
              )}
            </li>
          ))}
        </ul>
        {mayEdit && (
          <Button variant="secondary" className="mt-3" onClick={() => { setDirty(true); setRows((all) => [...all, { platform: '', kpi: kpis[0] ?? 'cpa', direction: 'max', target: '', minSpend: '', rest: {} }]) }}>
            <Plus size={15} aria-hidden /> {ar ? 'هدف' : 'Goal'}
          </Button>
        )}
      </Card>

      <Card>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="text-xs text-text-secondary">{ar ? 'أكبر زيادة للميزانية بالمرة %' : 'Largest budget raise at once %'}
            <input className={field} disabled={!mayEdit} inputMode="decimal" type="number" min="0" max="100" step="any" value={raise} onChange={(e) => { setDirty(true); setRaise(e.target.value) }} />
          </label>
          <label className="text-xs text-text-secondary">{ar ? 'سقف الميزانية اليومية' : 'Daily budget ceiling'}
            <input className={field} disabled={!mayEdit} inputMode="decimal" type="number" min="0" step="any" value={ceiling} onChange={(e) => { setDirty(true); setCeiling(e.target.value) }} />
          </label>
        </div>
      </Card>

      {repeated && <p role="alert" className="text-sm text-danger">{ar ? 'المقياس مكرر لنفس المنصة.' : 'The same metric is set twice for one platform.'}</p>}
      {save.isError && <p role="alert" className="text-sm text-danger">{toApiError(save.error).message}</p>}
      {mayEdit && (
        <Button onClick={() => save.mutate()} loading={save.isPending} disabled={!dirty || repeated || incomplete} data-testid="goals-save">
          {ar ? 'حفظ' : 'Save'}
        </Button>
      )}
    </div>
  )
}
