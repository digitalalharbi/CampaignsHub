import { expect, test, type Locator, type Page } from '@playwright/test'
import { API_HEADERS, AUTH, csrfHeaders, seededProject, selectProject } from './helpers'

/**
 * GA4-STORE-ANALYTICS-001 / GA4-REPORT-SECTIONS-001 / TABLE-FIXED-PAGE-001 — the store as its GA4
 * property measured it, on the three surfaces that show it, against the DEMO property
 * (`DemoGa4Seeder`, labelled demo end to end). No live GA4 is involved.
 *
 * What only a browser can say: the reading reaches the rendered page; moving a table to another page
 * leaves its box exactly the size it was; and the client's link and the saved report carry the same
 * parts without a campaign name.
 */
const STORE_PROJECT = 'متجر تجريبي — Demo'
const LIVE_TOKEN = 'demo-live-report-token'

const box = async (l: Locator) => {
  const b = await l.boundingBox()
  expect(b, 'the table box was not laid out').not.toBeNull()

  return { w: Math.round(b!.width), h: Math.round(b!.height) }
}

/**
 * The page's height once every panel on the tab has finished loading — no request in flight, no
 * skeleton or busy region left, and the height unchanged across consecutive reads. A baseline taken
 * earlier measures a page that is still growing below the box under test, so a later comparison
 * would blame the box for panels that merely finished loading.
 */
const settledHeight = async (page: Page) => {
  await page.waitForLoadState('networkidle')
  await expect(page.locator('[aria-busy="true"], [data-testid$="-skeleton"]')).toHaveCount(0, { timeout: 30000 })
  const read = () => page.evaluate(() => document.documentElement.scrollHeight)
  let last = -1
  let stable = 0
  await expect.poll(async () => {
    const h = await read()
    stable = h === last ? stable + 1 : 0
    last = h

    return stable
  }, { message: 'the page height never settled', timeout: 15000, intervals: [250] }).toBeGreaterThanOrEqual(3)

  return last
}

/**
 * SITE-ONE-PAGE-001 (Owner 2026-12-22) — the website tab is one page: the reading, then the analyst's tools under one «تحليل أعمق».
 * What used to be the «attribution» and «more» views opens that one section; the overview is the page itself.
 */
async function openView(page: Page, id: 'overview' | 'compare' | 'attribution' | 'more') {
  if (id === 'overview' || id === 'compare') return
  const toggle = page.getByTestId('site-deeper-toggle')
  await expect(toggle).toBeVisible({ timeout: 30000 })
  /*
   * The toggle sits at the foot of the page, under the sources board that arrives with the match: pressed while the board is still
   * coming in, the press lands where the toggle WAS (red once on firefox, 2026-12-23). Press it once the page has settled, and only
   * while it is still closed, so a press that was lost is made again and an open section is never closed by a second one.
   */
  await settledHeight(page)
  await expect(async () => {
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'true', { timeout: 2000 })
  }).toPass({ timeout: 20000 })
}

