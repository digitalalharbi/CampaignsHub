import type { ReactNode } from 'react'
import { Num } from '@/components/ui/Num'

/**
 * REPORT-TABLES-USUAL-001 — Owner 2026-12-03 («الخطوط اسفل كل رقم مزعجة جدا … هذا الانسب … وفق العادة»): the one way a table of
 * the client report draws a bar — the way «مقارنة نتائج المنصات» always has. A short bar of the row's share sits BESIDE the
 * table's leading figure, in the row's own colour; every other figure of the row is plain. Never a line under a number.
 * On a phone the figure stands alone, so the table keeps its width.
 */
export function LeadFigure({ text, value, max, color }: { text: ReactNode; value: number | null; max: number; color: string }) {
  const share = value === null || max <= 0 ? 0 : Math.min(1, Math.max(0, value / max))

  return (
    <span className="inline-flex items-center gap-2" data-testid="lead-figure">
      <span className="h-1.5 w-14 shrink-0 overflow-hidden rounded-full bg-surface-secondary max-sm:hidden" aria-hidden>
        <span className="block h-full rounded-full" style={{ width: `${Math.round(share * 100)}%`, background: color }} />
      </span>
      {/* NUM-COMPACT-ORDER-001 — the figure reads through `<Num>`, so «1.59K USD» takes the order «883 USD» beside it takes. */}
      <Num className="tnum font-semibold text-text-primary">{text}</Num>
    </span>
  )
}
