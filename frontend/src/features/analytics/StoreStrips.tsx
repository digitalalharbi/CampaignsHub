import type { ReactNode } from 'react'
import { Num } from '@/components/ui/Num'

/**
 * STORE-LIKE-WEBSITE-001 (Owner 2026-12-14, «بنفس ترتيب وهيئة الموقع») — the website tab's strip: one rounded card, an icon tile at its
 * start and four small measures in a row, each with its own change chip. Two of them (sales, marketing) sit under the four big cards.
 */
export type StripCell = { testId: string; label: string; value: string; delta?: ReactNode; foot?: string }

export function StoreStrip({ testId, icon, cells }: { testId: string; icon: ReactNode; cells: StripCell[] }) {
  if (cells.length === 0) return null

  return (
    <div data-testid={testId} className="flex min-w-0 items-stretch gap-3 rounded-2xl border border-border bg-surface p-2.5">
      <span aria-hidden className="grid w-12 shrink-0 place-items-center rounded-xl bg-brand-600/10 text-brand-700">{icon}</span>
      <div className="flex min-w-0 flex-1 flex-wrap gap-2 [&>*]:min-w-0 [&>*]:flex-1 [&>*]:basis-36">
        {cells.map((c) => (
          <div key={c.testId} data-testid={c.testId} className="flex min-w-0 flex-col justify-center gap-0.5 rounded-xl bg-surface-secondary/50 px-3 py-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold leading-snug text-text-secondary">{c.label}</span>
              {c.delta}
            </div>
            <span className="tnum text-lg font-extrabold leading-tight text-text-primary"><Num>{c.value}</Num></span>
            {c.foot && <span className="tnum whitespace-nowrap text-xs text-text-muted"><Num>{c.foot}</Num></span>}
          </div>
        ))}
      </div>
    </div>
  )
}
