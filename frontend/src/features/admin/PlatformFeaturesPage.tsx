import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Power, PowerOff, ToggleRight } from 'lucide-react'
import { fetchPlanCapabilities, fetchPlatformCapabilities, setPlanCapability, setPlatformCapability, type FeatureLabel } from './api'
import { Button } from '@/components/ui/Button'
import { ErrorState, Skeleton } from '@/components/ui/States'
import { toApiError } from '@/lib/api/client'
import { useUi } from '@/stores/ui'
import { promptDialog } from '@/stores/dialogs'
import { Num } from '@/components/ui/Num'
import { InfoTip } from '@/components/fit/InfoTip'

/** ADMIN-FEATURES-002 — the feature's name, never its code alone; the code stays in the tooltip and under the name. */
const nameOf = (module: string, label: FeatureLabel | undefined, ar: boolean) => (label ? (ar ? label.ar : label.en) : module)

/**
 * `/admin/features` — SUPERADMIN-FEATURES-001: a capability on or off for EVERY workspace.
 *
 * The server refuses a switched-off module everywhere (the `module:` checks), so this is a real off, not a hidden menu. Below it,
 * which modules each plan carries — its active and trialing subscribers' entitlement; price and currency are not touched. One
 * workspace's own switch is in its tenant drawer. A module the environment switched off cannot be turned
 * back on here, and the page says so.
 */
