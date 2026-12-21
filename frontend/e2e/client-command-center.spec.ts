import { expect, test } from '@playwright/test'
import { submitVerifiedRequest, switchToEnglish, signIn, choose } from './helpers'

/**
 * Full Client Command Center journey: guest submits a request → owner converts → opens the client → updates
 * classification → verifies persistence across reload → opens Analytics → creates a Client Report → grants +
 * removes Team access → opens Files + Activity → updates Settings → marks a notification read. Runs on
 * Chromium/Firefox/WebKit. API-level Fail-Closed (cross-tenant, no-access denial, last-owner,
 * internal-not-shareable) is covered more reliably by backend feature tests; this proves the UI journey.
 */
test.use({ storageState: { cookies: [], origins: [] } })

/**
 * Pick a value from a taxonomy-fed custom combobox (SelectField/SearchableSelect): open it via its label,
 * then click the option by its visible name. These are no longer native <select>s (forms adoption), so they
 * are driven the way a user does — click to open, click the option.
 */
async function pickCombobox(page: import('@playwright/test').Page, labelRe: RegExp, optionRe: RegExp) {
  await page.getByLabel(labelRe).click()
  await page.getByRole('option', { name: optionRe }).click()
}

/**
 * A command-center tab, addressed inside `main` — never anywhere on the page.
 *
 * These tabs used to be reached unscoped, which worked only for as long as no navigation entry
 * happened to share a label with one of them. SIMPLIFY-002 renamed the agency rail's groups for the
 * job they do, and «الإعدادات / Settings» now names both a rail group and a tab: the unscoped
 * locator matched two elements and strict mode refused to guess. Scoping states what the test always
 * meant — the tab on the page, not the menu beside it — and stops the next rename from breaking it.
 */
const tab = (page: import('@playwright/test').Page, name: RegExp) =>
  page.getByRole('main').getByRole('button', { name })

test('owner drives a converted client through every command-center tab', async ({ page }, testInfo) => {
  const company = `CC Co ${testInfo.project.name}-${Date.now()}`

  // 1) Guest submits a VERIFIED request (OTP), returns the reference.
  const reference = await submitVerifiedRequest(page, {
    name: 'CC Client', email: `cc.${Date.now()}@example.com`,
    phone: `+96650${String(Date.now()).slice(-7)}`, company, objective: 'Full command center journey.',
  })

  // 2) Owner logs in and opens the request.
  await page.goto('/login')
  await signIn(page, 'agency@campaignshub.io', 'password')
  await expect(page).not.toHaveURL(/\/login/)

  await page.goto('/app/requests')
  await switchToEnglish(page)
  await page.getByPlaceholder(/Search|بحث/).fill(reference!)
  await page.getByPlaceholder(/Search|بحث/).press('Enter')
  await page.getByRole('link', { name: reference! }).click()
  await page.getByRole('button', { name: /^Convert$|^تحويل$/ }).click()
  await page.getByRole('link', { name: /View client|عرض العميل/ }).click()
  await expect(page).toHaveURL(/\/agency\/clients\/[0-9A-Za-z-]+/)
  await expect(page.getByRole('heading', { name: company })).toBeVisible()

  // 2) Update classification → Save.
  await page.getByRole('button', { name: /Edit classification|تعديل التصنيف/ }).click()
  await pickCombobox(page, /^Status$|^الحالة$/, /Needs attention|يحتاج انتباه/i)
  await pickCombobox(page, /Industry|النشاط/, /E-?commerce|التجارة الإلكترونية/i)
  await page.getByRole('button', { name: /^Save$|^حفظ$/ }).click()
  // Badge reflects the new status.
  await expect(page.getByText(/Needs Attention|يحتاج متابعة/).first()).toBeVisible()

  // 3) Persistence across a full reload.
  await page.reload()
  await switchToEnglish(page)
  await expect(page.getByText(/Needs Attention|يحتاج متابعة/).first()).toBeVisible()

  // 4) Analytics tab renders (fresh client → honest "no data" state, source-of-truth still exposed).
  await tab(page, /^Analytics$|^التحليلات$/).click()
  await expect(page.getByText(/No performance data|source of truth|لا توجد بيانات|مصدر البيانات/i).first()).toBeVisible()

  // 5) Reports tab → the SAME report builder and live-link builder the Reports page uses (CLIENT-REPORTS-UNIFIED-001).
  //    A brand-new client has no connected ad account, so creating a saved report is the Reports page's own account-gated flow
  //    (covered by report-builder.ts); here the tab must open the real builder with the Live/Snapshot choice and the live-link builder.
  // The client's sections are grouped by the work they serve (#1869): each tab sits under its category.
  await page.getByTestId('client-category-reporting').click()
  await tab(page, /^Reports$|^التقارير$/).click()
  await page.getByTestId('client-reports-new').click()
  const builder = page.getByRole('dialog')
  await expect(builder).toBeVisible()
  await builder.getByLabel(/Report name|اسم التقرير/).fill('Monthly CC')
  await expect(builder.getByTestId('rb-mode-snapshot')).toHaveAttribute('aria-pressed', 'true')
  await builder.getByTestId('rb-mode-live').click()
  await expect(builder.getByTestId('rb-mode-live')).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await page.getByTestId('client-reports-live').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // 6) Agency-team tab (renamed from «الفريق» / Team in #1220-era copy: it is the agency's own people, not the client's) → grant
  //    access to a same-tenant user, then remove.
  await page.getByTestId('client-category-administration').click()
  await tab(page, /^Agency team$|^فريق الوكالة$/).click()
  await choose(page.getByLabel(/^Member$|^العضو$/), { index: 1 }) // first assignable user
  await page.getByRole('button', { name: /^Add$|^إضافة$/ }).click()
  await expect(page.getByLabel(/Remove|إزالة/).first()).toBeVisible()
  await page.getByLabel(/Remove|إزالة/).first().click()

  // 7) Files + Activity render (Activity has the real conversion/classification events).
  await page.getByTestId('client-category-operations').click()
  await tab(page, /^Files$|^الملفات$/).click()
  await page.getByTestId('client-category-administration').click()
  await tab(page, /^Activity$|^النشاط$/).click()
  await expect(page.getByText(/classification|converted|created/i).first()).toBeVisible()

  // 8) Settings → change display name → Save.
  await tab(page, /^Settings$|^الإعدادات$/).click()
  await page.getByLabel(/Display name|اسم العرض/).fill(`${company} (edited)`)
  await page.getByRole('button', { name: /^Save$|^حفظ$/ }).click()

  // 9) Notification center: open the bell and mark all read (if any unread).
  await page.getByRole('button', { name: /Notifications|الإشعارات/ }).first().click()
  const markAll = page.getByRole('button', { name: /Mark all read|تعليم الكل كمقروء/ })
  if (await markAll.count()) await markAll.click()
})
