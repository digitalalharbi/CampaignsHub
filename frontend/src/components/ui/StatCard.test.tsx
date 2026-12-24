import { describe, expect, it } from 'vitest'
import { screen, within } from '@testing-library/react'
import { StatCard, StatGrid } from './StatCard'
import { FitCompactProvider } from '@/components/fit/AgencyFit'
import { renderWithProviders } from '@/test/utils'

/**
 * UX-KPI-PRESENTATION-001 — one card, and the direction rule that was actually wrong.
 *
 * Nine components drew a labelled number and agreed on the idea and on nothing else: `p-3.5` against
 * `p-4`, `text-sm` labels against `text-xs`, some giving the value `dir="ltr"` and some not. A
 * customer moving between two pages of one product met two designs of the same object, and a row of
 * cards drawn by two of them did not line up.
 */
describe('the value is always written left to right', () => {
  /**
   * A number is written LTR in every language. In an Arabic layout an unmarked figure with a suffix —
   * «1.2K SAR», «-12%» — is reordered by the bidi algorithm: the currency can end up in front of the
   * amount, and a minus sign at the wrong end of a delta. `CampaignsPage` drew its value with no
   * `dir` at all.
   */
  it('isolates the figure in Arabic: a figure alone left to right, an amount with its code in the page order', () => {
    renderWithProviders(<><StatCard label="الطلبات" value="4,996" testid="orders" /><StatCard label="الإنفاق" value="1.2K SAR" testid="spend" /></>, { locale: 'ar' })

    expect(screen.getByTestId('orders-value').tagName.toLowerCase()).toBe('bdi')
    expect(screen.getByTestId('orders-value')).toHaveAttribute('dir', 'ltr')
    // NUM-PAGE-DIRECTION-001 (Owner 2026-12-23 «120,025.27 USD لاحظ مقلوبة»): drawn left to right, USD came first for an Arabic reader.
    expect(screen.getByTestId('spend-value')).toHaveAttribute('dir', 'rtl')
  })

  /**
   * And that is NOT the same as aligning it left.
   *
   * `text-start` keeps the number under its own label, at the side the reader starts from — the
   * right edge in Arabic. Conflating the two is how a card ends up with its label on one side and
   * its figure on the other, which is the complaint the requirement opens with.
   */
  it('starts the figure where the reader starts, not on the left', () => {
    renderWithProviders(<StatCard label="الإنفاق" value="1.2K SAR" testid="spend" />, { locale: 'ar' })

    const cls = screen.getByTestId('spend-value').className
    expect(cls).toContain('text-start')
    expect(cls).not.toContain('text-left')
  })
})

describe('the cards line up', () => {
  /** A card with a hint and a card without one are the same height, or a row reads as an accident. */
  it('reserves the value row whether or not there is a hint', () => {
    renderWithProviders(
      <>
        <StatCard label="A" value="1" testid="a" />
        <StatCard label="B" value="2" hint="since Monday" testid="b" />
      </>,
      { locale: 'en' },
    )

    expect(screen.getByTestId('a-value').className).toContain('min-h-9')
    expect(screen.getByTestId('b-value').className).toContain('min-h-9')
  })

  /**
   * Five KPIs in a four-column grid leave one card alone on a row looking like a mistake. `auto-fit`
   * lets the cards share the row they have, which is what «additional KPIs shown elegantly rather
   * than as random uneven cards» asks for.
   */
  it('lays out on auto-fit rather than a fixed column count', () => {
    const { container } = renderWithProviders(
      <StatGrid>
        <StatCard label="A" value="1" />
      </StatGrid>,
      { locale: 'en' },
    )

    const grid = container.querySelector('[style*="grid-template-columns"]') as HTMLElement

    expect(grid.style.gridTemplateColumns).toContain('auto-fit')
    // The minimum is what stops a number being squeezed until it wraps mid-figure.
    expect(grid.style.gridTemplateColumns).toContain('minmax')
  })

  it('inherits the reading direction of the page', () => {
    const { container } = renderWithProviders(<StatGrid><StatCard label="A" value="1" /></StatGrid>, { locale: 'ar' })

    expect(container.querySelector('[dir="rtl"]')).not.toBeNull()
  })
})

