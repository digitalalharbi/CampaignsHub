import { expect, test } from '@playwright/test'

/**
 * LIVEREP-001 — the client's live report, driven as a client drives it.
 *
 * No session: these tests never sign in, because the whole point of the surface is that a client with
 * a link and no account can open it. `test.use({ storageState: … })` is deliberately absent — if a
 * cookie were leaking in, every assertion here would pass for the wrong reason.
 *
 * The demo link is seeded with a fixed token (`DemoReportsSeeder::DEMO_LIVE_TOKEN`) and only exists in
 * local/testing/demo. That is what makes «works before any credentials are connected» testable at all.
 */
const TOKEN = 'demo-live-report-token'
const URL = `/reports/share/${TOKEN}`

test.use({ storageState: { cookies: [], origins: [] } })

test.describe('a client opens their live report', () => {
  test('the figures render, from real seeded metrics', async ({ page }) => {
    await page.goto(`${URL}?view=dashboard`)

    const report = page.getByTestId('live-report')
    await expect(report).toBeVisible({ timeout: 20000 })

    // A real figure, not a zero and not a placeholder: the seeded store has spend in every window.
    const spend = report.locator('.tnum').first()
    await expect(spend).not.toHaveText(/^0$|^—$/)
    await expect(spend).toContainText(/SAR|ر\.س/)
  })

  // REPORT-FOOTER-FRESHNESS-001 (#938) — one time, at the end: no sync clock above the figures, none beside the refresh button.
  test('states one update time, in the footer, and no per-platform sync clock', async ({ page }) => {
    await page.goto(`${URL}?view=dashboard`)
    await expect(page.getByTestId('live-report')).toBeVisible({ timeout: 20000 })
    await expect(page.getByTestId('report-footer')).toBeVisible()
    await expect(page.getByTestId('report-footer-meta')).toContainText(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/)
    await expect(page.getByTestId('data-freshness')).toHaveCount(0)
    await expect(page.getByTestId('live-computed-at')).toHaveCount(0)
  })

  // LIVE-PLATFORM-CARD-ALIGN-001 — every card's colour bar sits on its top edge and every figure on one line, whichever card is selected.
  test('the platform cards line up, the selected one included', async ({ page }) => {
    await page.goto(URL)
    await expect(page.getByTestId('exec-platform-card-all')).toBeVisible({ timeout: 20000 })

    const offsets = await page.getByTestId('exec-platform-cards').locator('[role="tab"]').evaluateAll((cards) => cards.map((card) => {
      const box = card.getBoundingClientRect()

      return [card.children[0].getBoundingClientRect().top - box.top, card.querySelector('.tnum')!.getBoundingClientRect().top - box.top].map(Math.round)
    }))

    expect(offsets.length).toBeGreaterThan(1)
    offsets.forEach((offset) => expect(offset).toEqual(offsets[0]))
    expect(offsets[0][0]).toBeLessThanOrEqual(1)
  })

  /**
   * The requirement in the brief, stated as a test: filters update the data **without reloading**.
   *
   * Proved by pinning a value on `window` before the click and asserting it survives. A reload wipes
   * it; a re-render does not. Asserting only that the numbers changed would pass just as happily if
   * the page had navigated, which is the thing being ruled out.
   */
  test('changing the period updates the figures without reloading the page', async ({ page }) => {
    await page.goto(`${URL}?view=dashboard`)
    await expect(page.getByTestId('live-report')).toBeVisible({ timeout: 20000 })

    /*
     * The KPI block, not «whatever `.tnum` comes first in the document».
     *
     * CLIENT-FACING-PRESENTATION-001 moved the objective split above the platform and campaign
     * charts, and the first `.tnum` on the page moved with it — onto a cost that can legitimately
     * read the same in both windows, or «—» in both. The test then failed for a layout change while
     * claiming the filter was dead.
     *
     * The claim is «the figures update», so it is asserted on the figures: the executive KPI cards,
     * which are the headline numbers by definition and are what a reader watches when they change
     * the period.
     */
    const headline = page.getByTestId('live-kpis').locator('.tnum').first()

    const before = await headline.innerText()
    await page.evaluate(() => { (window as unknown as { __kept: string }).__kept = 'survived' })

    await page.getByTestId('live-range-picker-button').click()
    await page.getByTestId('live-range-picker-preset-yesterday').click()
    await page.getByTestId('live-range-picker-apply').click()

    await expect
      .poll(async () => headline.innerText(), { timeout: 20000 })
      .not.toBe(before)

    expect(
      await page.evaluate(() => (window as unknown as { __kept?: string }).__kept),
      'the page reloaded instead of re-rendering — the filter is not live',
    ).toBe('survived')
  })

  test('narrowing to one platform changes the figures', async ({ page }) => {
    await page.goto(`${URL}?view=dashboard`)
    await expect(page.getByTestId('live-report')).toBeVisible({ timeout: 20000 })

    // The headline figures, for the same reason as the period test above: the composition changed,
    // and «the first `.tnum` in the document» is not what «the figures» means.
    const headline = page.getByTestId('live-kpis').locator('.tnum').first()

    const all = await headline.innerText()
    await page.getByTestId('live-platform-meta').click()

    await expect.poll(async () => headline.innerText(), { timeout: 20000 }).not.toBe(all)
  })

  /**
   * CLIENT-DIAGNOSTIC-SEPARATION-001 — the client is told what is MISSING, not when we last synced.
   *
   * This asserted the opposite: that a per-platform freshness block is always visible, showing each
   * platform and when its data was last read. That was the right rule for an operator surface and
   * the wrong one here. «ميتا: 18 أغسطس 23:59» is a fact about our plumbing — a client cannot act on
   * it, cannot ask anyone to move it, and cannot tell from it whether the figures above are wrong.
   * The owner found exactly that on their own live link.
   *
   * What a client must still be told survives, in their vocabulary: a platform absent from these
   * figures, because a total that silently omits one is worse than any diagnostic. So the block is
   * now CONDITIONAL — present when something is excluded, absent when nothing is — and the test is
   * about which sentence appears rather than about the block always being there.
   *
   * A block that always renders «everything is current» is one a reader learns to skip, including
   * on the day it says something else.
   */
  test('the page names a platform missing from the figures, and says nothing when none is', async ({ page }) => {
    await page.goto(`${URL}?view=dashboard`)
    await expect(page.getByTestId('live-report')).toBeVisible({ timeout: 20000 })

    const notice = page.getByTestId('live-freshness')

    if (await notice.count() === 0) {
      // Every platform reported: the honest output is nothing at all.
      return
    }

    /*
     * When it IS shown, it names the platform rather than its key.
     *
     * An earlier version of this test read `/meta/i`, which the page satisfied by rendering the
     * column value `meta` under a `capitalize` class — passing while showing a client a database
     * identifier dressed up to look like a brand.
     */
    const text = await notice.innerText()

    expect(text, `the notice shows a raw key:\n${text}`).not.toMatch(/[a-z]+_[a-z]+/)

    // And it speaks about THEIR figures, not about our sync.
    expect(text).toMatch(/لا تشمل|do not include/)
    expect(text, 'the client was shown our sync clock').not.toMatch(/آخر مزامنة|Last sync|بيانات الاعتماد/)
  })

  /**
   * REPORT-SECTION-SURFACES-001 — Direct against Blended is not a client concept by default.
   *
   * It lives only inside advanced segmentation, which is off for a client-facing report unless an
   * operator enables it. The headline stays the truthful overall figures, and neither the payload nor
   * the page carries the split.
   */
  test('the client’s link carries no direct-against-blended split by default', async ({ page }) => {
    const live = page.waitForResponse((r) => /\/reports\/shared\/[^/]+\/live(\?|$)/.test(r.url()) && r.ok())
    await page.goto(`${URL}?view=dashboard`)
    const payload = (await (await live).json()).data
    await expect(page.getByTestId('live-kpis')).toBeVisible({ timeout: 20000 })

    expect(payload.objective_performance, 'the split travelled to the client').toBeUndefined()
    expect(payload.report_sections).not.toContain('advanced_segmentation')
    await expect(page.getByTestId('live-objective-split')).toHaveCount(0)
  })

  test('the link is marked as demo data rather than passing seeded figures off as real', async ({ page }) => {
    await page.goto(`${URL}?view=dashboard`)
    await expect(page.getByText('Demo').first()).toBeVisible({ timeout: 20000 })
  })
})

