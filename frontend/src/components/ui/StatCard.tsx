import { createContext, useContext, type ReactNode } from 'react'
import { Delta } from '@/components/ui/Delta'
import { useUi } from '@/stores/ui'
import { useFitCompact } from '@/components/fit/AgencyFit'
import { InfoTip } from '@/components/fit/InfoTip'
import { FIT_CARD, FIT_KPI_VALUE } from '@/styles/scale'
import { CARD_GAP, CARD_PAD, METRIC_HINT, METRIC_LABEL, METRIC_VALUE, METRIC_VALUE_DENSE } from '@/styles/scale'
import { Num } from '@/components/ui/Num'

/**
 * UX-KPI-PRESENTATION-001 — one card, and one grid, for every figure the product leads with.
 *
 * ## What this replaces
 *
 * Nine components drew a labelled number: `SummaryCard` twice (tasks, alerts), `StatCard` twice
 * (campaigns, the client portal), `Kpi` three times (clients, finance, the interactive report),
 * `KpiCard` and `MiniStat` in the command centre. They agree on the idea and on nothing else —
 * `p-3.5` against `p-4`, `text-sm` labels against `text-xs`, some giving the value `dir="ltr"` and
 * some not — so a customer moving between two pages of the same product meets two designs of the
 * same object, and a row of cards drawn by two of them does not line up.
 *
 * ## The direction rule, which is the one that was actually wrong
 *
 * A number is written left-to-right in every language. In an Arabic layout an unmarked figure with a
 * suffix — «1.2K SAR», «-12%» — is reordered by the bidi algorithm and can render as «SAR 1.2K» or
 * move its sign to the wrong end. So the value is ALWAYS `dir="ltr"`.
 *
 * That is not the same as aligning it left. `text-start` keeps it under its own label, at the side
 * the reader starts from, which is the right edge in Arabic — the two settings are independent and
 * conflating them is how a card ends up with its label on one side and its number on the other.
 *
 * ## Heights
 *
 * A fixed padding scale and a `min-h` on the value AND hint rows, so a card with a hint and one without
 * are the same height. Cards of different heights in one row read as a layout accident, and an
 * operator scanning a row of them loses the alignment that makes scanning work.
 */
/**
 * Whether the cards in this grid may carry a sparkline — Owner directive 2026-10-09 §8.
 *
 * The spark row below is RESERVED on every card for a measured reason: on a real KPI row some
 * metrics have a series behind them and some cannot, and a grid where the top row reserved the row
 * and the bottom row did not stood at 174/174/174/174/132/132 on Production. That reason holds
 * exactly where a sparkline can appear. On the eight grids that never pass one — the dashboard's
 * counts, the portfolio's and the campaigns' head KPIs, the reports list — the reservation was
 * 36 px of empty space in every card of the first viewport, which is the one place the directive
 * says is premium analytical space.
 *
 * So the GRID says whether its cards may carry a spark (`StatGrid sparks`), and a card reserves the
 * row only when it holds one or sits in a grid that said so. A card drawn outside any `StatGrid`
 * keeps the reservation — the spark-bearing surfaces lay their cards out themselves, and nothing
 * about them changes.
 */
const StatGridContext = createContext<{ sparks: boolean; dense?: boolean }>({ sparks: true })

export type StatTone = 'neutral' | 'brand' | 'info' | 'success' | 'warning' | 'danger'

const DOT: Record<StatTone, string> = {
  neutral: 'bg-border',
  brand: 'bg-brand-500',
  info: 'bg-info',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
}

const VALUE_TONE: Record<StatTone, string> = {
  neutral: 'text-text-primary',
  brand: 'text-text-primary',
  info: 'text-text-primary',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
}

/**
 * The sparkline row's height, reserved whether or not a chart draws in it.
 *
 * `h-9` matches what the spark itself renders at, so a card that HAS one is unchanged and a card
 * that cannot have one stops standing shorter than its neighbours.
 */
/*
 * The sparkline row's height, reserved whether or not a chart draws in it.
 *
 * `h-9` matches what the spark itself renders at, so a card that HAS one is unchanged and a card
 * that cannot have one stops standing shorter than its neighbours. `min-w-0` lets the row shrink, so
 * a chart inside it can never widen the card that holds it.
 */
const SPARK_ROW = 'h-9 min-w-0'

/**
 * NO-TEXT (Owner 2026-12-19) — a hint that is a SENTENCE (six words or more) is an explanation, not a figure: it becomes the card's
 * info icon (hover / focus / press), never a line of prose under the number. A short hint — «1.2M → 3.4M», «45% of spend» — is a
 * figure and stays printed. The row stays reserved either way, so cards keep one height.
 */
