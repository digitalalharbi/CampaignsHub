import { Eye, Globe, Info, Lock, MousePointerClick, RefreshCw, Store, TrendingDown, Waypoints } from 'lucide-react'
import { StoreIcon, onlyStore } from '@/components/brand/StoreMark'
import { ProviderMark } from '@/components/ProviderMark'
import { FitCompactProvider } from '@/components/fit/AgencyFit'
import { StatCard } from '@/components/ui/StatCard'
import { compact, money, num, percent } from './format'
import { Num } from '@/components/ui/Num'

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

type Row = { stage: JourneyStage; label: string; segment: 'platform' | 'store'; rate: number | null; drop: number | null; differs: boolean; partial: boolean }

/** The platforms' head: reach is not a funnel stage, and impression → click is the click-through rate, not a leak (Owner 2026-12-20). */
type Head = { impressions: number; ctr: number | null }

function build(stages: JourneyStage[], ar: boolean): { rows: Row[]; head: Head | null } {
  const rows: Row[] = []
  const lastMeasured: Record<'platform' | 'store', number | null> = { platform: null, store: null }
  const clicks = stages.find((s) => s.key === 'clicks')?.value ?? null
  const impressions = stages.find((s) => s.key === 'impressions')?.value ?? null
  /*
   * MEASURES-BY-NATURE (Owner 2026-12-20): the funnel starts at the click. Impressions are millions where clicks are thousands,
   * so a bar for them squeezed every later stage to a sliver, and «تسرّب 99%» under the clicks read a normal click-through rate as a
   * failure. They stand above the bars as the reach with its click-through rate.
   */
  const head: Head | null = impressions !== null && impressions > 0 && clicks !== null
    ? { impressions, ctr: clicks > 0 ? clicks / impressions : null }
    : null
  for (const stage of stages) {
    if (stage.key === 'revenue') continue
    if (stage.key === 'impressions' && head !== null) continue
    const segment: 'platform' | 'store' = stage.source.kind === 'stores' ? 'store' : stage.source.kind === 'none' ? (PLATFORM_KEYS.has(stage.key) ? 'platform' : 'store') : 'platform'
    const label = LABEL[stage.key] ? (ar ? LABEL[stage.key].ar : LABEL[stage.key].en) : ar ? stage.label_ar : stage.label_en
    const partial = stage.state === 'partial'
    const prev = lastMeasured[segment]
    let rate: number | null = null
    let drop: number | null = null
    let differs = false
    if (stage.value !== null && prev !== null && prev > 0) {
      const r = stage.value / prev
      if (r > 1) differs = true
      else { rate = r; drop = 1 - r }
    }
    /*
     * A stage the source only partly counts (carts from a store whose abandoned carts never arrive equal its orders) is drawn, but
     * no rate is measured FROM it: «100%» from carts to orders would read as a perfect checkout for a merchant losing carts daily.
     */
    if (stage.value !== null) lastMeasured[segment] = partial ? null : stage.value
    rows.push({ stage, label, segment, rate, drop, differs, partial })
  }

  return { rows, head }
}

/** The segment's reading in two marks: from its first measured stage to its last, and where it loses the most. */
function reading(list: Row[]): { overall: { from: Row; to: Row; rate: number } | null; leak: Row | null } {
  const measured = list.filter((r) => r.stage.value !== null && !r.partial)
  const first = measured[0]
  const last = measured[measured.length - 1]
  const overall = measured.length >= 3 && first.stage.value! > 0 && last.stage.value! <= first.stage.value!
    ? { from: first, to: last, rate: last.stage.value! / first.stage.value! }
    : null
  const leaks = list.filter((r) => r.drop !== null && r.drop > 0)
  const leak = leaks.length >= 2 ? leaks.reduce((a, b) => (b.drop! > a.drop! ? b : a)) : null

  return { overall, leak }
}

