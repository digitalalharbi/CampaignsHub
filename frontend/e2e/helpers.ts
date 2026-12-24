import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { E2E_BACKEND_ENV, E2E_ORIGIN } from './env'
import { RAIL_PAINT_TIMEOUT, railBudget } from './railWalkTimeout'

/**
 * Re-exported so a spec that needs the gate's origin has one obvious place to take it from — the
 * same module it already imports `AUTH` and `csrfHeaders` from. Six specs held it as a literal, and
 * a literal is exactly what breaks the day the gate moves off the shared port.
 */
export { E2E_ORIGIN }

export const AUTH = {
  owner: 'e2e/.auth/owner.json',
  /**
   * The ADVERTISER owner (LOGIN-002). `owner` above is an AGENCY account, and using it to drive
   * `/app/*` was only ever possible because that tree had no portal guard — a spec that signs in as
   * an agency and asserts an advertiser page proves nothing about either.
   */
  advertiser: 'e2e/.auth/advertiser.json',
  analyst: 'e2e/.auth/analyst.json',
  viewer: 'e2e/.auth/viewer.json',
  /** The platform owner. Belongs to no tenant — `/admin` is held by a flag, not a membership. */
  admin: 'e2e/.auth/admin.json',
  /**
   * The client portal's customer (REVIEW-001c).
   *
   * `/portal` was the one portal no signed-in session could reach: it was gated on the OTP cookie
   * alone, so the account the product routes there was refused by every endpoint in it.
   */
  client: 'e2e/.auth/client.json',
} as const

/**
 * Sanctum only treats a request as stateful (session-authenticated) when its Origin/Referer matches
 * SANCTUM_STATEFUL_DOMAINS. Playwright's request contexts don't send these by default, so every API
 * call must include them or it comes back 401.
 */
export const API_HEADERS: Record<string, string> = {
  Accept: 'application/json',
  Origin: E2E_ORIGIN,
  Referer: `${E2E_ORIGIN}/`,
}

/** Prime the Sanctum CSRF cookie and return the headers needed for unsafe (POST/DELETE) API calls. */
export async function csrfHeaders(request: APIRequestContext): Promise<Record<string, string>> {
  await request.get('/sanctum/csrf-cookie', { headers: API_HEADERS })
  const state = await request.storageState()
  const xsrf = state.cookies.find((c) => c.name === 'XSRF-TOKEN')?.value ?? ''
  return { ...API_HEADERS, 'X-XSRF-TOKEN': decodeURIComponent(xsrf) }
}

/**
 * Open a filter bar that is folded on a phone (MOBILE-FILTERS-001).
 *
 * Below `sm` the controls start behind a summary toggle, so the numbers are above the fold. A spec
 * that operates a filter at a phone width has to open it first, exactly as a reader does. Above
 * `sm` there is no toggle and this does nothing, so a spec can call it unconditionally.
 */
export async function openFilters(page: Page, id: string) {
  const toggle = page.getByTestId(`${id}-filters-toggle`)
  if (await toggle.isVisible().catch(() => false)) {
    const controls = page.getByTestId(`${id}-filters-controls`)
    if (!(await controls.isVisible().catch(() => false))) await toggle.click()
  }
}

/**
 * NOV-SIDEBAR-001 — open the agency rail, if it is the 64px icon strip.
 *
 * The rail starts collapsed, and in the strip a section's name is a tooltip and its link sits in a flyout that is not
 * in the accessibility tree until it opens. A spec that reads names from the rail, or clicks a rail link by its name,
 * opens it first, exactly as a reader does. Safe to call when it is already open.
 */
export async function openRail(page: Page, options: { optional?: boolean } = {}): Promise<void> {
  const toggle = page.getByTestId('rail-toggle')
  if (options.optional) {
    // A portal whose rail is not this one (the advertiser's is always open) has no toggle — nothing to do there.
    await page.locator('main').first().waitFor({ state: 'visible', timeout: 30_000 })
    if ((await toggle.count()) === 0) return
  }
  await toggle.waitFor({ state: 'visible', timeout: 30_000 })
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
}

/** Flip the app to English for stable selectors (default locale is Arabic). */
/**
 * Put the page into English, and FAIL if it did not go.
 *
 * ## What this was
 *
 * `getByRole('button', { name: /Toggle language|EN|اللغة/ }).first()`, clicked inside a
 * `.catch(() => {})`. Three problems compounding: the pattern matched any button whose accessible
 * name contained «EN», `.first()` took whichever came first in the DOM, and the swallowed rejection
 * meant a click on the wrong control — or no click at all — read exactly like a success.
 *
 * Forty-nine specs call this. On `/agency/content` it silently did nothing: `html[dir]` stayed `rtl`
 * for the whole test, so every «in English…» assertion in those specs was made about an Arabic page.
 *
 * ## Why it does not press the button
 *
 * The first repair did press it, exactly, and waited for `dir="ltr"`. That failed eight specs across
 * three browsers with «no language control on this page» — and the failures were the useful part:
 * the alerts page, the client portal, the request tracking page and the advertiser's connector
 * surface have no toggle in their chrome at all, so those specs had NEVER been in English and the
 * strict version merely said so out loud.
 *
 * Making them English by pressing a control that is not there is impossible; making them English is
 * not. The locale is a remembered choice in `localStorage` under a key the store reads at module
 * load, so setting it and reloading puts ANY page into English — including one whose chrome offers
 * no way to ask. That is what a reader who has chosen English would actually see.
 *
 * The outcome is still asserted. A page that does not end up `dir="ltr"` fails here, which is the
 * property the old helper could not hold.
 */
