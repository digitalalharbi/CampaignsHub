import { expect, test, type Page } from '@playwright/test'
import { AUTH, choose, switchToEnglish } from './helpers'

/**
 * ADMIN-SETTINGS-WALK-001 — every console setting saves, and what it saved is what the server now holds.
 *
 * Owner 2026-12-28: «تحقق 100% من ان جميع الاعدادات تعمل بشكل صحيح تماما بدون اي تعطل». Each test drives the page the way the
 * owner does — the change, a press on «حفظ» without a reason (which must say so and send nothing), a ready reason, «حفظ» — then
 * reads the setting back from the API, not from the page, and puts it back the same way so the rest of the suite sees the seed.
 */
test.use({ storageState: AUTH.admin })

async function read<T = Record<string, unknown>>(page: Page, path: string): Promise<T> {
  return page.evaluate(async (p) => {
    const res = await fetch(`/api/v1${p}`, { credentials: 'include', headers: { Accept: 'application/json' } })
    const body = await res.json()
    return body.data
  }, path) as Promise<T>
}

type Tenant = { id: string; slug: string; status: string }
async function tenant(page: Page, slug: string): Promise<Tenant> {
  const data = await read<{ tenants: Tenant[] }>(page, `/admin/tenants?q=${slug}`)
  const t = data.tenants.find((x) => x.slug === slug)
  if (!t) throw new Error(`seeded workspace ${slug} is missing`)
  return t
}

async function openWorkspace(page: Page, slug: string, part: 'subscription' | 'people' | 'limits' | 'addons') {
  await page.goto('/admin/workspaces')
  await switchToEnglish(page)
  await page.getByTestId('owner-workspaces-search').fill(slug)
  await page.getByTestId(`ws-manage-${slug}`).click()
  await page.getByTestId(`workspace-parts-${part}`).click()
}

const SLUG = 'demo-qimam-consulting'

