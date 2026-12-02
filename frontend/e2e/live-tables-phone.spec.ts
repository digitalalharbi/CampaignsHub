import { expect, test } from '@playwright/test'

/**
 * TABLE-FITS-PHONE-001 — on a phone the shared table carried a 640px floor, so every table of a client link scrolled
 * sideways inside its card, a short daily log included. The floor starts at `sm` now: a table that fits is not scrolled,
 * and the page itself never moves sideways.
 */
const TOKEN = 'demo-live-report-token'

for (const width of [360, 390, 414]) {
  test(`the link's tables at ${width}px: the page holds, no table is forced to 640px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    await page.goto(`/r/${TOKEN}?view=tables`)
    await expect(page.getByTestId('tables-days')).toBeVisible({ timeout: 30_000 })

    const read = await page.evaluate(() => {
      const tables = [...document.querySelectorAll<HTMLElement>('.overflow-x-auto > table')]
      return {
        page: document.documentElement.scrollWidth,
        inner: window.innerWidth,
        tables: tables.map((table) => {
          const wrap = table.parentElement as HTMLElement
          return { columns: table.querySelectorAll('thead th').length, floor: getComputedStyle(table).minWidth, wide: wrap.scrollWidth, room: wrap.clientWidth }
        }),
      }
    })

    expect(read.page, 'the page never scrolls sideways').toBeLessThanOrEqual(read.inner + 1)
    expect(read.tables.length).toBeGreaterThan(0)
    for (const table of read.tables) {
      expect(table.floor, 'no 640px floor on a phone').not.toBe('640px')
      // What scrolls, scrolls by what its own content needs — never out to the old floor.
      if (table.wide > table.room + 1) expect(table.wide).toBeLessThan(640)
    }

    // The daily log is a few short columns: it fits a phone outright.
    const days = await page.getByTestId('tables-days').locator('.overflow-x-auto').first().evaluate((wrap) => ({ wide: wrap.scrollWidth, room: wrap.clientWidth }))
    expect(days.wide, 'the daily log does not scroll sideways').toBeLessThanOrEqual(days.room + 1)
  })
}