export async function switchToEnglish(page: Page) {
  const html = page.locator('html')

  if ((await html.getAttribute('dir')) === 'ltr') return

  /*
   * The app's own control, WAITED FOR — and that wait is the whole of the second repair.
   *
   * The first version asked `count()` the instant it was called, which is immediately after a
   * `goto`: the shell had not painted, the count was 0, and every caller fell through to the
   * fallback below. On webkit that reload then produced «XMLHttpRequest cannot load
   * /sanctum/csrf-cookie due to access control checks» and failed nine specs that assert console
   * cleanliness — a browser-specific break caused entirely by a race in a test helper.
   *
   * Measured afterwards: every `/agency/*` route renders the control within a second. Only the
   * advertiser portal genuinely has none, which is its own finding and not this one.
   */
  const toggle = page.getByRole('button', { name: 'Toggle language', exact: true }).first()

  if (await toggle.isVisible({ timeout: 10000 }).catch(() => false)) {
    await toggle.click()
  } else {
    /*
     * And where the chrome offers none — the alerts page, the client portal, the request tracking
     * page, the advertiser's connector surface — the remembered choice, then a reload.
     *
     * A reload rather than a click because there is nothing to click, and it is the SECOND branch
     * rather than the only one because reloading mid-test is not free: doing it unconditionally
     * raced the session on this very spec and produced nine 403s on requests that had been fine.
     */
    await page.evaluate(() => localStorage.setItem('campaign-hub-locale', 'en'))
    await page.reload()
  }

  await expect(html, 'the page did not come back in English').toHaveAttribute('dir', 'ltr', {
    timeout: 15000,
  })
}

/**
 * Force the global project switcher (zustand persist) to a specific project before the app boots.
 *
 * Named `selectProject`, not `useProject`: this is a Playwright helper, but anything beginning with
 * «use» is read as a React hook by the hooks lint rule, which then objected — correctly, by its own
 * lights — to it being called from an ordinary named function. The rule was right that the name was
 * lying about what this is.
 */
export async function selectProject(page: Page, projectId: string) {
  await page.addInitScript((id) => {
    localStorage.setItem(
      'campaign-hub-project-storage',
      JSON.stringify({ state: { currentProjectId: id }, version: 0 }),
    )
  }, projectId)
}

/**
 * INTEG-PROJECT-SPACE-001 — the integrations centre is the SELECTED project's space, so a spec that reads
 * the centre stands in a project first. The workspace's first project: the one `connectSandbox` links to.
 * Without a project the page is the project chooser, which is a different surface with its own checks.
 */
export async function selectFirstProject(page: Page): Promise<string | null> {
  const projects = (await (await page.request.get('/api/v1/projects', { headers: API_HEADERS })).json())
    .data as Array<{ id: string }> | null
  const first = projects?.[0]?.id ?? null
  if (first !== null) await selectProject(page, first)

  return first
}

/**
 * Put an external campaign back in the unlinked pool, whatever a previous run left behind.
 *
 * `campaigns-linking` starts by linking a named external to campaign A and only then expects the
 * 409. That only holds if the external begins UNLINKED — which used to be true by accident, because
 * every run minted a brand-new Sandbox account and therefore a brand-new external. Now that
 * `seedExternals` reuses the project's binding, the precondition has to be stated rather than
 * inherited from a fresh row.
 */
export async function unlinkExternalByName(request: APIRequestContext, projectId: string, name: string) {
  const headers = await csrfHeaders(request)
  const externals = (await (await request.get(`/api/v1/projects/${projectId}/external-campaigns`, { headers })).json())
    .data as Array<{ id: string; name: string; unified_campaign_id: string | null }>

  for (const e of externals.filter((x) => x.name === name && x.unified_campaign_id)) {
    const res = await request.delete(
      `/api/v1/projects/${projectId}/campaigns/${e.unified_campaign_id}/external/${e.id}`,
      { headers },
    )
    // Asserted rather than hoped for: a precondition that silently fails to apply is how a test
    // ends up exercising something other than what it claims.
    expect(res.ok(), `unlinking ${name} failed with ${res.status()}`).toBeTruthy()
  }

  const unlinked = (await (await request.get(`/api/v1/projects/${projectId}/external-campaigns?linked=0`, { headers })).json())
    .data as Array<{ name: string; project_id?: string | null }>
  expect(
    unlinked.filter((x) => x.name === name),
    `${name} is not in the unlinked pool after unlinking; pool = ${JSON.stringify(unlinked.map((x) => x.name))}`,
  ).not.toHaveLength(0)
}

/**
 * Connect Sandbox + bind an ad account + sync → imports Sandbox external campaigns into `projectId`.
 *
 * REUSES an existing advertising binding when the project already has one.
 *
 * Connecting is genuinely not idempotent in the product — `EstablishSandboxConnection` mints a fresh
 * credential, connection and set of accounts each time, because a person connecting twice means it —
 * so calling this once per test accumulated one more Sandbox account on the same project every run.
 * After enough runs the project held dozens of externals all named «Sandbox Awareness», and
 * `campaigns-linking`, which finds its target by that name, started linking two DIFFERENT externals
 * to campaigns A and B: no conflict, no 409, and the move-confirmation it asserts never appeared.
 *
 * A helper whose effect depends on how many times the suite has been run makes the suite's own
 * behaviour depend on it. This one now leaves the project with exactly one Sandbox binding however
 * often it is called.
 */
export async function seedExternals(request: APIRequestContext, projectId: string) {
  const headers = await csrfHeaders(request)

  const existing = (await (await request.get(`/api/v1/projects/${projectId}/integrations`, { headers })).json())
    .data as Array<{ id: string; purpose: string }>
  const reusable = existing.find((b) => b.purpose === 'advertising')

  if (reusable) {
    await request.post(`/api/v1/projects/${projectId}/integrations/bindings/${reusable.id}/sync`, { headers })
    return
  }

  const connect = await request.post(`/api/v1/projects/${projectId}/integrations/connect`, { headers })
  const accounts = (await connect.json()).data.accounts as Array<{ id: string; account_type: string }>
  const adAccount = accounts.find((a) => a.account_type === 'ad_account')!
  const bind = await request.post(`/api/v1/projects/${projectId}/integrations/bindings`, {
    headers,
    data: { external_account_id: adAccount.id, purpose: 'advertising', confirm: true },
  })
  const bindingId = (await bind.json()).data.id as string
  await request.post(`/api/v1/projects/${projectId}/integrations/bindings/${bindingId}/sync`, { headers })
}

