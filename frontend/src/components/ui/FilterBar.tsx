import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronDown, ChevronUp, Search, SlidersHorizontal, X } from 'lucide-react'
import { Modal } from './Modal'
import { TOUCH_CONTROL, TOUCH_TARGET } from './touch'

/**
 * The filters, on the page — UX-FILTERS-001.
 *
 * ## Why this exists next to `ViewCustomiser` rather than instead of it
 *
 * `ViewCustomiser` folded every filter on a page behind one button (SIMPLIFY-001). It solved a real
 * problem — five bands of chips above a library is a settings screen, not a library — and it solved
 * it too widely: the platform, the period and the client are not configuration, they are how this
 * product is USED. Folding them made the system look thinner than it is, and made a narrowed page
 * indistinguishable from a short one at a glance.
 *
 * So the rule is now a division rather than a switch: **the filters somebody reaches for daily are
 * on the page; only the rare ones fold.** `FilterBar` renders the first group inline and keeps the
 * second behind `More filters` — the same dialog, for the axes that earn it.
 *
 * ## What the bar owes the reader, beyond the controls themselves
 *
 * - **Applied filters, as removable chips.** A control set to a value tells you what it is set to
 *   only if you look at it; a chip row tells you what is narrowing the page in one glance, and each
 *   chip removes exactly its own filter. This is what makes a filtered page legible.
 * - **One Reset.** Clearing eight controls by hand is how people end up reloading the page instead.
 * - **A count on every multi-select**, so a closed popover still says «3» rather than «Platform».
 *
 * Nothing here talks to a server or owns state: every control is driven by the page, so the filters
 * and the query that fetches the data cannot drift apart.
 */

const T = {
  more: { ar: 'المزيد من الفلاتر', en: 'More filters' },
  show: { ar: 'إظهار الفلاتر', en: 'Show filters' },
  hide: { ar: 'إخفاء الفلاتر', en: 'Hide filters' },
  reset: { ar: 'إعادة ضبط', en: 'Reset' },
  applied: { ar: 'الفلاتر المطبَّقة', en: 'Applied filters' },
  filters: { ar: 'الفلاتر', en: 'Filters' },
  all: { ar: 'الكل', en: 'All' },
  none: { ar: 'لا يوجد خيار', en: 'No options' },
  searchOptions: { ar: 'ابحث…', en: 'Search…' },
  selectAll: { ar: 'تحديد الكل', en: 'Select all' },
  clear: { ar: 'مسح', en: 'Clear' },
  remove: { ar: 'إزالة', en: 'Remove' },
}

const t = (key: keyof typeof T, ar: boolean) => (ar ? T[key].ar : T[key].en)

/** One narrowing currently in force, and the way to undo just that one. */
export type AppliedFilter = {
  /** Unique within the bar — axis and value, e.g. `providers:meta`. */
  key: string
  /** The axis, in the reader's language: «المنصة». */
  axis: string
  /** The value, in the reader's language: «ميتا» — never the wire key. */
  label: string
  onRemove: () => void
}

const CONTROL =
  `inline-flex ${TOUCH_CONTROL} items-center gap-1.5 rounded-xl border border-border bg-surface px-2.5 text-sm ` +
  'font-semibold text-text-primary transition-colors hover:bg-surface-hover ' +
  'focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40'