const CHIP = 'inline-flex min-w-0 items-center gap-1.5 rounded-full border border-border bg-surface-secondary px-2.5 py-1 text-xs font-semibold text-text-secondary'

/** A reporting clock said as its city — «بتوقيت الرياض» — never a raw «Asia/Riyadh». */
const ZONE_CITY: Record<string, { ar: string; en: string }> = {
  'Asia/Riyadh': { ar: 'الرياض', en: 'Riyadh' }, 'Asia/Dubai': { ar: 'دبي', en: 'Dubai' }, 'Asia/Kuwait': { ar: 'الكويت', en: 'Kuwait' },
  'Asia/Qatar': { ar: 'الدوحة', en: 'Doha' }, 'Asia/Bahrain': { ar: 'المنامة', en: 'Manama' }, 'Asia/Muscat': { ar: 'مسقط', en: 'Muscat' },
  'Africa/Cairo': { ar: 'القاهرة', en: 'Cairo' }, 'Asia/Amman': { ar: 'عمّان', en: 'Amman' }, UTC: { ar: 'UTC', en: 'UTC' },
}
export function zoneWords(zone: string, ar: boolean): string {
  const city = ZONE_CITY[zone]?.[ar ? 'ar' : 'en'] ?? zone.split('/').pop()?.replace(/_/g, ' ') ?? zone

  return ar ? `بتوقيت ${city}` : `${city} time`
}

/** The period's store facts the funnel closes on — the same on the analytics tab and on every report link. */
export interface JourneyFacts {
  /** Every order the store recorded in the period, cancelled ones included. */
  orders: number
  stores?: number
  providers?: string[]
  syncedAt?: string | null
  timezone?: string | null
}

/*
 * JOURNEY-FOOTER-001 (Owner 2026-12-23 21:15–21:27, «تذليل القمع احتاجه ابداعي واحتاج تعبئة التذليل الفارغ … وعدل بشكل متوازي في
 * التحليلات والتقارير»). The funnel ended in a lone chip («· 5690 Asia/Riyadh») on the link and a centred line on the analytics tab,
 * with the row empty around it. It closes now on one band, drawn by this shared component on both: the period's orders with the
 * store's own mark, the clock, and the orders' make-up — paid, awaiting payment, cancelled — as one full-width bar and three even
 * tiles. Every figure is the store's own (the stages above and the coverage count); nothing is recomputed from the platforms.
 */