/**
 * Open the campaign DRAFT builder (the modal) the way the product reaches it now.
 *
 * NAV-HOME-PLANS-001 — «حملة جديدة» on the campaigns page opens the launch page (`/launch`), which publishes on the
 * platforms' APIs and is therefore not something a spec can drive. The internal draft builder these specs create
 * campaigns through is still there, opened by the campaigns page's own address (`?launch=1`), so that is the path
 * walked here: same page, same modal, same permission check. `launch.spec.ts` covers the button's own destination.
 */
/**
 * ADS-MANAGER-007 — the in-page draft builder went with the advanced campaigns view (a new campaign is launched from
 * /launch). A spec that only needs a unified campaign to exist creates it through the same API the builder called, in the
 * project the page has selected, and lands back on the campaigns page.
 */
export async function createCampaign(page: Page, name: string): Promise<string> {
  const projectId = await page.evaluate(() => {
    try { return JSON.parse(localStorage.getItem('campaign-hub-project-storage') ?? '{}')?.state?.currentProjectId ?? null } catch { return null }
  })
  if (!projectId) throw new Error('createCampaign needs a selected project')
  const headers = await csrfHeaders(page.request)
  const res = await page.request.post(`/api/v1/projects/${projectId}/campaigns`, { headers, data: { name } })
  expect(res.status(), `creating «${name}» answered ${res.status()}: ${(await res.text()).slice(0, 300)}`).toBe(201)
  return ((await res.json()).data as { id: string }).id
}

export async function submitVerifiedRequest(
  page: Page,
  opts: { name: string; email: string; phone: string; company: string; objective: string; service?: RegExp },
): Promise<string> {
  const service = opts.service ?? /Launch a paid campaign|إطلاق حملة إعلانية مدفوعة/
  await page.goto('/requests/new')
  await switchToEnglish(page)
  await page.getByRole('button', { name: service }).click()
  await page.getByRole('button', { name: /Next|التالي/ }).click()
  await page.getByLabel(/Name|الاسم/).fill(opts.name)
  await page.getByLabel(/Email|البريد/).fill(opts.email)
  await page.getByLabel(/Mobile number|رقم الجوال/).fill(opts.phone)
  await page.getByLabel(/Company|اسم النشاط أو الشركة/).fill(opts.company)
  await page.getByRole('button', { name: /Next|التالي/ }).click()
  await page.getByLabel(/Objective|هدف الطلب/).fill(opts.objective)
  await page.getByRole('button', { name: /Next|التالي/ }).click() // budget
  await page.getByRole('button', { name: /Next|التالي/ }).click() // attachments
  await page.getByRole('button', { name: /Next|التالي/ }).click() // review
  // Verify phone + email (dev auto-verifies via the exposed code). Submit stays disabled until BOTH are
  // verified — wait on that (generous timeout: WebKit is slow to resolve the two async OTP round-trips).
  await page.getByRole('button', { name: /Verify Mobile number|تحقّق رقم الجوال/ }).click()
  await expect(page.getByText(/Verified|تم التحقق/).first()).toBeVisible({ timeout: 15000 }) // async OTP round-trip
  await page.getByRole('button', { name: /Verify Email|تحقّق البريد الإلكتروني/ }).click()
  const submitBtn = page.getByRole('button', { name: /Submit request|إرسال الطلب/ })
  await expect(submitBtn).toBeEnabled({ timeout: 15000 })
  await submitBtn.click()
  // Wait for the success page to render the reference before reading it (avoids a null read race).
  const refLocator = page.getByText(/REQ-\d{4}-[A-Z0-9]{6}/).first()
  await expect(refLocator).toBeVisible()
  const ref = (await refLocator.textContent())?.match(/REQ-\d{4}-[A-Z0-9]{6}/)?.[0]
  return ref!
}

/**
 * Arabic left in a page's CHROME while the interface is in English (APP-100).
 *
 * The distinction matters: a tenant's own project called «متجر تجريبي» is DATA, and translating a
 * customer's name would be a defect of its own. What must follow the language is the furniture —
 * headings, labels, buttons, table headers, tabs and empty states — which is what was actually left
 * behind when the product only flipped `dir`.
 *
 * An earlier version of this check read the whole of `main`, and duly failed on a demo client's
 * Arabic name. That was the test being wrong, not the product.
 */
export async function untranslatedChrome(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    /*
     * A chart's LEGEND is chrome too — and it was the one kind this list did not look at.
     *
     * `SpendRevenueAreaChart` named its two series with Arabic string literals, so an English reader
     * met «الإنفاق · الإيرادات» under an English title on the campaigns overview. The legend is a
     * chart's only key: printed in another language it makes the chart unreadable, not merely
     * untidy. It survived every run of this guard because `recharts` renders legend text in a
     * `<span>`, which matched nothing below.
     */
    const CHROME = 'h1, h2, h3, h4, label, button, th, [role="tab"], [data-testid$="-empty"], .recharts-legend-item-text'
    const out: string[] = []

    for (const el of Array.from(document.querySelectorAll(`main ${CHROME}`))) {
      // The language toggle says «ع» precisely BECAUSE the interface is in English — it is the way
      // back to Arabic, and translating it would leave no way to find it.
      if (el.getAttribute('aria-label') === 'Toggle language') continue

      // A language CHOICE is named in its own language («العربية», «English») whatever the interface speaks — that is
      // how a reader finds their language (NO-SELECT-SHARED-001 draws the choice as chips, where it was an <option>).
      if ((el.getAttribute('role') === 'radio' || el.getAttribute('role') === 'option') && el.getAttribute('data-value') === 'ar') continue

      /*
       * A tenant's own value is not chrome, whatever element it is drawn in.
       *
       * The portfolio's platform matrix puts each project's NAME in a `<th scope="row">` — the
       * correct element for a row header — and a project called «متجر تجريبي» is then reported as
       * untranslated English chrome. It is data: nothing in this product may translate it, and the
       * surface says so by marking the element rather than by avoiding the right tag.
       */
      if (el.closest('[data-untranslatable]') !== null) continue

      // Own text only: a heading that merely CONTAINS a data-bearing child is not itself untranslated.
      const own = Array.from(el.childNodes)
        .filter((n) => n.nodeType === Node.TEXT_NODE)
        .map((n) => n.textContent ?? '')
        .join(' ')

      // «ر.س» is the SAR currency mark, the same in both languages (MONEY-MARKS-001) — not untranslated copy.
      const arabic = own.replace(/ر\.س/g, '').match(/[؀-ۿ]+/g)
      if (arabic) out.push(arabic.join(' '))
    }

    return [...new Set(out)].slice(0, 6)
  })
}