export function FilterBar({
  id,
  ar,
  children,
  applied = [],
  onReset,
  advanced,
  advancedActive = false,
  trailing,
  density = 'comfortable',
  layout = 'flow',
}: {
  /** Distinguishes testids where a page carries more than one bar. */
  id: string
  ar: boolean
  /** The always-visible controls — the daily ones. */
  children: ReactNode
  /** What is narrowing the page right now, each removable on its own. */
  applied?: AppliedFilter[]
  /** Clears every filter the bar owns, including the folded ones. */
  onReset?: () => void
  /** The rare axes. Omit it and no `More filters` button is rendered at all. */
  advanced?: ReactNode
  /** Whether anything inside `advanced` is narrowing — drives the marker on the button. */
  advancedActive?: boolean
  /** Actions that belong beside the filters rather than in the page header (view switchers, export). */
  trailing?: ReactNode
  /**
   * How much room this bar may take — DASHBOARD-COMMAND-BAR-001.
   *
   * `dense` puts each control's label on the control's own line instead of above it, which is the
   * difference between one row and three. It is for a page somebody opens to READ; a page they open
   * to SLICE keeps the comfortable shape, where a label above its input is easier to scan down.
   */
  density?: FilterDensity
  /** ANALYTICS-FILTERS-GRID-001 — `grid`: two even columns filling the box. */
  layout?: FilterLayout
}) {
  const [open, setOpen] = useState(false)
  /*
   * MOBILE-FILTERS-001 — on a phone the bar was the whole first screen.
   *
   * Six controls at 44px each, stacked, put every figure below the fold: a reader opening the
   * dashboard on a phone saw filters, scrolled, and only then met the numbers they came for. The
   * controls are the same controls; they start folded behind a summary that says how many are
   * narrowing the page, and the fold exists only below `sm` — a desktop bar never collapses,
   * because there the row costs one line and hiding it would cost a click.
   */
  const [showOnPhone, setShowOnPhone] = useState(false)

  return (
    <DensityContext.Provider value={density}>
    <LayoutContext.Provider value={layout}>
    <section
      data-testid={`${id}-filters`}
      aria-label={t('filters', ar)}
      data-density={density}
      className={`rounded-2xl border border-border bg-surface ${density === 'dense' ? 'px-4 py-3' : 'p-3'}`}
    >
      <button
        type="button"
        data-testid={`${id}-filters-toggle`}
        aria-expanded={showOnPhone}
        aria-controls={`${id}-filters-controls`}
        onClick={() => setShowOnPhone((v) => !v)}
        /*
          Folded on a phone, visible everywhere else — both densities.

          A dense bar was briefly folded to `lg` as well, because its controls are wider and wrapped
          into a block taller than the form it replaced between 640px and the desktop breakpoint.
          That traded the owner's actual requirement — the filters are VISIBLE — for a number. The
          platform control now carries logos instead of seven names, which is where the width went,
          so the bar fits and the fold goes back to the phone where it belongs.
        */
        className={`${CONTROL} w-full justify-between sm:hidden`}
      >
        <span className="inline-flex items-center gap-1.5">
          <SlidersHorizontal size={15} aria-hidden />
          {showOnPhone ? t('hide', ar) : t('filters', ar)}
          {applied.length > 0 && (
            <span
              data-testid={`${id}-filters-count`}
              /*
                `text-text-primary`, not the brand colour: a mid-green on a translucent green tint is
                about 1.5:1 in dark mode — below the floor for text at any size, and the count is the
                one part of this control carrying information rather than decoration.
              */
              className="tnum inline-flex min-w-5 items-center justify-center rounded-full bg-brand-500/20 px-1.5 text-xs font-bold text-text-primary"
            >
              {applied.length}
            </span>
          )}
        </span>
        {showOnPhone ? <ChevronUp size={16} aria-hidden /> : <ChevronDown size={16} aria-hidden />}
      </button>

      <div
        id={`${id}-filters-controls`}
        data-testid={`${id}-filters-controls`}
        className={layout === 'grid'
          ? `${showOnPhone ? 'mt-3 flex' : 'hidden'} flex-col gap-3 sm:mt-0 sm:flex lg:relative lg:grid lg:grid-cols-2 lg:items-center lg:gap-x-10 lg:gap-y-3 lg:[&>*]:min-w-0`
          : `${showOnPhone ? 'mt-3 flex' : 'hidden'} flex-wrap sm:mt-0 sm:flex ${
            // ANALYTICS-FILTERS-ALIGN-001 — groups on one centre line, an even gap between groups and rows.
            density === 'dense' ? 'items-center gap-x-5 gap-y-3' : 'items-end gap-2'
          }`}
      >
        {children}

        {advanced && (
          <button
            type="button"
            data-testid={`${id}-more-filters`}
            onClick={() => setOpen(true)}
            /*
              Icon-only when dense, and named to anybody not reading the icon.

              Spelled out it is 132px — the one control that would not fit beside the other four on
              a 1440 row, which put it on a second row on its own. It is also the only control here
              whose meaning survives as a glyph: the sliders icon is what «more filters» looks like
              in every product that has one.
            */
            aria-label={density === 'dense' ? t('more', ar) : undefined}
            title={density === 'dense' ? t('more', ar) : undefined}
            className={`${CONTROL} ${density === 'dense' ? 'w-9 justify-center px-0' : ''} ${layout === 'grid' ? 'sm:h-10 sm:w-10 lg:absolute lg:bottom-0 lg:end-0' : ''}`}
          >
            <SlidersHorizontal size={17} aria-hidden />
            {density === 'dense' ? null : t('more', ar)}
            {advancedActive && (
              <span
                aria-hidden
                data-testid={`${id}-more-filters-active`}
                className="inline-flex h-2 w-2 rounded-full bg-brand-500"
              />
            )}
          </button>
        )}

        {trailing && <div className="ms-auto flex flex-wrap items-center gap-2">{trailing}</div>}
      </div>

      {/*
        The applied row. Present only when something is applied — an empty «Applied filters:» label
        above an empty row is a line that says nothing every time the page is unfiltered, which is
        most of the time.
      */}
      {applied.length > 0 && (
        <div
          data-testid={`${id}-applied`}
          className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-border pt-3"
        >
          <span className="text-xs font-bold uppercase tracking-wide text-text-muted">
            {t('applied', ar)}
          </span>
          {applied.map((f) => (
            <span
              key={f.key}
              data-testid={`${id}-applied-${f.key}`}
              className="inline-flex items-center gap-1 rounded-full border border-brand-500/40 bg-brand-500/10 px-2 py-0.5 text-xs font-semibold text-text-primary"
            >
              <span className="text-text-secondary">{f.axis}:</span>
              {f.label}
              <button
                type="button"
                onClick={f.onRemove}
                aria-label={`${t('remove', ar)} ${f.axis}: ${f.label}`}
                className={`rounded-full p-0.5 text-text-muted hover:bg-surface-hover hover:text-text-primary ${TOUCH_TARGET}`}
              >
                <X size={12} aria-hidden />
              </button>
            </span>
          ))}
          {onReset && (
            <button
              type="button"
              data-testid={`${id}-reset`}
              onClick={onReset}
              className="ms-1 text-xs font-semibold text-text-muted underline underline-offset-2 hover:text-text-primary"
            >
              {t('reset', ar)}
            </button>
          )}
        </div>
      )}

      {advanced && (
        <Modal open={open} onClose={() => setOpen(false)} title={t('more', ar)} size="lg">
          <div data-testid={`${id}-more-filters-body`} className="grid gap-5">
            {advanced}
          </div>
        </Modal>
      )}
    </section>
    </LayoutContext.Provider>
    </DensityContext.Provider>
  )
}