/** NUMBER-PRESENTATION-001 — the compact figure keeps the exact one within reach. */
describe('the exact figure', () => {
  it('hangs on the value when the display abbreviated it', () => {
    renderWithProviders(<StatCard label="Spend" value="4.85M SAR" exact="4,850,321 SAR" testid="spend" />, { locale: 'en' })

    expect(screen.getByTestId('spend-value')).toHaveAttribute('title', '4,850,321 SAR')
  })

  it('attaches nothing when there is nothing to reveal', () => {
    renderWithProviders(<StatCard label="Spend" value="940 SAR" testid="spend" />, { locale: 'en' })

    expect(screen.getByTestId('spend-value')).not.toHaveAttribute('title')
  })
})

/**
 * UX-KPI-PRESENTATION-001 acceptance — the SAME KPI set, read in both languages.
 *
 * The separate direction tests above each hold one rule. What the requirement asks for is the
 * comparison: the same five figures, rendered twice, differing in the ONE property that is supposed
 * to differ. A card that quietly picks a different size, weight or alignment in Arabic is the defect
 * the whole consolidation exists to remove, and it is invisible to a test that only ever renders one
 * language.
 */
describe('one KPI set, both directions', () => {
  const SET = [
    { label: 'Spend', ar: 'الإنفاق', value: '32.4K SAR' },
    { label: 'Results', ar: 'النتائج', value: '1,204' },
    { label: 'CPA', ar: 'تكلفة النتيجة', value: '21 SAR' },
    { label: 'ROAS', ar: 'العائد', value: '15.36×' },
    { label: 'CTR', ar: 'معدل النقر', value: '2.4%' },
  ]

  const renderSet = (locale: 'ar' | 'en') =>
    renderWithProviders(
      <StatGrid>
        {SET.map((k, i) => (
          <StatCard key={k.label} label={locale === 'ar' ? k.ar : k.label} value={k.value} testid={`k${i}`} />
        ))}
      </StatGrid>,
      { locale },
    )

  it('gives every figure the same size, weight and alignment in Arabic as in English', () => {
    const en = renderSet('en')
    const enClasses = SET.map((_, i) => within(en.container).getByTestId(`k${i}-value`).className)
    en.unmount()

    const ar = renderSet('ar')
    const arClasses = SET.map((_, i) => within(ar.container).getByTestId(`k${i}-value`).className)

    expect(arClasses).toEqual(enClasses)
    // And every one of them is still its own isolate, in both.
    for (let i = 0; i < SET.length; i += 1) {
      expect(within(ar.container).getByTestId(`k${i}-value`).tagName.toLowerCase()).toBe('bdi')
    }
  })

  it('turns the grid, and only the grid, around', () => {
    const en = renderSet('en')
    expect(en.container.querySelector('[style*="grid-template-columns"]')).toHaveAttribute('dir', 'ltr')
    en.unmount()

    const ar = renderSet('ar')
    expect(ar.container.querySelector('[style*="grid-template-columns"]')).toHaveAttribute('dir', 'rtl')
  })

  /**
   * A surface that adds a sixth KPI cannot produce a ragged final row.
   *
   * With a fixed column count it can: five cards in a four-column grid leave one alone, and the
   * «additional KPIs» a page grows over time are exactly how that happens. This asserts the grid
   * carries NO fixed column class at any breakpoint — the property that makes the tail impossible
   * rather than merely absent today.
   */
  it('cannot be given a ragged tail by adding one more figure', () => {
    for (const count of [5, 6, 7, 8]) {
      const view = renderWithProviders(
        <StatGrid>
          {Array.from({ length: count }, (_, i) => <StatCard key={i} label={`K${i}`} value="1" />)}
        </StatGrid>,
        { locale: 'en' },
      )

      const grid = view.container.querySelector('[style*="grid-template-columns"]') as HTMLElement
      expect(grid.className, `${count} cards`).not.toMatch(/grid-cols-\d/)
      expect(grid.style.gridTemplateColumns).toContain('auto-fit')
      view.unmount()
    }
  })
})