test.describe('a workspace: limits, features, credits and status', () => {
  test('a cap is raised with +10, read back, and returned to the plan', async ({ page }) => {
    await openWorkspace(page, SLUG, 'limits')
    const { id } = await tenant(page, SLUG)

    await page.getByTestId('limit-edit-projects').click()
    await page.getByTestId('limit-mode-cap').click()
    await page.getByTestId('limit-value').fill('7')
    await page.getByTestId('limit-plus-10').click()
    await page.getByTestId('limit-save').click()
    await expect(page.getByTestId('limit-reason-missing')).toBeVisible()
    await page.getByTestId('limit-reason-ready').first().click()
    await page.getByTestId('limit-save').click()
    await expect(page.getByTestId('limit-form-projects')).toHaveCount(0)

    const after = await read<{ limits: { metric: string; effective_limit: number | null; override: unknown }[] }>(page, `/admin/tenants/${id}/limits`)
    expect(after.limits.find((l) => l.metric === 'projects')?.effective_limit).toBe(17)

    await page.getByTestId('limit-edit-projects').click()
    await page.getByTestId('limit-mode-inherit').click()
    await page.getByTestId('limit-reason-ready').last().click()
    await page.getByTestId('limit-save').click()
    await expect.poll(async () => (await read<{ limits: { metric: string; override: unknown }[] }>(page, `/admin/tenants/${id}/limits`))
      .limits.find((l) => l.metric === 'projects')?.override ?? null).toBeNull()
  })

  test('a feature is switched off for one workspace, read back, and returned to its plan', async ({ page }) => {
    await openWorkspace(page, SLUG, 'limits')
    const { id } = await tenant(page, SLUG)
    const caps = await read<{ capabilities: { module: string; entitled: boolean; tenant_switch: boolean | null }[] }>(page, `/admin/tenants/${id}/capabilities`)
    const module = caps.capabilities.find((c) => c.entitled && c.tenant_switch === null)?.module
    test.skip(!module, 'no inherited, entitled feature in the seed')

    await page.getByTestId(`tenant-feature-${module}-off`).click()
    await page.getByTestId('feature-save').click()
    await expect(page.getByTestId('feature-reason-missing')).toBeVisible()
    await page.getByTestId('feature-reason-ready').first().click()
    await page.getByTestId('feature-save').click()
    await expect.poll(async () => (await read<typeof caps>(page, `/admin/tenants/${id}/capabilities`))
      .capabilities.find((c) => c.module === module)?.tenant_switch).toBe(false)

    await page.getByTestId(`tenant-feature-${module}-inherit`).click()
    await page.getByTestId('feature-reason-ready').last().click()
    await page.getByTestId('feature-save').click()
    await expect.poll(async () => (await read<typeof caps>(page, `/admin/tenants/${id}/capabilities`))
      .capabilities.find((c) => c.module === module)?.tenant_switch ?? null).toBeNull()
  })

  test('invoices are closed for the whole workspace with a reason, read back, and opened again', async ({ page }) => {
    await openWorkspace(page, SLUG, 'limits')
    const { id } = await tenant(page, SLUG)
    type Sections = { sections: { key: string; open: boolean }[] }
    const openOf = async (key: string) => (await read<Sections>(page, `/admin/tenants/${id}/sections`)).sections.find((s) => s.key === key)?.open

    await page.getByTestId('tenant-section-invoices').click()
    await page.getByTestId('sections-save').click()
    await expect(page.getByTestId('sections-reason-missing')).toBeVisible()
    await page.getByTestId('sections-reason-ready').first().click()
    await page.getByTestId('sections-save').click()
    await expect.poll(() => openOf('invoices')).toBe(false)
    expect(await openOf('budgets')).toBe(true)

    await page.getByTestId('tenant-section-invoices').click()
    await page.getByTestId('sections-reason-ready').last().click()
    await page.getByTestId('sections-save').click()
    await expect.poll(() => openOf('invoices')).toBe(true)
  })

  test('the usage balance is adjusted once, with a reason, and taken back', async ({ page }) => {
    await openWorkspace(page, SLUG, 'addons')
    const { id } = await tenant(page, SLUG)
    const before = (await read<{ balance: string }>(page, `/admin/tenants/${id}/credits`)).balance

    await page.getByTestId('tenant-credits-amount').fill('12')
    await page.getByTestId('tenant-credits-submit').click()
    await expect(page.getByTestId('tenant-credits-reason-pick-missing')).toBeVisible()
    await page.getByTestId('tenant-credits-reason-pick-ready').first().click()
    await page.getByTestId('tenant-credits-submit').click()
    await expect.poll(async () => Number((await read<{ balance: string }>(page, `/admin/tenants/${id}/credits`)).balance)).toBe(Number(before) + 12)

    await page.getByTestId('tenant-credits-amount').fill('-12')
    await page.getByTestId('tenant-credits-reason-pick-ready').last().click()
    await page.getByTestId('tenant-credits-submit').click()
    await expect.poll(async () => Number((await read<{ balance: string }>(page, `/admin/tenants/${id}/credits`)).balance)).toBe(Number(before))
  })

  test('a workspace is suspended with a reason and reactivated', async ({ page }) => {
    await page.goto('/admin/workspaces')
    await switchToEnglish(page)
    await page.getByTestId('owner-workspaces-search').fill(SLUG)

    await page.getByTestId(`tenant-suspend-${SLUG}`).click()
    await page.getByTestId('tenant-status-confirm').click()
    await expect(page.getByTestId('tenant-status-reason-pick-missing')).toBeVisible()
    await page.getByTestId('tenant-status-reason-pick-ready').first().click()
    await page.getByTestId('tenant-status-confirm').click()
    await expect.poll(async () => (await tenant(page, SLUG)).status).toBe('suspended')

    await page.getByTestId(`tenant-reactivate-${SLUG}`).click()
    await page.getByTestId('tenant-status-reason-pick-ready').first().click()
    await page.getByTestId('tenant-status-confirm').click()
    await expect.poll(async () => (await tenant(page, SLUG)).status).toBe('active')
  })
})

