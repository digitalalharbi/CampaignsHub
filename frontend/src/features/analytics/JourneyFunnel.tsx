import { Info, Lock, Store } from 'lucide-react'
import { ProviderMark } from '@/components/ProviderMark'
import { FitCompactProvider } from '@/components/fit/AgencyFit'
import { StatCard } from '@/components/ui/StatCard'
import { compact, money, num, percent } from './format'

/** The marks that say WHERE a stage was counted: the ad platforms' pixels, or the merchant's own store (Salla / Zid when named). */
function Sources({ segment, platforms, stores }: { segment: 'platform' | 'store'; platforms: string[]; stores: string[] }) {
  if (segment === 'platform') return <span className="inline-flex items-center gap-0.5">{platforms.slice(0, 5).map((p) => <ProviderMark key={p} provider={p} size={16} />)}</span>
  if (stores.length > 0) return <span className="inline-flex items-center gap-0.5">{stores.map((p) => <ProviderMark key={p} provider={p} size={16} />)}</span>
  return <span aria-hidden className="inline-flex size-4 items-center justify-center rounded-full bg-surface-secondary text-text-muted"><Store size={10} /></span>
}

/**
 * DESIGN-CONSTITUTION-001 — the customer's journey from the ad to the order, as ONE funnel (Owner 2026-12-17, report «المتجر»,
 * «طلبات المتجر» in the idea of «قمع المنصات: من الظهور إلى النتيجة»).
 *
 * The stages come from two different witnesses — the ad platforms' pixels and the merchant's own store — and a rate between
 * two witnesses is not a conversion (a pixel counted 9,528 «checkout started» beside a store that recorded 28 carts). So the journey
 * is drawn as two segments, each scaled to its own top, with the step rate and the drop-off measured ONLY between consecutive
 * MEASURED stages of the same segment. A stage nobody measured is an outlined row that says why; it is never a zero and the
 * rate simply skips it. Between the segments a bridge states orders per click, marked as indicative, because the two sources
 * differ. Revenue is not a stage: it closes the journey as a figure, in the reporting currency.
 */
export interface JourneyStage {
  key: string
  label_ar: string
  label_en: string
  value: number | null
  state?: 'measured' | 'partial' | 'unavailable'
  source: { kind: string; ar: string; en: string }
  note_ar?: string | null
  note_en?: string | null
}

const PLATFORM_KEYS = new Set(['impressions', 'clicks', 'visits', 'product_views', 'checkout_started'])
/** The same stage can carry two labels in the payload («الطلبات» twice): the journey names what each one counts. */
const LABEL: Record<string, { ar: string; en: string }> = {
  orders: { ar: 'الطلبات (غير الملغاة)', en: 'Orders (not cancelled)' },
  purchases: { ar: 'الطلبات المدفوعة', en: 'Paid orders' },
}

type Row = { stage: JourneyStage; label: string; segment: 'platform' | 'store'; rate: number | null; drop: number | null; differs: boolean }

function build(stages: JourneyStage[], ar: boolean): Row[] {
  const rows: Row[] = []
  const lastMeasured: Record<'platform' | 'store', number | null> = { platform: null, store: null }
  for (const stage of stages) {
    if (stage.key === 'revenue') continue
    const segment: 'platform' | 'store' = stage.source.kind === 'stores' ? 'store' : stage.source.kind === 'none' ? (PLATFORM_KEYS.has(stage.key) ? 'platform' : 'store') : 'platform'
    const label = LABEL[stage.key] ? (ar ? LABEL[stage.key].ar : LABEL[stage.key].en) : ar ? stage.label_ar : stage.label_en
    const prev = lastMeasured[segment]
    let rate: number | null = null
    let drop: number | null = null
    let differs = false
    if (stage.value !== null && prev !== null && prev > 0) {
      const r = stage.value / prev
      if (r > 1) differs = true
      else { rate = r; drop = 1 - r }
    }
    if (stage.value !== null) lastMeasured[segment] = stage.value
    rows.push({ stage, label, segment, rate, drop, differs })
  }

  return rows
}