/**
 * DASHBOARD-COMMAND-BAR-001 — how much room a filter is allowed to take.
 *
 * `comfortable` is the bar every page has had: each control is a label on its own line above its
 * input, which is the right shape on a page somebody goes to in order to SLICE data.
 *
 * `dense` is for a page somebody goes to in order to READ. The label moves onto the control's own
 * line, so a control costs one row instead of two — six groups on the dashboard wrapped to three
 * rows and put 195px between the header and the first figure.
 *
 * A context rather than a prop threaded through each control, because the controls are the page's
 * children: `FilterBar` cannot reach into them, and giving every call site a `dense` prop would
 * make density something each one could get wrong on its own.
 */
type FilterDensity = 'comfortable' | 'dense'

const DensityContext = createContext<FilterDensity>('comfortable')

/**
 * ANALYTICS-FILTERS-GRID-001 — Owner 2026-11-29: «متوازي في كامل المربع، الأجزاء صغيرة». A `grid` bar lays its controls
 * out in two even columns that fill the box, every label the same width, every control 40px tall.
 */
export type FilterLayout = 'flow' | 'grid'
/** The one label column of a grid bar: every control starts on the same line. */
export const GRID_LABEL = 'w-14 shrink-0 text-xs'
const LayoutContext = createContext<FilterLayout>('flow')
export const useFilterLayout = () => useContext(LayoutContext)

