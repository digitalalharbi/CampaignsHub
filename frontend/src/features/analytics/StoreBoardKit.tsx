import type { ReactNode } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { Num } from '@/components/ui/Num'
import { percent } from './format'

/**
 * STORE-PAGE-BOARDS-001 (Owner 2026-12-22 19:05, «كل الصفحة عدلها في التحليلات والتقارير») — the parts the store tab is drawn with, in
 * the logic of the order-source board he kept: one framed board per question, a row of small tiles with a green or red change, a ring
 * beside a ranked list, bars instead of tables, no line of explanation (a definition is a tooltip). Shared by the analytics store tab
 * and the store tab of live and saved reports.
 */

export function Board({ testId, icon, title, chips, children }: { testId: string; icon: ReactNode; title: string; chips?: ReactNode; children: ReactNode }) {
  return (
    <section data-testid={testId} className="@container flex min-w-0 flex-col gap-3 rounded-2xl border border-border bg-surface p-4">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-extrabold text-text-primary"><span aria-hidden className="text-brand-600">{icon}</span>{title}</h3>
        {chips && <span className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-text-secondary">{chips}</span>}
      </div>
      {children}
    </section>
  )
}

/** A relative change as a green (up) or red (down) pill; absent where there is nothing to compare with. */
export function ChangePill({ pct, testId, inverse = false }: { pct: number | null | undefined; testId?: string; inverse?: boolean }) {
  if (pct === null || pct === undefined || !Number.isFinite(pct) || pct === 0) return null
  const up = pct > 0
  const good = inverse ? !up : up

  return (
    <span data-testid={testId} className={`tnum inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${good ? 'bg-success/10 text-success' : 'bg-danger/10 text-danger'}`}>
      {up ? <ArrowUp size={10} aria-hidden /> : <ArrowDown size={10} aria-hidden />}
      <Num>{percent(Math.abs(pct), 0)}</Num>
    </span>
  )
}

export function Tiles({ testId, children }: { testId?: string; children: ReactNode }) {
  return <ul data-testid={testId} className="grid min-w-0 grid-cols-1 gap-2 @sm:grid-cols-2 @xl:grid-cols-3 @5xl:grid-cols-6">{children}</ul>
}

export function Tile({ testId, label, value, sub, change, tone, title }: { testId: string; label: string; value: ReactNode; sub?: ReactNode; change?: ReactNode; tone?: string; title?: string }) {
  return (
    <li data-testid={testId} title={title} className="flex min-w-0 flex-col gap-0.5 rounded-xl border border-border bg-surface-secondary/30 px-3 py-2">
      <span className="flex min-w-0 items-center justify-between gap-1.5 text-[11px] font-bold text-text-secondary"><span className="truncate">{label}</span>{change}</span>
      <span className="tnum truncate text-lg font-extrabold leading-tight" style={tone ? { color: tone } : undefined}><Num>{value}</Num></span>
      {sub !== undefined && sub !== null && <span className="tnum truncate text-[11px] text-text-muted"><Num>{sub}</Num></span>}
    </li>
  )
}

/** One small framed part inside a board: a title with its icon, then its content. */
export function Part({ testId, icon, title, end, children, className = '' }: { testId?: string; icon?: ReactNode; title: string; end?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div data-testid={testId} className={`flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-surface-secondary/20 p-3 ${className}`}>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 text-xs font-extrabold text-text-primary">{icon && <span aria-hidden className="text-text-muted">{icon}</span>}<span className="truncate">{title}</span></span>
        {end}
      </div>
      {children}
    </div>
  )
}

export interface RankRow { key: string; name: string; count: string; share: number; amount?: string | null; color?: string; lead?: ReactNode; mono?: boolean }

/**
 * A ranked list drawn as bars: a mark or rank, the name, its amount, a bar scaled to the leader, the count and its share of the whole.
 * `share` is the row's share of the whole (0–1); the bar is scaled to the largest row so the leader always reads full.
 */
export function RankRows({ testId, rows, active, onActive }: { testId?: string; rows: RankRow[]; active?: string | null; onActive?: (k: string | null) => void }) {
  if (rows.length === 0) return null
  const top = Math.max(0.0001, ...rows.map((r) => r.share))

  return (
    <ul data-testid={testId} className="flex min-w-0 flex-col gap-1">
      {rows.map((r, i) => (
        <li key={r.key} data-testid={testId ? `${testId}-${r.key}` : undefined}
          onMouseEnter={onActive ? () => onActive(r.key) : undefined} onMouseLeave={onActive ? () => onActive(null) : undefined}
          className={`grid min-w-0 grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center gap-2 rounded-lg px-1 py-0.5 transition-opacity ${active && active !== r.key ? 'opacity-40' : ''}`}>
          {r.lead ?? (r.color
            ? <span className="mx-auto block h-2.5 w-2.5 rounded-full" style={{ background: r.color }} aria-hidden />
            : <span className="tnum grid h-5 w-5 place-items-center rounded-full bg-brand-600/15 text-[10px] font-bold text-brand-600"><Num>{String(i + 1)}</Num></span>)}
          <span className="flex min-w-0 flex-col gap-1">
            <span className="flex min-w-0 items-center justify-between gap-2 text-xs">
              <b className={`truncate ${r.mono ? 'font-mono' : ''}`} dir="auto" title={r.name}>{r.name}</b>
              {r.amount !== undefined && r.amount !== null && <span className="tnum shrink-0 text-[11px] text-text-muted"><Num>{r.amount}</Num></span>}
            </span>
            <span className="block h-1.5 overflow-hidden rounded-full bg-surface-secondary" dir="ltr"><span className="block h-full rounded-full" style={{ width: `${Math.max(2, (r.share / top) * 100)}%`, background: r.color ?? 'var(--brand-500)' }} /></span>
          </span>
          <span className="flex shrink-0 flex-col items-end leading-tight">
            <b className="tnum text-xs"><Num>{r.count}</Num></b>
            <span className="tnum text-[10px] text-text-muted"><Num>{percent(r.share, 0)}</Num></span>
          </span>
        </li>
      ))}
    </ul>
  )
}

/** A small figure with its name, for the ratios a board states in one line; its definition is the tooltip. */
export function Pill({ testId, label, value, title }: { testId: string; label: string; value: string; title?: string }) {
  return (
    <span data-testid={testId} title={title} className="inline-flex min-w-0 items-center gap-1.5 rounded-full border border-border bg-surface-secondary/40 px-2.5 py-1 text-[11px] font-semibold text-text-secondary">
      <span className="truncate">{label}</span><b className="tnum text-text-primary"><Num>{value}</Num></b>
    </span>
  )
}