/**
 * UX-KPI-PRESENTATION-001 §58 — every row of this card is reserved, so every card is one height.
 *
 * The card's own note claimed the `min-h` on the value row made a hinted and an unhinted card the
 * same height. It did not: the hint is a SECOND row and the movement pill sits in a THIRD, so a card
 * carrying either stood taller than one that did not. At 1440 a taller sibling stretches the shorter
 * one and it is invisible; measured at 390 on the campaigns page, the same six cards came back 115,
 * 115, 115, 115, 100, 100 — a grid whose rhythm broke on its last row.
 *
 * Asserted on the classes rather than on measurements, for the reason `MetricStrip.test.tsx` gives:
 * jsdom performs no layout, so the reservation is the only thing a unit test can actually see. The
 * measurement that found this lives in a browser.
 */
describe('a card is the same height whether or not it carries a hint or a pill', () => {
  const cardOf = (props: Parameters<typeof StatCard>[0]) => {
    const { container } = renderWithProviders(<StatCard {...props} />, { locale: 'en' })

    return container.querySelector('div[class*=rounded-2xl]') as HTMLElement
  }

  it('reserves the label row, so a card without a movement pill matches one with', () => {
    const withPill = cardOf({ label: 'CPA', value: '33 SAR', trailing: <span>2%</span> })
    const without = cardOf({ label: 'Budget', value: '250K SAR' })

    // The label line is reserved on the LABEL itself since the label, value and movement share one wrapping row
    // (label → value → movement in the DOM, CI-REPAIR PR #1071) — the first child of that row is the label.
    expect(withPill.firstElementChild?.firstElementChild?.className).toMatch(/min-h-6/)
    expect(without.firstElementChild?.firstElementChild?.className).toMatch(/min-h-6/)
  })

  it('reads label, value, then movement — a percentage never trails a cost label in the page text', () => {
    const card = cardOf({ label: 'CPA', value: '33 SAR', trailing: <span>2%</span> })

    expect(card.textContent).toBe('CPA33 SAR2%')
  })

  it('keeps the two-row geometry: the movement box is trimmed, and a trailing that renders nothing leaves no box', () => {
    // The trim is what keeps a WRAPPED movement adding what the old row added (GA4 print fit floor, CI PR #1071).
    const withPill = cardOf({ label: 'CPA', value: '33 SAR', trailing: <span>2%</span> })
    expect(withPill.firstElementChild?.lastElementChild?.className).toMatch(/-my-\[4\.5px\]/)

    const Nothing = () => null
    const empty = cardOf({ label: 'CPA', value: '33 SAR', trailing: <Nothing /> })
    expect(empty.firstElementChild?.lastElementChild?.className).toMatch(/empty:hidden/)
    expect(empty.firstElementChild?.lastElementChild?.childElementCount).toBe(0)
  })

  it('reserves the hint row, so a card without a hint matches one with', () => {
    const hinted = cardOf({ label: 'Active', value: '2', hint: '3 in total' })
    const bare = cardOf({ label: 'ROAS', value: '11.03×' })

    const hintRow = (card: HTMLElement) => [...card.children].find((c) => /min-h-\[1\.125rem\]/.test(c.className))

    expect(hintRow(hinted), 'the hinted card lost its reserved row').toBeTruthy()
    expect(hintRow(bare), 'a card without a hint reserved nothing, so it stands shorter').toBeTruthy()
  })

  /** An empty reserved row announces nothing — it is spacing, not content. */
  it('does not announce the reserved hint row when there is no hint', () => {
    const bare = cardOf({ label: 'ROAS', value: '11.03×' })
    const row = [...bare.children].find((c) => /min-h-\[1\.125rem\]/.test(c.className))

    expect(row?.getAttribute('aria-hidden')).toBe('true')
    expect(row?.textContent).toBe('')
  })

  it('still announces the hint when there is one', () => {
    const hinted = cardOf({ label: 'Active', value: '2', hint: '3 in total' })
    const row = [...hinted.children].find((c) => /min-h-\[1\.125rem\]/.test(c.className))

    expect(row?.getAttribute('aria-hidden')).not.toBe('true')
    expect(row?.textContent).toBe('3 in total')
  })
})