/**
 * The project a spec should work in, pinned by NAME rather than by position.
 *
 * `projects[1]` was how one spec chose its workspace, and the project list is neither ordered nor
 * fixed: every registration-and-onboarding run adds one. So which project that index landed on
 * depended on what had run before it — the spec passed alone and failed inside the full gate, on
 * whichever browser happened to reach it after the list had grown.
 *
 * Creating (or reusing) a project the spec names itself makes the choice independent of everything
 * else in the suite, which is the only version of this that stays true as the suite grows.
 */
export async function pinnedProject(request: APIRequestContext, name: string): Promise<string> {
  const headers = await csrfHeaders(request)

  const existing = (await (await request.get('/api/v1/projects', { headers: API_HEADERS })).json())
    .data as Array<{ id: string; name: string; client_workspace_id: string }>
  const found = existing.find((p) => p.name === name)
  if (found) return found.id

  /*
   * The owning client comes from a project that already exists, not from `/client-workspaces`.
   *
   * That endpoint is agency-scoped and answers 403 — `data: null` — for the roles some specs run as,
   * which turned a missing precondition into `Cannot read properties of null`. Every project already
   * carries the id this needs.
   */
  const clientId = existing[0]?.client_workspace_id
  if (!clientId) throw new Error('no existing project to take a client workspace from')

  const created = await request.post('/api/v1/projects', {
    headers,
    data: { name, client_workspace_id: clientId },
  })

  return (await created.json()).data.id as string
}

/**
 * An EXISTING project, found by name and never created.
 *
 * `pinnedProject` creates one when it is missing, which is right for specs that only need somewhere
 * to work. It is wrong for specs that need the SEEDED data — a freshly created project has no
 * campaigns, no metrics and no external bindings, so a spec pointed at one fails on assertions that
 * were never about it.
 *
 * Throws rather than falling back. A spec that silently ran against the wrong project is how
 * `campaigns.spec.ts` came to open a throwaway campaign another spec had created and time out
 * waiting for a button that campaign could not have.
 */
export async function seededProject(request: APIRequestContext, name: string): Promise<string> {
  const projects = (await (await request.get('/api/v1/projects', { headers: API_HEADERS })).json())
    .data as Array<{ id: string; name: string }> | null

  const found = (projects ?? []).find((p) => p.name === name)
  if (!found) throw new Error(`seeded project "${name}" is missing — run the demo seeder`)

  return found.id
}

/**
 * Open `/login`, optionally asking for the DEV-only mobile form (LOGIN-CARD-001).
 *
 * The address and the password are on the production card, so nothing is needed to reach them. The
 * mobile path is not on it, and `?e2e=phone` re-exposes that one form — ONLY under
 * `import.meta.env.DEV`, so it cannot exist in a production build.
 *
 * The parameter is appended rather than replacing the URL, because several specs arrive here as
 * `/login?redirect=%2Fapp%2Freports` after being bounced off a guarded page, and that parameter
 * surviving the sign-in IS what those tests are about.
 */
/**
 * LOGIN-ACCOUNT-CHOOSER-001 — a browser that has signed in before opens `/login` on its saved accounts. A spec that signs in by
 * address takes «إضافة حساب آخر» to reach the form; on a fresh browser the form is already there and this does nothing.
 */
export async function toSignInForm(page: Page): Promise<void> {
  const chooser = page.getByTestId('login-account-chooser')
  await expect(chooser.or(page.getByTestId('login-identify')).or(page.getByTestId('login-phone')).first()).toBeVisible({ timeout: 20_000 })
  if (await chooser.isVisible()) await page.getByTestId('login-add-account').click()
}

export async function openLogin(page: Page, form?: 'phone'): Promise<void> {
  /*
   * Built from a RELATIVE path, never from `current.origin`.
   *
   * A context that has not navigated yet sits on `about:blank`, whose origin is the string «null» —
   * and `new URL('/login', 'null')` throws `Invalid URL`. Several specs call the sign-in helpers as
   * their very first action, so this is the normal case rather than an edge one, and the throw read
   * as a helper bug rather than as «there is no page yet».
   */
  const current = new URL(page.url())
  const here = /\/login(\?|$)/.test(current.pathname + current.search)

  const search = new URLSearchParams(here ? current.search : '')
  if (form) search.set('e2e', form)

  if (!here || (form && current.searchParams.get('e2e') !== form)) {
    const qs = search.toString()
    await page.goto(`/login${qs === '' ? '' : `?${qs}`}`)
  }

  /*
   * GATE-BUILT-APP-001 — the mobile form does not EXIST in the app the gate now serves.
   *
   * `phoneCompat` is `import.meta.env.DEV && params.get('e2e') === 'phone'`, and the outer gate is
   * deliberate: LOGIN-CARD-001 wants the mobile path eliminated from a production bundle rather than
   * merely hidden, so that the visual baselines, a live review and a customer all see one sign-in
   * card. The gate used to serve a dev server, where that flag is true; it now serves the built app,
   * where the form is not in the bytes at all.
   *
   * So these skip, and they say why. What that costs is stated rather than glossed: the mobile
   * sign-in path has NO browser coverage in CI any more. It keeps `PhoneSignInTest` on the server
   * and `registration-onboarding.spec.ts` for the verification gate, and it can still be driven
   * locally against `npm run dev`. If the path is ever put on the production card, this skip stops
   * firing on its own — the form will be there.
   */
  if (form === 'phone' && (await page.getByTestId('login-phone').count()) === 0) {
    test.skip(true, 'the mobile form is eliminated from a production build by design (LOGIN-CARD-001) — the gate serves one')
  }
}

/**
 * Sign in through the one door there is (LOGIN-UNIFIED-001).
 *
 * `/login` is two steps now: the identifier, then whichever form the SERVER says that account uses.
 * Every spec that used to fill `input[type="email"]` and `input[type="password"]` back to back was
 * filling a field that does not exist yet, and failed as a timeout — which reads like a slow boot
 * rather than like a form that changed shape. One helper so the next change to the flow is one edit.
 *
 * Assumes a password account, and says so loudly when it is not: a client contact reaches the
 * one-time-code step instead, and silently timing out on a missing password field would hide that.
 */
