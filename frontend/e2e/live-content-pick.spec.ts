import { expect, test, type Page } from '@playwright/test'

/**
 * CONTENT-PICK-LAYOUT-001 — «تحديد للإجمالي» on a live link's content tab, on a phone and on a desktop, in every browser
 * the gate runs (chromium on each pull request, firefox and webkit on the one being landed).
 *
 * The defect only a browser shows: in pick mode each tile grew to its untruncated name, so the page scrolled sideways
 * (1,259px wide in a 444px window on Production) and the tiles' figures were cut. jsdom has no layout, so the unit test
 * pins the classes and this spec pins the outcome — no sideways scroll, and the picked total opening with every figure whole.
 */
const TOKEN = 'demo-live-report-token'
/** An agency name as Production carries it: one unbroken line far wider than a phone column. */
const LONG = '24Nov 2026ــ Maamoul 17 Tamria 2 ــ Paid Partnership Abu Bilal ــ UGC Factory Promoter 1 ــ Sales'

/** The demo names are short enough to hide the defect, so the link's own answer is served with Production-length names. */
async function withLongNames(page: Page) {
  await page.route(new RegExp(`/api/v1/reports/shared/${TOKEN}/live(\\?|$)`), async (route) => {
    const response = await route.fetch()
    const body = await response.json()
    for (const row of body?.data?.ads_roster ?? []) row.name = `${row.name ?? ''} ${LONG}`
    await route.fulfill({ response, json: body })
  })
}

async function noSidewaysScroll(page: Page, where: string) {
  const [scroll, width] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth])
  expect(scroll, `${where}: the page scrolls sideways`).toBeLessThanOrEqual(width + 1)
}

for (const size of [
  { name: 'phone', width: 390, height: 844 },
  { name: 'desktop', width: 1280, height: 800 },
]) {
  test.describe(`picking content for a total — ${size.name}`, () => {
    test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: size.width, height: size.height } })

    test('pick mode keeps the grid on screen and opens the picked ads as one', async ({ page }) => {
      await withLongNames(page)
      await page.goto(`/r/${TOKEN}?view=content`)
      const pick = page.getByTestId('live-content-pick')
      await expect(pick).toBeVisible({ timeout: 30000 })
      await noSidewaysScroll(page, 'the content tab')

      await pick.click()
      await expect(pick).toHaveAttribute('aria-pressed', 'true')
      const tiles = page.locator('[data-testid="live-content-pickable"] button[data-testid="live-content-tile"]')
      await expect(tiles.first()).toBeVisible()
      expect(await tiles.count(), 'the demo link has fewer than two pickable ads, so this proves nothing').toBeGreaterThanOrEqual(2)
      await noSidewaysScroll(page, 'pick mode')

      for (const i of [0, 1]) {
        // Centred first: the sticky bar sits at the foot of the screen and must not be the thing clicked.
        await tiles.nth(i).evaluate((el) => el.scrollIntoView({ block: 'center' }))
        await tiles.nth(i).click()
      }
      await expect(page.locator('[data-testid="live-content-pickable"][data-picked="true"]')).toHaveCount(2)
      await expect(page.getByTestId('live-content-pick-bar')).toContainText('2')

      await page.getByTestId('live-content-pick-total').click()
      const group = page.getByTestId('content-group')
      await expect(group).toBeVisible()
      const totals = page.getByTestId('content-group-totals')
      await expect(totals).toBeVisible()
      // Drawn at once from the list; the grade follows once each ad's full figures are read.
      await expect(page.getByTestId('content-score')).toBeVisible({ timeout: 30000 })
      const cut = await totals.evaluate((el) => [...el.querySelectorAll('.tnum')].filter((n) => n.scrollWidth > n.clientWidth + 1).length)
      expect(cut, 'a total is cut inside its tile').toBe(0)
      await noSidewaysScroll(page, 'the picked total')

      await page.keyboard.press('Escape')
      await expect(group).toHaveCount(0)
      await expect(page.locator('[data-testid="live-content-pickable"][data-picked="true"]'), 'closing the total lost the picks').toHaveCount(2)
    })
  })
}

/** CONTENT-TOOLBAR-MOBILE-001 — the search, order and direction controls stay compact on a phone and inside the page. */
test.describe('the content toolbar on a phone', () => {
  test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 390, height: 844 } })

  test('is two compact rows, inside the screen, with every control reachable', async ({ page }) => {
    await page.goto(`/r/${TOKEN}?view=content`)
    const bar = page.getByTestId('live-content-explorer')
    await expect(bar).toBeVisible({ timeout: 30000 })
    await noSidewaysScroll(page, 'the content tab')

    const box = await bar.boundingBox()
    expect(box!.height, 'the toolbar must not stack into four rows on a phone').toBeLessThanOrEqual(120)
    expect(box!.width).toBeLessThanOrEqual(390)

    for (const id of ['live-content-search', 'live-content-direction', 'live-content-sort', 'live-content-shown']) {
      const el = page.getByTestId(id)
      await expect(el, id).toBeVisible()
      const b = await el.boundingBox()
      expect(b!.x + b!.width, `${id} runs past the screen`).toBeLessThanOrEqual(390 + 1)
    }
  })
})

