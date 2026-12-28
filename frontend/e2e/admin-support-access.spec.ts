import { expect, test } from '@playwright/test'
import { csrfHeaders, signIn, switchToEnglish } from './helpers'

/**
 * SUPERADMIN-SUPPORT-ACCESS-001 — «الدخول للدعم» end to end, against the real API.
 *
 * Signs in FRESH rather than using the shared admin storage state: a support visit is held in the server session, and the stored
 * admin session is shared by every admin spec running in parallel — entering support there would put all of them in it.
 */
test.describe('support access', () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  test('enters a workspace read-only with a banner, and returns to the console', async ({ page }) => {
    // A fresh sign-in, a language switch, a visit and a return: the 30s default is the budget for the WHOLE test, and the
    // sign-in alone can spend most of it on a cold CI run. Both earlier failures were that budget, not the feature.
    test.setTimeout(120_000)
    await signIn(page, 'admin@campaignshub.io', 'password')
    // signIn() returns on the click; navigating before the sign-in lands aborts it and leaves the page on /login — what
    // every earlier run of this spec showed, on all three browsers. Wait until the app has moved us on.
    await expect(page).toHaveURL((url) => !/\/login/.test(url.pathname), { timeout: 30_000 })
    await page.goto('/admin/workspaces')
    await switchToEnglish(page)
    await expect(page.getByTestId('tenant-list')).toBeVisible({ timeout: 30_000 })

    // The list is 25 a page, by name, and other specs open workspaces that sort before «Demo Agency»: find it by name first.
    await page.getByRole('textbox', { name: 'Search workspaces' }).fill('Demo Agency')
    await page.getByRole('textbox', { name: 'Search workspaces' }).press('Enter')
    // The search is a new query: the list is swapped for skeletons and drawn again. A click that lands in that swap opens
    // nothing (seen on Firefox), so wait for the searched list, and press again until the dialog is up.
    await expect(page).toHaveURL(/[?&]q=Demo/)
    await expect(page.getByTestId('support-enter-demo-agency')).toBeVisible({ timeout: 30_000 })
    await expect(async () => {
      await page.getByTestId('support-enter-demo-agency').click({ timeout: 5_000 })
      await expect(page.getByTestId('support-access-form')).toBeVisible({ timeout: 3_000 })
    }).toPass({ timeout: 30_000 })
    await page.getByTestId('support-reason').fill('E2E: checking support access')
    await page.getByTestId('support-password').fill('password')
    await page.getByTestId('support-start').click()

    await expect(page).toHaveURL(/\/agency/)
    const banner = page.getByTestId('support-banner')
    await expect(banner).toBeVisible()
    await expect(banner).toContainText(/Demo Agency/)

    // Read-only, decided by the server whatever the page offers.
    // The page's own cookie session, through the API helper every spec uses for unsafe calls.
    const request = page.context().request
    const headers = await csrfHeaders(request)
    const response = await request.post('/api/v1/projects', { headers, data: { name: 'E2E injected' } })
    const refused = { status: response.status(), code: (await response.json()).code }
    expect(refused).toEqual({ status: 403, code: 'support_read_only' })

    await page.getByTestId('support-exit').click()
    await expect(page).toHaveURL(/\/admin\/workspaces/)
    await expect(page.getByTestId('support-banner')).toHaveCount(0)
  })
})