/**
 * Owner directive 2026-10-09 §8 — the spark row is reserved where a spark can appear, and nowhere else.
 *
 * The reservation exists for a measured reason (six cards at 174/174/174/174/132/132 on Production,
 * because one row carried sparklines and the other could not), and that reason holds exactly where a
 * grid may carry one. The eight grids that never pass a spark reserved 36 px of empty space in every
 * card of the first viewport — the dashboard's counts, the portfolio's head KPIs, the reports list.
 */
describe('the spark row is reserved only where a spark can appear', () => {
  const sparkRow = (card: HTMLElement) => card.querySelector('[aria-hidden="true"].h-9, .h-9[aria-hidden]')

  it('reserves nothing inside a grid that carries no sparks', () => {
    renderWithProviders(
      <StatGrid>
        <StatCard label="Clients" value="12" />
      </StatGrid>,
    )

    expect(sparkRow(screen.getByText('Clients').closest('div.flex.flex-col') as HTMLElement)).toBeNull()
  })

  it('still reserves the row inside a grid that said its cards may carry one', () => {
    renderWithProviders(
      <StatGrid sparks>
        <StatCard label="Spend" value="1.2K" />
      </StatGrid>,
    )

    expect(sparkRow(screen.getByText('Spend').closest('div.flex.flex-col') as HTMLElement)).not.toBeNull()
  })

  it('keeps the reservation outside any grid — the spark-bearing surfaces lay themselves out', () => {
    renderWithProviders(<StatCard label="ROAS" value="3.1×" />)

    expect(sparkRow(screen.getByText('ROAS').closest('div.flex.flex-col') as HTMLElement)).not.toBeNull()
  })
})

describe('StatCard hint as a sentence (NO-TEXT, 2026-12-19)', () => {
  it('prints a short hint as a figure, and folds a sentence into the info icon with the full text as its name', () => {
    renderWithProviders(<><StatCard testid="s" label="A" value="1" hint="1.2M → 3.4M" /><StatCard testid="t" label="B" value="2" hint="The sum of what each platform reported for the event its campaign optimised for" /></>, { locale: 'en' })
    expect(screen.getByText('1.2M → 3.4M')).toBeInTheDocument()
    expect(screen.getByTestId('t-tip')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /The sum of what each platform reported/ })).toBeInTheDocument()
    // the sentence is not printed under the figure
    expect(screen.getByTestId('t').querySelector('span.min-h-\\[1\\.125rem\\]')?.textContent ?? '').toBe('')
  })
})

/**
 * REPORT-PHONE-FIT-001 (Owner 2026-12-24, «متوافق التقرير كامل للجوال 100%»): on a phone the store headline's compact card cut
 * «المبيعات قبل الخصومات» and its figure beside the movement pill. The row wraps and the label wraps; nothing is cut to make room.
 */
describe('the compact card wraps instead of cutting', () => {
  it('lets the movement drop under the figure and the label take a second line', () => {
    renderWithProviders(
      <FitCompactProvider value>
        <StatCard label="المبيعات قبل الخصومات" value="409K USD" testid="g" delta={{ metric: 'revenue', current: 120, previous: 100 }} />
      </FitCompactProvider>,
    )
    const card = screen.getByTestId('g')
    expect(card.className).toContain('flex-wrap')
    const label = within(card).getByText('المبيعات قبل الخصومات')
    expect(label.className).toContain('break-words')
    expect(label.className).not.toContain('truncate')
    expect(label).toHaveAttribute('title', 'المبيعات قبل الخصومات')
  })
})
