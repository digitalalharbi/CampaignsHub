import { useMemo, useState } from 'react'
import { Num } from '@/components/ui/Num'
import { days as countedDays } from '@/lib/counted'
import type { TimePoint, TimelinePoint } from './api'

/**
 * DESIGN-CONSTITUTION-001 — the unusual days as a picture you can explore (Owner 2026-12-17, section 02 «الملخص»).
 *
 * The daily line of the chosen metric, a dashed band at what the period normally does, and a marker on every day the
 * server measured as unusual (`ChangeTimeline`, from 3.5 robust units): green for a day that rose, amber for one that
 * fell. Hovering or focusing a marker (or pressing it) names the day in the readout beside the chart and hands it to
 * the cards below through `onPick`. Nothing here decides what is unusual — it only draws what the server found.
 */
const W = 640
const H = 170
const PAD = { l: 8, r: 8, t: 12, b: 22 }

const valueOf = (p: TimePoint, key: string): number | null => {
  const v = (p as unknown as Record<string, unknown>)[key]

  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

export function UnusualDaysChart({ metric, series, points, picked, onPick, format, ar }: {
  metric: string
  series: readonly TimePoint[]
  points: readonly TimelinePoint[]
  picked: string | null
  onPick: (date: string | null) => void
  format: (n: number) => string
  ar: boolean
}) {
  const [hover, setHover] = useState<string | null>(null)
  const line = useMemo(
    () => [...series].map((p) => ({ date: p.date, v: valueOf(p, metric) })).filter((p): p is { date: string; v: number } => p.v !== null).sort((a, b) => a.date.localeCompare(b.date)),
    [series, metric],
  )
  const marks = useMemo(() => points.filter((p) => p.metric === metric), [points, metric])
  if (line.length < 3) return null

  const ys = [...line.map((p) => p.v), ...marks.map((m) => m.baseline)]
  const max = Math.max(...ys) || 1
  const min = Math.min(0, ...ys)
  const x = (i: number) => PAD.l + (i / (line.length - 1)) * (W - PAD.l - PAD.r)
  const y = (v: number) => PAD.t + (1 - (v - min) / (max - min || 1)) * (H - PAD.t - PAD.b)
  const idx = new Map(line.map((p, i) => [p.date, i]))
  const path = line.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(p.v).toFixed(1)}`).join(' ')
  const area = `${path} L${x(line.length - 1).toFixed(1)} ${y(min).toFixed(1)} L${x(0).toFixed(1)} ${y(min).toFixed(1)} Z`
  const typical = marks.length > 0 ? marks.reduce((s, m) => s + m.baseline, 0) / marks.length : null
  const focus = marks.find((m) => m.date === (hover ?? picked)) ?? null

  return (
    <div data-testid="unusual-days-chart" className="grid min-w-0 items-center gap-3 rounded-xl bg-surface-secondary/50 p-3 sm:grid-cols-[1fr_auto]">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ar ? 'الأيام غير المعتادة على خط المؤشر' : 'Unusual days on the metric line'} className="h-auto w-full min-w-0">
        <defs>
          <linearGradient id="unusual-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--color-brand-500, #16a37a)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="var(--color-brand-500, #16a37a)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={area} fill="url(#unusual-fill)" />
        {typical !== null && <line x1={PAD.l} x2={W - PAD.r} y1={y(typical)} y2={y(typical)} stroke="currentColor" strokeOpacity="0.35" strokeDasharray="4 4" className="text-text-muted" />}
        <path d={path} fill="none" stroke="var(--color-brand-500, #16a37a)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {marks.map((m) => {
          const i = idx.get(m.date)
          if (i === undefined) return null
          const on = m.date === (hover ?? picked)
          const up = m.direction === 'up'

          return (
            <g key={`${m.date}-${m.metric}`} data-testid={`unusual-mark-${m.date}`} tabIndex={0} role="button" aria-pressed={picked === m.date}
              aria-label={`${m.date} ${up ? '↑' : '↓'} ${format(m.value)}`}
              onMouseEnter={() => setHover(m.date)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(m.date)} onBlur={() => setHover(null)}
              onClick={() => onPick(picked === m.date ? null : m.date)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(picked === m.date ? null : m.date) } }}
              className="cursor-pointer outline-none">
              <circle cx={x(i)} cy={y(m.value)} r={on ? 11 : 8} fill={up ? 'var(--color-success, #16a34a)' : 'var(--color-warning, #d97706)'} fillOpacity="0.22" />
              <circle cx={x(i)} cy={y(m.value)} r={on ? 5.5 : 4.5} fill={up ? 'var(--color-success, #16a34a)' : 'var(--color-warning, #d97706)'} />
            </g>
          )
        })}
        <text x={PAD.l} y={H - 5} fontSize="10" style={{ direction: 'ltr', unicodeBidi: 'isolate' }} className="fill-text-muted tnum">{line[0].date.slice(5)}</text>
        <text x={W - PAD.r} y={H - 5} fontSize="10" textAnchor="end" style={{ direction: 'ltr', unicodeBidi: 'isolate' }} className="fill-text-muted tnum">{line[line.length - 1].date.slice(5)}</text>
      </svg>
      <div className="min-w-[8.5rem] text-xs" aria-live="polite" data-testid="unusual-readout">
        {focus === null ? (
          <p className="inline-flex items-center gap-1 rounded-full bg-warning/10 px-2 py-0.5 font-bold text-warning" title={ar ? `${countedDays(marks.length, 'ar')} خارج المعتاد — مرّر على نقطة` : `${countedDays(marks.length, 'en')} off the usual — point at a marker`}>
            <span className="tnum" dir="ltr"><Num>{marks.length}</Num></span>
            <span className="sr-only">{ar ? `${countedDays(marks.length, 'ar')} خارج المعتاد` : `${countedDays(marks.length, 'en')} off the usual`}</span>
          </p>
        ) : (
          <div className="space-y-0.5">
            <p className="text-text-muted"><span dir="ltr" className="tnum">{focus.date}</span></p>
            <p className={`text-lg font-extrabold ${focus.direction === 'up' ? 'text-success' : 'text-warning'}`}><span dir="ltr" className="tnum">{format(focus.value)}</span></p>
            <p className="text-text-muted">{ar ? 'المعتاد' : 'Usual'} <span dir="ltr" className="tnum">{format(focus.baseline)}</span></p>
          </div>
        )}
      </div>
    </div>
  )
}
