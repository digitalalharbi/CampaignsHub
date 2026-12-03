import { PageIntro } from '@/components/ui/PageIntro'
import { useUi } from '@/stores/ui'
import { useAuth } from '@/stores/auth'
import { useLogoState } from '@/features/branding/LogoUploader'
import { BudgetPlanner } from './BudgetPlanner'

/**
 * BUDGET-PLANNER-001 — «حاسبة الميزانية» inside every workspace (agency and advertiser), under «روابط التتبع».
 * The PDF carries the workspace's own logo (the one set in Settings → Branding) and the member who exported it.
 */
export function PlannerPage() {
  const ar = useUi((s) => s.locale) === 'ar'
  const user = useAuth((s) => s.user)
  const logo = useLogoState('/branding/logo')
  return (
    <div className="space-y-4">
      <PageIntro testid="planner-intro" title={ar ? 'حاسبة الميزانية' : 'Budget planner'} />
      <BudgetPlanner
        ar={ar}
        identity={{ logoUrl: logo.data?.url ?? null, exporter: user?.name ?? null, org: user?.workspace_name ?? null }}
      />
    </div>
  )
}
