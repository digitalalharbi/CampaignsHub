import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * RAIL-CHOOSER-BESIDE-001 — the project chooser stays under the side rail (z-40, the rail is z-50) so the rail stays
 * usable, and is centred beside the rail on md+ so the open rail never covers it.
 */
describe('project chooser layer', () => {
  const src = readFileSync(resolve(__dirname, 'ProjectChooser.tsx'), 'utf8')
  it('sits under the rail', () => {
    expect(src).toMatch(/data-testid="project-chooser"[\s\S]{0,400}fixed inset-0 z-40 /)
  })
  it('leaves the rail\'s width free on the inline-start side, open or collapsed', () => {
    expect(src).toContain("md:ps-[calc(264px+2rem)]")
    expect(src).toContain("md:ps-[calc(76px+2rem)]")
  })
})
