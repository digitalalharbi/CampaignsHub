import { expect, test } from '@playwright/test'
import { AUTH } from './helpers'

/**
 * ANALYTICS-FIVE-TABS-001 (Owner 2026-11-29: «الجودة والمصادر ومقارنة احذفها») — the analytics board has the /r/ report's five sections
 * and nothing else. «الجودة والمصادر» (data quality, attribution reconciliation, the live source view) and «مقارنة» are gone, so the
 * specs that walked them (analytics-normalization, attribution-reconciliation, live-operating-view and the two «مقارنة» cases of
 * analytics-report-logic) were retired with them. What stays true, and is held here: an address somebody already holds for a removed
 * section opens «الملخص» instead of a blank page, and no removed section is offered.
 */
// STORE-SECTION-001 (Owner 2026-12-13) — «المتجر» is its own section beside «الموقع».
const SECTIONS = ['الملخص', 'لوحة الأداء', 'المنصات', 'المحتوى', 'الموقع', 'المتجر']

test.describe('the retired analytics sections', () => {
  test.use({ storageState: AUTH.advertiser })

  for (const tab of ['quality', 'live', 's_compare', 's_quality']) {
    test(`an old ?tab=${tab} address opens «الملخص»`, async ({ page }) => {
      await page.goto(`/app/analytics?tab=${tab}`)
      const bar = page.getByTestId('analytics-tabs')
      await expect(bar).toBeVisible({ timeout: 30_000 })
      await expect(bar.getByRole('button', { pressed: true })).toHaveText(/الملخص|Summary/)
      for (const gone of ['الجودة والمصادر', 'مقارنة', 'Quality & sources', 'Compare']) {
        await expect(bar.getByRole('button', { name: gone, exact: true })).toHaveCount(0)
      }
      await expect(page.getByTestId('live-operating-view')).toHaveCount(0)
      await expect(page.getByTestId('compare-board')).toHaveCount(0)
    })
  }

  test('the board offers exactly the sections of the report, the store included', async ({ page }) => {
    await page.goto('/app/analytics')
    const bar = page.getByTestId('analytics-tabs')
    await expect(bar).toBeVisible({ timeout: 30_000 })
    await expect(bar.getByRole('button')).toHaveText(SECTIONS.map((s) => new RegExp(s)))
  })
})
