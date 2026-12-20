import { describe, expect, it } from 'vitest'
import baseline from './subpageBaseline.json'
// @ts-expect-error — a plain ESM script shared with the generator of docs/SUBPAGE_INVENTORY_2026-12-20.md
import { inventory } from '../../scripts/subpageInventory.mjs'

/**
 * SUBPAGE-PARITY-001 (Owner 2026-12-20, permanent) — «أي تطوير لمكون رئيسي لا ينعكس على صفحات التفاصيل والصفحات الفرعية المرتبطة به يُعتبر
 * تطويرًا غير مكتمل». The router is the inventory (not the side menu). A routed detail page (a path with a `:param`) is built from the shared
 * analytics components — boards, cards, charts, tiles — or it is on the recorded list below, which only ever shrinks:
 *
 *  - a NEW detail page that uses none of them fails here (use the shared components, or the page cannot be added);
 *  - a recorded page that now uses them fails here too, so the list is cut the day a page is brought up to the standard.
 *
 * Regenerate the list and `docs/SUBPAGE_INVENTORY_2026-12-20.md` with `node scripts/subpageInventory.mjs`.
 */
type Page = { name: string; detail: boolean; shared: boolean; routes: string[] }
const pages = inventory() as Page[]
const plain = pages.filter((p) => p.detail && !p.shared).map((p) => p.name).sort()
const recorded = [...baseline.plainDetailPages].sort()

describe('every routed detail page is built from the shared components', () => {
  it('reads the router (a test that finds nothing proves nothing)', () => {
    expect(pages.length).toBeGreaterThan(100)
    expect(pages.filter((p) => p.detail).length).toBeGreaterThan(20)
  })

  it('has no detail page outside the shared components that is not on the recorded list', () => {
    const added = plain.filter((n) => !recorded.includes(n))

    expect(added, `a new detail page must use the shared analytics components:\n  ${added.join('\n  ')}`).toEqual([])
  })

  it('keeps the recorded list honest: a page brought up to the standard leaves it', () => {
    const stale = recorded.filter((n) => !plain.includes(n))

    expect(stale, `now built from shared components — remove from src/app/subpageBaseline.json:\n  ${stale.join('\n  ')}`).toEqual([])
  })

  it('names the pages a Owner reads most: campaign, content, client and project details', () => {
    const names = new Set(pages.map((p) => p.name))
    for (const n of ['CampaignDetailPage', 'CreativeDetailPage', 'ClientCommandCenterPage', 'ProjectOpenPage']) expect(names.has(n)).toBe(true)
  })
})
