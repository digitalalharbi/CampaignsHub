import { useState, type ReactNode } from 'react'
import { Eye, EyeOff, Star } from 'lucide-react'
import { Donut } from './StoreDonut'
import { MetricTable } from '@/components/ui/MetricTable'
import { ChartCard } from './charts'
import { Num } from '@/components/ui/Num'

/**
 * CONTRIBUTION-BOARD-001 (Owner 2026-12-18) — a ring and a ranked table as ONE component.
 *
 * The ring is the part-to-whole of the figure you chose; the table ranks the same parts and carries a performance bar under the
 * chosen column. Pressing a column header changes both the order and the ring's figure, pressing a legend entry takes a part in or
 * out of the reading. The same board answers «platforms», «content types», «budgets», «traffic sources» and «order sources»:
 * a surface hands it rows and the figures it has, nothing else.
 *
 * A figure nobody reported is `null`: drawn «—», with no bar, never counted as zero, and left out of the ring's total.
 */
export interface ContribMetric {
  key: string
  label: string
  /** How the figure is written. */
  format: (v: number) => string
  /** Additive figures (spend, results, sales) can be a ring; a ratio (ROAS, CPA) cannot, and keeps the ring on the last additive one. */
  additive?: boolean
  /** A lower figure is the better one (cost per result): the bar is drawn from the best, not from the largest. */
  lowerIsBetter?: boolean
  /** False where neither direction is better (counts, spend): the board then names no best part. Default true. */
  directional?: boolean
}

export interface ContribRow {
  key: string
  label: string
  color: string
  /** A platform logo or any mark, drawn beside the name. */
  mark?: ReactNode
  values: Record<string, number | null | undefined>
  /**
   * A part of the whole that is not a contender — «not attributed to any type» (RECONCILIATION-001). It is in the ring, the share and the
   * table so the parts add up to the whole, and it is never named the best.
   */
  neutral?: boolean
}

/** A long split (14 channels) never makes a tall board: the table pages at six rows with a fixed height, the legend folds into «+N». */
/** DIMENSION-STABILITY-001 — a name is clipped to a fixed measure with an ellipsis and its whole is one hover away, so no name ever widens a column or the page. */
export const NAME_CLIP = 'block min-w-0 max-w-[14rem] truncate'
const TABLE_PAGE = 6
const LEGEND_TOP = 6

