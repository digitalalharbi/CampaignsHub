import { expect, test, type Page } from '@playwright/test'
import { AUTH, switchToEnglish } from './helpers'

/**
 * NOTIFICATION-CHANNELS-001 — Owner, 2026-11-06: «أحتاج كل شيء يكون إشعارات على الإيميل + النظام + لاحقًا على الواتساب».
 *
 * The settings screen is where a person decides, so it is where this is asked of the running product: the matrix has the
 * three columns, a chip really round-trips through the server, an account message is locked, WhatsApp says «قريبًا» and is
 * not pressable, and the per-channel test button answers. Nothing here sends to a real inbox: the gate's mail provider
 * is unconfigured, which is exactly the state whose honest answer the test button must print.
 *
 * `NOTIF_SHOTS=<dir>` also writes the four screenshots (dark and light, desktop and 375px) that a human reads.
 */
test.use({ storageState: AUTH.owner })

/*
 * NOTIF-V2-SETTINGS-UI-001 moved this screen. The workspace tab `?tab=notifications` is now the shared workspace
 * notification page (internal / external sections); the person's OWN preferences — this matrix, its chips and its test
 * buttons, unchanged — live at `/account/notifications`, the page every email's «إدارة التفضيلات» link opens
 * (`PersonalNotificationsPage` mounts the same `NotificationsTab`). Same component, same assertions, new address.
 */
const URL = '/agency/account/notifications'

async function open(page: Page, theme: 'dark' | 'light' = 'dark'): Promise<void> {
  await page.addInitScript((t) => { try { localStorage.setItem('campaign-hub-theme', t) } catch { /* private window */ } }, theme)
  await page.goto(URL)
  await expect(page.getByTestId('notif-center')).toBeVisible({ timeout: 30000 })
}

/** NOTIF-ONE-PAGE-001 — every change saves itself; this waits for the mark at the end of the tab bar. */
async function saved(page: Page): Promise<void> {
  await expect(page.getByTestId('notif-save-state')).toHaveText(/تم الحفظ|Saved/, { timeout: 15000 })
}

test('the matrix has the three columns, locks an account message and says «Soon» for WhatsApp', async ({ page }) => {
  await open(page)
  await switchToEnglish(page)

  for (const name of ['In-app', 'Email', 'WhatsApp']) {
    await expect(page.getByRole('columnheader', { name }).first()).toBeVisible()
  }

  // The automation rule — the type that used to reach the bell and nothing else — is a switch in the email column.
  await page.getByTestId('alert-group-operations').click()
  const email = page.getByRole('checkbox', { name: 'An automation rule matched — email' })
  await expect(email).toBeVisible()
  await expect(email).toBeChecked()

  // WhatsApp: planned, not pressable, and never for a type the policy does not send there.
  const soon = page.getByTestId('whatsapp-soon-automation_rule')
  await expect(soon).toHaveAttribute('aria-label', /Soon/)
  expect(await soon.evaluate((el) => el.tagName)).not.toBe('INPUT')

  // An account message has no off switch: a lock, with the word.
  await page.getByTestId('alert-group-account').click()
  await expect(page.getByRole('img', { name: /Password reset — email: Always/ })).toBeVisible()
  await expect(page.getByRole('checkbox', { name: /Password reset/ })).toHaveCount(0)

  await page.getByRole('tab', { name: 'Channels & sound' }).click()
  await expect(page.getByTestId('whatsapp-soon')).toHaveText('Soon')
  await expect(page.getByTestId('test-whatsapp')).toBeDisabled()
})

test('a chip round-trips through the server and survives a reload', async ({ page }) => {
  await open(page)
  await switchToEnglish(page)

  await page.getByTestId('alert-group-operations').click()
  const email = page.getByRole('checkbox', { name: 'An automation rule matched — email' })
  await email.click()
  await expect(email).not.toBeChecked()
  await saved(page)

  await page.reload()
  await switchToEnglish(page)
  await page.getByTestId('alert-group-operations').click()
  await expect(page.getByRole('checkbox', { name: 'An automation rule matched — email' })).not.toBeChecked()

  // Put it back, so a rerun starts from the seeded state.
  await page.getByRole('checkbox', { name: 'An automation rule matched — email' }).click()
  await saved(page)
})

test('the test buttons answer: in-app creates a bell item, email says what the transport did', async ({ page }) => {
  await open(page)
  await switchToEnglish(page)
  await page.getByRole('tab', { name: 'Channels & sound' }).click()

  await page.getByTestId('test-in_app').click()
  await expect(page.getByTestId('test-result-in_app')).toHaveText('Sent', { timeout: 15000 })

  await page.getByTestId('test-email').click()
  // This gate has no mail provider, so the honest answer is that email is not connected — never «Sent».
  await expect(page.getByTestId('test-result-email')).toHaveText(/Email is not connected|Test mode|Your address is not verified|Accepted/, { timeout: 15000 })
  await expect(page.getByTestId('test-result-email')).not.toHaveText('Sent')
})

for (const theme of ['dark', 'light'] as const) {
  for (const [label, size] of [['desktop', { width: 1280, height: 900 }], ['375', { width: 375, height: 812 }]] as const) {
    test(`the matrix fits without sideways page scroll — ${theme}, ${label}`, async ({ page }) => {
      await page.setViewportSize(size)
      await open(page, theme)

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      expect(overflow, 'the page scrolls sideways').toBeLessThanOrEqual(0)

      // The three channel rows, on their own tab.
      await page.getByRole('tab', { name: /القنوات والصوت|Channels & sound/ }).click()
      const heights = await page.getByTestId('channels-panel').locator('> div').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)))
      expect(heights.length).toBe(3)

      // NOTIF-ONE-PAGE-001 — on a desktop every tab of the centre is on one screen: it used to be eleven.
      if (label === 'desktop') {
        await page.getByRole('tab', { name: /التنبيهات|Alerts/ }).click()
        await page.getByTestId('alert-group-account').click()
        const bottom = await page.getByTestId('notif-center').evaluate((el) => el.getBoundingClientRect().bottom + window.scrollY)
        expect(bottom, 'the notification centre needs a vertical scroll').toBeLessThanOrEqual(size.height)
      }

      if (process.env.NOTIF_SHOTS) {
        await page.getByTestId('test-in_app').click()
        await page.getByTestId('channels-panel').scrollIntoViewIfNeeded()
        await page.screenshot({ path: `${process.env.NOTIF_SHOTS}/matrix-${theme}-${label}-top.png` })
        // The operations card: the automation rule's row, where all three channels are in play and a lock sits below it.
        await page.getByTestId('alert-group-operations').click()
        const card = page.getByTestId('whatsapp-soon-automation_rule').locator('xpath=ancestor::div[contains(@class,"rounded-2xl")][1]')
        await card.scrollIntoViewIfNeeded()
        await card.screenshot({ path: `${process.env.NOTIF_SHOTS}/matrix-${theme}-${label}-operations.png` })
        await page.getByTestId('alert-group-account').click()
        const account = page.getByRole('img', { name: /Password reset|إعادة تعيين كلمة المرور/ }).first().locator('xpath=ancestor::div[contains(@class,"rounded-2xl")][1]')
        await account.scrollIntoViewIfNeeded()
        await account.screenshot({ path: `${process.env.NOTIF_SHOTS}/matrix-${theme}-${label}-account.png` })
      }
    })
  }
}