function JourneyFooter({ facts, rows, ar }: { facts: JourneyFacts; rows: Row[]; ar: boolean }) {
  const live = rows.find((r) => r.stage.key === 'orders')?.stage.value ?? null
  const paid = rows.find((r) => r.stage.key === 'purchases')?.stage.value ?? null
  const whole = Math.max(facts.orders, live ?? 0)
  const cancelled = live !== null ? Math.max(0, whole - live) : null
  const pending = live !== null && paid !== null ? Math.max(0, live - paid) : null
  const parts = [
    { key: 'paid', label: ar ? 'مدفوعة' : 'Paid', value: paid, bar: 'bg-brand-600', dot: 'bg-brand-600' },
    { key: 'pending', label: ar ? 'بانتظار الدفع' : 'Awaiting payment', value: pending, bar: 'bg-warning', dot: 'bg-warning' },
    { key: 'cancelled', label: ar ? 'ملغاة' : 'Cancelled', value: cancelled, bar: 'bg-danger', dot: 'bg-danger' },
  ].filter((p): p is typeof p & { value: number } => p.value !== null)
  const share = (v: number) => (whole > 0 ? v / whole : 0)
  const when = facts.syncedAt ? new Date(facts.syncedAt).toLocaleString(ar ? 'ar-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : null
  const stores = facts.providers ?? []

  return (
    <div data-testid="journey-footer" className="space-y-3 rounded-2xl border border-border bg-surface-secondary/40 p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <span className="inline-flex min-w-0 items-center gap-2.5">
          <span className="inline-grid size-9 shrink-0 place-items-center rounded-xl border border-border bg-surface">
            <StoreIcon stores={stores} size={18} className={onlyStore(stores) ? '' : 'text-brand-600'} />
          </span>
          <span className="flex min-w-0 flex-col leading-tight">
            <span className="text-xs text-text-muted">{ar ? 'طلبات الفترة في المتجر' : 'Store orders in the period'}</span>
            <Num data-testid="journey-footer-orders" className="tnum text-lg font-extrabold text-text-primary">{ar ? `${num(facts.orders)} طلبًا` : `${num(facts.orders)} orders`}</Num>
          </span>
        </span>
        {(when || facts.timezone) && (
          <span className="inline-flex flex-wrap items-center gap-1.5 text-xs text-text-secondary">
            {when && <span data-testid="journey-footer-synced" className="inline-flex items-center gap-1 rounded-full border border-border bg-surface px-2.5 py-1"><RefreshCw size={12} aria-hidden className="text-text-muted" /><Num className="tnum">{when}</Num></span>}
            {facts.timezone && <span data-testid="journey-footer-zone" title={facts.timezone} className="inline-flex items-center gap-1 rounded-full border border-border bg-surface px-2.5 py-1"><Globe size={12} aria-hidden className="text-text-muted" />{zoneWords(facts.timezone, ar)}</span>}
          </span>
        )}
      </div>
      {parts.length > 0 && whole > 0 && (
        <>
          <div data-testid="journey-footer-bar" role="img" aria-label={parts.map((p) => `${p.label} ${num(p.value)}`).join(' · ')} className="flex h-3 w-full overflow-hidden rounded-full bg-surface">
            {parts.map((p) => p.value > 0 && <span key={p.key} className={`h-full ${p.bar} first:rounded-s-full last:rounded-e-full`} style={{ width: `${Math.max(share(p.value) * 100, 1.5)}%` }} />)}
          </div>
          <div className={`grid gap-2 ${parts.length === 3 ? 'grid-cols-3' : parts.length === 2 ? 'grid-cols-2' : 'grid-cols-1'}`}>
            {parts.map((p) => (
              <div key={p.key} data-testid={`journey-footer-${p.key}`} className="flex min-w-0 flex-col gap-0.5 rounded-xl border border-border bg-surface px-2.5 py-2 sm:px-3">
                <span className="inline-flex min-w-0 items-center gap-1.5 text-[11px] font-semibold text-text-secondary sm:text-xs"><span aria-hidden className={`size-2 shrink-0 rounded-full ${p.dot}`} /><span className="truncate">{p.label}</span></span>
                <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
                  <Num className="tnum text-sm font-extrabold text-text-primary sm:text-base">{num(p.value)}</Num>
                  <Num className="tnum text-[11px] text-text-muted">{percent(share(p.value), share(p.value) < 0.1 && share(p.value) > 0 ? 1 : 0)}</Num>
                </span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

export function JourneyFunnel({ stages, revenue, currency, aov, roas, ar, platforms = [], stores = [], facts = null }: {
  /** The period's store facts the funnel closes on (JOURNEY-FOOTER-001); both the analytics tab and the report pass them. */
  facts?: JourneyFacts | null
  platforms?: string[]
  stores?: string[]
  stages: JourneyStage[]
  revenue: number | null
  currency: string | null
  aov?: number | null
  roas?: number | null
  ar: boolean
}) {
  const { rows, head } = build(stages, ar)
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
        const { overall, leak } = reading(list)
        const pct = (v: number) => percent(v, v < 0.1 ? 1 : 0)

        return (
          <section key={seg.id} data-testid={`journey-${seg.id}`} className="space-y-2.5">
            <header className="flex flex-wrap items-baseline justify-between gap-x-3">
              <h4 className="text-sm font-extrabold text-text-primary">{seg.title}</h4>
              <Sources segment={seg.id} platforms={platforms} stores={stores} />
            </header>
            {(overall || leak || (seg.id === 'platform' && head)) && (
              <div data-testid={`journey-reading-${seg.id}`} className="flex flex-wrap items-center gap-1.5">
                {seg.id === 'platform' && head && (
                  <>
                    <span data-testid="journey-head-impressions" className={CHIP}><Eye size={12} aria-hidden />{ar ? 'الظهور' : 'Impressions'} <Num className="tnum text-text-primary">{read(head.impressions)}</Num></span>
                    {head.ctr !== null && <span data-testid="journey-head-ctr" className={CHIP}><MousePointerClick size={12} aria-hidden />{ar ? 'معدل النقر' : 'Click-through rate'} <Num className="tnum text-text-primary">{pct(head.ctr)}</Num></span>}
                  </>
                )}
                {overall && (
                  <span data-testid={`journey-overall-${seg.id}`} className={CHIP}>
                    <Waypoints size={12} aria-hidden />{ar ? `من ${overall.from.label} إلى ${overall.to.label}` : `${overall.from.label} to ${overall.to.label}`} <Num className="tnum text-text-primary">{pct(overall.rate)}</Num>
                  </span>
                )}
                {leak && (
                  <span data-testid={`journey-leak-${seg.id}`} className="inline-flex min-w-0 items-center gap-1.5 rounded-full border border-danger/30 bg-danger/10 px-2.5 py-1 text-xs font-semibold text-danger">
                    <TrendingDown size={12} aria-hidden />{ar ? 'أكبر تسرّب:' : 'Biggest drop:'} {leak.label} <Num className="tnum">{percent(leak.drop!, 0)}</Num>
                  </span>
                )}
              </div>
            )}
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
                    <div data-print-chart="" data-partial={r.partial || undefined} className={`order-last col-span-2 flex h-9 min-w-0 items-center overflow-hidden rounded-xl bg-surface-secondary @lg:order-none @lg:flex-1 ${r.partial ? 'outline-dashed outline-1 outline-border' : ''}`}>
                      <div className="flex h-full shrink-0 items-center rounded-xl px-3 text-sm font-semibold text-white" style={{ width: `${w}%`, background: r.partial ? 'repeating-linear-gradient(135deg, var(--brand-600) 0 6px, color-mix(in oklab, var(--brand-600) 70%, transparent) 6px 12px)' : `color-mix(in oklab, var(--brand-600) ${100 - i * 14}%, var(--brand-700))` }}>
                        {w >= 30 && <Num className="tnum">{read(v)}</Num>}
                      </div>
                      {w < 30 && <Num className="tnum ms-2 shrink-0 text-sm font-semibold text-text-primary">{read(v)}</Num>}
                    </div>
                  ) : (
                    <div title={`${ar ? 'لا يُقاس' : 'Not measured'}${r.stage.source.ar ? ` — ${ar ? r.stage.source.ar : r.stage.source.en}` : ''}`} className="order-last col-span-2 flex h-9 items-center gap-2 rounded-xl border border-dashed border-border px-3 text-text-muted @lg:order-none @lg:flex-1">
                      <Lock size={13} aria-hidden /><span className="sr-only">{ar ? 'لا يُقاس' : 'Not measured'}</span>
                    </div>
                  )}
                  <div className="text-end text-xs @lg:w-28 @lg:shrink-0">
                    {r.rate !== null && (
                      <span className="inline-flex flex-col items-end leading-tight">
                        <Num data-testid={`journey-rate-${r.stage.key}`} className="tnum text-sm font-bold text-text-primary">{percent(r.rate, r.rate < 0.1 ? 1 : 0)}</Num>
                        {r.drop !== null && r.drop > 0 && <span data-testid={`journey-drop-${r.stage.key}`} className="text-danger">{ar ? 'تسرّب' : 'drop'} <Num className="tnum">{percent(r.drop, 0)}</Num></span>}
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
      {facts && <JourneyFooter facts={facts} rows={rows} ar={ar} />}
    </div>
  )
}
