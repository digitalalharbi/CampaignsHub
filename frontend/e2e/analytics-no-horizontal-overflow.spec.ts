import { expect, test } from '@playwright/test'
import { AUTH, seededProject, selectProject } from './helpers'

/**
 * LAYOUT-CONSTITUTION-001 (Owner, 2026-12-18) — the INTERNAL analytics pages never move sideways either.
 *
 * The client link passing its own walk (`page-no-horizontal-overflow.spec.ts`) proves nothing about the signed-in analytics: they are a different
 * page with different parts. This walks every analytics tab at 360, 768, 1366 and 1920 px, in light and dark, and names the first element that
 * crosses the viewport so the cause is read from the failure. A table or chart that needs more room scrolls INSIDE its own container
 * (`.overflow-x-auto` / `[data-scroll-inside]`); the page itself never does, and nothing is hidden or clipped to pass.
 */
test.use({ storageState: AUTH.owner })

const STORE_PROJECT = 'متجر تجريبي — Demo'
const TABS = ['performance', 'objective', 'budget', 'platforms', 'audience', 'accounts', 'campaigns', 'ad_sets', 'ads', 'creative', 'funnel', 'store', 'site', 'quality', 'live']
const WIDTHS = [360, 768, 1366, 1920]

for (const theme of ['light', 'dark'] as const) {
  for (const width of WIDTHS) {
    test(`analytics at ${width}px, ${theme}: no tab moves the page sideways`, async ({ page, request }) => {
      test.setTimeout(480_000)
      await page.emulateMedia({ colorScheme: theme })
      await page.addInitScript((t) => {
        try { localStorage.setItem('campaign-hub-theme', t) } catch { /* storage unavailable: the media preference still applies */ }
      }, theme)
      await page.setViewportSize({ width, height: 900 })
      await selectProject(page, await seededProject(request, STORE_PROJECT))

      const failures: string[] = []
      for (const tab of TABS) {
        await page.goto(`/agency/analytics?tab=${tab}`)
        await expect(page.locator('main')).toBeVisible({ timeout: 30_000 })
        await page.waitForLoadState('networkidle').catch(() => undefined)
        await page.waitForTimeout(600)

        const read = await page.evaluate(() => {
          const root = document.documentElement
          const offenders = [...document.querySelectorAll<HTMLElement>('body *')]
            .filter((el) => {
              const box = el.getBoundingClientRect()
              if (box.width === 0 || getComputedStyle(el).position === 'fixed') return false

              return box.right > root.clientWidth + 1 && !el.closest('.overflow-x-auto, [data-scroll-inside]') && box.left > -5000
            })
            .slice(0, 3)
            .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 50)} right=${Math.round(el.getBoundingClientRect().right)}`)

          // Elements inside a scroller are excluded above; an absolutely positioned one can still escape its clip, so name them too.
          const candidates = [...document.querySelectorAll<HTMLElement>('body *')].filter((el) => {
            const box = el.getBoundingClientRect()

            return box.width > 0 && (box.right > root.clientWidth + 1 || box.left < -1) && getComputedStyle(el).position !== 'fixed' && box.left > -5000 && !el.closest('[data-testid="analytics-tabs"]')
          })
          const escaped = candidates
            .filter((el) => !el.parentElement || !candidates.includes(el.parentElement))
            .slice(0, 5)
            .map((el) => `${el.tagName.toLowerCase()}[${el.getAttribute('data-testid') ?? ''}].${String(el.className).slice(0, 60)} left=${Math.round(el.getBoundingClientRect().left)} right=${Math.round(el.getBoundingClientRect().right)}`)

          return { page: root.scrollWidth, room: root.clientWidth, offenders: offenders.length > 0 ? offenders : escaped }
        })

        if (read.page > read.room + 1) failures.push(`${tab}: page ${read.page}px in ${read.room}px — ${read.offenders.join(' | ')}`)
      }

      expect(failures, 'tabs that moved the page sideways').toEqual([])
    })
  }
}