export const isSentenceHint = (hint: string | undefined): boolean => Boolean(hint) && (hint as string).trim().split(/\s+/).length >= 6

export function StatCard({
  label,
  value,
  exact,
  hint,
  tone = 'neutral',
  dot = false,
  trailing,
  delta,
  spark,
  shape = 'auto',
  lead = false,
  testid,
  density = 'default',
}: {
  /**
   * The name of the figure.
   *
   * A node rather than a string: the finance and invoice surfaces put a small icon in front of the
   * name, and that was one of the reasons each kept its own card. The card still owns the SIZE and
   * the colour of the label — what a surface may bring is a mark, not a type decision.
   */
  label: ReactNode
  /** Already formatted — this component never decides how a number reads. */
  value: ReactNode
  /**
   * The full figure, when `value` abbreviated it — NUMBER-PRESENTATION-001.
   *
   * Rendered as a `title`, which is the one hover that also reaches a screen reader and survives
   * being printed.
   */
  exact?: string
  hint?: string
  tone?: StatTone
  /** The coloured dot some surfaces use to carry the tone next to the label. */
  dot?: boolean
  /** A link, an icon — whatever the surface puts beside the label. For a movement, use `delta`. */
  trailing?: ReactNode
  /**
   * The figure's movement — UX-DELTA-PRESENTATION-001.
   *
   * A metric key and two numbers, NOT a rendered pill. `trailing` accepted anything, which is how
   * four surfaces ended up with four opinions about whether a rising CPA is green. Passing the key
   * hands that decision to the catalogue — `invertGood` for every cost-per, `neutral` where neither
   * direction is news — so a caller cannot hold a different one, because it is never asked.
   *
   * Nothing is drawn without a measured baseline: an arrow from an absent or zero previous value
   * claims a change nobody measured.
   */
  delta?: { metric: string; current: number | null | undefined; previous: number | null | undefined; since?: string }
  /**
   * A sparkline, drawn by the surface that has the series.
   *
   * A SLOT rather than a chart: this component decides how a labelled figure looks and nothing else.
   * Two surfaces drew their own card because they needed a spark under the number, and the copy came
   * with its own label size, its own value size and its own padding — the spark was the reason, and
   * the drift was the cost.
   */
  spark?: ReactNode
  /**
   * The card's proportions — ANALYTICS-DIFFERENTIATION-001.
   *
   * `auto` is the KPI row's card: as tall as its contents, sitting in a row of its equals. `square`
   * is the analytical grid's focused signal — one figure, one meaning, in a tile that reads as a unit
   * beside a wide comparison rather than as one more entry in a row of six.
   *
   * It is a prop rather than a second component on purpose. The product has ONE card: the label
   * scale, the value's direction handling, the exact-figure title and the tone palette are decided
   * here and nowhere else, and a surface that wanted a different SHAPE was previously a surface that
   * hand-built a whole card to get one. What Analytics may choose is its grid; what it may not
   * choose is what a labelled figure looks like.
   */
  shape?: 'auto' | 'square'
  /**
   * REPORT-WEBSITE-TAB-001 — the group's headline card (Owner: «البطاقات الكبيرة + تحتها البطاقات الصغيرة الفرعية»): the value in the
   * scale's lead size, the same one `MetricStrip` gives its lead item. The scale decides the size; the surface only says «lead».
   */
  lead?: boolean
  testid?: string
  /** Dense analytical cards do not reserve empty hint/chart rows. */
  density?: 'default' | 'compact'
}) {
  const grid = useContext(StatGridContext)
  const compact = useFitCompact()
  const sentence = isSentenceHint(hint)

  if (density === 'compact' || grid.dense) {
    return (
      <div data-testid={testid} data-density="compact" className="flex min-w-0 flex-col justify-center gap-1 rounded-xl border border-border bg-surface px-2.5 py-2">
        <span className="flex min-w-0 items-center gap-1 text-xs font-semibold text-text-secondary">
          {dot && <span className={`h-2 w-2 shrink-0 rounded-full ${DOT[tone]}`} aria-hidden />}
          <span className="min-w-0 break-words" title={typeof label === 'string' ? label : undefined}>{label}</span>
          {hint && <InfoTip text={hint} label={hint} />}
        </span>
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-1.5 gap-y-0.5">
          <Num title={exact} data-testid={testid ? `${testid}-value` : undefined} className={`min-w-0 break-words text-start text-sm font-extrabold tnum ${VALUE_TONE[tone]}`}>{value}</Num>
          {delta ? <Delta metric={delta.metric} current={delta.current} previous={delta.previous} since={delta.since} testid={testid ? `${testid}-delta` : undefined} /> : trailing}
        </div>
        {spark !== undefined && <div className="min-w-0" data-testid={testid ? `${testid}-spark-row` : undefined}>{spark}</div>}
      </div>
    )
  }

  /*
   * AF2 — the compact card of a fitted `/agency` page: label, big figure, movement; the hint is a tooltip.
   *
   * REPORT-PHONE-FIT-001 (Owner 2026-12-24, «متوافق التقرير كامل للجوال 100%»): half a phone's width held «المبيعات قبل الخصومات» and
   * «409K USD» beside a movement pill, and cut both to «المبيعات قب…» and «…SD». The row wraps, so a movement too wide for it drops under
   * the figure, and the label wraps rather than being cut. Where everything fits — every fitted desktop page — nothing moves.
   */
  if (compact) {
    return (
      <div data-testid={testid} className={`flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 px-3 py-2 ${FIT_CARD}`}>
        <div className="min-w-0">
          <span className="flex min-w-0 items-center gap-1 text-xs font-semibold text-text-secondary">
            {dot && <span className={`h-2 w-2 shrink-0 rounded-full ${DOT[tone]}`} aria-hidden />}
            <span className="min-w-0 break-words" title={typeof label === 'string' ? label : undefined}>{label}</span>
            {hint && <InfoTip text={hint} label={hint} />}
          </span>
          <Num title={exact} data-testid={testid ? `${testid}-value` : undefined} className={`block truncate text-start ${FIT_KPI_VALUE} ${VALUE_TONE[tone]}`}>{value}</Num>
        </div>
        {delta ? (
          <Delta metric={delta.metric} current={delta.current} previous={delta.previous} since={delta.since} testid={testid ? `${testid}-delta` : undefined} />
        ) : trailing ? <span className="shrink-0 empty:hidden">{trailing}</span> : null}
      </div>
    )
  }

  return (
    <div
      data-testid={testid}
      /*
       * NOT `h-full`, and that is load-bearing rather than an omission.
       *
       * Adding it to make the card «fill its cell» made `/app/dashboard` scroll sideways by 26px on
       * firefox at every viewport — chromium and webkit were clean, which is why it reached CI.
       * Isolated by reverting this one file: all three browsers turned green, and removing `h-full`
       * alone reproduced that.
       *
       * It was also unnecessary. All four rows below are reserved — label, value, hint and spark —
       * so every card is already the same height by construction, which is what `h-full` was reached
       * for. Measured after removing it: six cards at one height, 124 at 390 and 132 at 1440.
       */
      className={`flex flex-col gap-1.5 rounded-2xl border border-border bg-surface ${CARD_PAD} shadow-[var(--shadow-small)] ${
        shape === 'square' ? 'aspect-square justify-between' : ''
      }`}
    >
      {/*
        RESERVED, like the value and hint rows below it — a card whose movement pill is absent had a
        16px label row against a 24px one, and after the hint row was equalised this was the eight
        pixels still separating «نشطة» from «CPA» at 390 on the campaigns page. A movement pill is
        present exactly when a comparison window produced one, so on any real KPI row some cards
        carry it and some do not.
      */}
      {/*
        `flex-wrap`, so a movement too wide for the row drops under its label instead of out of the card.

        Three cards in a row at 375px leave about 85px of header, and a four-digit movement («+2,681%») is a 76px pill that does not fit
        beside a two-word label: it overflowed its card by 10px and scrolled the whole page sideways on Firefox and WebKit — found the day
        the seeded comparison window slid and every PR went red on the same two specs. Wrapping costs nothing on a card whose pill fits.
      */}
      {/*
        ONE wrapping row holds the label, the value and the movement, and the DOM order is label → value → movement while
        the screen keeps label and movement on the first line (CSS `order`). The DOM order is a reader's order too — page
        text, a copied block, a screen reader — and label → movement → value read «CPA ↑5% 40 SAR», «تكلفة النتيجة 0% 40 ر.س»:
        a percentage trailing a cost label, the unit defect `owner-acceptance-content.spec.ts` guards. It surfaced on
        Analytics → content (CI, PR #1071) the day the default period's comparison window (DATE-RANGE-001) gave the format
        cards a measured baseline.

        Same geometry as the two-row layout it replaced, measured on the GA4 print deck (where a few pixels decide the fit
        floor): the label line keeps `min-h-6`; the value keeps its 6px gap (2 + `mt-1`) and its full row. The movement's
        box is trimmed by `-my-[4.5px]` — half of (24px label line − 15px label text) — so on the label's line it still
        centres in 24px, and when it WRAPS its line adds pill − 9px, i.e. exactly what the old row added (15px label + 2 +
        pill instead of the reserved 24). Without the trim a wrapped pill made every GA4 overview tile 9px taller and the
        slide printed at 0.84 (CI, PR #1071). `empty:hidden`: a trailing component that renders nothing leaves no box.
      */}
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
        <span className={`order-1 flex min-h-6 items-center gap-1.5 text-text-secondary ${METRIC_LABEL}`}>
          {dot && <span className={`h-2 w-2 shrink-0 rounded-full ${DOT[tone]}`} aria-hidden />}
          {label}
          {sentence && hint && <InfoTip text={hint} label={hint} testid={testid ? `${testid}-tip` : undefined} />}
        </span>

        <Num
          title={exact}
          data-testid={testid ? `${testid}-value` : undefined}
          className={`order-3 mt-1 min-h-9 basis-full text-start ${lead ? METRIC_VALUE : METRIC_VALUE_DENSE} ${VALUE_TONE[tone]}`}>
          {value}
        </Num>

        {delta ? (
          <span className="order-2 -my-[4.5px] inline-flex">
            <Delta
              metric={delta.metric}
              current={delta.current}
              previous={delta.previous}
              since={delta.since}
              testid={testid ? `${testid}-delta` : undefined}
            />
          </span>
        ) : trailing ? (
          <span className="order-2 -my-[4.5px] inline-flex empty:hidden">{trailing}</span>
        ) : null}
      </div>

      {/*
        RESERVED whether or not it draws — the same rule `MetricStrip` follows for its chart row.
        `min-h-9` above equalises the VALUE row, which is what the card's own note claimed made a
        hinted and an unhinted card the same height. It does not: the hint is a second row, and a
        card carrying one is eighteen pixels taller. At 1440 a taller sibling stretches the shorter
        one and the difference is invisible; at 390 the same six cards sit in three rows of two, and
        the campaigns page measured 115, 115 and 100 — a grid whose rhythm breaks on the last row.
        Empty rather than a non-breaking space, so nothing is announced where there is nothing.
      */}
      <span aria-hidden={!hint || sentence} className={`min-h-[1.125rem] text-text-muted ${METRIC_HINT}`}>{sentence ? null : hint}</span>

      {/*
        RESERVED, and the last of the four rows to be — measured on PRODUCTION after the other three
        were fixed: the shared report's six KPI cards stood at 174, 174, 174, 174, 132, 132, because
        the top row's metrics had a sparkline and the bottom row's did not. A sparkline is present
        exactly when a metric has a valid series behind it, so on any real KPI row some cards carry
        one and some cannot — which makes this the row most likely to differ, not the least.

        `MetricStrip` has reserved its chart row from the start. This card did not, and that is the
        whole difference between the two components' geometry.
      */}
      {(spark !== undefined || grid.sparks) && (
        <div className={`mt-auto ${SPARK_ROW}`} aria-hidden={!spark}>{spark}</div>
      )}
    </div>
  )
}

