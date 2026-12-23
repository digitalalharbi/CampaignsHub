import type { ReactNode } from 'react'
import { BOARD_TONE, type BoardTone } from './boardTone'
import { Num } from '@/components/ui/Num'

/**
 * VISUAL-BOARD-001 — one visual language for the operational pages (Owner 2026-12-02: «ابداعي … رسوم بيانية ودائرية، ابعد
 * عن النصوص»), first drawn for the morning brief and now shared by «المتابعة», «التنبيهات», «المهام» and «الأتمتة»:
 *
 * - `BoardTile`  a count: its label, a tinted icon, the big figure and one pip per item (up to eight), optional chips; it can
 *                be a button that filters the list under it.
 * - `BoardRing`  a whole split into parts (closed / open / snoozed…), the first part's share in the middle.
 * - `BoardBars`  how much each row holds, as bars against the largest, a figure at the end.
 *
 * No shadow (NO-SHADOW-001), only scale font sizes (TYPOGRAPHY-PRODUCT-POLISH-001), figures in the page's direction with
 * Latin digits (`tnum`), colours from the theme tokens so both themes read.
 */
const CARD = 'flex min-w-0 flex-col gap-3 rounded-2xl border border-border bg-surface p-4'

export function BoardTile({ testId, label, n, display, tone, icon, names = [], onClick, active = false }: {
  testId: string
  label: string
  n: number
  /** What to print instead of the figure, e.g. «—» when the count is not known (never a fake zero). */
  display?: string
  tone: BoardTone
  icon: ReactNode
  names?: string[]
  onClick?: () => void
  active?: boolean
}) {
  const t = BOARD_TONE[tone]
  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold text-text-secondary">{label}</span>
        <span className={`flex size-9 shrink-0 items-center justify-center rounded-xl ${t.soft} ${t.text}`} aria-hidden="true">{icon}</span>
      </div>
      <div className="flex items-end justify-between gap-2">
        <span className={`tnum truncate text-3xl font-bold leading-none sm:text-4xl ${n > 0 ? t.text : 'text-text-muted'}`}>{display ?? n}</span>
        {/* The bars repeat the figure; on a phone's half-width tile the figure alone is kept. */}
        <span className="hidden gap-1 sm:flex" aria-hidden="true">
          {Array.from({ length: Math.min(n, 8) }, (_, i) => <span key={i} className={`h-7 w-2.5 rounded ${t.bar}`} />)}
        </span>
      </div>
      {names.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {names.slice(0, 6).map((name, i) => <span key={i} className="max-w-full truncate rounded-full bg-surface-secondary px-2 py-0.5 text-xs font-semibold text-text-secondary">{name}</span>)}
        </div>
      )}
    </>
  )
  if (onClick) {
    return (
      <button type="button" data-testid={testId} aria-pressed={active} onClick={onClick}
        className={`${CARD} text-start hover:bg-surface-hover ${active ? 'border-brand-500 ring-1 ring-brand-500' : ''}`}>
        {body}
      </button>
    )
  }

  return <div data-testid={testId} className={CARD}>{body}</div>
}

export interface RingPart { key: string; label: string; n: number; tone: BoardTone }

/** The ring: the parts as arcs of one circle (pathLength 100), the first part's share in the middle. */
export function BoardRing({ testId, title, parts, centerLabel }: { testId: string; title: string; parts: RingPart[]; centerLabel: string }) {
  const total = parts.reduce((a, p) => a + p.n, 0)
  if (total <= 0) return null
  const pct = Math.round((100 * (parts[0]?.n ?? 0)) / total)
  let offset = 0

  return (
    <section data-testid={testId} className="min-w-0 rounded-2xl border border-border bg-surface p-4">
      <h3 className="mb-3 text-sm font-bold text-text-primary">{title}</h3>
      <div className="flex flex-wrap items-center justify-around gap-4">
        <div className="relative size-36">
          <svg viewBox="0 0 36 36" className="size-36 -rotate-90" role="img" aria-label={`${pct}% ${centerLabel}`}>
            <circle cx="18" cy="18" r="15.5" fill="none" strokeWidth="4" stroke="currentColor" className="text-surface-secondary" />
            {parts.filter((p) => p.n > 0).map((p) => {
              const len = (100 * p.n) / total
              const el = <circle key={p.key} cx="18" cy="18" r="15.5" fill="none" strokeWidth="4" pathLength={100} stroke="currentColor" className={BOARD_TONE[p.tone].text}
                strokeDasharray={`${len} ${100 - len}`} strokeDashoffset={-offset} />
              offset += len
              return el
            })}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <Num className="tnum text-3xl font-bold leading-none text-text-primary">{pct}%</Num>
            <span className="mt-1 text-xs text-text-muted">{centerLabel}</span>
          </div>
        </div>
        <ul className="flex min-w-28 flex-col gap-2">
          {parts.map((p) => (
            <li key={p.key} className="flex items-center gap-2 text-sm">
              <span className={`size-2.5 rounded-sm bg-current ${BOARD_TONE[p.tone].text}`} aria-hidden="true" />
              <span className="flex-1 text-text-secondary">{p.label}</span>
              <b className="tnum text-text-primary" dir="ltr">{p.n}</b>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

export interface BarRow { id: string; label: string; value: number; display?: string; tone: BoardTone }

/** Bars against the largest row, a figure at the end. Rows with nothing are not drawn; no rows → nothing. */
export function BoardBars({ testId, title, rows, limit = 6 }: { testId: string; title: string; rows: BarRow[]; limit?: number }) {
  const shown = rows.filter((r) => r.value > 0).sort((a, b) => b.value - a.value).slice(0, limit)
  if (shown.length === 0) return null
  const max = shown[0]!.value

  return (
    <section data-testid={testId} className="min-w-0 rounded-2xl border border-border bg-surface p-4">
      <h3 className="mb-3 text-sm font-bold text-text-primary">{title}</h3>
      <ul className="flex flex-col gap-3">
        {shown.map((r) => (
          <li key={r.id} className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="truncate font-semibold text-text-primary">{r.label}</span>
              <b className={`tnum shrink-0 ${BOARD_TONE[r.tone].text}`}>{r.display ?? r.value}</b>
            </div>
            <div className="h-2.5 rounded-full bg-surface-secondary">
              <div className={`h-2.5 rounded-full ${BOARD_TONE[r.tone].bar}`} style={{ width: `${Math.max(6, Math.round((100 * r.value) / max))}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
