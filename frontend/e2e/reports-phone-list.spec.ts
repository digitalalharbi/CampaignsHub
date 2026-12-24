import { expect, test } from '@playwright/test'
import { API_HEADERS, AUTH, selectProject } from './helpers'

/**
 * TYPOGRAPHY-PRODUCT-POLISH-001 → REPORTS-BY-CLIENT-001 (Owner 2026-12-24) — the report list a phone can read.
 *
 * One table at every width (Owner 21:36: «جدول … وليست مربعات»). On a phone its rows stack (`.stack-rows`), so nothing scrolls
 * sideways, and there is no select list. What this catches that a unit test cannot: the stacking is CSS, so it is only true if the
 * built stylesheet says so at that width.
 */
test.use({ storageState: AUTH.advertiser })

test('the report table stacks its rows on a phone and keeps its columns on a desktop, with no sideways scroll', async ({ page }) => {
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
  expect(await page.locator('main select:visible').count(), 'no list to pick from on the reports page').toBe(0)
  // Stacked: the column heads are not laid out on a phone.
  expect(await page.locator('[data-testid="reports-library"] thead:visible').count(), 'the column heads are laid out on a phone').toBe(0)

  const overflow = await page.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow, 'the reports page scrolls sideways on a phone').toBeLessThanOrEqual(0)

  // The same table on a desktop, with its column heads.
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect.poll(async () => await page.locator('[data-testid="reports-library"] thead:visible').count(), { timeout: 20000 }).toBe(1)
  expect(await page.locator('[data-testid="report-card"]:visible').count()).toBeGreaterThan(0)
})