export function PlatformFeaturesPage() {
  const ar = useUi((s) => s.locale) === 'ar'
  const qc = useQueryClient()
  const list = useQuery({ queryKey: ['admin', 'capabilities'], queryFn: fetchPlatformCapabilities })
  const change = useMutation({
    mutationFn: ({ module, disabled, reason }: { module: string; disabled: boolean; reason: string }) => setPlatformCapability(module, disabled, reason),
    // ADMIN-SETTINGS-WALK-001 — the server's answer is drawn at once. Waiting for a refetch left the old «إيقاف للجميع» on the row
    // for a moment, and a second press in that moment switched the feature off again instead of back on.
    onSuccess: (next) => { qc.setQueryData(['admin', 'capabilities'], next); void qc.invalidateQueries({ queryKey: ['admin', 'plan-capabilities'] }) },
  })

  const toggle = async (module: string, disabled: boolean) => {
    const reason = await promptDialog({ title: ar ? 'سبب التغيير' : 'Reason for the change', label: ar ? 'يُسجَّل في سجل التدقيق' : 'Recorded in the audit trail', minLength: 5 })
    if (reason) change.mutate({ module, disabled, reason })
  }

  return (
    <div data-testid="admin-features" className="w-full">
      <header className="mb-4 flex flex-wrap items-center gap-2">
        <h1 className="font-heading text-2xl font-extrabold tracking-tight text-text-primary sm:text-3xl">{ar ? 'الخصائص' : 'Features'}</h1>
        <InfoTip
          label={ar ? 'عن الخصائص' : 'About features'}
          text={ar
            ? 'تشغيل أو إيقاف كل خاصية لكل المساحات. الإيقاف يُفرض في الخادم وليس إخفاءً في الواجهة. وفي الأسفل ما تشمله كل خطة، وخاصية مساحة واحدة من صفحة المساحة.'
            : 'Turn a feature on or off for every workspace. Off is enforced by the server, not hidden in the interface. Below: what each plan includes. One workspace’s switch is on its workspace page.'}
        />
      </header>
      {list.data && (
        <div data-testid="features-summary" className="mb-4 grid grid-cols-3 gap-2 sm:max-w-xl">
          {[
            { key: 'all', icon: ToggleRight, n: list.data.capabilities.length, ar: 'كل الخصائص', en: 'All features', tone: 'text-text-primary' },
            { key: 'on', icon: Power, n: list.data.capabilities.filter((c) => !c.platform_disabled).length, ar: 'متاحة', en: 'Available', tone: 'text-[var(--positive-foreground)]' },
            { key: 'off', icon: PowerOff, n: list.data.capabilities.filter((c) => c.platform_disabled).length, ar: 'موقوفة للجميع', en: 'Off for everyone', tone: 'text-danger' },
          ].map((t) => (
            <div key={t.key} data-testid={`features-${t.key}`} className="rounded-xl border border-border bg-surface px-3 py-2">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold text-text-muted"><t.icon size={13} aria-hidden />{ar ? t.ar : t.en}</p>
              <Num className={`tnum text-xl font-extrabold ${t.tone}`}>{t.n}</Num>
            </div>
          ))}
        </div>
      )}
      {list.isPending && <Skeleton className="h-40" />}
      {list.isError && <ErrorState error={list.error} ar={ar} title={ar ? 'تعذّر تحميل الخصائص.' : 'Features could not be loaded.'} onRetry={() => void list.refetch()} />}
      {change.isError && <p className="mb-3 text-xs font-semibold text-danger">{toApiError(change.error).message}</p>}
      {list.data && (
        <ul className="grid gap-2 lg:grid-cols-2">
          {list.data.capabilities.map((c) => (
            <li key={c.module} data-testid={`feature-${c.module}`} data-disabled={c.platform_disabled}
              className="flex items-center gap-3 rounded-xl border border-border bg-surface px-3 py-2.5">
              <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${c.platform_disabled ? 'bg-danger/10 text-danger' : 'bg-[var(--positive-background)] text-[var(--positive-foreground)]'}`} aria-hidden>
                {c.platform_disabled ? <PowerOff size={16} /> : <Power size={16} />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold text-text-primary" title={c.module}>{nameOf(c.module, c.label, ar)}</span>
                <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className={`rounded-full px-2 py-0.5 font-semibold ${c.platform_disabled ? 'bg-danger/10 text-danger' : 'bg-[var(--positive-background)] text-[var(--positive-foreground)]'}`}>
                    {c.platform_disabled ? (ar ? 'موقوفة للجميع' : 'Off for everyone') : (ar ? 'متاحة حسب الخطة' : 'Available by plan')}
                  </span>
                  {c.disabled_by_environment && <span className="text-text-muted">{ar ? 'موقوفة من بيئة التشغيل' : 'Switched off by the environment'}</span>}
                  <bdi className="font-mono text-text-muted">{c.module}</bdi>
                </span>
              </span>
              <Button data-testid={`feature-toggle-${c.module}`} size="sm" variant={c.platform_disabled ? 'primary' : 'secondary'} disabled={change.isPending || c.disabled_by_environment}
                onClick={() => toggle(c.module, !c.platform_disabled)}>
                {c.platform_disabled ? (ar ? 'تشغيل' : 'Turn on') : (ar ? 'إيقاف للجميع' : 'Turn off for everyone')}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <PlanModules ar={ar} />
    </div>
  )
}

/**
 * Plan level: the modules a plan carries. Turning one on entitles every active or trialing subscriber of that plan; turning it off
 * withdraws only what the plan gave (a grant or the workspace's own modules still count). A module every workspace already has is
 * shown as such rather than offered as a switch that would change nothing.
 */
function PlanModules({ ar }: { ar: boolean }) {
  const qc = useQueryClient()
  const data = useQuery({ queryKey: ['admin', 'plan-capabilities'], queryFn: fetchPlanCapabilities })
  const change = useMutation({
    mutationFn: ({ plan, module, enabled, reason }: { plan: string; module: string; enabled: boolean; reason: string }) => setPlanCapability(plan, module, enabled, reason),
    onSuccess: (next) => qc.setQueryData(['admin', 'plan-capabilities'], next),
  })

  const toggle = async (plan: { id: string; name: string; workspaces: number }, module: string, enabled: boolean) => {
    const reason = await promptDialog({
      title: ar ? 'سبب التغيير' : 'Reason for the change',
      body: ar ? `يؤثر على ${plan.workspaces} مساحة عمل على خطة ${plan.name}.` : `Affects ${plan.workspaces} workspaces on ${plan.name}.`,
      label: ar ? 'يُسجَّل في سجل التدقيق' : 'Recorded in the audit trail',
      minLength: 5,
    })
    if (reason) change.mutate({ plan: plan.id, module, enabled, reason })
  }

  return (
    <section data-testid="plan-modules" className="mt-8">
      <h2 className="font-heading text-lg font-bold text-text-primary">{ar ? 'خصائص الخطط' : 'Plan features'}</h2>
      <p className="mt-1 max-w-2xl text-sm text-text-secondary">
        {ar ? 'ما تشمله كل خطة لمشتركيها النشطين والتجريبيين. لا يغيّر السعر أو العملة.' : 'What each plan includes for its active and trialing subscribers. Price and currency are not changed.'}
      </p>
      {data.isPending && <Skeleton className="mt-3 h-40" />}
      {data.isError && <ErrorState error={data.error} ar={ar} title={ar ? 'تعذّر تحميل خصائص الخطط.' : 'Plan features could not be loaded.'} onRetry={() => void data.refetch()} />}
      {change.isError && <p className="mt-2 text-xs font-semibold text-danger">{toApiError(change.error).message}</p>}
      {data.data && (
        data.data.plans.length === 0
          ? <p className="mt-3 text-sm text-text-muted">{ar ? 'لا خطط بعد.' : 'No plans yet.'}</p>
          : (
            <div className="mt-3 overflow-x-auto rounded-xl border border-border">
              <table className="w-full min-w-[560px] text-sm">
                <thead className="bg-surface-secondary text-xs text-text-muted">
                  <tr>
                    <th className="px-3 py-2 text-start font-semibold">{ar ? 'الخاصية' : 'Module'}</th>
                    {data.data.plans.map((p) => (
                      <th key={p.id} className="px-3 py-2 text-start font-semibold">
                        {(ar ? p.name_ar : null) ?? p.name}
                        <span className="tnum block font-normal">{p.workspaces} {ar ? 'مساحة' : 'workspaces'}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.data.modules.map((m) => (
                    <tr key={m.module} className="border-t border-border">
                      <td className="px-3 py-2">
                        <span className="block text-xs font-semibold text-text-primary" title={m.module}>{nameOf(m.module, m.label, ar)}</span>
                        <bdi className="font-mono text-[10px] text-text-muted">{m.module}</bdi>
                      </td>
                      {data.data!.plans.map((p) => {
                        const carried = p.modules[m.module] === true
                        return (
                          <td key={p.id} className="px-3 py-2">
                            {m.default_entitled
                              ? <span className="text-xs text-text-muted">{ar ? 'متاحة للجميع' : 'Everyone has it'}</span>
                              : (
                                <button type="button" data-testid={`plan-module-${p.code}-${m.module}`} data-carried={carried}
                                  disabled={change.isPending} onClick={() => toggle(p, m.module, !carried)}
                                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${carried ? 'bg-[var(--positive-background)] text-[var(--positive-foreground)]' : 'bg-surface-secondary text-text-muted'}`}>
                                  {carried ? (ar ? 'مشمولة' : 'Included') : (ar ? 'غير مشمولة' : 'Not included')}
                                </button>
                              )}
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
      )}
    </section>
  )
}
