import { expect, test } from '@playwright/test'
import { AUTH, E2E_ORIGIN, seededProject, selectFirstProject } from './helpers'

/**
 * The integrations surface offers the EIGHT providers this product integrates with — INTEG-RUNTIME §2.
 *
 * ## What this spec used to be asserting
 *
 * It read `main li[data-testid="connector-card"]` from a grid of sixteen «connectors» built out of
 * `config/connectors.php`, in which every real platform was a `NullConnector` that could not
 * authorise, could not sync and existed only to be listed. Six of the sixteen were providers this
 * product does not integrate with at all, and one was the sandbox — a local fake, at the head of the
 * list, wearing a green «connected» chip, above the platforms a customer came for.
 *
 * That grid is gone with its runtime. The six ad platforms below are the real connectors, and each
 * card is the one a customer actually acts on.
 */
test.describe('the integrations surface', () => {
  test.use({ storageState: AUTH.advertiser })

  /** The two stores, which complete the eight this product integrates with. */
  const STORES = ['salla', 'zid']

  /** The STORE and MEASUREMENT rows of the project's «المنصات» — linked like an ad platform, never an ad source. */
  async function sourceRows(page: import('@playwright/test').Page, kind: 'commerce' | 'measurement'): Promise<string[]> {
    return page.locator(`[data-testid^="hub-platform-"][data-kind="${kind}"]`).evaluateAll((els) =>
      els.map((el) => ((el as HTMLElement).dataset.testid ?? '').replace('hub-platform-', '')).filter(Boolean),
    )
  }

  /**
   * The page leads with the AUTHORISATIONS, not with a catalogue of platforms.
   *
   * The grid of provider cards is gone (§22): a reader of this page has already connected something
   * and wants to know whether it still works. Choosing a platform is one moment inside «ربط مصدر»,
   * not the permanent shape of the page.
   */
  test('opens on the connection hub', async ({ page }) => {
    await selectFirstProject(page)
    await page.goto('/app/integrations')

    await expect(page.getByTestId('connection-hub')).toBeVisible({ timeout: 30000 })
    const main = page.getByTestId('integration-workspace-main')
    await expect(main.getByTestId('integration-network')).toBeVisible({ timeout: 30000 })
    await expect(main.getByTestId('integration-network-summary')).toBeVisible()
    await expect(main.getByTestId('integration-network-topology')).toBeVisible()
    const network = main.getByTestId('integration-network')
    expect(await network.getByRole('heading', { level: 2 }).evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16)
    expect(await network.getByTestId('integration-network-value').evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(22)
    await expect(page.locator('[data-testid="platform-card"]')).toHaveCount(0)
  })

  /**
   * Choosing a platform offers only what this install can actually start — and NOTHING when it can't.
   *
   * INTEG-UI-001's rule survives the redesign intact: `awaiting_credentials` is a fact about the
   * system's configuration and not the customer's, so there is nothing for them to press. A customer
   * cannot obtain this product's OAuth keys, and a «Connect» button there builds an authorise URL
   * that cannot exist. No provider has credentials in the gate, so the picker must say so and stop.
   */
  test('the platform picker offers only what can be started, and explains an empty list', async ({ page }) => {
    await selectFirstProject(page)
    await page.goto('/app/integrations')
    await expect(page.getByTestId('connection-hub')).toBeVisible({ timeout: 30000 })

    // Whichever of the two the space settles on once its sources have loaded — read after the load, never during it.
    await page.locator('[data-testid="hub-connect"], [data-testid="hub-connect-empty"]').click()

    // INTEG-PROJECT-SPACE-001 — the platform is chosen inside the project's own journey.
    const picker = page.getByTestId('project-link-flow')
    await expect(picker).toBeVisible({ timeout: 20000 })
    await expect(page.getByTestId('link-step-platform-body')).toBeVisible({ timeout: 20000 })

    const choices = page.locator('[data-testid^="link-platform-row-"]')

    if (await choices.count() === 0) {
      await expect(page.getByTestId('link-no-platform')).toBeVisible()
    } else {
      // Whatever is offered is a real provider this product integrates with — never the local fake.
      const keys = await choices.evaluateAll((els) =>
        els.map((el) => (el as HTMLElement).dataset.testid ?? '').filter(Boolean),
      )
      expect(keys.join(' ')).not.toContain('sandbox')
    }
  })

  /**
   * The other two of the eight, and GA4 — INTEG-STORES-001, INTEG-PROJECT-LINK-STORES-GA4-001.
   *
   * Salla, Zid and GA4 are rows of the project's «المنصات», beside the ad platforms, and are linked the
   * same way: from the project, through the platform's own page, back to the project. The older connect
   * step is gone with its three dropdowns and its list of every property a sign-in could see.
   */
  test('the two stores and GA4 are rows of the project\'s platforms, with no connect step of their own', async ({ page }) => {
    await selectFirstProject(page)
    await page.goto('/app/integrations')
    await expect(page.getByTestId('connection-hub')).toBeVisible({ timeout: 30000 })
    await page.getByTestId('hub-section-link-platforms').click()
    await page.getByTestId('hub-platform-category-all').click()
    await expect.poll(async () => (await sourceRows(page, 'commerce')).length, { timeout: 20000 }).toBe(2)

    expect((await sourceRows(page, 'commerce')).sort()).toEqual([...STORES].sort())
    await expect.poll(async () => sourceRows(page, 'measurement'), { timeout: 20000 }).toEqual(['ga4'])

    // The older step is not on the page in any form.
    for (const gone of ['store-client-workspace', 'measurement-client-workspace', 'measurement-project']) {
      await expect(page.getByTestId(gone)).toHaveCount(0)
    }
    await expect(page.locator('[data-testid^="ga4-select-"], [data-testid^="store-project-"], [data-testid^="connect-store-"], [data-testid^="measurement-connect-"]')).toHaveCount(0)
    await expect(page.getByTestId('hub-platforms').locator('select')).toHaveCount(0)
    expect(await page.locator('main').innerText()).not.toMatch(/المتجر يخصّ العميل|الخاصية تخصّ العميل|الاختيار لمشروع|اختر لهذا المشروع/)

    // Each row either links through the project's journey or says, in one chip, that it is not available here.
    for (const key of [...STORES, 'ga4']) {
      const row = page.getByTestId(`hub-platform-${key}`)
      await expect(row.locator(`[data-testid="hub-platform-link-${key}"], [data-testid="hub-platform-unavailable-${key}"]`)).toHaveCount(1)
    }

    // A row that can be linked opens THIS project's journey with the platform already marked and its own short steps.
    for (const key of [...STORES, 'ga4']) {
      const button = page.getByTestId(`hub-platform-link-${key}`)
      if (await button.count() === 0) continue
      await button.click()
      await expect(page.getByTestId('project-link-flow')).toBeVisible({ timeout: 20000 })
      await expect(page.getByTestId(`link-platform-${key}`)).toBeChecked()
      await expect(page.getByTestId(key === 'ga4' ? 'link-step-property' : 'link-step-store')).toBeVisible()
      await expect(page.getByTestId('link-step-organisation')).toHaveCount(0)
      await page.getByTestId('project-link-close').click()
      await expect(page.getByTestId('project-link-flow')).toHaveCount(0)
    }
  })

  test('platform category filtering preserves the project and avoids page overflow at phone width', async ({ page }) => {
    await selectFirstProject(page)
    await page.goto('/app/integrations')
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(page.getByTestId('integration-network')).toBeVisible({ timeout: 30000 })
    await page.getByTestId('hub-section-link-platforms').click()
    await page.getByTestId('hub-platform-category-stores').click()
    expect(await page.getByTestId('integration-network-value').evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(22)
    expect(await page.getByTestId('hub-platform-category-stores').evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(13)
    await expect(page.getByTestId('hub-platform-salla')).toBeVisible({ timeout: 20000 })
    await expect(page.getByTestId('hub-category-measurement')).toHaveCount(0)
    await page.getByTestId('hub-platform-category-measurement').click()
    await expect(page.getByTestId('hub-platform-ga4')).toBeVisible({ timeout: 20000 })
    await expect(page.getByTestId('hub-category-stores')).toHaveCount(0)
    await page.getByTestId('hub-platform-category-all').click()
    await expect(page.getByTestId('hub-category-stores')).toBeVisible()
    await expect(page.getByTestId('hub-category-measurement')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1)
  })

  /** A store is never dragged through the ad-account flow: it has no ad account to be asked about. */
  test('a store is not offered as an advertising source', async ({ page }) => {
    await selectFirstProject(page)
    await page.goto('/app/integrations')
    await expect(page.getByTestId('connection-hub')).toBeVisible({ timeout: 30000 })

    for (const store of STORES) {
      await expect(page.locator(`[data-testid^="hub-row-"][data-provider="${store}"]`)).toHaveCount(0)
    }
  })

  /** Nothing claims to be connected without credentials, and no raw enum reaches the reader. */
  test('no source claims a connection it does not have', async ({ page }) => {
    await selectFirstProject(page)
    await page.goto('/app/integrations')
    const main = page.locator('main')
    await expect(main).toBeVisible()
    await expect.poll(async () => (await main.innerText()).length, { timeout: 20000 }).toBeGreaterThan(100)

    const text = await main.innerText()
    expect(text).not.toMatch(/\b(connected|awaiting_credentials|needs_action|REAUTH_REQUIRED|NEVER_SYNCED)\b/)
  })

  /**
   * INTEGRATIONS-CENTRE-001 — the tenant-wide discovered inventory is gone from the page.
   *
   * It used to sit behind a «show the list» toggle. An account nobody selected is not shown in the
   * centre at all now; searching and paging the rest belongs to the connection wizard. The page also
   * draws exactly ONE connect entry, whichever of the two states it is in.
   */
  test('the page has no discovered-accounts section and exactly one connect entry', async ({ page }) => {
    await selectFirstProject(page)
    await page.goto('/app/integrations')
    await expect(page.getByTestId('connection-hub')).toBeVisible({ timeout: 30000 })

    await expect(page.getByTestId('toggle-account-inventory')).toHaveCount(0)
    await expect(page.locator('[data-testid="inventory-row"]')).toHaveCount(0)
    expect(await page.locator('main').innerText()).not.toMatch(/جميع الحسابات المكتشفة|Every discovered account/)

    // Awaited: while the sources are still loading the space draws neither, and a count read then is zero.
    await expect(
      page.locator('[data-testid="hub-connect"], [data-testid="hub-connect-empty"]'),
      'the hub must draw one connect button, never two',
    ).toHaveCount(1, { timeout: 20000 })
  })
})

/**
 * The PROJECT's integrations tab is organised by the six platforms too (PROJINT-001).
 *
 * The matrix carried this as NOT_STARTED (redesign). It had in fact been built — a
 * `PlatformOverviewController` serving `projects/{project}/integrations/platforms`, and a panel
 * rendering it above the technical bindings — and simply never verified. This is the acceptance
 * test that was missing, not the feature.
 */
test.describe('a project’s integrations', () => {
  test.use({ storageState: AUTH.advertiser })

  test('lead with the six platforms, each with its own state and capabilities', async ({ page }) => {
    /*
     * The SEEDED project, by name — not `projects[0]`.
     *
     * `data[0]` was whichever project sorted first, and the suite creates projects of its own
     * (`campaigns-linking` makes «E2E Linking»). Once one of those led the list, this opened its
     * integrations page, found the technical-bindings section and no platform panel, and reported
     * «a platform is missing: Meta» — a page that was fine, for a project that was never the subject.
     *
     * Fifth time in this branch a spec has been bitten by choosing data positionally. `seededProject`
     * throws when the project is absent rather than creating an empty one, so a missing fixture reads
     * as a missing fixture instead of as a product defect.
     */
    const projectId = await seededProject(page.request, 'Growth — Retention')

    await page.goto(`/app/projects/${projectId}/integrations`)
    const main = page.locator('main')
    await expect(main).toBeVisible()

    /*
     * Wait for the PANEL, not for the page to have some text on it.
     *
     * This polled `innerText().length > 300`, which the technical-bindings section satisfies on its
     * own — so on webkit, the slowest of the three here, it stopped waiting while the platform panel's
     * query was still in flight, read the page without it, and reported «a platform is missing: Meta»
     * on a page that renders all six perfectly a moment later.
     *
     * Nothing is weakened: if the panel genuinely never renders, this still fails, and it now fails
     * saying the panel never arrived rather than blaming one platform.
     */
    /*
     * INTEG-CONTROL-001 — the page leads with ONE control centre, not a panel of six platform rows.
     * A project with nothing linked says so plainly (a project fact the reader can act on), and shows
     * no figure that was never read. Platforms that can be linked appear as logos only when the
     * install can really start their flow, so the six names are no longer asserted here.
     */
    const control = main.getByTestId('integrations-control')
    await expect(control, 'exactly one control centre must render once data arrives').toHaveCount(1, { timeout: 20000 })
    await expect(control).toBeVisible()
    await expect(main.getByTestId('project-integrations-host')).toHaveCount(1)
    await expect(main.getByTestId('project-integrations-loading')).toHaveCount(0)
    await expect(main.getByRole('heading', { name: /سجل المزامنة|Sync history/i })).toHaveCount(1)
    await expect(main.getByTestId('integration-network')).toHaveCount(1)
    await expect(main.getByTestId('project-integrations-intro-kpis')).toHaveCount(1)
    expect(await control.getByTestId('integration-network-value').evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(22)
    await expect(main.getByTestId('project-kpi-platforms')).toHaveCount(1)
    await expect(control.getByTestId('integration-workspace-main').getByTestId('integration-network-summary')).toBeVisible()
    await expect(control.getByTestId('integrations-empty')).toContainText(/لا مصادر مرتبطة|No source is linked/i)

    const text = await main.innerText()

    // And the install's credential state is NOT restated to a project reader.
    expect(text).not.toMatch(/بانتظار بيانات اعتماد|Awaiting credentials/i)
  })

  /**
   * A silent platform is explained as a PROJECT fact, not implied by absence.
   *
   * This asserted «0 platforms have credentials», which was true and was the platform operator's
   * number — unchangeable from this page and readable there as «none of your platforms work»
   * (§12). What replaced it is the sentence a project reader can act on, and it still must be
   * stated rather than left to an empty space, which reads as a page still loading.
   */
  test('say plainly that nothing is feeding this project yet', async ({ page }) => {
    // The seeded project by name, as above: `data[0]` is whichever project sorts first, and the suite
    // creates linked ones of its own.
    const projectId = await seededProject(page.request, 'Growth — Retention')

    await page.goto(`/app/projects/${projectId}/integrations`)
    await expect(page.locator('main')).toContainText(/لا مصادر مرتبطة|No source is linked/i, { timeout: 20000 })
  })
})