/**
 * A tampered URL gets the link's own data — never an error, and never somebody else's numbers.
 *
 * This is the browser-level companion to `LiveReportShareTest`: the backend proves the intersection,
 * this proves the page still renders normally when somebody edits the query string, because a client
 * who breaks their own link by fiddling should see their report, not a stack trace.
 */
test.describe('the link cannot be talked into showing more', () => {
  test('a made-up campaign id in the URL still renders the client\'s own report', async ({ page }) => {
    await page.goto(`${URL}?campaigns[]=00000000-0000-0000-0000-000000000000`)

    await expect(page.getByTestId('live-report')).toBeVisible({ timeout: 20000 })
    // The summary opens on results (CLIENT-REPORT-FRAMING-001): a real figure, not a placeholder.
    await expect(page.getByTestId('live-kpis').locator('.tnum').first()).toContainText(/\d/)
  })

  test('an unknown token is refused', async ({ page }) => {
    await page.goto('/reports/share/not-a-real-token')

    await expect(page.getByTestId('live-report')).toHaveCount(0)
    await expect(page.locator('body')).toContainText(/تعذّر|الرابط غير صالح/)
  })
})

/**
 * CLIENT-FACING-PRESENTATION-001 — the last block of the composition, in a real browser.
 *
 * The unit tests hold the derivation against fixtures. What they cannot hold is the claim this
 * requirement is actually about: that a NUMBER SITS UNDER ITS OWN HEADER, in a real layout engine, in
 * both writing directions. Every drift this requirement exists to fix was invisible to jsdom — a
 * `text-end` on a numeric column reads as the LEFT edge under RTL, and a test asserting the class
 * would have passed on the broken build.
 *
 * ## One page load, deliberately
 *
 * The public link is rationed at sixty requests a minute per IP, and every test in this file spends
 * from that one bucket — three more page loads here took the FILE over it, and the failure surfaced
 * as «تعذّر فتح التقرير — Too many requests» in a neighbouring spec rather than in this one. So the
 * second direction is measured by flipping `dir` on the live document instead of reloading: the claim
 * is about the writing direction, not about the language, and a real engine relays out for it.
 */
