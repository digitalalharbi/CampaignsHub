import { expect, test } from '@playwright/test'
import { AUTH, seededProject, selectProject, openCampaign } from './helpers'

/**
 * CAMPAIGN-SETTINGS-OWNER-001 (Owner 2026-11-29) — the campaign's «الإعدادات» tab no longer carries the write-control registry, its
 * events or the sync log. The two cases that read the registry there (CAMPAIGN-MGMT-SURFACE-001, Arabic and English) described a panel
 * the Owner removed; what holds now is that the registry is drawn nowhere on the campaign page, in either language, whatever tab is open.
 */
const SEEDED_PROJECT = 'Growth — Acquisition'
const SEEDED_CAMPAIGN = 'Always-On — Sales'

test.use({ storageState: AUTH.advertiser })

test('the campaign page no longer draws the write-control registry, on any tab', async ({ page }) => {
  const projectId = await seededProject(page.request, SEEDED_PROJECT)
  await selectProject(page, projectId)
  await openCampaign(page, projectId, SEEDED_CAMPAIGN)
  await expect(page).toHaveURL(/\/campaigns\/[^/]+\/[^/]+$/)
  await expect(page.locator('main')).toBeVisible()
  await expect(page.getByTestId('campaign-write-control')).toHaveCount(0)

  const settings = page.getByRole('tab', { name: /Settings|الإعدادات/ })
  if (await settings.count()) {
    await settings.first().click()
    await expect(page).toHaveURL(/[?&]tab=settings/)
    await expect(page.locator('main')).toBeVisible()
  }
  await expect(page.getByTestId('campaign-write-control')).toHaveCount(0)
  await expect(page.locator('[data-testid^="write-cap-status-"]')).toHaveCount(0)
})