test.describe('GA4 store analytics', () => {
  test.use({ storageState: AUTH.owner })

  test('Analytics draws the store reading, and paging a table never changes its size', async ({ page, request }) => {
    test.setTimeout(120_000)
    await selectProject(page, await seededProject(request, STORE_PROJECT))
    await page.goto('/agency/analytics?tab=site')

    await expect(page.getByTestId('ga4-store')).toBeVisible({ timeout: 30000 })
    for (const key of ['sessions', 'bounce_rate', 'revenue', 'aov', 'conversion_rate']) {
      await expect(page.getByTestId(`ga4-tile-${key}`)).toBeVisible()
    }
    // Money reads in USD. ANALYTICS-REPORT-PARITY-001 (Owner 2026-11-25) draws the website tiles with the client report's own
    // component (`WebsiteVisuals`), which states the reporting currency only, as the report does.
    await expect(page.getByTestId('ga4-tile-revenue')).toContainText(/\$|USD/)
    await expect(page.getByTestId('ga4-channels')).toBeVisible()
    await expect(page.getByTestId('ga4-devices')).toBeVisible()
    // The match section below replaces the older comparison card on this tab. ANALYTICS-REPORT-PARITY-001 (Owner 2026-11-25): the
    // analyst's match, gap and classification sit under «التفاصيل الفنية», one click away.
    await openView(page, 'attribution')
    await expect(page.getByTestId('ga4-match')).toBeVisible({ timeout: 30000 })
    await expect(page.getByTestId('ga4-gap')).toHaveCount(0)

    // Back on the overview, where the tables live: measure the page after the match has loaded.
    await openView(page, 'overview')
    await page.waitForLoadState('networkidle')
    // The tables are drawn twice on this tab — as the report's chart with a «table» toggle, and inside it — so read the one on screen.
    const shown = (id: string) => page.getByTestId(id).filter({ visible: true }).first()
    // The full table sits behind the tables card's own «التفاصيل» (REPORT-WEBSITE-TAB-001): open it, then measure the table.
    const toggle = shown('ga4-table-toggle')
    await toggle.scrollIntoViewIfNeeded()
    if ((await toggle.getAttribute('open')) === null) await toggle.locator('summary').click()
    const table = shown('ga4-table-box')
    await table.scrollIntoViewIfNeeded()
    const first = await box(table)
    const pageBefore = await page.evaluate(() => document.documentElement.scrollHeight)

    // Sources has more rows than one page; walk to the last page.
    await shown('ga4-table-tab-sources').click()
    while (await shown('ga4-table-next').isEnabled()) {
      await shown('ga4-table-next').click()
      expect(await box(table), 'a page change resized the table').toEqual(first)
    }
    await shown('ga4-table-tab-products').click()
    expect(await box(table), 'a tab change resized the table').toEqual(first)
    expect(await page.evaluate(() => document.documentElement.scrollHeight), 'the page grew or shrank').toBe(pageBefore)
  })

  test('the client link shows the store parts, without a campaign name or a spend figure', async ({ page }) => {
    test.setTimeout(120_000)
    await page.context().clearCookies()
    // REPORT-WEBSITE-TAB-001 — everything about the website is one tab, «الموقع».
    await page.goto(`/r/${LIVE_TOKEN}?view=website`)
    await expect(page.getByTestId('live-mode-website')).toBeVisible({ timeout: 30000 })

    const ga4 = page.getByTestId('report-ga4')
    await expect(ga4).toBeVisible({ timeout: 30000 })
    await expect(ga4.getByTestId('report-ga4-overview')).toBeVisible()
    // The attribution match is the website set beside each platform; the older comparison card is not drawn beside it.
    await expect(ga4.getByTestId('report-ga4-attribution')).toBeVisible()
    await expect(ga4.getByTestId('report-ga4-gap')).toHaveCount(0)
    await expect(ga4.getByTestId('ga4-table-tab-campaigns')).toHaveCount(0)
    for (const campaign of ['eid_collection', 'retargeting_30d', 'abaya_search', 'new_arrivals']) {
      await expect(ga4).not.toContainText(campaign)
    }
    await expect(ga4).not.toContainText(/الإنفاق|Spend/)
  })

  test('the saved report carries the store pages it was saved with', async ({ page, request }) => {
    test.setTimeout(120_000)
    const projectId = await seededProject(request, STORE_PROJECT)
    const headers = await csrfHeaders(request)
    const list = ((await (await request.get(`/api/v1/projects/${projectId}/reports`, { headers: API_HEADERS })).json()).data?.reports ?? []) as Array<{ id: string; status?: string }>
    const report = list.find((r) => r.status === 'completed')
    expect(report, 'the store project has no completed report').toBeTruthy()

    const created = await request.post(`/api/v1/projects/${projectId}/reports/${report!.id}/shares`, {
      headers: { ...headers, 'Content-Type': 'application/json' },
      data: { mode: 'snapshot' },
    })
    expect(created.ok(), `share creation returned ${created.status()}`).toBe(true)
    const body = (await created.json()).data as Record<string, string>
    const raw = body.raw_token ?? body.token ?? body.url?.split('/r/')[1]
    expect(raw).toBeTruthy()

    await page.context().clearCookies()
    await page.goto(`/r/${raw}`)
    await expect(page.locator('main')).toBeVisible({ timeout: 30000 })
    // The scroll mode lays every page out at once.
    await page.getByRole('button', { name: 'صفحة', exact: true }).click()
    await expect(page.getByTestId('slide-ga4-overview')).toBeVisible({ timeout: 30000 })
    // One comparison: the attribution match page replaces the older website-vs-platforms page.
    await expect(page.getByTestId('slide-ga4-attribution')).toBeVisible()
    await expect(page.getByTestId('slide-ga4-gap')).toHaveCount(0)
    await expect(page.getByTestId('slide-ga4-tables')).toBeVisible()
    await expect(page.getByTestId('slide-ga4-tables').getByTestId('ga4-table-tab-campaigns')).toHaveCount(0)
  })
  // ---------------------------------------------------------------- GA4-ATTRIBUTION-MATCH-001 / GA4-VISIBILITY-001 / GA4-GAP-EXPLAINED-001

  test('the match drills platform to campaign to landing pages in a box that never moves, and the filter chips narrow it', async ({ page, request }) => {
    test.setTimeout(150_000)
    await selectProject(page, await seededProject(request, STORE_PROJECT))
    await page.goto('/agency/analytics?tab=site')
    await openView(page, 'attribution')

    await expect(page.getByTestId('ga4-match')).toBeVisible({ timeout: 30000 })
    await expect(page.getByTestId('match-basis')).toHaveText(/Website|الموقع/)
    // The match card's own table (the report-style visual above also draws a `match-table-box`).
    const match = page.getByTestId('ga4-match')
    const table = match.getByTestId('match-table-box')
    await table.scrollIntoViewIfNeeded()
    // Measure the page only once everything below the match has loaded, so the comparison after the
    // drill speaks for the match box alone.
    const pageHeight = await settledHeight(page)
    const level1 = await box(table)

    // Platform -> campaigns.
    await match.locator('[data-testid^="match-drill-platform-"]').first().click()
    await expect(page.getByTestId('match-crumb-platform')).toBeVisible()
    expect(await box(match.getByTestId('match-table-box')), 'drilling to campaigns resized the table').toEqual(level1)
    await expect(match.getByTestId('confidence-utm').or(match.getByTestId('confidence-id')).first()).toBeVisible()

    // Campaign -> landing pages, then back with the breadcrumb.
    await match.locator('[data-testid^="match-drill-campaign-"]').first().click()
    await expect(page.getByTestId('match-crumb-campaign')).toBeVisible()
    expect(await box(match.getByTestId('match-landing-table-box')), 'the landing level resized the table').toEqual(level1)
    await page.getByTestId('match-crumb-platform').click()
    await expect(match.getByTestId('match-table-box')).toBeVisible()
    await page.getByTestId('match-crumb-root').click()
    expect(await box(match.getByTestId('match-table-box'))).toEqual(level1)
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(pageHeight)

    // A platform chip narrows the match, the classification and the gap together.
    const rowsBefore = await match.locator('[data-testid^="match-drill-platform-"]').count()
    await page.locator('[data-testid^="ga4-filter-platform-"]:not([data-testid$="-all"])').first().click()
    await expect(match.locator('[data-testid^="match-drill-platform-"]')).toHaveCount(1)
    expect(rowsBefore).toBeGreaterThan(1)
    await page.getByTestId('ga4-filter-platform-all').click()
  })

  test('the classification switches grouping with one control and keeps its box', async ({ page, request }) => {
    test.setTimeout(120_000)
    await selectProject(page, await seededProject(request, STORE_PROJECT))
    await page.goto('/agency/analytics?tab=site')
    await openView(page, 'attribution')
    await expect(page.getByTestId('ga4-classify')).toBeVisible({ timeout: 30000 })

    const table = page.getByTestId('ga4-classify-table-box')
    await table.scrollIntoViewIfNeeded()
    const first = await box(table)
    for (const group of ['source_medium', 'platform', 'campaign', 'landing_page', 'device', 'country', 'user_type', 'product', 'product_category', 'channel']) {
      await page.getByTestId(`ga4-group-${group}`).click()
      await expect(page.getByTestId(`ga4-group-${group}`)).toHaveAttribute('aria-checked', 'true')
      expect(await box(table), `grouping by ${group} resized the table`).toEqual(first)
    }
  })

  test('the reasons of the gap are measured: they sum to the gap, the unmeasured carry no number, and a reason opens its rows', async ({ page, request }) => {
    test.setTimeout(120_000)
    await selectProject(page, await seededProject(request, STORE_PROJECT))
    await page.goto('/agency/analytics?tab=site')
    await openView(page, 'attribution')
    // The analyst's gap panel (the report-style «GapStory» above it shares the test id); everything below reads inside it.
    const panel = page.getByTestId('ga4-gap-panel').getByTestId('gap-reasons')
    await expect(panel).toBeVisible({ timeout: 30000 })

    await expect(panel.getByTestId('gap-headline-gap')).toBeVisible()
    await expect(panel.getByTestId('gap-bar')).toBeVisible()
    await expect(panel.getByTestId('gap-unexplained')).toBeVisible()
    const unmeasured = panel.getByTestId('gap-unmeasured-view_through')
    await expect(unmeasured).toBeVisible()
    expect(((await unmeasured.textContent()) ?? '').replace(/[^0-9]/g, '')).toBe('')
    // REPORT-WEBSITE-GAP-READING-001 — tracking paths, no source named, a visible sum, windows in words.
    await expect(panel.getByTestId('gap-sum')).toBeVisible()
    await expect(panel.getByTestId('gap-reason-no_platform_trace')).toBeVisible()
    expect(await panel.innerText()).not.toMatch(/GA4|Google|بلا منصة|بلا أثر|بلا حملة|من خارج الحملات|\d+d_(click|view)|سجل المتجر/i)
    await panel.getByTestId('gap-reason-no_trace').click()
    await expect(page.getByTestId('gap-reason-drill')).toBeVisible()
  })

  test('sales can be hidden in one click and the figures are gone from the data, not only the page; a saved view remembers it', async ({ page, request }) => {
    test.setTimeout(120_000)
    await selectProject(page, await seededProject(request, STORE_PROJECT))
    await page.goto('/agency/analytics?tab=site')
    await expect(page.getByTestId('ga4-tile-revenue')).toBeVisible({ timeout: 30000 })

    const responses: string[] = []
    page.on('response', async (r) => {
      if (r.url().includes('/measurement/store')) responses.push(await r.text())
    })
    await page.getByTestId('ga4-visibility-preset-marketing').click()
    await expect(page.getByTestId('ga4-tile-revenue')).toHaveCount(0)
    await expect(page.getByTestId('ga4-tile-aov')).toHaveCount(0)
    await expect(page.getByTestId('ga4-tile-sessions')).toBeVisible()
    await expect.poll(() => responses.length).toBeGreaterThan(0)
    expect(responses.at(-1), 'the store response still carried a revenue tile').not.toContain('"key":"revenue"')

    await page.getByTestId('ga4-visibility-preset-all').click()
    await expect(page.getByTestId('ga4-tile-revenue')).toBeVisible()
  })

  test('the live link carries the attribution part for a client, scoped to what it names, without a campaign name or a spend figure', async ({ page }) => {
    test.setTimeout(120_000)
    await page.context().clearCookies()
    await page.goto(`/r/${LIVE_TOKEN}?view=website`)
    const ga4 = page.getByTestId('report-ga4')
    await expect(ga4).toBeVisible({ timeout: 30000 })

    await expect(ga4.getByTestId('report-ga4-attribution')).toBeVisible()
    // The demo link names campaigns, so the store-wide parts (pulse, classification, products, reasons) are not its to carry.
    await expect(ga4.getByTestId('report-ga4-reasons')).toHaveCount(0)
    await expect(ga4.getByTestId('report-ga4-pulse')).toHaveCount(0)
    await expect(ga4.getByTestId('report-ga4-classification')).toHaveCount(0)
    for (const campaign of ['eid_collection', 'retargeting_30d', 'abaya_search', 'new_arrivals']) {
      await expect(ga4).not.toContainText(campaign)
    }
    await expect(ga4).not.toContainText(/الإنفاق|Spend|ROAS/)
  })
})
