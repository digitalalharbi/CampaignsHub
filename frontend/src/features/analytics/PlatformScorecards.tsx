import { Star } from 'lucide-react'
import { ProviderMark, ProviderName } from '@/components/ProviderMark'
import { FitCompactProvider } from '@/components/fit/AgencyFit'
import { StatCard } from '@/components/ui/StatCard'
import { canonicalPlatform } from '@/lib/platforms'
import { platformColor } from './platformColor'

/**
 * DESIGN-CONSTITUTION-001 — platform comparison as scorecards (Owner 2026-12-17, section 02 «المنصات»; reference image 2).
 *
 * One card per platform: its mark and colour, its share of the spend as a ring-like bar, and the figures that matter as tiles
 * — each with a bar against the best platform for that figure and a star on the best one (the lowest where lower is better).
 * It replaces the spend-against-ROAS dual-axis chart and the bare table; the table stays one fold away for the exact figures.
 * Presentation only: every `text` arrives formatted by the page's own readers, so a withheld figure stays «—» and never reads as zero.
 */
export interface ScoreFigure {
  key: string
  label: string
  /** What is printed — already formatted, withheld figures already «—». */
  text: string
  /** The number the bar and the star compare; null when there is nothing to compare. */
  value: number | null
  lowerIsBetter?: boolean
}
export interface ScoreItem {
  provider: string
  /** 0–1, the platform's share of the spend. */
  share: number | null
  headline: ScoreFigure
  figures: ScoreFigure[]
}

export function PlatformScorecards({ items, ar }: { items: ScoreItem[]; ar: boolean }) {
  if (items.length === 0) return null
  const bestOf = (key: string) => {
    const vals = items.map((i) => i.figures.find((f) => f.key === key)).filter((f): f is ScoreFigure => f !== undefined && f.value !== null && f.value > 0)
    if (vals.length < 2) return null
    const lower = vals[0].lowerIsBetter === true

    return { max: Math.max(...vals.map((f) => f.value as number)), best: lower ? Math.min(...vals.map((f) => f.value as number)) : Math.max(...vals.map((f) => f.value as number)) }
  }
  const spans = new Map(items[0].figures.map((f) => [f.key, bestOf(f.key)]))

  return (
    <div data-testid="platform-scorecards" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {items.map((item) => {
        const p = canonicalPlatform(item.provider)
        const color = platformColor(p)

        return (
          <article key={item.provider} data-testid={`platform-scorecard-${item.provider}`} className="min-w-0 overflow-hidden rounded-2xl border border-border bg-surface">
            <div className="h-1" style={{ background: color }} aria-hidden />
            {/* The compact card (label, figure, movement on one short row) — the default one reserves a hint and a spark row and made these tiles tall and empty. */}
            <FitCompactProvider value>
            <div className="space-y-3 p-4">
              <header className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2 text-sm font-bold text-text-primary"><ProviderMark provider={p} size={22} /><ProviderName provider={p} locale={ar ? 'ar' : 'en'} /></span>
                {item.share !== null && <span className="rounded-full bg-surface-secondary px-2 py-0.5 text-xs font-semibold text-text-secondary"><span dir="ltr" className="tnum">{Math.round(item.share * 100)}%</span></span>}
              </header>
              <div>
                <StatCard label={item.headline.label} value={item.headline.text} lead testid={`score-${item.provider}-headline`} />
                {item.share !== null && (
                  <span className="mt-1.5 block h-1.5 rounded-full bg-surface-secondary" aria-hidden>
                    <span className="block h-1.5 rounded-full" style={{ width: `${Math.max(Math.round(item.share * 100), 2)}%`, background: color }} />
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {item.figures.map((f) => {
                  const span = spans.get(f.key)
                  const isBest = span != null && f.value !== null && f.value > 0 && f.value === span.best
                  const width = span != null && f.value !== null && f.value > 0 ? Math.max((f.value / span.max) * 100, 4) : 0

                  return (
                    <div key={f.key} className="min-w-0">
                      <StatCard
                        label={f.label}
                        value={f.text}
                        testid={`score-${item.provider}-${f.key}`}
                        trailing={isBest ? <Star size={12} className="fill-warning text-warning" aria-label={ar ? 'الأفضل' : 'Best'} /> : undefined}
                      />
                      {width > 0 && <span className="mt-1 block h-1 rounded-full bg-border/60" aria-hidden><span className="block h-1 rounded-full" style={{ width: `${width}%`, background: color, opacity: 0.8 }} /></span>}
                    </div>
                  )
                })}
              </div>
            </div>
            </FitCompactProvider>
          </article>
        )
      })}
    </div>
  )
}