test.describe('the catalogue: plans, add-ons, usage and tax', () => {
  test('a plan’s cap and service are changed in its editor, read back, and returned', async ({ page }) => {
    await page.goto('/admin/billing')
    await switchToEnglish(page)
    type Plan = { code: string; limits: Record<string, number | null>; features: Record<string, unknown> }
    const plan = async () => (await read<{ plans: Plan[] }>(page, '/admin/plans')).plans.find((p) => p.code === 'solo')!
    const before = await plan()

    await page.getByTestId('plan-edit-solo').click()
    await page.getByTestId('plan-parts-caps').click()
    await page.getByTestId('plan-limit-solo-clients').fill('41')
    await page.getByTestId('plan-parts-services').click()
    await page.getByTestId('plan-feature-solo-white_label').click()
    await page.getByTestId('plan-save-solo').click()
    await expect(page.getByTestId('plan-reason-solo-missing')).toBeVisible()
    await page.getByTestId('plan-reason-solo-ready').first().click()
    await page.getByTestId('plan-save-solo').click()
    await expect(page.getByTestId('plan-editor')).toBeHidden()
    await expect.poll(async () => (await plan()).limits.clients).toBe(41)
    expect((await plan()).features.white_label).toBe(before.features.white_label !== true)

    // Back to the seed, through the same window.
    await page.getByTestId('plan-edit-solo').click()
    await page.getByTestId('plan-parts-caps').click()
    await page.getByTestId('plan-limit-solo-clients').fill(before.limits.clients === null || before.limits.clients === undefined ? '' : String(before.limits.clients))
    await page.getByTestId('plan-parts-services').click()
    await page.getByTestId('plan-feature-solo-white_label').click()
    await page.getByTestId('plan-reason-solo-ready').last().click()
    await page.getByTestId('plan-save-solo').click()
    await expect.poll(async () => (await plan()).limits.clients ?? null).toBe(before.limits.clients ?? null)
  })

  test('an add-on is priced with a reason, read back, and its price put back', async ({ page }) => {
    await page.goto('/admin/addons')
    await switchToEnglish(page)
    type Addon = { code: string; price_monthly: string | null }
    const addon = async () => (await read<{ addons: Addon[] }>(page, '/admin/addons')).addons.find((a) => a.code === 'extra_projects_5')!
    const before = await addon()

    await page.getByTestId('admin-addon-price-extra_projects_5').fill('77')
    await page.getByTestId('admin-addon-save-extra_projects_5').click()
    await expect(page.getByTestId('admin-addon-reason-extra_projects_5-pick-missing')).toBeVisible()
    await page.getByTestId('admin-addon-reason-extra_projects_5-pick-ready').first().click()
    await page.getByTestId('admin-addon-save-extra_projects_5').click()
    await expect.poll(async () => Number((await addon()).price_monthly)).toBe(77)

    await page.getByTestId('admin-addon-price-extra_projects_5').fill(before.price_monthly === null ? '' : String(Number(before.price_monthly)))
    await page.getByTestId('admin-addon-reason-extra_projects_5-pick-ready').last().click()
    await page.getByTestId('admin-addon-save-extra_projects_5').click()
    await expect.poll(async () => (await addon()).price_monthly === null ? null : Number((await addon()).price_monthly))
      .toBe(before.price_monthly === null ? null : Number(before.price_monthly))
  })

  test('a usage allowance is set per plan, read back, and cleared', async ({ page }) => {
    await page.goto('/admin/usage')
    await switchToEnglish(page)
    type Meter = { code: string; included_per_plan: Record<string, number | null> }
    const meter = async () => (await read<{ meters: Meter[] }>(page, '/admin/usage/meters')).meters.find((m) => m.code === 'sms_verifications')!
    const before = (await meter()).included_per_plan.team ?? null

    await page.getByTestId('admin-meter-included-sms_verifications-team').fill('333')
    await page.getByTestId('admin-meter-save-sms_verifications').click()
    await expect(page.getByTestId('admin-meter-reason-sms_verifications-pick-missing')).toBeVisible()
    await page.getByTestId('admin-meter-reason-sms_verifications-pick-ready').first().click()
    await page.getByTestId('admin-meter-save-sms_verifications').click()
    await expect.poll(async () => (await meter()).included_per_plan.team).toBe(333)

    await page.getByTestId('admin-meter-included-sms_verifications-team').fill(before === null ? '' : String(before))
    await page.getByTestId('admin-meter-reason-sms_verifications-pick-ready').last().click()
    await page.getByTestId('admin-meter-save-sms_verifications').click()
    await expect.poll(async () => (await meter()).included_per_plan.team ?? null).toBe(before)
  })

  test('a tax edition’s price basis is switched with a reason, read back, and switched back', async ({ page }) => {
    await page.goto('/admin/tax')
    await switchToEnglish(page)
    type Edition = { number: number; prices_include_vat: boolean }
    const editions = async () => (await read<{ editions: Edition[] }>(page, '/admin/tax')).editions
    const first = (await editions())[0]
    test.skip(!first, 'no tax edition in the seed')
    const n = first.number
    const flip = (inclusive: boolean) => (inclusive ? 'exclusive' : 'inclusive')

    await choose(page.getByTestId(`tax-basis-${n}`), flip(first.prices_include_vat))
    await page.getByTestId(`tax-save-${n}`).click()
    await expect(page.getByTestId(`tax-reason-${n}-pick-missing`)).toBeVisible()
    await page.getByTestId(`tax-reason-${n}-pick-ready`).first().click()
    await page.getByTestId(`tax-save-${n}`).click()
    await expect.poll(async () => (await editions()).find((e) => e.number === n)?.prices_include_vat).toBe(!first.prices_include_vat)

    await choose(page.getByTestId(`tax-basis-${n}`), first.prices_include_vat ? 'inclusive' : 'exclusive')
    await page.getByTestId(`tax-reason-${n}-pick-ready`).last().click()
    await page.getByTestId(`tax-save-${n}`).click()
    await expect.poll(async () => (await editions()).find((e) => e.number === n)?.prices_include_vat).toBe(first.prices_include_vat)
  })
})

