import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Switch } from '@/components/ui/Switch'
import { getData, putData, toApiError } from '@/lib/api/client'
import { days } from '@/lib/counted'
import { useUi } from '@/stores/ui'

interface State { required: boolean; can_change: boolean; grace_days: number }

/** TWO-STEP-WORKSPACE-REQUIRE-001 — the owner's switch; nobody else sees it. */
export function WorkspaceTwoStepSwitch() {
  const ar = useUi((s) => s.locale) === 'ar'
  const client = useQueryClient()
  const key = ['me', 'two-factor', 'workspace']
  const state = useQuery({ queryKey: key, queryFn: () => getData<State>('/me/two-factor/workspace'), retry: false })
  const save = useMutation({ meta: { feedback: 'none' },
    mutationFn: (required: boolean) => putData<State>('/me/two-factor/workspace', { required }),
    onSuccess: () => client.invalidateQueries({ queryKey: key }),
  })
  if (!state.data?.can_change) return null

  return (
    <section className="rounded-2xl border border-border bg-surface p-5" data-testid="workspace-two-step">
      <Switch checked={state.data.required} disabled={save.isPending} onCheckedChange={(v) => save.mutate(v)} label={ar ? 'إلزام الفريق بالتحقق بخطوتين' : 'Require two-step for the team'} />
      <p className="mt-2 text-xs text-text-muted">{ar ? `لمن لم يفعّله مهلة: ${days(state.data.grace_days, 'ar')}.` : `Grace for those without it: ${days(state.data.grace_days, 'en')}.`}</p>
      {save.isError && <p className="mt-2 text-xs text-danger" role="alert">{toApiError(save.error).message}</p>}
    </section>
  )
}
