import { expect, test } from '@playwright/test'
import { AUTH } from './helpers'
import { RAIL_PAINT_TIMEOUT } from './railWalkTimeout'

/**
 * NAV-ANALYTICS-001 (Owner, 2026-12-20) — «التحليلات» is a category of its own above «الحملات»; its six views open as a flyout beside the
 * rail on hover. The two things worth a browser: pressing the category goes to the summary, and opening the flyout moves NOTHING — the
 * rail keeps its size and the page does not shift or grow sideways.
 */
test.describe('the analytics category in the rail', () => {
  test.use({ storageState: AUTH.owner })

  const box = async (page: import('@playwright/test').Page) => page.evaluate(() => {
    const rail = document.querySelector('aside')!.getBoundingClientRect()
    const main = document.querySelector('main')!.getBoundingClientRect()

    return { railW: Math.round(rail.width), railH: Math.round(rail.height), mainX: Math.round(main.x), mainW: Math.round(main.width), scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth }
  })

  test('sits above the campaigns, opens its views beside the rail without moving anything, and goes to the summary when pressed', async ({ page }) => {
    await page.goto('/agency/clients')
    await expect(page.getByRole('navigation').first()).toBeVisible({ timeout: RAIL_PAINT_TIMEOUT })
    await page.getByTestId('rail-toggle').click()
    await expect(page.getByTestId('rail-toggle')).toHaveAttribute('aria-expanded', 'true')

    const trigger = page.getByTestId('nav-group-analytics')
    const campaigns = page.getByTestId('nav-group-campaigns')
    await expect(trigger).toBeVisible()
    const [a, b] = await Promise.all([trigger.boundingBox(), campaigns.boundingBox()])
    expect(a!.y, 'the analytics row sits directly above the campaigns row').toBeLessThan(b!.y)

    const panel = page.getByTestId('nav-flyout-analytics')
    await expect(panel).toBeHidden()
    // The rail animates open (its width eases to the final size): measure only once it has stopped, or the flyout would be blamed for the easing.
    let last = -1
    for (let i = 0; i < 24; i++) {
      const w = (await box(page)).railW
      if (w === last) break
      last = w
      await page.waitForTimeout(250)
    }
    const before = await box(page)

    await trigger.hover()
    await expect(panel).toBeVisible()
    await expect(panel.getByRole('link')).toHaveText(['الملخص', 'لوحة الأداء', 'المنصات', 'المحتوى', 'الموقع', 'المتجر'])

    // Nothing moved or grew: the panel floats over the page.
    expect(await box(page)).toEqual(before)
    expect(before.scrollW, 'the page never scrolls sideways').toBeLessThanOrEqual(before.clientW)

    // It opens BESIDE the row, not over it.
    const [row, flyout] = await Promise.all([trigger.boundingBox(), panel.boundingBox()])
    const overlaps = flyout!.x < row!.x + row!.width - 1 && flyout!.x + flyout!.width > row!.x + 1
    expect(overlaps, 'the flyout does not cover its own row').toBe(false)

    // A view is one press away, and the address is the analytics page's own section.
    await panel.getByRole('link', { name: 'المتجر' }).click()
    await expect(page).toHaveURL(/\/agency\/analytics\?.*tab=store/)

    // Pressing the category itself goes to the summary.
    await page.getByTestId('nav-group-analytics').click()
    await expect(page).toHaveURL(/\/agency\/analytics(\?(?!.*tab=).*)?$/)
    await expect(page.getByTestId('nav-group-analytics')).toHaveAttribute('aria-current', 'page')
  })
})