export async function signIn(page: Page, email: string, password = 'password'): Promise<void> {
  /*
   * Only navigate if we are not already there.
   *
   * Several specs arrive at `/login?redirect=%2Fapp%2Freports` by being bounced off a guarded page,
   * and the whole point of those tests is that the destination survives the sign-in. A helper that
   * always did `goto('/login')` would quietly throw that parameter away and the assertion would then
   * be checking a journey nobody takes.
   */
  await openLogin(page)
  await toSignInForm(page)

  await expect(
    page.getByTestId('login-identify'),
    'the sign-in card never rendered',
  ).toBeVisible({ timeout: 20_000 })

  await page.getByTestId('login-email').fill(email)
  await page.getByTestId('login-password').locator('input[type="password"]').fill(password)
  await page.getByTestId('login-identify').locator('button[type="submit"]').click()
}

/** The password a contact chooses in these journeys. Theirs, set through the recovery link, as a real contact's would be. */
export const CONTACT_PASSWORD = 'contact-chosen-password'

/**
 * LOGIN-SINGLE-DOOR-001 — a client contact with no password takes the real way in: recovery, then the one door.
 *
 * The link is what the service would have mailed. There is no inbox here, so `e2e:reset-link` (E2E database only, never production)
 * asks the real forgot-password service and prints a usable link; the page, the token check and the account it opens are the product's.
 */
export async function chooseContactPassword(page: Page, contact: string): Promise<void> {
  const link = execFileSync('php', ['artisan', 'e2e:reset-link', contact], {
    cwd: new URL('../../backend', import.meta.url).pathname,
    env: { ...process.env, ...E2E_BACKEND_ENV },
    encoding: 'utf-8',
  }).trim().split('\n').at(-1) as string

  await page.goto(link)
  const fields = page.locator('input[type="password"]')
  await expect(fields, 'the recovery link did not open the form').toHaveCount(2, { timeout: 20_000 })
  await fields.nth(0).fill(CONTACT_PASSWORD)
  await fields.nth(1).fill(CONTACT_PASSWORD)
  await page.locator('form button[type="submit"]').click()
  await expect(fields, 'the recovery link was refused').toHaveCount(0, { timeout: 20_000 })
}

/** Recovery, then `/login`, carrying `redirect` when the journey was interrupted on a page. */
export async function signInAsContact(page: Page, contact: string, redirect?: string): Promise<void> {
  await chooseContactPassword(page, contact)
  await page.goto(redirect ? `/login?redirect=${encodeURIComponent(redirect)}` : '/login')
  await signIn(page, contact, CONTACT_PASSWORD)
}

/**
 * The email code, ON, for this page only.
 *
 * The gate's server runs the default, OFF, because that is what Production runs and what the baselines must show. So the code step is
 * walked here against answers the test states; what the engine really does when on is `PortalEmailSignInTest`.
 */
export async function enableEmailCode(page: Page, answers: {
  delivery?: string
  verify?: { status: number; json: unknown }
  onVerify?: (body: Record<string, unknown>) => void
} = {}): Promise<void> {
  await page.route('**/auth/oauth/providers', (route) => route.fulfill({ json: { data: { providers: [], email_code: true } } }))
  await page.route('**/client/login/start', (route) => route.fulfill({
    status: 201,
    json: { data: { verification_id: 'v1', delivery_status: answers.delivery ?? 'sent', resend_after: 60, expires_in_minutes: 10, dev_code: '424242' } },
  }))
  await page.route('**/client/login/verify', async (route) => {
    answers.onVerify?.(route.request().postDataJSON() as Record<string, unknown>)
    const { status, json } = answers.verify ?? { status: 200, json: { data: { authenticated: true, contact: 'x', dev_token: null, destination: '/portal/requests' } } }

    return route.fulfill({ status, json })
  })
}

/** Open the code step of `/login`, which only exists while the code is enabled. */
export async function openEmailCode(page: Page, email: string): Promise<void> {
  await page.getByTestId('login-email-code').click()
  await page.getByTestId('email-code-address').fill(email)
  await page.getByTestId('email-code-send').click()
  await expect(page.getByTestId('email-code-step')).toBeVisible({ timeout: 20_000 })
}

/** The contact seeded by `DemoAccountsSeeder` — a real client contact, with no account until they prove the address. */
export const DEMO_CLIENT_CONTACT = 'customer@demo-client.local'

/**
 * Take an application through a real, verified payment — over the API (PLAN-PAID-001).
 *
 * The browser version of this journey lives in `registration-onboarding.spec.ts`, where the point is
 * the journey. This is for specs that build a fixture account and are about something else entirely:
 * they still have to pay, because since the free tier was withdrawn a payment is the only thing that
 * creates a workspace, but they should not have to drive a gateway page to do it.
 *
 * It is still the real path. `checkout` opens the charge the platform decided on, and the sandbox
 * endpoint signs an event and hands it to the same webhook a live gateway posts to — nothing here
 * writes a paid row or skips a gate.
 */