/** The row a control lives in: stacked when comfortable, one line when dense. */
function ControlRow({ children, width = '', boxRef, wide = false }: {
  children: ReactNode
  width?: string
  /** ANALYTICS-FILTERS-GRID-001 — on a grid bar, a row that needs both columns (the six objective choices). */
  wide?: boolean
  /** For the one control that closes itself on an outside click and so must know its own box. */
  boxRef?: React.RefObject<HTMLDivElement | null>
}) {
  const dense = useContext(DensityContext) === 'dense'
  const grid = useContext(LayoutContext) === 'grid'

  return (
    <div ref={boxRef} className={grid ? `flex w-full min-w-0 items-center gap-3 ${wide ? 'lg:col-span-2 lg:pe-14' : ''}` : dense ? `flex min-w-0 max-w-full items-center gap-2 ${width}` : `flex min-w-0 max-w-full flex-col gap-1 ${width}`}>
      {children}
    </div>
  )
}

/** The label for a control, in the one style every filter in the product uses. */
function ControlLabel({ children, htmlFor }: { children: ReactNode; htmlFor?: string }) {
  const dense = useContext(DensityContext) === 'dense'
  const grid = useContext(LayoutContext) === 'grid'

  return (
    <label
      htmlFor={htmlFor}
      /*
        Dense labels are not uppercased, and that is a width decision rather than a style one.
        `uppercase tracking-wide` made the English bar 142px against Arabic's 98 — capitals are wider
        and the tracking adds a pixel per letter, so «OBJECTIVE» wrapped a row that «الهدف» did not.
        The bar has to be the same shape in both languages.
      */
      className={`font-semibold text-text-secondary ${grid ? GRID_LABEL : dense ? 'shrink-0 text-[11px]' : 'text-xs'}`}
    >
      {children}
    </label>
  )
}

/**
 * A single-valued axis — period, sort, a status that cannot be two things at once.
 *
 * A native `<select>` deliberately: it is keyboard-navigable, screen-readable, and on a phone it
 * opens the platform's own picker rather than a popover somebody has to scroll inside a page that
 * is already scrolling.
 */
export function FilterSelect({
  label,
  value,
  options,
  onChange,
  testid,
  width = 'min-w-36',
  settledWidth,
}: {
  label: string
  value: string
  options: Array<{ value: string; label: string }>
  onChange: (value: string) => void
  testid?: string
  width?: string
  /**
   * A FIXED width for a select whose options arrive after the first paint — CLICK-STABLE-002.
   *
   * A select is as wide as its longest option, so one filled by a query is narrow while it holds only
   * a placeholder and widens when the real names land. On the dashboard that widening pushed the
   * controls after it onto a second row ~200ms after they were visible: «More filters» jumped 900px
   * and a click in that window opened nothing (measured on firefox, one run in five). Fixed from the
   * first paint, the row is laid out once.
   */
  settledWidth?: string
}) {
  const id = useId()
  const dense = useContext(DensityContext) === 'dense'
  const grid = useContext(LayoutContext) === 'grid'

  return (
    <ControlRow width={width}>
      <ControlLabel htmlFor={id}>{label}</ControlLabel>
      {/*
        EVERY select is capped, because its width is its LONGEST OPTION's.

        «Awareness & engagement» and «Growth — Acquisition» stretched two controls to 299px and
        251px, and the row they would not fit on was the whole point of the dense bar. The cap
        truncates the closed control and nothing else: the full text is in the option list, in the
        accessible name, and in the title.

        ## Why it is no longer only the dense bar

        The cap was conditional on `dense`, and an uncapped select then burst a phone. The content
        library's sort gained «Automatic — by campaign objective», which sized its closed control to
        313px inside a 343px viewport — `ms-auto` placing it flush against the edge with nothing to
        spare. CI's webkit renders that string about ten pixels wider than a developer's does, so
        there the page scrolled sideways and here it did not, three runs in a row, and the control
        measured clean at every width because the measurement was of the NARROWER font.

        A closed select sized by text nobody chose is the same hazard at any density. Capping it
        removes the whole class rather than the one instance, and it is why no caller has to remember
        that a long option is a layout risk.

        ## Capped on a phone, not on a desk

        The cap is where the room runs out. A phone cannot fit a 323px control at all — the viewport's
        content box is 311px — so there it truncates; from `sm` up the bar has room to give the
        control its full width, and truncating there would hide a label for nothing. A dense bar keeps
        its cap at every width, because its whole purpose is holding one row, which is a different
        constraint from running out of viewport.
      */}
      <select
        id={id}
        data-testid={testid}
        aria-label={label}
        title={options.find((o) => o.value === value)?.label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`truncate rounded-xl border border-border bg-surface px-3 text-sm font-semibold text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 ${
          grid ? 'h-10 min-w-0 flex-1' : `h-9 ${settledWidth ?? (dense ? 'max-w-40' : 'max-w-48 sm:max-w-none')}`
        }`}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </ControlRow>
  )
}

