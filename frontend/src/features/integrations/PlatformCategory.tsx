import type { ReactNode } from 'react'

/**
 * INTEG-CATEGORIES-001 (Owner 2026-12-13) — «المنصات» is read by category, each platform once: its mark, its name,
 * when its data last arrived, how many accounts are linked, its state and the one action it admits.
 */
export function PlatformCategory({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-2 rounded-2xl border border-border bg-surface-secondary/40 p-3" data-testid={`hub-category-${id}`}>
      <h2 className="text-sm font-bold text-text-primary">{title}</h2>
      <ul className="grid min-w-0 grid-cols-1 gap-1.5 lg:grid-cols-2">{children}</ul>
    </section>
  )
}

/** The newest of the stamps that exist; null when nothing has arrived. */
export function latest(stamps: Array<string | null | undefined>): string | null {
  return stamps.reduce<string | null>((best, at) => (at && (best === null || Date.parse(at) > Date.parse(best)) ? at : best), null)
}

/** Today's arrival by its time, an earlier one by its day — short enough for a narrow row. */
function shortStamp(iso: string, ar: boolean): string {
  const at = new Date(iso)
  const locale = ar ? 'ar-SA-u-nu-latn' : 'en-GB'

  return at.toDateString() === new Date().toDateString()
    ? at.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
    : at.toLocaleDateString(ar ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', { day: 'numeric', month: 'short' })
}

/** The platform's name, with when its data last arrived under it — absent until it has, never a placeholder date. */
export function PlatformName({ name, updated, ar, testId }: { name: string; updated: string | null; ar: boolean; testId: string }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="truncate text-sm font-bold text-text-primary">{name}</span>
      {updated && (
        <span className="tnum truncate text-xs text-text-muted" data-testid={testId}>
          {shortStamp(updated, ar)}
        </span>
      )}
    </span>
  )
}
