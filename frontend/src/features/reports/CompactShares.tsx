import { useState } from 'react'
import { Num } from '@/components/ui/Num'
import { num, percent } from '@/features/analytics/format'
import { partIcon, SHARE_COLORS, type SharePart } from './ShareTiles'

/**
 * SHARES-COMPACT-001 (Owner 2026-12-13, «البطاقات كبيرة جدًا … إبداعي واحترافي ومدمج») — a whole split into its parts, small:
 * one segmented strip that shows the whole at a glance, then a dense row per part (icon, name, figure, share). The first six
 * are shown; the rest fold into «+N». Every figure is the server's, nothing is scaled; the strip only draws the shares.
 */
export function ShareStrip({ parts, tileTestId, ar, top = 6 }: { parts: SharePart[]; tileTestId?: (key: string) => string; ar: boolean; top?: number }) {
  const [all, setAll] = useState(false)
  const shown = parts.filter((p) => p.value > 0).sort((a, b) => b.value - a.value)
  const total = shown.reduce((a, p) => a + p.value, 0)
  if (total === 0) return null
  const rows = all ? shown : shown.slice(0, top)
  const rest = shown.length - rows.length

  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      <div className="flex h-2.5 w-full gap-[2px] overflow-hidden rounded-full" aria-hidden>
        {shown.map((p, i) => <span key={p.key} className="h-full min-w-[3px]" style={{ width: `${(p.value / total) * 100}%`, background: SHARE_COLORS[i % SHARE_COLORS.length] }} />)}
      </div>
      <ul className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
        {rows.map((p) => {
          const i = shown.indexOf(p)
          const color = SHARE_COLORS[i % SHARE_COLORS.length]
          const Icon = p.icon ?? partIcon(p.key)
          const share = p.value / total

          return (
            <li key={p.key} data-testid={tileTestId?.(p.key)} title={`${p.label} ${num(p.value)}`} className="flex min-w-0 items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-surface-hover">
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md" style={{ background: `color-mix(in srgb, ${color} 16%, transparent)`, color }}><Icon size={13} aria-hidden /></span>
              <span className="min-w-0 flex-1 truncate text-xs font-semibold text-text-secondary">{p.label}</span>
              <span className="tnum text-sm font-extrabold text-text-primary" dir="ltr"><Num>{p.note ?? num(p.value)}</Num></span>
              <span className="tnum w-9 shrink-0 text-end text-xs font-bold" style={{ color }}><Num>{percent(share, 0)}</Num></span>
            </li>
          )
        })}
      </ul>
      {(rest > 0 || all) && shown.length > top && (
        <button type="button" onClick={() => setAll((v) => !v)} className="self-start rounded-full bg-surface-secondary px-2.5 py-0.5 text-xs font-bold text-text-secondary hover:text-text-primary">
          <Num>{all ? (ar ? 'أقل' : 'Less') : `+${num(rest)}`}</Num>
        </button>
      )}
    </div>
  )
}

/** A ring with the leading part's share in the middle, and its parts beside it as short rows. */
export function ShareRing({ parts, tileTestId, size = 84 }: { parts: SharePart[]; tileTestId?: (key: string) => string; size?: number }) {
  const shown = parts.filter((p) => p.value > 0).sort((a, b) => b.value - a.value)
  const total = shown.reduce((a, p) => a + p.value, 0)
  if (total === 0) return null
  const R = 15.9
  let offset = 25

  return (
    <div className="flex min-w-0 items-center gap-4">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg viewBox="0 0 42 42" width={size} height={size} aria-hidden>
          <circle cx="21" cy="21" r={R} fill="none" stroke="var(--surface-secondary)" strokeWidth="5" />
          {shown.map((p, i) => {
            const len = (p.value / total) * 100
            const el = <circle key={p.key} cx="21" cy="21" r={R} fill="none" stroke={SHARE_COLORS[(i + 2) % SHARE_COLORS.length]} strokeWidth="5" strokeDasharray={`${Math.max(len - 1, 0.5)} ${100 - Math.max(len - 1, 0.5)}`} strokeDashoffset={offset} />
            offset -= len

            return el
          })}
        </svg>
        <span className="tnum absolute inset-0 grid place-items-center text-base font-extrabold text-text-primary"><span dir="ltr"><Num>{percent(shown[0].value / total, 0)}</Num></span></span>
      </div>
      <ul className="flex min-w-0 flex-1 flex-col gap-1">
        {shown.map((p, i) => {
          const color = SHARE_COLORS[(i + 2) % SHARE_COLORS.length]
          const Icon = p.icon ?? partIcon(p.key)

          return (
            <li key={p.key} data-testid={tileTestId?.(p.key)} title={`${p.label} ${num(p.value)}`} className="flex min-w-0 items-center gap-2 text-xs">
              <span className="grid h-5 w-5 shrink-0 place-items-center rounded-md" style={{ background: `color-mix(in srgb, ${color} 16%, transparent)`, color }}><Icon size={12} aria-hidden /></span>
              <span className="min-w-0 flex-1 truncate font-semibold text-text-secondary">{p.label}</span>
              <span className="tnum font-extrabold text-text-primary" dir="ltr"><Num>{num(p.value)}</Num></span>
              <span className="tnum w-9 shrink-0 text-end font-bold" style={{ color }}><Num>{percent(p.value / total, 0)}</Num></span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
