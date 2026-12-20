import { describe, expect, it } from 'vitest'
import baseline from './subpageBaseline.json'
// @ts-expect-error — a plain ESM script shared with the generator of docs/SUBPAGE_INVENTORY_2026-12-20.md
import { inventory } from '../../scripts/subpageInventory.mjs'

/**
 * SUBPAGE-PARITY-001 (Owner 2026-12-20, permanent) — «أي تطوير لمكون رئيسي لا ينعكس على صفحات التفاصيل والصفحات الفرعية المرتبطة به يُعتبر
 * تطويرًا غير مكتمل». The router is the inventory (not the side menu). A routed detail page (a path with a `:param`) is ONE of three things:
 *
 *  - built from the shared analytics / report components (the standard);
 *  - EXEMPT, with a stated reason — a form, a redirect, a workflow or a lifecycle screen with no figure to draw (`exempt` in the baseline);
 *  - listed in `toDevelop`, the pages that draw figures without the shared components — the honest debt, which only ever shrinks.
 *
 * A NEW detail page that is none of these fails here; a listed page that has since reached the standard (or left the router) fails too, so
 * neither list can go stale. Regenerate both and `docs/SUBPAGE_INVENTORY_2026-12-20.md` with `node scripts/subpageInventory.mjs`.
 */
type Page = { name: string; detail: boolean; shared: boolean; routes: string[] }
const pages = inventory() as Page[]
const plain = pages.filter((p) => p.detail && !p.shared).map((p) => p.name).sort()
const exempt = baseline.exempt as Record<string, string>
const toDevelop = baseline.toDevelop as string[]

describe('every routed detail page is built from the shared components', () => {
  it('reads the router (a test that finds nothing proves nothing)', () => {
    expect(pages.length).toBeGreaterThan(100)
    expect(pages.filter((p) => p.detail).length).toBeGreaterThan(20)
  })

  it('has no detail page outside the shared components that is neither exempt with a reason nor listed to develop', () => {
    const unknown = plain.filter((n) => !(n in exempt) && !toDevelop.includes(n))

    expect(unknown, `a new detail page must use the shared analytics components (or be exempt, with its reason):\n  ${unknown.join('\n  ')}`).toEqual([])
  })

  it('gives every exemption its reason', () => {
    for (const [name, reason] of Object.entries(exempt)) expect(reason.trim().length, `${name} is exempt without a reason`).toBeGreaterThan(8)
  })

  it('keeps both lists honest: a page that reached the standard, or left the router, leaves them', () => {
    const stale = [...Object.keys(exempt), ...toDevelop].filter((n) => !plain.includes(n))

    expect(stale, `now shared (or no longer routed) — remove from src/app/subpageBaseline.json:\n  ${stale.join('\n  ')}`).toEqual([])
    expect(toDevelop.filter((n) => n in exempt), 'a page is either exempt or to develop').toEqual([])
  })

  it('names the pages a Owner reads most: campaign, content, client and project details', () => {
    const names = new Set(pages.map((p) => p.name))
    for (const n of ['CampaignDetailPage', 'CreativeDetailPage', 'ClientCommandCenterPage', 'ProjectOpenPage']) expect(names.has(n)).toBe(true)
  })
})
