import { Ban, CircleSlash, ShieldAlert, Zap } from 'lucide-react'
import { days } from '@/lib/counted'
import { BoardBars, BoardRing, BoardTile } from '@/components/board/Board'
import { CHART_ROW, TILE_ROW } from '@/components/board/boardTone'
import type { Summary } from './api'

/**
 * AUTOMATION-BOARD-VISUAL-001 — Owner 2026-12-02 («طوّر بنفس الفكرة بالضبط … الأتمتة»): what the rules did, drawn like the
 * morning brief, over the window the server read (`days`).
 *
 * - Tiles: every action, actions waiting for a person's approval, failed actions, rules idle for 30 days.
 * - A ring of the rules: on / off, the share switched on in its middle.
 * - The actions by kind (turn on, turn off, budget, bid, notify) as bars.
 * A part with nothing in it is not drawn. `automation-card-*` ids stay on the tiles.
 */
export function AutomationBoard({ s, ar }: { s: Summary; ar: boolean }) {
  return (
    <section aria-label={ar ? 'ملخص القواعد' : 'Rules summary'} className="flex min-w-0 flex-col gap-3" data-testid="automation-summary">
      <div className={TILE_ROW}>
        <BoardTile testId="automation-card-all" label={ar ? `كل الإجراءات · آخر ${days(s.days, 'ar')}` : `All actions · last ${days(s.days, 'en')}`} n={s.all} tone="info" icon={<Zap size={18} />} />
        <BoardTile testId="automation-card-awaiting" label={ar ? 'بانتظار الموافقة' : 'Awaiting approval'} n={s.awaiting_approval} tone="warning" icon={<ShieldAlert size={18} />} />
        <BoardTile testId="automation-card-failed" label={ar ? 'تعذّر' : 'Failed'} n={s.failed} tone={s.failed > 0 ? 'danger' : 'success'} icon={<Ban size={18} />} />
        <BoardTile testId="automation-card-idle" label={ar ? 'قواعد بلا نشاط 30 يومًا' : 'Rules idle 30 days'} n={s.rules_idle_30d} tone="muted" icon={<CircleSlash size={18} />} />
      </div>
      <div className={CHART_ROW}>
        <BoardRing testId="automation-ring" title={ar ? 'القواعد' : 'Rules'} centerLabel={ar ? 'مفعّلة' : 'on'} parts={[
          { key: 'on', label: ar ? 'مفعّلة' : 'On', n: s.rules_enabled, tone: 'success' },
          { key: 'off', label: ar ? 'متوقفة' : 'Off', n: s.rules_disabled, tone: 'muted' },
        ]} />
        <BoardBars testId="automation-by-type" title={ar ? 'الإجراءات حسب النوع' : 'Actions by kind'} rows={[
          { id: 'turn_on', label: ar ? 'تشغيل' : 'Turn on', value: s.turn_on, tone: 'success' },
          { id: 'turn_off', label: ar ? 'إيقاف' : 'Turn off', value: s.turn_off, tone: 'danger' },
          { id: 'budget', label: ar ? 'تعديل الميزانية' : 'Adjust budget', value: s.budget, tone: 'warning' },
          { id: 'bid', label: ar ? 'تعديل المزايدة' : 'Adjust bid', value: s.bid, tone: 'info' },
          { id: 'notified', label: ar ? 'تنبيه فقط' : 'Notify only', value: s.notified, tone: 'muted' },
        ]} />
        <BoardBars testId="automation-outcome" title={ar ? 'النتيجة' : 'Outcome'} rows={[
          { id: 'done', label: ar ? 'نُفّذت' : 'Done', value: Math.max(0, s.all - s.failed - s.awaiting_approval), tone: 'success' },
          { id: 'awaiting', label: ar ? 'بانتظار الموافقة' : 'Awaiting approval', value: s.awaiting_approval, tone: 'warning' },
          { id: 'failed', label: ar ? 'تعذّر' : 'Failed', value: s.failed, tone: 'danger' },
        ]} />
      </div>
    </section>
  )
}