/**
 * A multi-valued axis, visible on the page and honest when closed.
 *
 * The trigger carries the count, so «Platform · 2» is readable without opening anything — the whole
 * reason a folded control is allowed to be folded. Above `searchAfter` options it grows a search
 * box, because a client list is four hundred names long and scrolling is not selecting.
 */
/**
 * How many options are drawn at once — UX-MULTISELECT-SCALE-001.
 *
 * The number matters less than that a bound EXISTS and is stated. 120 covers a medium account whole,
 * and keeps a two-thousand-ad selector from putting two thousand buttons in the document.
 */
const VISIBLE_OPTIONS = 120

export function FilterMulti({
  label,
  values,
  options,
  onChange,
  testid,
  searchAfter = 8,
  search,
  ar,
}: {
  label: string
  values: string[]
  /**
   * `count`, where the caller knows it, is how many rows this option reaches under the OTHER filters.
   *
   * Optional on purpose: most axes are distinct-over-what-exists, so every option has something
   * behind it by construction and a count would be noise. Where the vocabulary is CLOSED — creative
   * shapes, the five product objectives — an option can be offered with nothing behind it, and
   * «never show a selectable option that is known to have zero matching rows without clearly
   * disabling or stating it» is what this carries.
   */
  options: Array<{ value: string; label: string; count?: number }>
  onChange: (next: string[]) => void
  testid?: string
  /** Above this many options the popover grows a search box. */
  searchAfter?: number
  /**
   * Server-side search. When present the control stops filtering `options` itself: the term is
   * lifted to the caller, which refetches, and whatever comes back IS the result set.
   *
   * Filtering locally on top of that would be wrong rather than merely redundant. Between a
   * keystroke and its response the list on screen is the PREVIOUS term's answer, and a local filter
   * would empty it against the new term — telling the reader nothing matched while the request that
   * would have said otherwise is still open.
   */
  search?: {
    term: string
    onTerm: (term: string) => void
    /** The server matched more than it returned. Never a total — the endpoint does not count. */
    hasMore?: boolean
    loading?: boolean
  }
  ar: boolean
}) {
  const [open, setOpen] = useState(false)
  const [localTerm, setLocalTerm] = useState('')
  const term = search ? search.term : localTerm
  const setTerm = search ? search.onTerm : setLocalTerm
  const box = useRef<HTMLDivElement>(null)

  /*
   * Closing on an outside click and on Escape.
   *
   * Both, not one: a popover that only closes on Escape traps a mouse user behind it, and one that
   * only closes on an outside click traps a keyboard user. `mousedown` rather than `click` so the
   * popover is gone before whatever was clicked reacts.
   */
  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', away)
      document.removeEventListener('keydown', esc)
    }
  }, [open])

  /* Identity, not the object: callers rebuild `search` every render and a memo keyed on it never holds. */
  const remote = search !== undefined
  const shown = useMemo(() => {
    if (remote) return options
    const q = term.trim().toLowerCase()
    return q === '' ? options : options.filter((o) => o.label.toLowerCase().includes(q))
  }, [options, term, remote])

  /*
   * UX-MULTISELECT-SCALE-001 — the rendered list is BOUNDED, and says what it is not showing.
   *
   * This rendered every match. Five campaigns is fine; a real account has two hundred and an
   * ad-level selector has thousands, and «every option, always» is a popover that takes a second to
   * open and a keystroke that re-renders the whole estate.
   *
   * The cap is stated rather than silent. A list that quietly stops at 120 tells a reader their
   * campaign does not exist — so when it bites, the control says how many matched and asks them to
   * narrow, and the search reaches everything regardless of what is drawn.
   */
  const visible = useMemo(() => shown.slice(0, VISIBLE_OPTIONS), [shown])
  const hidden = shown.length - visible.length

  /*
   * An axis with nothing to choose from is not a filter — it is a control that can only disappoint.
   * So it is DISABLED, and it stays where it is — CLICK-STABLE-001.
   *
   * It used to return `null`, which meant the bar's shape was a function of a query still in flight:
   * the campaign axis appeared the instant its options landed and shoved every control after it —
   * `More filters` among them — to a new position. Measured on the dashboard, that button moved 655px
   * sideways and 67px down within 200ms of becoming clickable.
   *
   * A press and its release must reach the SAME element for a click to exist. When the target slides
   * out from under the pointer in between, no click event is produced at all: no error, no effect,
   * and a person who is certain they clicked. That is what took three specs down on firefox — the
   * slowest of the three browsers, so the one whose settling most often overlapped the press.
   *
   * `disabled` still refuses the interaction. It just refuses it in place.
   */
  /*
   * Every label this control has ever seen for a value, kept across option-list changes.
   *
   * In server mode the option list is the CURRENT term's matches, so a campaign the reader already
   * selected routinely is not in it. The closed button reads its label out of `options`, so without
   * this it falls back to the raw value and a selected campaign reads as a bare uuid the moment the
   * reader types anything that does not match it.
   */
  const seen = useRef(new Map<string, string>())
  for (const o of options) seen.current.set(o.value, o.label)
  const labelOf = (value: string) => seen.current.get(value) ?? value

  /*
   * An axis with nothing to choose from is disabled — but in server mode «nothing came back» is not
   * the same fact. A term that matches no campaign returns an empty page, and disabling on that
   * closes the popover the reader is typing in and leaves them no way to clear the term: the
   * control would be unreachable for exactly as long as the search is wrong, which is when they
   * most need it. So an active search, or a request still in flight, keeps it alive.
   */
  const empty =
    options.length === 0 && (!search || (term.trim() === '' && search.loading !== true))

  const toggle = (value: string) =>
    onChange(values.includes(value) ? values.filter((v) => v !== value) : [...values, value])

  const grid = useContext(LayoutContext) === 'grid'

  return (
    <ControlRow width="min-w-36" boxRef={box}>
      <ControlLabel>{label}</ControlLabel>
      <div className={grid ? 'relative min-w-0 flex-1' : 'relative'}>
        <button
          type="button"
          data-testid={testid}
          disabled={empty}
          aria-expanded={empty ? undefined : open}
          aria-haspopup={empty ? undefined : 'listbox'}
          onClick={() => setOpen((o) => !o)}
          className={`${CONTROL} w-full justify-between ${grid ? 'sm:h-10' : ''} ${empty ? 'cursor-default text-text-muted' : ''} ${values.length > 0 ? 'border-brand-500/50 bg-brand-500/10' : ''}`}
        >
          <span className="truncate">
            {empty
              ? t('none', ar)
              : values.length === 0
                ? t('all', ar)
                : values.length === 1
                  ? labelOf(values[0])
                  : `${values.length}`}
          </span>
          <ChevronDown size={14} aria-hidden className="shrink-0 text-text-muted" />
        </button>

        {open && !empty && (
          <div
            role="listbox"
            aria-label={label}
            data-testid={testid ? `${testid}-options` : undefined}
            className="absolute top-full z-30 mt-1 max-h-72 w-64 overflow-auto rounded-xl border border-border-strong bg-surface p-1.5 shadow-[var(--shadow-medium)] start-0"
          >
            {/*
              In server mode the box is ALWAYS drawn. `options.length` is a bounded page, not the
              size of the estate, so it cannot answer «is this list long enough to need search» —
              and the one case where it reads as short is a narrow term matching two campaigns,
              which is precisely when removing the input would strand the reader mid-search.
            */}
            {(search !== undefined || options.length > searchAfter) && (
              <div className="sticky top-0 bg-surface pb-1.5">
                <span className="relative block">
                  <Search
                    size={14}
                    aria-hidden
                    className="absolute top-2.5 text-text-muted start-2"
                  />
                  <input
                    type="search"
                    value={term}
                    aria-label={`${label} — ${t('searchOptions', ar)}`}
                    placeholder={t('searchOptions', ar)}
                    onChange={(e) => setTerm(e.target.value)}
                    className="h-8 w-full rounded-lg border border-border bg-surface text-sm text-text-primary ps-7 pe-2"
                  />
                </span>
              </div>
            )}

            {/*
              «Nothing matched» and «nothing has arrived yet» are different answers and the reader
              acts on them differently — one means retype, the other means wait. Reporting the
              second as the first is the whole reason this branch checks `loading` first.
            */}
            {shown.length === 0 &&
              (search?.loading === true ? (
                <p
                  data-testid={testid ? `${testid}-loading` : undefined}
                  className="px-2 py-3 text-center text-xs text-text-muted"
                >
                  {ar ? 'جارِ البحث…' : 'Searching…'}
                </p>
              ) : (
                <p className="px-2 py-3 text-center text-xs text-text-muted">{t('none', ar)}</p>
              ))}

            {/*
              The scoped bulk action — «select these 111», never «select all».

              It names the number it will select, and that number is the number in front of the
              reader: the filtered results. An ambiguous global select-all is how a client report
              comes to include campaigns nobody chose, and the reader cannot tell from the output
              that it happened. It ADDS to the selection rather than replacing it, so a choice made
              before searching survives.

              Shown on the same threshold that grows the search box, rather than a second number of
              its own: that threshold is already this product's answer to «this list is long enough
              to need help», and a short list does not need a button to click four checkboxes.
            */}
            {shown.length > searchAfter && (
              <button
                type="button"
                data-testid={testid ? `${testid}-select-results` : undefined}
                onClick={() => onChange([...new Set([...values, ...shown.map((o) => o.value)])])}
                className="mb-1 w-full rounded-lg px-2 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-500/10"
              >
                {ar ? `اختر النتائج الظاهرة (${shown.length})` : `Select these ${shown.length}`}
              </button>
            )}

            {visible.map((o) => {
              const on = values.includes(o.value)
              /*
                An option that reaches nothing is shown, disabled, with its zero — not hidden.
                Hiding it would make the vocabulary itself look smaller than it is, which is the
                failure «a filter that cannot name a shape hides every ad of it» already records. An
                option already CHOSEN stays operable whatever its count, or a reader could not undo
                their own narrowing.
              */
              const empty = o.count === 0 && ! on
              return (
                <button
                  key={o.value}
                  type="button"
                  role="option"
                  aria-selected={on}
                  aria-disabled={empty || undefined}
                  disabled={empty}
                  data-count={o.count}
                  onClick={() => toggle(o.value)}
                  className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-start text-sm ${
                    empty
                      ? 'cursor-not-allowed text-text-muted opacity-60'
                      : on
                        ? 'bg-brand-500/10 font-semibold text-text-primary'
                        : 'text-text-secondary hover:bg-surface-hover'
                  }`}
                >
                  <span
                    aria-hidden
                    className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border ${on ? 'border-brand-600 bg-brand-600 text-white' : 'border-border'}`}
                  >
                    {on && <Check size={11} />}
                  </span>
                  <span className="truncate">{o.label}</span>
                  {o.count !== undefined && (
                    <span className="tnum ms-auto shrink-0 text-xs text-text-muted" dir="ltr">
                      {o.count}
                    </span>
                  )}
                </button>
              )
            })}

            {hidden > 0 && (
              <p
                data-testid={testid ? `${testid}-truncated` : undefined}
                className="px-2 py-2 text-center text-xs text-text-muted"
              >
                {ar
                  ? `يُعرض ${visible.length} من ${shown.length} — ابحث للوصول إلى البقية`
                  : `Showing ${visible.length} of ${shown.length} — search to reach the rest`}
              </p>
            )}

            {/*
              The server's own «there are more». It states no total, because the endpoint counts
              nothing: it fetches one row past the cap so «more exist» is a fact, and inventing a
              denominator here would be the client reporting a number nobody measured.
            */}
            {search?.hasMore === true && (
              <p
                data-testid={testid ? `${testid}-has-more` : undefined}
                className="px-2 py-2 text-center text-xs text-text-muted"
              >
                {ar
                  ? `يُعرض ${shown.length} فقط — ضيّق البحث للوصول إلى البقية`
                  : `Showing ${shown.length} — narrow the search to reach the rest`}
              </p>
            )}

            {values.length > 0 && (
              <button
                type="button"
                onClick={() => onChange([])}
                className="mt-1 w-full rounded-lg px-2 py-1.5 text-xs font-semibold text-text-muted underline underline-offset-2 hover:text-text-primary"
              >
                {t('clear', ar)}
              </button>
            )}
          </div>
        )}
      </div>
    </ControlRow>
  )
}

