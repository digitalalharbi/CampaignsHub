import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * CURSOR-HAND-001 — every clickable control draws the hand, not the arrow.
 *
 * Tailwind v4's preflight sets `cursor: default` on <button>, so without this rule every button in the product drew the
 * arrow while links drew the hand (read live on /agency/integrations, Owner 2026-12-21). The rule lives in `@layer base`
 * so an explicit `cursor-*` utility on one control still wins.
 */
describe('clickable controls draw the hand', () => {
  // `css: false` in this suite blanks `?raw` stylesheets, so the file is read directly.
  const css = readFileSync(join(__dirname, '..', 'index.css'), 'utf8')
  const start = css.indexOf('@layer base {')
  const block = start >= 0 ? css.slice(start, css.indexOf('\n}\n', start)) : ''

  it('sits in the base layer, so a cursor utility on a control still overrides it', () => {
    expect(start).toBeGreaterThan(-1)
  })

  it('gives enabled buttons and every interactive role the pointer', () => {
    const pointer = block.slice(0, block.indexOf('cursor: pointer'))
    for (const selector of [
      'button:not(:disabled)',
      "[role='button']",
      "[role='tab']",
      "[role='option']",
      "[role='menuitem']",
      "[role='switch']",
      "[role='radio']",
      "[role='checkbox']",
      'summary',
    ]) {
      expect(pointer).toContain(selector)
    }
  })

  it('tells a disabled button apart', () => {
    expect(block).toMatch(/button:disabled[\s\S]*cursor: not-allowed/)
  })
})
