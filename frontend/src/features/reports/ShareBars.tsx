import { useState } from 'react'
import { Num } from '@/components/ui/Num'
import { num, percent } from '@/features/analytics/format'
import { partIcon, SHARE_COLORS, type SharePart } from './ShareTiles'

/**
 * SHARE-BARS-001 (Owner 2026-12-19, «غير مناسبة طويلة جدًا … ادمجها بشكل تفاعلي وواضح») — a whole split into its parts, drawn as
 * the ranked bars of the performance-by-objective board: an icon in the part's colour, its name, a bar against the largest part, its
 * figure and its share. Six rows at most, the rest one «+N» away; hovering a row lifts it and the others dim. One component for
 * channels, devices, order sources and any other composition, so none of them is ever a ring, a legend and a table stacked.
 */
export function ShareBars({ parts, ar, rowTestId, top = 6 }: { parts: SharePart[]; ar: boolean; rowTestId?: (key: string) => string; top?: number }) {
  const [all, setAll] = useState(false)
  const [hot, setHot] = useState<string | null>(null)
  const shown = parts.filter((p) => p.value > 0).sort((a, b) => b.value - a.value)
  const total = shown.reduce((a, p) => a + p.value, 0)
  if (total === 0) return null
  const rows = all ? shown : shown.slice(0, top)
  const biggest = shown[0].value

  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      <div className="flex h-2 w-full gap-[2px] overflow-hidden rounded-full" aria-hidden>
        {shown.map((p, i) => <span key={p.key} className="h-full min-w-[3px] transition-opacity" style={{ width: `${(p.value / total) * 100}%`, background: SHARE_COLORS[i % SHARE_COLORS.length], opacity: hot && hot !== p.key ? 0.35 : 1 }} />)}
      </div>
      <ul className="flex flex-col gap-1" onMouseLeave={() => setHot(null)}>
        {rows.map((p) => {
          const i = shown.indexOf(p)
          const color = SHARE_COLORS[i % SHARE_COLORS.length]
          const Icon = p.icon ?? partIcon(p.key)

          return (
            <li
              key={p.key}
              data-testid={rowTestId?.(p.key)}
              title={`${p.label} ${num(p.value)}`}
              onMouseEnter={() => setHot(p.key)}
              className={`grid min-w-0 grid-cols-[1.5rem_minmax(0,7.5rem)_minmax(0,1fr)_auto_2.5rem] items-center gap-2 rounded-lg px-1 py-1 transition-opacity ${hot && hot !== p.key ? 'opacity-50' : ''}`}
            >
              <span className="grid h-6 w-6 place-items-center rounded-md" style={{ background: `color-mix(in srgb, ${color} 16%, transparent)`, color }}><Icon size={13} aria-hidden /></span>
              <span className="truncate text-xs font-semibold text-text-secondary">{p.label}</span>
              <span className="h-1.5 overflow-hidden rounded-full bg-surface-secondary" aria-hidden><span className="block h-full rounded-full" style={{ width: `${Math.max(2, (p.value / biggest) * 100)}%`, background: color }} /></span>
              <span className="tnum text-sm font-extrabold text-text-primary" dir="ltr"><Num>{p.note ?? num(p.value)}</Num></span>
              <span className="tnum text-end text-xs font-bold" style={{ color }}><Num>{percent(p.value / total, 0)}</Num></span>
            </li>
          )
        })}
      </ul>
      {shown.length > top && (
        <button type="button" onClick={() => setAll((v) => !v)} className="self-start rounded-full bg-surface-secondary px-2.5 py-0.5 text-xs font-bold text-text-secondary hover:text-text-primary">
          <Num>{all ? (ar ? 'أقل' : 'Less') : `+${num(shown.length - top)}`}</Num>
        </button>
      )}
    </div>
  )
}