export async function payRegistrationThroughSandbox(
  request: APIRequestContext,
  registrationId: string,
): Promise<void> {
  const headers = await csrfHeaders(request)

  const checkout = await request.post(`/api/v1/auth/registration/${registrationId}/checkout`, { headers, data: {} })
  expect(checkout.status(), 'a charge must be opened before it can be paid').toBe(200)

  const body = await checkout.json()
  const url = body.data.checkout_url as string | null

  expect(
    url,
    `no checkout URL was issued — the configured gateway reported "${body.data.status}". `
    + 'Set SUBSCRIPTION_PROVIDER=sandbox for a machine with no gateway credentials.',
  ).toBeTruthy()

  /*
   * The gateway's own confirm endpoint, given the same reference its page carries.
   *
   * The reference travels as a query parameter rather than a path segment because an idempotency key
   * contains colons, and a percent-encoded colon in a path is not decoded back into the route
   * parameter — the lookup then missed and the page answered 404 for a perfectly real charge.
   */
  const reference = new URL(url!).searchParams.get('ref')!

  /*
   * `maxRedirects: 0`, deliberately.
   *
   * A gateway answers a confirmation with a redirect back to the merchant, and this one is no
   * different. Followed, that redirect lands on the SPA's `/signup/status` — which the dev server
   * answers 404 to for a bare API fetch, so `ok()` reported a failure for a payment that had already
   * gone through. The 302 IS the success; what it points at is the browser's business.
   */
  /*
   * Posted through the SAME origin the rest of the spec uses, not to the absolute URL the gateway
   * published. `checkout_url` names the API host directly, and a request to it deposits a session
   * and an XSRF cookie for a second hostname — after which every later call in this context sent
   * the wrong token and came back 419. A relative path resolves against the base URL and keeps one
   * set of cookies.
   */
  const paid = await request.post('/api/v1/payments/sandbox/confirm', {
    headers: await csrfHeaders(request),
    form: { ref: reference },
    maxRedirects: 0,
  })

  expect(
    paid.status(),
    `the sandbox gateway refused the confirmation: ${(await paid.text()).slice(0, 200)}`,
  ).toBe(302)
}

/**
 * A Saudi mobile number nothing else in this run has used.
 *
 * Written in the national form on purpose: it is what a customer types, and it is what the server has
 * to normalise before it can compare. A helper that only produced `+966…` would quietly stop
 * exercising the reading rule that makes the two the same number (PHONE-SA-001).
 */
export function aFreshSaudiNumber(): string {
  return `05${String(Date.now()).slice(-8)}`
}

/**
 * Sign in with a mobile number and a one-time code (LOGIN-PATHS-001).
 *
 * The second of the two paths `/login` offers. Outside production the issued code comes back on the
 * response and the page fills the field with it, which is what makes this branch walkable without an
 * SMS provider.
 */
export async function signInWithPhone(page: Page, phone: string): Promise<void> {
  await openLogin(page, 'phone')

  await page.getByTestId('login-phone-number').fill(phone)
  await page.getByTestId('login-phone').locator('button[type="submit"]').click()

  const form = page.getByTestId('login-code')
  await expect(form, `${phone} was not offered a code step`).toBeVisible({ timeout: 20_000 })

  const field = form.getByTestId('login-otp-5')
  await expect(field, 'the issued code never arrived, so there is nothing to submit').not.toHaveValue('', { timeout: 20_000 })
  await form.locator('button[type="submit"]').click()
}

/**
 * Clear the mobile gate over the API (PHONE-VERIFY-001).
 *
 * The browser version lives in `registration-onboarding.spec.ts`, where the gate IS the subject.
 * This is for specs that build a fixture account and are about something else: they still have to
 * prove the number, because since PHONE-VERIFY-001 no account exists without one.
 *
 * The code is asked for and read back from `dev_code` — exposed outside production only, the same
 * affordance that keeps the email link walkable without a mail provider.
 */
export async function verifyMobileThroughApi(
  request: APIRequestContext,
  registrationId: string,
): Promise<void> {
  const issued = await request.post(`/api/v1/auth/registration/${registrationId}/resend`, {
    headers: await csrfHeaders(request),
    data: { channel: 'mobile' },
  })
  expect(issued.status(), 'a mobile challenge must be issuable').toBe(200)

  const code = (await issued.json()).data.verification.dev_code as string | null
  expect(code, 'no dev code was issued for the mobile challenge').toBeTruthy()

  const verified = await request.post(`/api/v1/auth/registration/${registrationId}/verify-mobile`, {
    headers: await csrfHeaders(request),
    data: { code },
  })
  expect(verified.status(), 'the mobile code must be accepted').toBe(200)
}

/**
 * A page is "empty" when the shell rendered and the content area did not.
 *
 * Measured AFTER the content area actually has something in it, because `goto` resolves on load and
 * React renders after that — measuring immediately reports every page as empty, which is a broken
 * test rather than a broken product.
 *
 * ## Why the ceiling is named and not 20000
 *
 * The rail walks were given `RAIL_PAINT_TIMEOUT` as their per-TEST budget, and this assertion — the
 * one that actually expires — was left at a bare twenty seconds. That is the same contradiction in
 * the other direction: raising the outer budget cannot help an inner wait that gives up first, and
 * the webkit leg went on failing with «Timeout: 20000ms» on `/app/subscriptions` while the test it
 * sat inside had forty-five seconds left to spend.
 *
 * The failure carried its own diagnosis: five requests reported «Load request cancelled», the two
 * font files among them, at test 446 of ~450 in a twenty-eight-minute run. Requests cancelled
 * including static assets is a document being torn down mid-load — the Vite dev server
 * re-optimising its module graph under a browser that had been hammering it for half an hour — not
 * a route that renders nothing. A route that renders nothing fails on all three browsers in two
 * seconds.
 *
 * Nothing is relaxed but the clock, and a slow paint no longer costs less time than the test it
 * runs inside is allowed to take. A page that never mounts still fails, with the same evidence
 * `walkRail` already collects.
 */
export async function contentLength(page: Page): Promise<number> {
  const main = page.locator('main')
  await expect(main).toBeVisible({ timeout: RAIL_PAINT_TIMEOUT })
  await expect
    .poll(async () => (await main.innerText()).trim().length, { timeout: RAIL_PAINT_TIMEOUT })
    .toBeGreaterThan(0)

  return (await main.innerText()).trim().length
}

/**
 * Walk a rail, and let a failure NAME itself.
 *
 * ## Why this replaced a bare `for` loop
 *
 * The agency walk failed once on webkit with `locator('main')` not found — and the report said
 * exactly that and nothing else. Which of the fifteen links? What did the browser have on screen?
 * The screenshot answered the second question and made the first one worse: the document was
 * **completely blank**. No shell, no navigation, no error boundary. That is not «a page rendered
 * empty», which is what this test is for; it is the application never mounting, and the two need
 * different people to look at them.
 *
 * A route that renders nothing still renders the shell around it, and would fail on all three
 * browsers. So the interesting evidence is the one thing nobody collected: the URL the browser
 * actually ended on, whether the document itself arrived, and what the console said while it did
 * not. All three are captured here and thrown WITH the failure, so the next occurrence is a
 * diagnosis instead of a hunt.
 *
 * Nothing is retried and no timeout is raised. The assertion is the same assertion.
 */
