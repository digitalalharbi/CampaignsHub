import { expect, test } from '@playwright/test'
import { API_HEADERS, AUTH, selectProject } from './helpers'

/**
 * TYPOGRAPHY-PRODUCT-POLISH-001 → REPORTS-BY-CLIENT-001 (Owner 2026-12-24) — the report list a phone can read.
 *
 * The list was a table on a desktop and cards on a phone. It is now one card per report at every width, with the report's links
 * stated on it: no table, no select list, and no sideways scroll at 390px. What this catches that a unit test cannot: the layout is
 * CSS, so it is only true if the built stylesheet says so at that width.
 */
test.use({ storageState: AUTH.advertiser })

test('the report list is the same cards on a phone and on a desktop, with no table and no sideways scroll', async ({ page }) => {
  /*
   * Open a project that HAS reports. The app opens the advertiser's default project, and a spec that
   * creates a project for this advertiser moves that default to one with no reports — the list was
   * then correctly empty and this check failed on a fact about another spec (Firefox CI, #755).
   */
  const projects = ((await (await page.request.get('/api/v1/projects', { headers: API_HEADERS })).json()).data ?? []) as Array<{ id: string }>
  let withReports: string | null = null
  for (const p of projects) {
    const r = await page.request.get(`/api/v1/projects/${p.id}/reports`, { headers: API_HEADERS })
    if (r.ok() && ((await r.json()).data?.reports ?? []).length > 0) { withReports = p.id; break }
  }
  expect(withReports, 'the advertiser has no project with a saved report to list').not.toBeNull()
  await selectProject(page, withReports!)

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/app/reports')

  await expect(page.locator('main')).toBeVisible({ timeout: 20000 })

  await expect
    .poll(async () => await page.locator('[data-testid="report-card"]:visible').count(), { timeout: 20000 })
    .toBeGreaterThan(0)
  expect(await page.locator('main table:visible').count(), 'the list is cards, not a table').toBe(0)
  expect(await page.locator('main select:visible').count(), 'no list to pick from on the reports page').toBe(0)

  const overflow = await page.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow, 'the reports page scrolls sideways on a phone').toBeLessThanOrEqual(0)

  // The same cards on a desktop.
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect.poll(async () => await page.locator('[data-testid="report-card"]:visible').count(), { timeout: 20000 }).toBeGreaterThan(0)
  expect(await page.locator('main table:visible').count()).toBe(0)
})
