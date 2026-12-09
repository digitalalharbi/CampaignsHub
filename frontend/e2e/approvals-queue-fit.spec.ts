import { expect, test, type Page } from '@playwright/test'
import { AUTH, seededProject, selectProject } from './helpers'

/**
 * APPROVALS-THIN-QUEUE-001 — the approvals queue is one column of small cards as wide as the page (Owner 2026-12-09 09:26:
 * never a centred column), «اعتماد» / «رفض» under each card at its full width, and it fits every phone and desktop width in
 * every browser: never sideways, nothing outside its card.
 *
 * The list is served from a fixture (long Latin names beside Arabic labels, a budget request, a pause, a decided one) so
 * the layout is measured on the hardest text the page meets, without touching a real request.
 */
test.use({ storageState: AUTH.owner, locale: 'ar-SA' })

const base = { agent: 'rules', external_account_id: 'a1', violations: [], decided_at: null, decision_note: null, expires_at: null, executed_at: null, created_at: null }
const PROPOSALS = [
  {
    ...base, id: 'a', provider: 'snapchat', target_type: 'ad_set', target_external_id: 's1', action: 'set_daily_budget', payload: { daily_budget: 72 },
    current_daily_budget: 60, currency: 'USD', status: 'pending', client: 'متجر القهوة', account: 'coffee_store_main_account',
    display: { currency: 'SAR', daily_budget: 270, current_daily_budget: 225, converted: true, source_currency: 'USD', reason: null },
    target: { name: 'Copy of 27Oct 2026 ــ Sales ــ Purchase ــ KSA ــ 18+ ــ Broad ــ All Placements', status: 'active', campaign: '27Oct 2026 ــ Store ــ Sales ــ Purchase ــ KSA', ad_set: null },
    reason: 'Rule «متجر القهوة ــ توصية رفع 20% عند تحسن تكلفة النتيجة» (campaign «27Oct»): cpa_change_pct@7d = -38.54; conversions@7d = 28; budget_utilization@7d = 99.62; age_days@7d = 41.88; delivery_status@7d = active',
  },
  {
    ...base, id: 'b', provider: 'tiktok', target_type: 'ad', target_external_id: 'ad1', action: 'pause', payload: null, currency: 'USD', status: 'pending',
    client: 'متجر العطور', account: 'perfume_ads', target: { name: '02Dec 2026 ــ UGC ــ Video 3', status: 'active', campaign: '01Dec 2026 ــ Perfume ــ Sales', ad_set: '01Dec 2026 ــ Broad ــ 18+' },
    reason: 'Rule «إيقاف إعلان يصرف بدون نتائج» (campaign «x»): spend@7d = 120; result_count@7d = 0; age_days@7d = 9.2',
  },
  {
    ...base, id: 'c', provider: 'meta', target_type: 'campaign', target_external_id: 'c1', action: 'pause', payload: null, currency: 'USD', status: 'executed', verification: 'verified',
    client: 'متجر العطور', account: 'perfume_meta', target: { name: '15Nov 2026 ــ Perfume ــ Traffic', status: 'paused', campaign: null, ad_set: null },
    reason: 'Rule «إيقاف حملة بدون نتائج» (campaign «x»): spend@7d = 80; result_count@7d = 0',
  },
]

let projectId = ''

test.beforeAll(async ({ request }) => {
  projectId = await seededProject(request, 'متجر تجريبي — Demo')
})

async function open(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height })
  await selectProject(page, projectId)
  await page.route(/\/agent-proposals(\?[^/]*)?$/, (route) => (route.request().method() === 'GET'
    ? route.fulfill({ json: { success: true, message: '', data: { proposals: PROPOSALS, limits: { max_increase_percent: 20, daily_budget_ceiling: null } }, meta: {}, errors: null } })
    : route.fulfill({ status: 409, json: { success: false, message: 'not in this test', data: null, meta: {}, errors: null } })))
  await page.goto('/agency/agents/approvals')
  await expect(page.getByTestId('proposal-a')).toBeVisible({ timeout: 30_000 })
}

function measure(page: Page) {
  return page.evaluate(() => {
    const box = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)?.getBoundingClientRect() ?? null
    const cards = ['a', 'b', 'c'].map((id) => {
      const card = box(`proposal-${id}`)!
      const approve = box(`proposal-${id}-approve`)
      const reject = box(`proposal-${id}-reject`)
      const decision = box(`proposal-${id}-decision`)!

      return {
        id, left: card.left, right: card.right, width: card.width, height: card.height,
        approve: approve && { left: approve.left, right: approve.right, top: approve.top, width: approve.width, height: approve.height },
        reject: reject && { left: reject.left, right: reject.right, top: reject.top, width: reject.width, height: reject.height },
        decisionBottom: decision.bottom,
      }
    })

    const list = document.querySelector<HTMLElement>('[data-testid="approvals-list"]')!
    const listBox = list.getBoundingClientRect()
    const pad = parseFloat(getComputedStyle(list).paddingInlineStart)

    return { sideways: document.documentElement.scrollWidth - window.innerWidth, viewport: window.innerWidth, listWidth: listBox.width - pad, cards }
  })
}

for (const [width, height] of [[360, 740], [390, 844], [768, 1024], [1366, 768]] as const) {
  test(`approvals queue fits at ${width}px: one column, no sideways scroll, decide under the card at its full width`, async ({ page }) => {
    await open(page, width, height)
    const m = await measure(page)

    expect(m.sideways, 'the page never scrolls sideways').toBeLessThanOrEqual(1)
    const lefts = new Set(m.cards.map((c) => Math.round(c.left)))
    expect(lefts.size, 'one column: every card starts at the same edge').toBe(1)

    for (const c of m.cards) {
      expect(c.left, `${c.id} inside the screen`).toBeGreaterThanOrEqual(-1)
      expect(c.right, `${c.id} inside the screen`).toBeLessThanOrEqual(m.viewport + 1)
      expect(Math.abs(c.width - m.listWidth), `${c.id} spans the page, never a centred column`).toBeLessThanOrEqual(1)
      if (c.id === 'b') expect(c.height, 'a pause card stays small').toBeLessThanOrEqual(200)
      if (c.id === 'c') {
        expect(c.approve, 'a decided request offers no decision').toBeNull()
        continue
      }

      const a = c.approve!
      const r = c.reject!
      expect(a.top, `${c.id}: the buttons sit under the decision`).toBeGreaterThan(c.decisionBottom)
      expect(Math.abs(a.top - r.top), `${c.id}: approve and reject side by side`).toBeLessThanOrEqual(1)
      expect(a.width + r.width, `${c.id}: the two buttons span the card`).toBeGreaterThan(c.width - 40)
      for (const b of [a, r]) {
        expect(b.left).toBeGreaterThanOrEqual(c.left - 1)
        expect(b.right).toBeLessThanOrEqual(c.right + 1)
        expect(b.height, 'a button a finger can press').toBeGreaterThanOrEqual(width < 640 ? 39 : 31)
      }
    }
  })
}

test('the rule\'s measurements open in place and keep the page from scrolling sideways on a phone', async ({ page }) => {
  await open(page, 360, 740)
  const details = page.getByTestId('proposal-a-details')
  await expect(details).not.toHaveAttribute('open')
  await expect(page.getByTestId('proposal-a-rule')).toContainText('توصية رفع 20%')
  await details.locator('summary').click()
  await expect(details).toHaveAttribute('open', '')
  await expect(details).toContainText('عمر الإعلان: 42 يومًا')
  expect((await measure(page)).sideways).toBeLessThanOrEqual(1)
})