test.describe('what the report says needs attention', () => {
  test('the budget figures sit under their own labels, in both directions', async ({ page }) => {
    await page.goto(`${URL}?view=dashboard`)

    const attention = page.getByTestId('live-attention')
    await expect(attention, 'the budget block never rendered').toBeVisible({ timeout: 20000 })

    /*
     * BUDGET-PLATFORM-LIFETIME-001 (#1450) draws this block as one card per platform — it was a table, and this test kept asking
     * for the table. The claim is the same one in the new drawing: a figure sits under its OWN label, sharing its starting edge,
     * in both writing directions, and no card leaves the block.
     */
    await expect(attention.locator('[data-testid="live-budget-platforms"] > li').first(), 'the budget block drew no platform card').toBeVisible()
    const drift = () =>
      attention.evaluate((el) => {
        const rtl = getComputedStyle(el).direction === 'rtl'
        const box = el.getBoundingClientRect()
        const cards = [...el.querySelectorAll('[data-testid="live-budget-platforms"] > li')]
        const pairs = cards.flatMap((card) => [...card.querySelectorAll('dl > div')])
        const rect = (pair: Element, tag: string) => (pair.querySelector(tag) as HTMLElement).getBoundingClientRect()

        return {
          pairs: pairs.length,
          edge: Math.max(0, ...pairs.map((pair) => Math.abs(rtl ? rect(pair, 'dt').right - rect(pair, 'dd').right : rect(pair, 'dt').left - rect(pair, 'dd').left))),
          stacked: pairs.every((pair) => rect(pair, 'dt').bottom <= rect(pair, 'dd').top + 1),
          outside: cards.filter((card) => card.getBoundingClientRect().left < box.left - 1 || card.getBoundingClientRect().right > box.right + 1).length,
        }
      })

    const rtl = await drift()
    expect(rtl.pairs, 'the cards rendered no labelled figure').toBeGreaterThan(1)
    // A figure whose starting edge is more than a pixel off its label's is a figure that drifted.
    expect(rtl.edge, 'rtl: a figure is not under its label').toBeLessThanOrEqual(1)
    expect(rtl.stacked, 'rtl: a figure is not below its label').toBe(true)
    expect(rtl.outside, 'rtl: a card leaves the block').toBe(0)

    await page.evaluate(() => document.documentElement.setAttribute('dir', 'ltr'))
    const ltr = await drift()
    expect(ltr.edge, 'ltr: a figure is not under its label').toBeLessThanOrEqual(1)
    expect(ltr.stacked, 'ltr: a figure is not below its label').toBe(true)
    expect(ltr.outside, 'ltr: a card leaves the block').toBe(0)

    /*
     * «Nothing needs you» is a RESULT, and the section says it rather than rendering empty. The
     * seeded pacing decides which branch runs, so the invariant is asserted rather than the branch: a
     * reader always leaves this block knowing whether anything is off plan.
     */
    const said = await page.getByTestId('live-attention-findings').evaluate((el) => ({
      clear: !!el.querySelector('[data-testid="live-attention-clear"]'),
      items: el.querySelectorAll('[data-testid^="live-attention-"]').length,
    }))

    expect(said.clear || said.items > 0, 'the section rendered with nothing to say').toBe(true)
  })
})

/**
 * CLIENT-FACING-PRESENTATION-001 — the client's six questions, in order, at both widths the row names,
 * in both directions and both themes. The client is on a phone more often than not, and in whichever
 * language and theme they arrived in; the agency reviewing the link is at a desk.
 *
 * Two claims per combination. The page does not scroll sideways — a chart's width is what pushed it
 * sideways once. And the blocks that answer the six questions appear in the order the row makes the
 * requirement: what was spent and achieved (the KPI board), at what cost really (the objective split,
 * where the link offers it), where (the platform block), the budget status, and only then what
 * needs attention. Asserted as RELATIVE order among the blocks present, because the split is withheld
 * where direct and blended agree and a literal list would fail on a link that has nothing to split.
 */
