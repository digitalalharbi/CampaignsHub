import { AttributionChoices, useAttributionWindow } from '@/features/reports/AttributionWindowControl'
import { attributionWindow } from '@/features/reports/attributionWindow'
import { ProviderMark } from '@/components/ProviderMark'
import { useAuth } from '@/stores/auth'
import { HoverMenu } from './HoverMenu'

/**
 * CAMPAIGNS-ATTRIBUTION-PILL-001 (Owner 2026-12-09 12:12: «الاتربيوشن … بحيث اعرف وش الاتربيوشن الافتراضي للاجماليات») — the window
 * the page's totals were measured under, as one pill beside the other filters.
 *
 * The window is the PROJECT's (ATTRIBUTION-WINDOW-DEFAULT-001): every page and report of the project reads the same figures,
 * so the pill states it and changes it for the whole project, from the next sync — never a second figure under another window
 * on this page alone. Each platform is named with what it does with it: a window the product asks for, or the platform's own
 * account setting (TikTok, ChatGPT), or Google's conversion action.
 */
export function AttributionMenu({ projectId, ar }: { projectId: string; ar: boolean }) {
  const { data, save } = useAttributionWindow(projectId)
  const canChange = useAuth((s) => s.hasPermission('reports.manage'))
  if (!data) return null

  const short = ar ? `نقرة ${data.click_days} · مشاهدة ${data.view_days}` : `${data.click_days}d click · ${data.view_days}d view`
  const platformText = (w: string) => w === 'platform_setting'
    ? (ar ? 'إعداد حساب المنصة' : 'The account’s own setting')
    : w === 'conversion_action'
      ? (ar ? 'إعداد إجراء التحويل' : 'The conversion action’s setting')
      : attributionWindow(w, ar).text

  return (
    <HoverMenu
      testid="ads-manager-attribution"
      summaryTestid="ads-manager-attribution-open"
      label={ar ? 'الإسناد' : 'Attribution'}
      width={320}
      summaryClassName="h-10 rounded-xl border border-border bg-surface px-3 text-sm font-semibold text-text-secondary hover:text-text-primary"
      summary={<>
        <span>{ar ? 'الإسناد' : 'Attribution'}</span>
        <span className="font-bold text-text-primary" data-testid="ads-manager-attribution-value">{short}</span>
        {data.is_default && <span className="rounded-full bg-surface-secondary px-1.5 text-[10px] text-text-muted">{ar ? 'افتراضي' : 'Default'}</span>}
      </>}
    >
      {() => (
        <div className="space-y-2 p-1.5">
          <ul className="space-y-1" data-testid="ads-manager-attribution-platforms">
            {data.platforms.map((p) => (
              <li key={p.provider} className="flex items-center gap-2 text-xs">
                <ProviderMark provider={p.provider} size={14} bare />
                <span className={p.source === 'requested' ? 'text-text-primary' : 'text-text-muted'}>{platformText(p.window)}</span>
              </li>
            ))}
          </ul>
          {canChange && (
            <div className="border-t border-border pt-2">
              <AttributionChoices data={data} disabled={save.isPending} onPick={(n) => save.mutate(n)} testid="ads-manager-attribution-choice" />
              <p className="mt-1.5 text-[11px] text-text-muted">{ar ? 'يُطبَّق على المشروع كله من المزامنة القادمة.' : 'Applies to the whole project from the next sync.'}</p>
            </div>
          )}
        </div>
      )}
    </HoverMenu>
  )
}
