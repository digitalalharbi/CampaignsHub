import { expect, test } from '@playwright/test'

/**
 * LAYOUT-CONSTITUTION-001 (Owner, 2026-12-18) — the PAGE never moves sideways, on any view of a client link, at any phone or desktop width.
 *
 * A table or a chart that needs more room scrolls INSIDE its own container; it never widens the page, and the cure is never to hide or clip the
 * overflowing content. This walks every view of the live link at three widths and names the first element that crosses the viewport, so the
 * root cause is read from the failure and not guessed.
 */
const TOKEN = 'demo-live-report-token'
const VIEWS = ['summary', 'dashboard', 'platforms', 'content', 'website', 'store', 'tables']

for (const theme of ['light', 'dark'] as const) {
 for (const width of [360, 768, 1366, 1920]) {
  for (const view of VIEWS) {
    test(`the link's «${view}» view at ${width}px, ${theme}, does not move the page sideways`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme })
      await page.setViewportSize({ width, height: 900 })
      await page.goto(`/r/${TOKEN}?view=${view}`)
      await expect(page.locator('main')).toBeVisible({ timeout: 30_000 })
      await page.waitForLoadState('networkidle').catch(() => undefined)

      const read = await page.evaluate(() => {
        const root = document.documentElement
        const offenders = [...document.querySelectorAll<HTMLElement>('body *')]
          .filter((el) => {
            const box = el.getBoundingClientRect()
            if (box.width === 0 || getComputedStyle(el).position === 'fixed') return false
            // Inside a container that scrolls on purpose the element may be wide; only what crosses the viewport itself counts.
            return box.right > root.clientWidth + 1 && !el.closest('.overflow-x-auto, [data-scroll-inside]') && box.left > -5000
          })
          .slice(0, 3)
          .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)} right=${Math.round(el.getBoundingClientRect().right)}`)

        return { page: root.scrollWidth, room: root.clientWidth, offenders }
      })

      expect(read.page, `the page is ${read.page}px in ${read.room}px; first offenders: ${read.offenders.join(' | ')}`).toBeLessThanOrEqual(read.room + 1)
    })
  }
}
}
