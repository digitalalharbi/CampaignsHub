import { BarChart3, ClipboardList, Heart, MessageSquare, Package, Palette, Pointer, Scissors, Tag, Zap, type LucideIcon } from 'lucide-react'
import { Num } from '@/components/ui/Num'
import type { Criterion, Grade } from './contentScore'
import type { CreativePart, CreativeView } from './contentCreative'
import type { ScoreView } from './useScoreView'

/**
 * CONTENT-CREATIVE-SIDE-001 — the creative side drawn. The same tiles, colours and ring as the scorecard; each tile
 * names the part of the ad and the action for its grade, and a strip colours the ad's timeline by its stages.
 */
export function ScoreViewToggle({ view, onChange, ar }: { view: ScoreView; onChange: (v: ScoreView) => void; ar: boolean }) {
  const btn = (v: ScoreView, Icon: LucideIcon, label: string) => (
    <button
      type="button"
      data-testid={`score-view-${v}`}
      aria-label={label}
      title={label}
      aria-pressed={view === v}
      onClick={() => onChange(v)}
      className={`grid size-6 place-items-center rounded-md ${view === v ? 'bg-surface-secondary text-text-primary' : 'text-text-muted hover:text-text-primary'}`}
    >
      <Icon size={13} aria-hidden />
    </button>
  )

  return (
    <div role="group" aria-label={ar ? 'طريقة العرض' : 'View'} className="flex shrink-0 gap-0.5 rounded-lg border border-border p-0.5">
      {btn('numbers', BarChart3, ar ? 'الأرقام' : 'Figures')}
      {btn('creative', Palette, ar ? 'الإبداعي' : 'Creative')}
    </div>
  )
}

const PART_ICON: Record<Criterion['key'], LucideIcon> = {
  hook: Zap,
  hold: MessageSquare,
  completion: Scissors,
  ctr: Pointer,
  cart_order: Tag,
  roas: Package,
  click_lead: ClipboardList,
  engagement: Heart,
}

const TONE: Record<Grade, string> = {
  good: 'border-success/40 text-success',
  ok: 'border-warning/40 text-warning',
  weak: 'border-danger/40 text-danger',
  na: 'border-border text-text-muted',
}

const STRIP_TONE: Record<Grade, string> = {
  good: 'bg-success/15 text-success',
  ok: 'bg-warning/15 text-warning',
  weak: 'bg-danger/15 text-danger',
  na: 'bg-surface-secondary text-text-muted',
}

const STRIP_FLEX: Record<'hook' | 'hold' | 'completion' | 'ctr', number> = { hook: 1, hold: 2.4, completion: 1.6, ctr: 1 }

const fmt = (p: CreativePart): string =>
  p.value === null ? '—' : p.key === 'roas' ? `${p.value.toFixed(1)}×` : `${(p.value * 100).toFixed(p.value < 0.1 ? 1 : 0)}%`

/** The graded parts as tiles: icon, part, figure, action — the scorecard's tile with the action in place of the norm. */
export function CreativeTiles({ parts, ar }: { parts: CreativePart[]; ar: boolean }) {
  const shown = parts.filter((p) => p.grade !== 'na')

  return (
    <ul className="grid grid-cols-3 gap-1.5 sm:grid-cols-6" data-testid="creative-parts">
      {shown.map((p) => {
        const Icon = PART_ICON[p.key]

        return (
          <li key={p.key} data-testid={`creative-part-${p.key}`} data-grade={p.grade} className={`flex flex-col items-center rounded-lg border px-1 py-1 text-center ${TONE[p.grade]}`}>
            <Icon size={15} aria-hidden />
            <span className="text-[10px] font-semibold leading-tight text-text-secondary">{ar ? p.ar : p.en}</span>
            <span className="tnum text-xs font-bold"><Num>{fmt(p)}</Num></span>
            {p.action && <span className="text-[9px] font-semibold leading-tight">{ar ? p.action.ar : p.action.en}</span>}
          </li>
        )
      })}
    </ul>
  )
}

/** The ad's timeline: opening, message, ending, call to action — each coloured by its stage's grade, grey when ungraded. */
export function CreativeStrip({ strip, ar }: { strip: CreativeView['strip']; ar: boolean }) {
  if (strip.length === 0) return null

  return (
    <div className="flex h-5 gap-0.5 overflow-hidden rounded-md" data-testid="creative-strip">
      {strip.map((p) => (
        <span key={p.key} data-testid={`creative-strip-${p.key}`} data-grade={p.grade} style={{ flex: STRIP_FLEX[p.key] }}
          className={`grid place-items-center text-[10px] font-semibold ${STRIP_TONE[p.grade]}`}>
          {ar ? p.ar : p.en}
        </span>
      ))}
    </div>
  )
}
