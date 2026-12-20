import { expect, test } from '@playwright/test'
import { AUTH, openFilters, switchToEnglish } from './helpers'

/**
 * VIZ-CLIENT-001 — a client's analytics tab served a full daily series and drew none of it.
 *
 * The unit tests hold the currency contract; this holds the drawing, because recharts renders
 * nothing in jsdom and a chart asserted there passes whether or not it drew.
 *
 * It also pins the agreement the browser caught and no test could: the money chart's presence and
 * the money CARDS' presence are the same decision. A page that prints «96.1K SAR» in a card while
 * withholding a money line as «this spans currencies» contradicts itself, and that is exactly what
 * reading `money_blended` by its name rather than by its service produced.
 */
test.use({ storageState: AUTH.owner })

async function openAnalytics(page: import('@playwright/test').Page) {
  await page.goto('/agency/clients')
  await switchToEnglish(page)
  /*
   * NOV-FIT-001 (builder D) — the roster now holds only the clients that fit the screen, a page at a time, so a client
   * created by an earlier spec in the same gate can push Demo Store to page two (CI shard 1, PR #1071). The roster's own
   * search finds it wherever it sorts; the client opened, and everything asserted about its analytics, is unchanged.
   */
  const search = page.getByTestId('clients-search')
  await search.waitFor({ state: 'attached', timeout: 30000 })
  await openFilters(page, 'clients') // on a phone the search sits behind the «Filters» toggle
  await search.fill('Demo Store')
  await page.getByRole('link', { name: /Demo Store/ }).first().click()
  // The client's own tab, inside the page. The rail on a desktop strip also holds a button named «Analytics» now (the analytics category,
  // NAV-ANALYTICS-001), which the unscoped query would press first — it opens the flyout and leaves the client where it was.
  await page.locator('main').getByRole('button', { name: 'Analytics', exact: true }).click()
}

test('the daily series is drawn, and the money chart agrees with the money cards', async ({ page }) => {
  await openAnalytics(page)

  const money = page.getByTestId('client-money-trend')
  const withheld = page.getByTestId('client-money-trend-withheld')
  await expect(money.or(withheld)).toBeVisible({ timeout: 30000 })

  /*
    The agreement. A money KPI card and a withheld money chart on the same screen is a page arguing
    with itself, and it is the defect this spec exists for.
  */
  const spendCard = page.getByText(/^Spend ر\.س$/).first()
  if (await spendCard.count() > 0) {
    await expect(money).toBeVisible()
    await expect(withheld).toHaveCount(0)
  }
  await page.getByTestId('client-trend-counts').click()
  await expect(page.getByTestId('client-count-trend')).toBeVisible()
  await expect(money).toHaveCount(0)
})

test('the count trend draws results, clicks and impressions on one shared axis', async ({ page }) => {
  await openAnalytics(page)

  await page.getByTestId('client-trend-counts').click()
  const chart = page.getByTestId('client-count-trend')
  await expect(chart).toBeVisible({ timeout: 30000 })

  // CHART-SHARED-AXIS-001 (Owner 2026-12-09): one axis, the larger metric above. The axis turns
  // logarithmic when the series differ by orders of magnitude, so the result line is not a flat mark
  // along the bottom that reads as «this was zero».
  await expect(chart.locator('.recharts-yAxis')).toHaveCount(1)
  expect(await chart.locator('.recharts-line').count()).toBe(3)
})

test('the objective mix is a divided bar with translated labels, not the stored keys', async ({ page }) => {
  await openAnalytics(page)

  const mix = page.getByTestId('client-objective-mix-bar')
  await expect(mix).toBeVisible({ timeout: 30000 })

  const legend = page.getByTestId('client-objective-mix-legend')
  // `sales` and `app_installs` were printed raw. The product has had a canonical label since the
  // campaigns module; this was the one surface not using it.
  await expect(legend).not.toContainText('app_installs')
  await expect(legend).not.toContainText(/\bsales\b/)
})

for (const width of [1440, 768, 390]) {
  test(`the drawn analytics tab never scrolls the page sideways at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await openAnalytics(page)
    await expect(page.getByTestId('client-analytics-period-button')).toBeVisible({ timeout: 30000 })
    await page.getByTestId('client-trend-counts').click()
    await expect(page.getByTestId('client-count-trend')).toBeVisible({ timeout: 30000 })

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow).toBeLessThanOrEqual(1)
  })
}


test('client categories reveal their own sections, not every section at once', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openAnalytics(page)
  const nav = page.getByTestId('client-tabs')
  await expect(nav.getByTestId('client-category-performance')).toHaveAttribute('aria-pressed', 'true')
  await expect(nav.getByTestId('client-tab-analytics')).toBeVisible()
  await expect(nav.getByTestId('client-tab-requests')).toHaveCount(0)
  await nav.getByTestId('client-category-operations').click()
  await expect(nav.getByTestId('client-tab-requests')).toBeVisible()
  await expect(nav.getByTestId('client-tab-analytics')).toHaveCount(0)
  await nav.getByTestId('client-category-administration').click()
  await expect(nav.getByTestId('client-tab-settings')).toBeVisible()
  await nav.getByTestId('client-category-performance').click()
  await nav.getByTestId('client-tab-analytics').click()
  await expect(page.getByTestId('client-analytics-period-button')).toBeVisible({ timeout: 30000 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1)
})