/**
 * A short closed set, all of it on screen — the period, a handful of objectives.
 *
 * Chips rather than a select when every option fits, because seeing the alternatives is most of
 * what makes a filter discoverable. Above about six values this becomes a wall and `FilterMulti`
 * is the right control instead.
 */
export function FilterChips({
  label,
  value,
  options,
  onChange,
  testid,
}: {
  label: string
  value: string
  options: Array<{ value: string; label: string; title?: string }>
  onChange: (value: string) => void
  testid?: string
}) {
  const grid = useContext(LayoutContext) === 'grid'

  return (
    <ControlRow wide>
      <ControlLabel>{label}</ControlLabel>
      <div
        role="group"
        aria-label={label}
        data-testid={testid}
        // ANALYTICS-FILTERS-COMPACT-001 — six objective choices are wider than a phone: the group scrolls inside itself, never the page.
        className={`inline-flex h-12 max-w-full items-center overflow-x-auto rounded-xl border border-border bg-surface-secondary p-0.5 [scrollbar-width:none] ${grid ? 'min-w-0 flex-1 justify-between sm:h-10' : 'sm:h-9'}`}
      >
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={value === o.value}
            title={o.title}
            data-value={o.value}
            data-testid={testid ? `${testid}-${o.value}` : undefined}
            onClick={() => onChange(o.value)}
            className={`h-11 shrink-0 whitespace-nowrap rounded-lg px-3 text-sm font-semibold transition-colors ${grid ? 'sm:h-9 flex-1' : 'sm:h-8'} ${
              value === o.value
                ? 'bg-brand-600 text-white shadow-[var(--shadow-small)]'
                : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary'
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </ControlRow>
  )
}

/** The search box, which is how a person finds a row rather than how they configure a view. */
export function FilterSearch({
  value,
  onChange,
  placeholder,
  testid,
}: {
  value: string
  onChange: (value: string) => void
  placeholder: string
  testid?: string
}) {
  const id = useId()

  return (
    <div className="flex min-w-52 flex-1 flex-col gap-1">
      <ControlLabel htmlFor={id}>{placeholder}</ControlLabel>
      <span className="relative block">
        <Search size={15} aria-hidden className="absolute top-2.5 text-text-muted start-2.5" />
        <input
          id={id}
          type="search"
          data-testid={testid}
          value={value}
          aria-label={placeholder}
          onChange={(e) => onChange(e.target.value)}
          className="h-9 w-full rounded-xl border border-border bg-surface text-sm text-text-primary ps-8 pe-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
        />
      </span>
    </div>
  )
}
