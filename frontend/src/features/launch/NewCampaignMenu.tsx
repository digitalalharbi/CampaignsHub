import { Copy, Plus } from 'lucide-react'
import { HoverMenu } from '@/features/campaigns/HoverMenu'

/**
 * LAUNCH-FROM-EXISTING-001 (Owner 2026-12-25) — «حملة جديدة» as one menu, the way TikTok opens «إنشاء إعلان»: start from the
 * objective, or start from a campaign made before. It opens under the pointer and closes when the pointer leaves.
 */
export function NewCampaignMenu({ ar, onNew, onExisting, testid }: { ar: boolean; onNew: () => void; onExisting: () => void; testid: string }) {
  const item = (Icon: typeof Plus, title: string, hint: string, go: () => void, close: () => void, id: string) => (
    <button type="button" role="menuitem" data-testid={`${testid}-${id}`} onClick={() => { close(); go() }}
      className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-start hover:bg-surface-hover">
      <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-brand-500/10 text-brand-600"><Icon size={15} aria-hidden /></span>
      <span className="min-w-0">
        <span className="block text-sm font-bold text-text-primary">{title}</span>
        <span className="block text-xs text-text-muted">{hint}</span>
      </span>
    </button>
  )
  return (
    <HoverMenu label={ar ? 'حملة جديدة' : 'New campaign'} testid={`${testid}-menu`} summaryTestid={testid} width={300}
      summaryClassName="rounded-lg bg-brand-600 px-3.5 py-2 text-sm font-bold text-white hover:bg-brand-700"
      summary={<><Plus size={15} aria-hidden /> {ar ? 'حملة جديدة' : 'New campaign'}</>}>
      {(close) => (
        <>
          {item(Plus, ar ? 'إنشاء جديد' : 'Create new', ar ? 'ابدأ من الهدف، على كل المنصات' : 'Start from the objective, on every platform', onNew, close, 'blank')}
          {item(Copy, ar ? 'إنشاء من حملة موجودة' : 'Create from existing', ar ? 'انسخ إعدادات حملة سابقة' : 'Copy an earlier campaign’s settings', onExisting, close, 'existing')}
        </>
      )}
    </HoverMenu>
  )
}