test.describe('the system: mail, codes, features and the AI allowance', () => {
  test('a mail group is stopped with a reason, read back, and started again', async ({ page }) => {
    await page.goto('/admin/email')
    await switchToEnglish(page)
    const on = async () => (await read<{ switches: Record<string, boolean> }>(page, '/admin/mail-controls')).switches.digests

    expect(await on()).toBe(true)
    await page.getByTestId('mail-switch-digests').uncheck()
    await page.getByTestId('mail-controls-save').click()
    await expect(page.getByTestId('mail-controls-reason-pick-missing')).toBeVisible()
    await page.getByTestId('mail-controls-reason-pick-ready').first().click()
    await page.getByTestId('mail-controls-save').click()
    await expect.poll(on).toBe(false)

    await page.getByTestId('mail-switch-digests').check()
    await page.getByTestId('mail-controls-reason-pick-ready').last().click()
    await page.getByTestId('mail-controls-save').click()
    await expect.poll(on).toBe(true)
  })

  test('a sign-in code route is stopped only after its risk is confirmed, and started again', async ({ page }) => {
    await page.goto('/admin/settings')
    await switchToEnglish(page)
    await page.getByTestId('admin-settings-tab-registration').click()
    const on = async () => (await read<{ switches: Record<string, boolean> }>(page, '/admin/auth-code-switches')).switches.recovery_sms_code

    const start = await on()
    await page.getByTestId('code-switch-recovery_sms_code').click()
    await page.getByTestId('code-switches-reason-pick-ready').first().click()
    if (start) {
      await page.getByTestId('code-switches-save').click()
      await expect(page.getByTestId('code-switches-save-blocked')).toBeVisible()
      await page.getByTestId('code-switches-confirm').check()
    }
    await page.getByTestId('code-switches-save').click()
    await expect.poll(on).toBe(!start)

    await page.getByTestId('code-switch-recovery_sms_code').click()
    await page.getByTestId('code-switches-reason-pick-ready').last().click()
    if (!start) await page.getByTestId('code-switches-confirm').check()
    await page.getByTestId('code-switches-save').click()
    await expect.poll(on).toBe(start)
  })

  test('a feature is switched off for everyone with a reason, read back, and on again', async ({ page }) => {
    await page.goto('/admin/features')
    await switchToEnglish(page)
    type Cap = { module: string; platform_disabled: boolean; disabled_by_environment: boolean }
    const caps = async () => (await read<{ capabilities: Cap[] }>(page, '/admin/capabilities')).capabilities
    const target = (await caps()).find((c) => !c.platform_disabled && !c.disabled_by_environment)
    test.skip(!target, 'no switchable feature in the seed')
    const module = target!.module

    await page.getByTestId(`feature-toggle-${module}`).click()
    await page.getByTestId('dialog-confirm').click()
    await expect(page.getByTestId('dialog-missing')).toBeVisible()
    await page.getByTestId('dialog-input').fill('E2E settings walk')
    await page.getByTestId('dialog-confirm').click()
    await expect.poll(async () => (await caps()).find((c) => c.module === module)?.platform_disabled).toBe(true)

    await page.getByTestId(`feature-toggle-${module}`).click()
    await page.getByTestId('dialog-input').fill('E2E settings walk, back on')
    await page.getByTestId('dialog-confirm').click()
    await expect.poll(async () => (await caps()).find((c) => c.module === module)?.platform_disabled).toBe(false)
  })

  test('the platform AI allowance per plan is saved and read back', async ({ page }) => {
    await page.goto('/admin/settings/ai')
    await switchToEnglish(page)
    type Settings = { allowance: { plans: { code: string; messages: number | null }[] } }
    const messages = async (code: string) => (await read<Settings>(page, '/admin/settings/ai')).allowance.plans.find((p) => p.code === code)?.messages ?? null
    const code = (await read<Settings>(page, '/admin/settings/ai')).allowance.plans[0]?.code
    test.skip(!code, 'no plan rows in the allowance')
    const before = await messages(code!)

    await page.getByTestId(`ai-allowance-${code}`).fill('123')
    await page.getByTestId('ai-allowance-save').click()
    await expect.poll(async () => messages(code!)).toBe(123)

    await page.getByTestId(`ai-allowance-${code}`).fill(before === null ? '' : String(before))
    await page.getByTestId('ai-allowance-save').click()
    await expect.poll(async () => messages(code!)).toBe(before)
  })
})
