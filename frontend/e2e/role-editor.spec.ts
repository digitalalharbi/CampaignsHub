import { expect, test } from '@playwright/test'
import { AUTH } from './helpers'

/**
 * ROLE-CONTROL-FULL-001 — the owner makes a role, opens it page by page, shows the clients, hides one analytics view
 * and saves; the role reads back exactly that after a reload. At a phone's width the editor fits the screen.
 */
test.use({ storageState: AUTH.owner })

test('a new role is set page by page and reads back what was saved', async ({ page }) => {
  const name = `دور ${Date.now()}`
  await page.goto('/agency/team?view=roles')
  await expect(page.getByTestId('roles-list')).toBeVisible({ timeout: 30_000 })

  await page.getByTestId('category-new').click()
  await page.getByTestId('category-name').fill(name)
  await page.getByTestId('category-save').click()

  const editor = page.getByTestId('role-editor')
  await expect(editor).toBeVisible({ timeout: 15_000 })
  await expect(editor.getByTestId('role-name')).toHaveValue(name)
  const slug = await editor.getAttribute('data-role')
  expect(slug).toBeTruthy()

  await editor.getByTestId('role-level-clients.view-view').click()
  await editor.getByTestId('role-level-analytics.view-view').click()
  await editor.getByTestId('role-page-/analytics?tab=store').click()
  await expect(editor.getByTestId('role-page-/analytics?tab=store')).toHaveAttribute('aria-pressed', 'false')

  const saved = page.waitForResponse((r) => r.url().includes(`/api/v1/settings/access/categories/${slug}`) && r.request().method() === 'PUT')
  await editor.getByTestId('role-save').click()
  expect((await saved).status()).toBe(200)

  await page.reload()
  await page.getByTestId(`category-open-${slug}`).click()
  const again = page.getByTestId('role-editor')
  await expect(again).toHaveAttribute('data-role', slug!)
  await expect(again.getByTestId('role-line-clients.view')).toHaveAttribute('data-level', 'view')
  await expect(again.getByTestId('role-line-analytics.view')).toHaveAttribute('data-level', 'view')
  await expect(again.getByTestId('role-page-/analytics?tab=store')).toHaveAttribute('aria-pressed', 'false')
  await expect(again.getByTestId('role-page-/analytics?tab=site')).toHaveAttribute('aria-pressed', 'true')
})

test('the role editor fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/agency/team?view=roles')
  await expect(page.getByTestId('roles-list')).toBeVisible({ timeout: 30_000 })
  await page.getByTestId('category-edit-project-manager').click()
  await expect(page.getByTestId('role-groups')).toBeVisible()
  const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(sideways).toBeLessThanOrEqual(0)
  const cut = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="role-level-"]')]
    .filter((e) => { const r = e.getBoundingClientRect(); return r.right > window.innerWidth + 1 || r.left < -1 }).length)
  expect(cut).toBe(0)
})
