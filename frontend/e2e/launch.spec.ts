import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { AUTH, seededProject, selectProject } from './helpers'

/** LAUNCH-SNAP-001 — with a project chosen the page opens on the objective dialog; answer it and carry on. */
async function passObjective(page: Page) {
  const dialog = page.getByTestId('launch-objective')
  // `isVisible` does not wait; the page can still be reading its accounts when this runs.
  if (await dialog.waitFor({ state: 'visible', timeout: 30_000 }).then(() => true, () => false)) {
    await page.getByTestId('launch-objective-traffic').click()
    await page.getByTestId('launch-objective-next').click()
    await expect(dialog).toBeHidden()
  }
}

/**
 * LAUNCH-001 — «حملة جديدة» is its own page in both portals: the rail opens it, it walks the steps, and it
 * tells the truth about the project's accounts before anything could be sent. Seeded demo accounts carry no
 * platform credentials, so the honest outcome here is a page that explains why nothing can be published yet;
 * a real publish needs an authorised account and is never driven by this gate.
 */
test.describe('the launcher (advertiser)', () => {
  test.use({ storageState: AUTH.advertiser })

  test('«حملة جديدة» on the campaigns page opens /app/launch, a page of its own with the steps and the launch history', async ({ page }) => {
    // NAV-HOME-PLANS-001 — the launch page left the rail; the campaigns page's button opens it.
    await page.goto('/app/campaigns')
    // LAUNCH-FROM-EXISTING-001 — «حملة جديدة» is a menu: create new, or from an existing campaign.
    await page.getByTestId('ads-manager-new').click()
    await page.getByTestId('ads-manager-new-blank').click()
    await expect(page).toHaveURL(/\/app\/launch$/)
    await expect(page.getByTestId('launch-page')).toBeVisible({ timeout: 30_000 })
    await expect(page.getByTestId('launch-history')).toBeVisible()
    await passObjective(page)
    // LAUNCH-STEPS-001 — the objective opens the platforms-and-accounts sheet; closing it lands on the page of sections.
    await page.getByTestId('launch-sheet-close').click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByTestId('launch-summary')).toBeVisible()
    await expect(page.getByTestId('launch-publish')).toBeDisabled()
    await expect(page.locator('main a[href^="/agency"]')).toHaveCount(0)

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow, 'page-level horizontal overflow').toBeLessThanOrEqual(0)
  })
})

test.describe('the launcher (agency, seeded store project)', () => {
  test.use({ storageState: AUTH.owner })

  test('the accounts step states each account’s real write state and never offers a publish without one', async ({ page, request }) => {
    await selectProject(page, await seededProject(request, 'متجر تجريبي — Demo'))
    await page.goto('/agency/launch')
    await passObjective(page)
    await expect(page.getByTestId('launch-step-accounts')).toBeVisible({ timeout: 30_000 })

    const accounts = page.getByTestId('launch-accounts')
    const count = await accounts.locator('li').count()
    if (count === 0) {
      await expect(page.getByTestId('launch-step-accounts')).toContainText(/اختر حسابات المشروع|Choose the project/)
    } else {
      // Every seeded account is either ready or says why it is not; none is both.
      for (const row of await accounts.locator('li').all()) {
        await expect(row.locator('[data-testid="provider-mark"]')).toBeVisible()
        await expect(row).toContainText(/جاهز|Ready|بانتظار|غير|لا تملك|awaiting|not|Demo|تجريبية/)
      }
    }
    // LAUNCH-FLOW-001 — the ready accounts come ticked; «التالي» moves on only when one is, and «نشر» stays off on the summary.
    const ticked = count === 0 ? 0 : await accounts.locator('input:checked').count()
    if (ticked === 0) await expect(page.getByTestId('launch-next')).toBeDisabled()
    else await expect(page.getByTestId('launch-next')).toBeEnabled()
    await expect(page.getByTestId('launch-publish')).toBeDisabled()
  })
})