export function JourneyFunnel({ stages, revenue, currency, aov, roas, ar, platforms = [], stores = [] }: {
  platforms?: string[]
  stores?: string[]
  stages: JourneyStage[]
  revenue: number | null
  currency: string | null
  aov?: number | null
  roas?: number | null
  ar: boolean
}) {
  const rows = build(stages, ar)
  if (rows.length === 0) return null
  const read = (v: number) => (Math.abs(v) >= 1_000_000 ? compact(v) : num(v))
  const segments: Array<{ id: 'platform' | 'store'; title: string }> = [
    { id: 'platform', title: ar ? 'ما قاسته المنصات' : 'What the platforms measured' },
    { id: 'store', title: ar ? 'ما سجّله المتجر' : 'What the store recorded' },
  ]

  return (
    <div data-testid="journey-funnel" className="@container space-y-4">
      {segments.map((seg) => {
        const list = rows.filter((r) => r.segment === seg.id)
        if (list.length === 0) return null
        const top = Math.max(...list.map((r) => r.stage.value ?? 0), 1)

        return (
          <section key={seg.id} data-testid={`journey-${seg.id}`} className="space-y-2.5">
            <header className="flex flex-wrap items-baseline justify-between gap-x-3">
              <h4 className="text-sm font-extrabold text-text-primary">{seg.title}</h4>
              <Sources segment={seg.id} platforms={platforms} stores={stores} />
            </header>
            {list.map((r, i) => {
              const v = r.stage.value
              const w = v === null ? 0 : Math.max((v / top) * 100, 6)
              const note = ar ? r.stage.note_ar : r.stage.note_en

              return (
                <div key={r.stage.key} data-testid={`journey-stage-${r.stage.key}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 @lg:flex @lg:gap-3">
                  <span className="flex min-w-0 items-center gap-1 text-sm font-medium text-text-secondary @lg:w-44 @lg:shrink-0">
                    <span className="truncate">{r.label}</span>
                    {/* A stage's note is a mark with its sentence on hover, never a line of text (the store page's one idea). */}
                    {note && <span data-testid={`journey-note-${r.stage.key}`} title={note} aria-label={note} className="inline-grid shrink-0 cursor-help text-text-muted"><Info size={12} aria-hidden /></span>}
                  </span>
                  {v !== null ? (
                    <div data-print-chart="" className="order-last col-span-2 flex h-9 min-w-0 items-center overflow-hidden rounded-xl bg-surface-secondary @lg:order-none @lg:flex-1">
                      <div className="flex h-full shrink-0 items-center rounded-xl px-3 text-sm font-semibold text-white" style={{ width: `${w}%`, background: `color-mix(in oklab, var(--brand-600) ${100 - i * 14}%, var(--brand-700))` }}>
                        {w >= 30 && <span dir="ltr" className="tnum">{read(v)}</span>}
                      </div>
                      {w < 30 && <span dir="ltr" className="tnum ms-2 shrink-0 text-sm font-semibold text-text-primary">{read(v)}</span>}
                    </div>
                  ) : (
                    <div title={`${ar ? 'لا يُقاس' : 'Not measured'}${r.stage.source.ar ? ` — ${ar ? r.stage.source.ar : r.stage.source.en}` : ''}`} className="order-last col-span-2 flex h-9 items-center gap-2 rounded-xl border border-dashed border-border px-3 text-text-muted @lg:order-none @lg:flex-1">
                      <Lock size={13} aria-hidden /><span className="sr-only">{ar ? 'لا يُقاس' : 'Not measured'}</span>
                    </div>
                  )}
                  <div className="text-end text-xs @lg:w-28 @lg:shrink-0">
                    {r.rate !== null && (
                      <span className="inline-flex flex-col items-end leading-tight">
                        <span dir="ltr" data-testid={`journey-rate-${r.stage.key}`} className="tnum text-sm font-bold text-text-primary">{percent(r.rate, r.rate < 0.1 ? 1 : 0)}</span>
                        {r.drop !== null && r.drop > 0 && <span dir="ltr" data-testid={`journey-drop-${r.stage.key}`} className="tnum text-danger">{ar ? 'تسرّب' : 'drop'} {percent(r.drop, 0)}</span>}
                      </span>
                    )}
                    {r.differs && <span data-testid={`journey-differs-${r.stage.key}`} className="inline-flex rounded-full bg-surface-secondary px-2 py-0.5 text-[11px] font-semibold text-text-secondary">{ar ? 'تعريفات مختلفة' : 'Definitions differ'}</span>}
                  </div>
                </div>
              )
            })}
          </section>
        )
      })}

      {revenue !== null && (
        <FitCompactProvider value>
          <div data-testid="journey-close" className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <StatCard label={ar ? 'الإيرادات' : 'Revenue'} value={money(revenue, currency ?? undefined)} testid="journey-revenue" />
            {aov != null && <StatCard label={ar ? 'متوسط السلة' : 'Average order'} value={money(aov, currency ?? undefined)} testid="journey-aov" />}
            {roas != null && <StatCard label={ar ? 'عائد الإنفاق (المتجر)' : 'Return on spend (store)'} value={`${roas.toFixed(2)}×`} testid="journey-roas" />}
          </div>
        </FitCompactProvider>
      )}
    </div>
  )
}