const SIX_QUESTIONS = [
  // CLIENT-REPORT-FRAMING-001 — the summary opens on the platforms summary, results before anything else.
  'exec-platform-cards',
  'live-kpis',
  'live-objective-split',
  'live-platform-comparison',
  // The summary's own blocks: where the results came from, the platforms side by side, measurement
  // coverage, then the optimisation steps. No spend block: the client's summary states no money spent.
  'exec-results-split',
  'exec-platforms',
  'exec-health',
  'live-attention',
  'exec-actions',
] as const

/** Both live products: the seeded detailed link, and the same link minted as an executive summary. */
const LIVE_FORMS = [
  { form: 'detailed', url: URL, mode: 'summary' },
  { form: 'summary', url: '/reports/share/demo-live-summary-token', mode: 'summary' },
] as const

test.describe('the live report holds together at both widths, in both directions and themes', () => {
  for (const { form, url, mode } of LIVE_FORMS) {
  for (const width of [375, 1440] as const) {
    for (const locale of ['ar', 'en'] as const) {
      for (const theme of ['light', 'dark'] as const) {
        test(`${form} · ${width}px · ${locale} · ${theme}: no sideways scroll, six questions in order`, async ({ page }) => {
          await page.addInitScript(([l, t]) => {
            window.localStorage.setItem('campaign-hub-locale', l)
            window.localStorage.setItem('campaign-hub-theme', t)
          }, [locale, theme] as const)
          await page.setViewportSize({ width, height: width === 375 ? 812 : 900 })
          await page.goto(url)

          /*
           * Thirty seconds, measured rather than guessed. Sixteen combinations open the same link
           * back to back and each open recomputes the live payload; on webkit the sixteenth
           * rendered the share page's shell — title, download links — with the live block still
           * pending at twenty seconds and nothing failed on the page. The claim here is the order and
           * the overflow once the report is up, not how fast a loaded server answers.
           */
          await expect(page.getByTestId('live-report')).toBeVisible({ timeout: 30000 })
          /* The product under test, not assumed: the form decides which view opens. */
          await expect(page.getByTestId('live-report')).toHaveAttribute('data-mode', mode)
          await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr')
          await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
          // Measure once the charts have laid out — a chart's width is what pushed this page sideways.
          await page.waitForLoadState('networkidle')

          expect(
            await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1),
            `${locale}/${theme} scrolls sideways at ${width}px`,
          ).toBe(false)

          /* The blocks present, in DOM order — then that order must be the six questions' order. */
          const present = await page.evaluate((ids) => {
            const nodes = Array.from(document.querySelectorAll<HTMLElement>('[data-testid]'))
              .filter((el) => (ids as readonly string[]).includes(el.dataset.testid ?? ''))
            return nodes.map((el) => el.dataset.testid as string)
          }, SIX_QUESTIONS)

          expect(present, 'the KPI board is not on the page').toContain('live-kpis')
          expect(present.length, 'only one of the six-question blocks rendered — nothing to order').toBeGreaterThan(2)
          const ranks = present.map((id) => (SIX_QUESTIONS as readonly string[]).indexOf(id))
          expect(ranks, `blocks out of the six-question order: ${present.join(' → ')}`).toEqual([...ranks].sort((a, b) => a - b))
        })
      }
    }
  }
  }
})

/**
 * LIVE-CROSS-PLATFORM-001 — the table that answers «which platform did better».
 *
 * Driven through the real link rather than a fixture. The columns and their refusals are pinned in
 * `platformComparison.test.tsx` against a rendered component; what this adds is that the section is
 * on the page a client actually opens — the demo link's form is `detailed`, which is the form the
 * table was originally hidden from.
 */
test.describe('the live dashboard compares its platforms', () => {
  test('a row per reporting platform, with the figures the page already shows', async ({ page }) => {
    await page.goto(`${URL}?view=dashboard`)

    const table = page.getByTestId('live-platform-comparison')
    await expect(table).toBeVisible({ timeout: 20000 })

    const rows = table.locator('tbody tr')
    await expect(rows.first()).toBeVisible()
    expect(await rows.count()).toBeGreaterThan(0)

    /*
     * No «Infinity», and no «NaN». Those are what a cost per result becomes when a platform reported
     * no results or a withheld spend, and they are the failure this table is written to refuse — a
     * client's report is the last place a division by zero should surface.
     */
    const text = (await table.innerText()).toLowerCase()
    expect(text).not.toContain('infinity')
    expect(text).not.toContain('nan')
    expect(text).not.toContain('∞')
  })
})
