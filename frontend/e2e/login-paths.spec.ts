import { expect, test } from '@playwright/test'
import { aFreshSaudiNumber, csrfHeaders, openLogin, signInWithPhone, switchToEnglish, choose } from './helpers'

/**
 * LOGIN-OTP-001 + PHONE-SA-001 — one production door, and a phone field that speaks this market's
 * language behind the DEV-only compatibility escape.
 *
 * The claims under test are not cosmetic. The production page offers exactly one credential — an
 * address and a code — and nothing on it may become a way to choose a portal; and `05…`, `9665…`
 * and `+9665…` must be one account rather than three, which is only true if the reading happens on
 * the server, since a browser-side tidy-up is undone by the first hand-written payload.
 */
test.use({ storageState: { cookies: [], origins: [] } })

test.describe('the sign-in box offers one door', () => {
  test('one credential is asked for, and it is not a portal', async ({ page }) => {
    await page.goto('/login')
    await switchToEnglish(page)

    await expect(page.getByTestId('login-identify')).toBeVisible()

    // The portal chooser stays gone (LOGIN-UNIFIED-001), and so does the method chooser.
    for (const key of ['default', 'agency', 'client', 'influencer', 'admin']) {
      await expect(page.getByTestId(`login-portal-${key}`)).toHaveCount(0)
    }
    await expect(page.getByTestId('login-paths')).toHaveCount(0)
    await expect(page.getByTestId('login-path-phone')).toHaveCount(0)
  })

  /**
   * The card carries both routes and hides unavailable third-party providers (LOGIN-CARD-001).
   *
   * The absence half matters as much as the presence half: a social button here would hand a fifth
   * party the ability to decide who gets into this product, and none of them is configured.
   */
  test('the card carries both routes and hides unavailable social providers', async ({ page }) => {
    await page.goto('/login')
    await switchToEnglish(page)

    await expect(page.getByTestId('login-email')).toBeVisible()
    await expect(page.getByTestId('login-password').locator('input[type="password"]')).toBeVisible()
    await expect(page.getByTestId('login-request-code')).toHaveCount(0)
    await expect(page.getByRole('link', { name: /Forgot/i })).toBeVisible()

    await expect(page.getByRole('button', { name: /Google|Apple|WhatsApp/i })).toHaveCount(0)
  })

  /** Saudi Arabia is the default and needs no typing — the brief's first phone requirement. */
  test('the country opens on +966 and offers others', async ({ page }) => {
    await openLogin(page, 'phone')

    const dial = page.getByTestId('login-phone-number-dial-code')
    await expect(dial).toHaveAttribute('data-value', '966')

    // …and another country can be chosen, which changes the code and nothing else.
    await choose(dial, '971')
    await expect(dial).toHaveAttribute('data-value', '971')
    await expect(page.getByTestId('login-phone-number')).toHaveValue('')
  })

  test('a number it cannot read is refused before anything is sent', async ({ page }) => {
    await openLogin(page, 'phone')
    await switchToEnglish(page)

    await page.getByTestId('login-phone-number').fill('not a phone')
    await page.getByTestId('login-phone').locator('button[type="submit"]').click()

    await expect(page.getByText(/valid mobile number/i)).toBeVisible()
    await expect(page.getByTestId('login-code')).toHaveCount(0)
  })
})

/**
 * The phone path, end to end, against an account that really exists.
 *
 * The account is opened through the real registration journey — including the mobile gate, which is
 * what puts a VERIFIED number on the user in the first place. Signing in with it afterwards is the
 * thing being tested; there is no other way to get an account whose phone is trustworthy.
 */