export async function walkRail(page: Page, hrefs: string[]): Promise<void> {
  /*
   * GATE-WK-001 — the walk claims the budget it is about to spend, so a caller cannot forget it.
   *
   * `contentLength()` waits `RAIL_PAINT_TIMEOUT` per page — forty-five seconds — and Playwright
   * stops a test at thirty by default. Every caller was expected to remember `test.setTimeout`, and
   * one that hand-rolled its own loop over three admin routes did not: the webkit leg died at 30.2
   * seconds against a wait that had never counted down from forty-five, and reported «rendered
   * nothing», which reads as a claim about the product rather than about the clock.
   *
   * Claimed here rather than asked for at each call site, because the number belongs to what spends
   * it. `Math.max` so a caller that already asked for more keeps it — shrinking a budget somebody
   * set deliberately would be this defect wearing the fix's clothes.
   */
  test.setTimeout(Math.max(test.info().timeout, railBudget(hrefs.length)))

  /*
   * Each problem is stamped with the address the main frame was on when it fired — and that is the
   * whole difference between evidence and noise here.
   *
   * The first version cleared this list immediately before `page.goto`, which is precisely when the
   * PREVIOUS page's in-flight requests are cancelled by the navigation that replaces it. Those
   * cancellations therefore landed in the NEW iteration's list, and being first they filled its
   * five-entry cap. That is what produced the most confident-looking line this helper has ever
   * printed — «requestfailed: …/api/v1/client-workspaces — Load request cancelled | requestfailed:
   * …/api/v1/projects — Load request cancelled | …fonts…» under a blank `/agency/tasks`, which reads
   * as «everything this page asked for was cancelled» and is really «the page before it ended
   * normally». Whatever actually broke was pushed out of the report by its own predecessor's exhaust.
   *
   * During a navigation the main frame still reports the OLD url until the new document commits, so
   * the stamp separates the two without needing to know which request belonged to which document.
   */
  const problems: Array<{ at: string; text: string }> = []
  const note = (text: string) => problems.push({ at: page.url(), text })

  page.on('console', (m) => {
    if (m.type() === 'error') note(`console: ${m.text()}`)
  })
  page.on('pageerror', (e) => note(`pageerror: ${e.message}`))
  page.on('requestfailed', (r) => note(`requestfailed: ${r.url()} — ${r.failure()?.errorText ?? '?'}`))

  /* A cancelled font is the least informative thing a torn-down page can say, and there are two of
     them on every navigation. Reported, never first, so a real failure cannot be crowded out. */
  const interesting = (text: string) => !/\.(woff2?|ttf|otf)\b/.test(text)

  for (const href of hrefs) {
    problems.length = 0

    const response = await page.goto(href)

    await expect(page.getByText(/later phase/i), `${href} is a placeholder`).toHaveCount(0)

    try {
      expect(await contentLength(page), `${href} rendered an empty page`).toBeGreaterThan(40)
    } catch (failure) {
      const body = (await page.locator('body').innerText().catch(() => '')).trim()

      /*
       * Did the module graph run, and if it did, what is the app waiting for?
       *
       * «The app never mounted», «the app mounted and rendered nothing» and «the app is still waiting
       * for its session» are three bugs with three different owners, and a blank body cannot tell any
       * of them apart — it reports all three as nothing.
       *
       * This was worth measuring rather than assuming. Hanging `/auth/me` alone reproduces the exact
       * shape this helper has been reporting as «the app never mounted»: 200, no `<main>`, no `<nav>`,
       * an empty body and NOTHING in the console. What it does not reproduce is an absent app —
       * `#root` has a child, because `RequireAuth` renders a full-screen spinner while the session
       * probe is in flight, and a spinner has no text. So the sentence was itself a wrong diagnosis,
       * printed with confidence, in the place everyone looked first.
       *
       * An empty `#root` means the entry module never executed, which points at the dev server. A
       * `#root` holding the spinner means the shell is alive and one request has not come back, which
       * points at the backend. The next occurrence says which.
       */
      const mount = await page.evaluate(() => {
        const root = document.getElementById('root')

        return {
          readyState: document.readyState,
          rootPresent: root !== null,
          rootChildren: root?.childElementCount ?? 0,
          /* `RequireAuth`'s session-probe spinner, by the label it already carries for screen readers. */
          waitingOnSession: document.querySelector('[aria-label="Loading"]') !== null,
          scripts: [...document.querySelectorAll('script[src]')].map((s) => s.getAttribute('src') ?? '').slice(0, 3),
        }
      }).catch(() => null)

      const here = problems.filter((p) => p.at === page.url())
      const carried = problems.length - here.length
      const ordered = [...here.filter((p) => interesting(p.text)), ...here.filter((p) => !interesting(p.text))]

      throw new Error(
        [
          `${href} did not render.`,
          `  document status : ${response?.status() ?? 'no response'}`,
          `  ended on        : ${page.url()}`,
          `  <main> present  : ${(await page.locator('main').count()) > 0}`,
          `  <nav> present   : ${(await page.locator('nav').count()) > 0}`,
          `  mount point     : ${mount === null ? '(the page could not be evaluated)' : `#root ${mount.rootPresent ? 'present' : 'ABSENT'}, ${mount.rootChildren} children, document ${mount.readyState}, scripts ${mount.scripts.join(', ') || '(none)'}`}`,
          `  waiting on      : ${mount === null ? '(unknown)' : mount.waitingOnSession ? 'the session probe — RequireAuth is still showing its spinner' : '(not the session probe)'}`,
          /* Says what it saw, not what it concluded — see the mount-point note above. */
          `  body text       : ${body === '' ? '(no text — which is also what a spinner looks like)' : body.slice(0, 200)}`,
          `  browser said    : ${ordered.length === 0 ? '(nothing on this page)' : ordered.slice(0, 12).map((p) => p.text).join(' | ')}`,
          `  carried over    : ${carried} event(s) from the page before this one, not counted above`,
          '',
          String(failure),
        ].join('\n'),
      )
    }
  }
}

