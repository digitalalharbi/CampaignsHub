import type { ReactNode } from 'react'

/**
 * NOTIF-ONE-PAGE-001 — one settings row, the way every mature product draws them: an icon and a name at the start, the
 * control at the end, a hairline between rows. Nothing explains itself in a paragraph; `hint` is a tooltip on the name.
 */
export function SettingRow({ icon, title, hint, children, testId }: { icon?: ReactNode; title: ReactNode; hint?: string; children?: ReactNode; testId?: string }) {
  return (
    <div data-testid={testId} className="flex min-h-[52px] flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border py-2 last:border-b-0">
      <div className="flex min-w-0 items-center gap-3" title={hint}>
        {icon && <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface-secondary text-text-secondary" aria-hidden>{icon}</span>}
        <span className="text-sm font-semibold text-text-primary">{title}</span>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2">{children}</div>
    </div>
  )
}
