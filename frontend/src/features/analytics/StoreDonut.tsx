import type { ReactNode } from 'react'
import { Num } from '@/components/ui/Num'
import { num, percent } from './format'

/**
 * STORE-SOURCES-INTERACTIVE-001 (Owner 2026-12-16) — «بجانب إبداعي تفاعلي … رسوم بيانية دائرية بدل الخطية».
 *
 * Three round shapes the store's source parts share. Each part of a shape answers a pointer, a focus and a press: the part
 * the reader points at is drawn thicker, the others fade, and its own figure takes the middle. Nothing here fetches or sums;
 * the callers hand in what the period already holds.
 */
export type Slice = { key: string; label: string; value: number; color: string }

const C = 2 * Math.PI * 15.9

/** A donut of parts; the active part's figure and share stand in its middle, otherwise the total. */
export function Donut({ parts, active, onActive, total, totalLabel, size = 'h-40 w-40', testId }: {
  parts: Slice[]; active: string | null; onActive: (k: string | null) => void; total: string; totalLabel: string; size?: string; testId?: string
}) {
  const sum = parts.reduce((a, p) => a + p.value, 0) || 1
  const on = parts.find((p) => p.key === active)
  let offset = 0

  return (
    <div data-testid={testId} className={`relative ${size} shrink-0`} onMouseLeave={() => onActive(null)}>
      <svg viewBox="0 0 42 42" className="h-full w-full" role="img" aria-label={totalLabel}>
        <circle cx="21" cy="21" r="15.9" fill="none" stroke="var(--surface-secondary)" strokeWidth="5" />
        {parts.filter((p) => p.value > 0).map((p) => {
          const len = (p.value / sum) * C
          const gap = parts.length > 1 ? 0.6 : 0
          const dim = on && on.key !== p.key
          const el = (
            <circle key={p.key} data-testid={testId ? `${testId}-${p.key}` : undefined} cx="21" cy="21" r="15.9" fill="none" stroke={p.color}
              strokeWidth={on?.key === p.key ? 7 : 5} strokeLinecap="butt" tabIndex={0} aria-label={`${p.label} ${p.value}`}
              strokeDasharray={`${Math.max(0.1, len - gap)} ${C}`} strokeDashoffset={-offset} transform="rotate(-90 21 21)"
              className="cursor-pointer outline-none transition-all duration-200" style={{ opacity: dim ? 0.28 : 1 }}
              onMouseEnter={() => onActive(p.key)} onFocus={() => onActive(p.key)} onBlur={() => onActive(null)} onClick={() => onActive(p.key)} />
          )
          offset += len
          return el
        })}
      </svg>
      <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
        <span className="flex max-w-[70%] flex-col items-center">
          <span className="tnum text-2xl font-extrabold leading-none text-text-primary"><Num>{on ? num(on.value) : total}</Num></span>
          <span className="mt-1 line-clamp-2 text-[11px] font-semibold text-text-muted">{on ? on.label : totalLabel}</span>
          {on && <span className="tnum mt-0.5 text-xs font-bold" style={{ color: on.color }}><Num>{percent(on.value / sum, 0)}</Num></span>}
        </span>
      </div>
    </div>
  )
}

/** Rings inside one another, each against the largest; the active one's figure stands in the middle. */
export function Rings({ rings, active, onActive, size = 'h-52 w-52', testId, center }: {
  rings: Array<{ key: string; label: string; value: number | null; color: string }>; active: string | null; onActive: (k: string | null) => void; size?: string; testId?: string; center: ReactNode
}) {
  const max = Math.max(1, ...rings.map((r) => r.value ?? 0))
  const radii = [17.5, 13.6, 9.7]
  const on = rings.find((r) => r.key === active)

  return (
    <div data-testid={testId} className={`relative ${size} shrink-0`} onMouseLeave={() => onActive(null)}>
      <svg viewBox="0 0 42 42" className="h-full w-full" aria-hidden>
        {rings.map((r, i) => {
          const rad = radii[i] ?? 6
          const c = 2 * Math.PI * rad
          const v = r.value ?? 0
          const len = r.value === null ? 0 : Math.max(v > 0 ? 0.03 : 0, v / max) * c
          const dim = on && on.key !== r.key
          return (
            <g key={r.key} className="cursor-pointer" style={{ opacity: dim ? 0.3 : 1, transition: 'opacity .2s' }}
              onMouseEnter={() => onActive(r.key)} onClick={() => onActive(r.key)}>
              <circle cx="21" cy="21" r={rad} fill="none" stroke="var(--surface-secondary)" strokeWidth="3" strokeDasharray={r.value === null ? '1 1.2' : undefined} />
              {len > 0 && <circle cx="21" cy="21" r={rad} fill="none" stroke={r.color} strokeWidth="3" strokeLinecap="round"
                strokeDasharray={`${len} ${c}`} transform="rotate(-90 21 21)" style={{ transition: 'stroke-dasharray .4s ease' }} />}
            </g>
          )
        })}
      </svg>
      <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
        {on
          ? <span className="flex flex-col items-center"><span className="tnum text-xl font-extrabold leading-none" style={{ color: on.color }}><Num>{on.value === null ? '—' : num(on.value)}</Num></span><span className="mt-1 text-[11px] font-semibold text-text-muted">{on.label}</span></span>
          : center}
      </div>
    </div>
  )
}

/** A small gauge: the share of a whole, its figure in the middle. */
export function Gauge({ share, color, size = 44, testId }: { share: number; color: string; size?: number; testId?: string }) {
  const s = Math.max(0, Math.min(1, share))
  return (
    <span data-testid={testId} className="relative inline-grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg viewBox="0 0 42 42" className="absolute inset-0 h-full w-full" aria-hidden>
        <circle cx="21" cy="21" r="16" fill="none" stroke="var(--surface-secondary)" strokeWidth="5" />
        <circle cx="21" cy="21" r="16" fill="none" stroke={color} strokeWidth="5" strokeLinecap="round" strokeDasharray={`${Math.max(s > 0 ? 1.5 : 0, s * 2 * Math.PI * 16)} 200`} transform="rotate(-90 21 21)" />
      </svg>
      <span className="tnum relative text-[10px] font-extrabold"><Num>{percent(s, 0)}</Num></span>
    </span>
  )
}