/**
 * ADS-MANAGER-007 — the campaigns list is the Ads Manager, whose rows are the campaigns that reported in the period. A spec
 * that needs one SEEDED campaign's own page (its tabs, its settings, its links) opens it by address, found by name through
 * the same campaigns API the product reads, rather than by clicking a card in a list that no longer exists.
 */
export async function openCampaign(page: Page, projectId: string, name: string, portal: '/app' | '/agency' = '/app'): Promise<string> {
  const res = await page.request.get(`/api/v1/projects/${projectId}/campaigns?search=${encodeURIComponent(name)}&per_page=50`, { headers: API_HEADERS })
  const rows = ((await res.json()).data ?? []) as Array<{ id: string; name: string }>
  const found = rows.find((c) => c.name === name) ?? rows.find((c) => c.name.includes(name))
  if (!found) throw new Error(`seeded campaign "${name}" is missing — run the demo seeder`)
  await page.goto(`${portal}/campaigns/${projectId}/${found.id}`)
  return found.id
}

/**
 * Press a choice of a shared `Select` / `FilterSelect` / `PillSelect` (NO-SELECT-SHARED-001) — or a native `<select>` that is
 * still on a page not yet converted. One call for both so a spec does not care which the page draws today.
 */
export async function choose(control: Locator, pick: string | { index: number }): Promise<void> {
  const tag = await control.evaluate((el) => el.tagName)
  if (tag === 'SELECT') {
    if (typeof pick === 'string') await control.selectOption(pick)
    else await control.selectOption(pick)
    return
  }
  const group = (await control.getAttribute('role')) === 'radiogroup'
  if (!group) await control.click()
  const scope = group ? control : control.page().locator('[role="listbox"]')
  const items = scope.locator(group ? '[role="radio"]' : '[role="option"]')
  if (typeof pick === 'string') await scope.locator(`[data-value="${pick}"]`).first().click()
  else await items.nth(pick.index).click()
}

/** The chosen value of a native select or of the shared pill / chip group. */
export async function chosenValue(control: Locator): Promise<string> {
  return control.evaluate((el) => {
    if (el.tagName === 'SELECT') return (el as HTMLSelectElement).value
    if (el.getAttribute('role') === 'radiogroup') return el.querySelector('[aria-checked="true"]')?.getAttribute('data-value') ?? ''
    return el.getAttribute('data-value') ?? ''
  })
}

/** The values a native select or a shared pill / chip group offers (a pill is opened to read its panel, then closed). */
export async function offeredValues(control: Locator): Promise<string[]> {
  if ((await control.evaluate((el) => el.tagName)) === 'SELECT') {
    return control.locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value))
  }
  if ((await control.getAttribute('role')) === 'radiogroup') {
    return control.locator('[role="radio"]').evaluateAll((os) => os.map((o) => (o as HTMLElement).dataset.value ?? ''))
  }
  await control.click()
  const values = await control.page().locator('[role="listbox"] [role="option"]').evaluateAll((os) => os.map((o) => (o as HTMLElement).dataset.value ?? ''))
  await control.click() // the pill's own press closes it; Escape would also close a dialog around it
  return values
}

/** Value and visible label of every choice a native select or the shared pill / chip group offers. */
export async function offeredChoices(control: Locator): Promise<Array<{ value: string; label: string }>> {
  if ((await control.evaluate((el) => el.tagName)) === 'SELECT') {
    return control.locator('option').evaluateAll((os) => os.map((o) => ({ value: (o as HTMLOptionElement).value, label: (o as HTMLOptionElement).text })))
  }
  const read = (nodes: Element[]) => nodes.map((o) => ({ value: (o as HTMLElement).dataset.value ?? '', label: (o.textContent ?? '').trim() }))
  if ((await control.getAttribute('role')) === 'radiogroup') return control.locator('[role="radio"]').evaluateAll(read)
  await control.click()
  const out = await control.page().locator('[role="listbox"] [role="option"]').evaluateAll(read)
  await control.click() // the pill's own press closes it; Escape would also close a dialog around it
  return out
}

/**
 * REPORTS-BY-CLIENT-001 / REPORTS-TABLE-001 — a report's formats and PDF options sit in its row's «تصدير» menu.
 *
 * The row is brought to the middle of the screen first: the menu closes on a scroll (as every menu of this kind does), so a
 * panel that opened below the fold would close the moment a click scrolled to it. It is opened again if a late layout move
 * closed it, and the formats are looked for only once it shows them.
 */
export async function openReportExports(page: Page, reportId: string): Promise<void> {
  const row = page.getByTestId(`report-row-${reportId}`)
  await row.waitFor({ state: 'visible', timeout: 20_000 })
  // The row settles once the project's links are read (its links cell is drawn then): a menu opened before that moves out from
  // under the pointer and closes.
  await expect(row.locator('[data-testid^="report-new-link-empty-"], [data-testid^="report-links-toggle-"]').first()).toBeVisible({ timeout: 20_000 })
  await row.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior }))
  await expect(async () => {
    // A press on the summary toggles the menu: press it only when the menu is closed.
    if (!(await page.getByTestId(`report-exports-${reportId}`).isVisible())) await page.getByTestId(`report-export-open-${reportId}`).click()
    await expect(page.getByTestId(`report-exports-${reportId}`)).toBeVisible({ timeout: 1_500 })
  }).toPass({ timeout: 20_000 })
}

/**
 * Do one thing inside a report row's «تصدير» menu, reopening it if it closed in between.
 *
 * The menu is a hover menu: it closes when the pointer leaves it and on any scroll, and a row that is redrawn while a report or an
 * export finishes can move it out from under the pointer. So the step and the opening are retried together, and a step that
 * already happened (a click that sent its request) is not repeated: `act` resolves once and the loop ends there.
 */
export async function inReportExports(page: Page, reportId: string, act: () => Promise<unknown>): Promise<void> {
  await openReportExports(page, reportId)
  await expect(async () => {
    if (!(await page.getByTestId(`report-exports-${reportId}`).isVisible())) await page.getByTestId(`report-export-open-${reportId}`).click()
    await act()
  }).toPass({ timeout: 30_000 })
}