/**
 * The grid they sit in.
 *
 * `auto-fit` with a minimum width rather than a fixed column count: five KPIs in a four-column grid
 * leave one card alone on a row looking like a mistake, and the requirement asks for additional KPIs
 * to read as designed rather than as leftovers. With `auto-fit` the cards share the row they have.
 *
 * The minimum is what stops them colliding: below it the grid drops a column instead of squeezing a
 * number until it wraps mid-figure.
 */
/**
 * `columns` — a page's own column rhythm, where it has one.
 *
 * `auto-fit` is the right default for a row of KPIs that may grow. A few pages lay a fixed row out
 * on purpose — the dashboard's four counts are two-by-two on a phone and one row on a desk — and
 * used a page-local grid to say so, which put their cards OUTSIDE this grid and its spark decision.
 * Naming the rhythm here keeps the decision and the density in one place.
 */
export function StatGrid({ children, min = '11.5rem', sparks = false, columns, density = 'default' }: { children: ReactNode; min?: string; sparks?: boolean; columns?: string; density?: 'default' | 'compact' }) {
  const ar = useUi((s) => s.locale) === 'ar'

  return (
    <StatGridContext.Provider value={{ sparks, dense: density === 'compact' }}>
      <div
        dir={ar ? 'rtl' : 'ltr'}
        className={`grid min-w-0 ${density === 'compact' ? 'gap-2' : CARD_GAP} ${columns ?? ''}`}
        style={columns ? undefined : { gridTemplateColumns: `repeat(auto-fit, minmax(min(${min}, 100%), 1fr))` }}
      >
        {children}
      </div>
    </StatGridContext.Provider>
  )
}