export function ContributionBoard({
  showShare = false,
  compact = false,
  dense = false,
  rowTestId,
  onPick,
  picked,
  toolbar,
  footer,
  rowBadges,
  renderDetail,
  detailLabel,
  title,
  ringTitle,
  rows: givenRows,
  metrics: givenMetrics,
  defaultMetric,
  ar = false,
  testId = 'contribution-board',
  nameLabel,
  totalLabel,
  sort: controlledSort,
  onSort,
}: {
  title?: string
  ringTitle?: string
  rows: ContribRow[]
  metrics: ContribMetric[]
  defaultMetric?: string
  ar?: boolean
  testId?: string
  /** A «share» column: each part's part of the ring's whole. For a split with one figure (channels, devices, order sources). */
  showShare?: boolean
  /** A half-width host (channels beside devices): ring and table side by side from a narrow container, a smaller ring, the legend folded. */
  dense?: boolean
  /** A printed page with room for the ring and the table only: no metric chips, no legend (the table's headers still sort). */
  compact?: boolean
  /** A part pressed becomes the host's selection (a platform filter): the name is a button and the picked row is marked. */
  onPick?: (key: string) => void
  picked?: string | null
  /** Above the board: a host's own scope switch (objectives, periods). */
  toolbar?: ReactNode
  /** Below the board: what the figures are built on (sample sizes, coverage). */
  footer?: ReactNode
  /** Small marks beside a part's name — a small-sample flag, the number of items behind it. */
  rowBadges?: (key: string) => ReactNode
  /** What opens when a part is pressed (its own content, its detail): the board is the entry to the drill-down. */
  renderDetail?: (key: string) => ReactNode
  detailLabel?: string
  /** An extra test id on each row's name, for hosts whose surfaces were addressed by part before. */
  rowTestId?: (key: string) => string
  nameLabel: string
  totalLabel?: string
  /** Controlled by the host when it draws its own metric chips. */
  sort?: string
  onSort?: (key: string) => void
}) {
  const firstAdditive = givenMetrics.find((m) => m.additive)
  const wholeOf = (k: string) => givenRows.filter((r) => !off.has(r.key)).reduce((a, r) => a + (typeof r.values[k] === "number" && (r.values[k] as number) > 0 ? (r.values[k] as number) : 0), 0)
  const metrics: ContribMetric[] = showShare && firstAdditive
    ? [...givenMetrics, { key: '__share', label: ar ? 'الحصة' : 'Share', format: (v: number) => `${Math.round(v * 100)}%` }]
    : givenMetrics
  const rows: ContribRow[] = givenRows
  const [ownSort, setOwnSort] = useState<string>(defaultMetric ?? metrics[0]?.key ?? '')
  const sort = controlledSort ?? ownSort
  const setSort = (k: string) => { setOwnSort(k); onSort?.(k) }
  const [off, setOff] = useState<Set<string>>(new Set())
  const [active, setActive] = useState<string | null>(null)
  const [opened, setOpened] = useState<string | null>(null)
  const [legendAll, setLegendAll] = useState(false)
  const metric = metrics.find((m) => m.key === sort) ?? metrics[0]
  const ringMetric = metric?.additive ? metric : (metrics.find((m) => m.additive) ?? metric)
  if (!metric || !ringMetric || rows.length === 0) return null

  const live = rows.filter((r) => !off.has(r.key))
  // A part that is not a contender («not attributed to content») is the table's last line, whatever the sort: it never ranks.
  const body = live.filter((r) => !r.neutral)
  const tail = live.find((r) => r.neutral)
  const read = (r: ContribRow, k: string): number | null => {
    // The share column follows the ring: each part's part of the figure the ring is drawn from.
    if (k === '__share') { const v = r.values[ringMetric.key]; const w = wholeOf(ringMetric.key); return typeof v === 'number' && v > 0 && w > 0 ? v / w : null }

    return typeof r.values[k] === 'number' ? (r.values[k] as number) : null
  }
  const ordered = [...live].sort((a, b) => {
      const x = read(a, metric.key)
      const y = read(b, metric.key)
      if (x === null && y === null) return 0
      if (x === null) return 1
      if (y === null) return -1
      return metric.lowerIsBetter ? x - y : y - x
    })
  const measured = ordered.filter((r) => !r.neutral).map((r) => read(r, metric.key)).filter((v): v is number => v !== null)
  const best = measured.length === 0 ? 0 : metric.lowerIsBetter ? Math.min(...measured) : Math.max(...measured)
  const ringParts = live.flatMap((r) => { const v = read(r, ringMetric.key); return v !== null && v > 0 ? [{ key: r.key, label: r.label, value: v, color: r.color }] : [] })
  const ringTotal = ringParts.reduce((a, p) => a + p.value, 0)
  const T = (a: string, e: string) => (ar ? a : e)

  return (
    <div className="@container" data-testid={testId}>
      {toolbar && <div className="mb-3">{toolbar}</div>}
      <div className={dense ? 'grid gap-3 @md:grid-cols-[minmax(0,11rem)_minmax(0,1fr)]' : 'grid gap-4 @3xl:grid-cols-[minmax(0,17rem)_minmax(0,1fr)]'}>
        <ChartCard title={ringTitle ?? T('المساهمة', 'Contribution')}>
          <div className="flex flex-col items-center gap-3">
            <Donut
              testId={`${testId}-ring`}
              parts={ringParts}
              active={active}
              onActive={setActive}
              size={dense ? 'h-28 w-28' : undefined}
              total={ringTotal > 0 ? ringMetric.format(ringTotal) : '—'}
              totalLabel={totalLabel ?? ringMetric.label}
            />
            {!compact && <ul className="flex flex-wrap justify-center gap-1.5" data-testid={`${testId}-legend`}>
              {(legendAll ? rows : rows.slice(0, dense ? 3 : LEGEND_TOP)).map((r) => {
                const hidden = off.has(r.key)
                return (
                  <li key={r.key}>
                    <button
                      type="button"
                      aria-pressed={!hidden}
                      title={hidden ? T('إظهار', 'Show') : T('إخفاء', 'Hide')}
                      onClick={() => setOff((prev) => { const next = new Set(prev); if (next.has(r.key)) next.delete(r.key); else next.add(r.key); return next })}
                      onMouseEnter={() => !hidden && setActive(r.key)}
                      onMouseLeave={() => setActive(null)}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${hidden ? 'border-border text-text-muted line-through' : 'border-border bg-surface-secondary text-text-primary hover:border-brand-400'}`}
                    >
                      <span aria-hidden className="size-2.5 rounded-full" style={{ background: hidden ? 'var(--border)' : r.color }} />
                      {r.label}
                      {hidden ? <EyeOff size={11} aria-hidden /> : <Eye size={11} aria-hidden className="opacity-50" />}
                    </button>
                  </li>
                )
              })}
              {rows.length > (dense ? 3 : LEGEND_TOP) && (
                <li><button type="button" data-testid={`${testId}-legend-more`} onClick={() => setLegendAll((v) => !v)} className="rounded-full bg-surface-secondary px-2.5 py-1 text-xs font-bold text-text-secondary hover:text-text-primary">{legendAll ? T('أقل', 'Less') : `+${rows.length - (dense ? 3 : LEGEND_TOP)}`}</button></li>
              )}
            </ul>}
          </div>
        </ChartCard>

        <ChartCard title={title ?? T('ترتيب الأداء', 'Performance ranking')}>
          {!compact && metrics.length > 1 && <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label={nameLabel} data-testid={`${testId}-metrics`}>
            {metrics.map((m) => (
              <button key={m.key} type="button" aria-pressed={m.key === metric.key} onClick={() => setSort(m.key)}
                className={`rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${m.key === metric.key ? 'border-brand-500 bg-brand-500/10 text-text-primary' : 'border-border text-text-muted hover:text-text-primary'}`}>
                {m.label}
              </button>
            ))}
          </div>}
          <div data-testid={`${testId}-table`} onMouseLeave={() => setActive(null)}>
            <MetricTable
              key={metric.key}
              pageSize={live.length > TABLE_PAGE ? TABLE_PAGE : undefined}
              initialSort={{ column: 1 + metrics.findIndex((m) => m.key === metric.key), dir: metric.lowerIsBetter ? 'asc' : 'desc' }}
              head={[nameLabel, ...metrics.map((m) => m.label)]}
              values={body.map((r) => [r.label, ...metrics.map((m) => read(r, m.key))])}
              footer={tail ? [
                <span key="n" data-testid={rowTestId?.(tail.key) ?? `${testId}-row-${tail.key}`} className="inline-flex flex-wrap items-center gap-2 font-semibold text-text-secondary">
                  <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: tail.color }} />
                  <span title={tail.label} className={NAME_CLIP}>{tail.label}</span>
                  {rowBadges?.(tail.key)}
                </span>,
                ...metrics.map((m) => { const v = read(tail, m.key); return <Num key={m.key}>{v === null ? '—' : m.format(v)}</Num> }),
              ] : undefined}
              rows={body.map((r) => [
                <span key="n" data-testid={rowTestId?.(r.key) ?? `${testId}-row-${r.key}`} onMouseEnter={() => setActive(r.key)} className="inline-flex flex-wrap items-center gap-2 font-semibold text-text-primary">
                  <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: r.color }} />
                  {r.mark}
                  {onPick ? (
                    <button type="button" aria-pressed={picked === r.key} data-testid={`${testId}-pick-${r.key}`} onClick={() => onPick(r.key)} title={r.label} className={`${NAME_CLIP} underline-offset-2 hover:underline ${picked === r.key ? 'text-brand-600' : ''}`}>{r.label}</button>
                  ) : renderDetail ? (
                    <button type="button" aria-expanded={opened === r.key} data-testid={`${testId}-open-${r.key}`} onClick={() => setOpened((cur) => (cur === r.key ? null : r.key))} title={r.label} className={`${NAME_CLIP} underline-offset-2 hover:underline`}>{r.label}</button>
                  ) : <span title={r.label} className={NAME_CLIP}>{r.label}</span>}
                  {rowBadges?.(r.key)}
                  {!r.neutral && measured.length > 1 && metric.directional !== false && read(r, metric.key) === best && measured.filter((v) => v === best).length === 1 && <Star size={12} className="shrink-0 fill-warning text-warning" aria-label={T('الأفضل', 'Best')} />}
                </span>,
                ...metrics.map((m) => {
                  const v = read(r, m.key)

                  return <Num key={m.key} className="tnum">{v === null ? '—' : m.format(v)}</Num>
                }),
              ])}
            />
          </div>
          {renderDetail && opened && live.some((r) => r.key === opened) && (
            <div className="mt-3 rounded-xl border border-border bg-surface-secondary/40 p-3" data-testid={`${testId}-detail`}>
              {detailLabel && <div className="mb-2 text-xs font-bold text-text-secondary">{detailLabel}: {live.find((r) => r.key === opened)?.label}</div>}
              {renderDetail(opened)}
            </div>
          )}
        </ChartCard>
      </div>
      {footer && <div className="mt-3">{footer}</div>}
    </div>
  )
}
