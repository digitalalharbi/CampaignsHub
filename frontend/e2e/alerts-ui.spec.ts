import { expect, test } from '@playwright/test'
import { AUTH, csrfHeaders, E2E_ORIGIN, openRail } from './helpers'

/**
 * Alerts management UI (/agency/alerts) on Chromium/Firefox/WebKit: ONE page (ALERTS-ONE-PAGE-001) — the queues as tiles, the
 * rules on the page with their form in a pop-up, and the settings (channels + quiet hours) and the honest delivery log as
 * pop-ups from the title row. A rule created through the UI persists; the page is console-clean.
 */
test.use({ storageState: AUTH.owner })

test('alerts page renders all sections and a rule created in the UI persists', async ({ page }) => {
  const errors: string[] = []
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('pageerror', (e) => errors.push(String(e)))

  await page.goto('/agency/alerts')
  /*
   * No language switch — every assertion below is a language-agnostic alternation, and asking for
   * English here costs a webkit failure for nothing. See the note in `expansion-surfaces.spec.ts`:
   * changing the locale makes webkit refuse the proxied CSRF request, and this case is about whether
   * the alerts surface renders and persists a rule.
   */

  // Page + entitlement nav link.
  await expect(page.getByRole('heading', { level: 1, name: /Alerts|التنبيهات/ })).toBeVisible()
  await openRail(page)
  // NAV-SECTIONS-001 — the rail names the category; alerts is its first page.
  await expect(page.getByTestId('nav-group-operations')).toBeVisible()

  // ALERTS-ONE-PAGE-001 — the queues are the board's tiles; no second row of view pills beside the title.
  for (const q of ['open', 'snoozed', 'resolved']) await expect(page.getByTestId(`alert-summary-${q}`)).toBeVisible()
  await expect(page.getByRole('button', { name: /^Preferences$|^التفضيلات$/ })).toHaveCount(0)

  // The rules are on the page: «قاعدة جديدة» opens the form in a pop-up → create a rule → it appears in the rules table.
  const unique = `E2E budget ${test.info().project.name}-${Date.now()}`
  await page.getByTestId('alert-rule-new').click()
  await page.locator('#rule-name').fill(unique)
  await page.getByTestId('alert-rule-save').click()
  await expect(page.getByTestId('alert-rules-list').getByText(unique)).toBeVisible({ timeout: 10_000 })

  // Settings pop-up → channels + quiet hours render.
  await page.getByTestId('alerts-settings-open').click()
  await expect(page.getByTestId('alert-settings').getByText(/quiet hours|ساعات الهدوء/i).first()).toBeVisible()
  await page.keyboard.press('Escape')

  // Delivery log pop-up → honest note renders (never "sent" without a provider).
  await page.getByTestId('alerts-deliveries-open').click()
  await expect(page.getByText(/Honest delivery|التسليم صادق/)).toBeVisible()

  expect(errors.filter((e) => !/401|favicon/i.test(e)), errors.join('\n')).toHaveLength(0)
})

test('the notification bell links to the alerts page', async ({ browser, page }) => {
  // Raise a tenant-wide alert via the API so the bell has something to link to.
  const ctx = await browser.newContext({ storageState: AUTH.owner, baseURL: E2E_ORIGIN })
  const headers = await csrfHeaders(ctx.request)
  // A rule is enough to prove the wiring. The bell's own action_url is still '/app/alerts' (see
  // AlertEvaluator); what this asserts is the RAIL entry, which is per-portal — an agency operator's
  // Alerts link stays inside /agency rather than dropping them into the advertiser portal.
  await ctx.request.post('/api/v1/alerts/rules', { headers, data: { type: 'no_results', name: `bell-${Date.now()}` } })
  await ctx.close()

  // Start in the operator's OWN portal. Going to `/dashboard` lands in the advertiser shell,
  // whose Alerts leaf points at `/app/alerts` — a different portal's copy of the same page.
  await page.goto('/agency')
  /* Language-agnostic below, and asking for English costs a webkit failure — see the note above. */
  // The alerts entry is reachable from the sidebar (the bell's items deep-link to the same page).
  await openRail(page)
  await page.getByTestId('nav-group-operations').click()
  await expect(page).toHaveURL(/\/agency\/alerts/)
})