test.describe('signing in with a mobile number', () => {
  test('the national form signs in, and every other spelling is the same number', async ({ page }, testInfo) => {
    const tag = `${testInfo.project.name}-${Date.now()}`
    const national = aFreshSaudiNumber()
    const email = `phone.${tag}@example.com`.toLowerCase()

    await openAccount(page, { email, phone: national, workspace: `Phone ${tag}` })

    // The journey, once, through the browser: `05xxxxxxxx` — what somebody here actually types.
    await page.context().clearCookies()
    await page.goto('/login')
    await signInWithPhone(page, national)
    await expect(page).not.toHaveURL(/\/login/, { timeout: 20000 })

    /*
     * The other spellings are checked against the endpoint rather than by signing in four times.
     *
     * The claim is about NORMALISATION — that `9665…` and `+9665…` are the same number as `05…` —
     * and re-walking a whole browser journey to test a reading rule made this the slowest test in the
     * suite and the one that failed under a loaded three-browser run for want of an SMS round trip.
     * What the browser has to prove is that the path works; that it works for one spelling and not
     * another is a property of the server, and this is the server being asked.
     */
    const withoutZero = national.slice(1)
    for (const spelling of [`966${withoutZero}`, `+966${withoutZero}`, national.replace(/(\d{3})(\d{3})/, '$1 $2 ')]) {
      const res = await page.request.post('/api/v1/auth/phone/start', {
        headers: await csrfHeaders(page.request),
        data: { phone: spelling },
      })
      expect(res.status(), `${spelling} was not accepted`).toBe(200)

      const verificationId = (await res.json()).data.verification_id as string
      const code = (await res.json()).data.dev_code as string

      const signedIn = await page.request.post('/api/v1/auth/phone/verify', {
        headers: await csrfHeaders(page.request),
        data: { verification_id: verificationId, code },
      })
      expect(signedIn.status(), `${spelling} did not reach the same account`).toBe(200)
      expect((await signedIn.json()).data.user.email).toBe(email)
    }
  })

  /**
   * A number nobody holds gets a code step, and then goes nowhere.
   *
   * Both halves matter. Refusing at the first step would tell anybody with a phone book which numbers
   * have accounts here; signing them in would be worse still.
   */
  test('a number nobody holds is answered the same way, and signs nobody in', async ({ page }) => {
    await openLogin(page, 'phone')
    await switchToEnglish(page)

    await page.getByTestId('login-phone-number').fill('0500000001')
    await page.getByTestId('login-phone').locator('button[type="submit"]').click()

    // The same step a real customer sees — no hint that this number is unknown.
    await expect(page.getByTestId('login-code')).toBeVisible({ timeout: 20000 })

    const field = page.getByTestId('login-code').locator('input[autocomplete="one-time-code"]')
    await expect(field).not.toHaveValue('', { timeout: 20000 })
    await page.getByTestId('login-code').locator('button[type="submit"]').click()

    await expect(page.getByTestId('login-error')).toBeVisible({ timeout: 20000 })
    await expect(page).toHaveURL(/\/login/)
  })
})

/** Open a real account: apply, prove the address, prove the number, pay. */
async function openAccount(
  page: import('@playwright/test').Page,
  { email, phone, workspace }: { email: string; phone: string; workspace: string },
) {
  await page.goto('/register')
  await switchToEnglish(page)

  await page.getByLabel(/Workspace name|Organization name|اسم مساحة العمل|اسم المؤسسة/).fill(workspace)
  await page.getByLabel(/Full name|الاسم الكامل/).fill('Phone Owner')
  await page.getByLabel(/Email|البريد/).fill(email)
  await page.getByTestId('phone').fill(phone)
  await page.locator('input[type="password"]').first().fill('secret1234')
  await page.locator('input[type="password"]').last().fill('secret1234')
  await page.getByRole('button', { name: /Continue|التالي/ }).click()

  // The path decides which plans exist, so it is answered first — LAUNCH-PRICING-001.
  await page.getByTestId('journey-self-service').click()
  // PRICING-CATALOGUE-001 — the 2026-11 catalogue sells Solo to a self-managed advertiser; Starter was withdrawn.
  await page.getByTestId('plan-solo').click()
  await page.getByRole('button', { name: /Create account|إنشاء حساب/ }).click()

  await page.getByTestId('registration-dev-verify').click()

  // The mobile gate — the reason the number on this account can be trusted at all.
  await expect(page.getByTestId('registration-status')).toHaveAttribute('data-state', 'mobile_verification_required')
  await page.getByTestId('registration-resend-code').click()

  const shown = page.getByText(/Dev code|رمز التطوير/)
  await expect(shown).toBeVisible({ timeout: 20000 })
  const code = (await shown.innerText()).match(/(\d{6})/)?.[1]
  expect(code, 'no dev code was issued for the mobile challenge').toBeTruthy()

  // OtpField submits as soon as the sixth digit lands.
  await page.getByTestId('registration-otp-0').fill(code!)

  await expect(page.getByTestId('registration-payment-sandbox')).toBeVisible({ timeout: 20000 })
  await page.getByTestId('registration-pay').click()
  await page.getByTestId('sandbox-pay').click({ timeout: 20000 })

  await expect(page.getByTestId('registration-status')).toHaveAttribute('data-state', 'active', { timeout: 20000 })
}
