import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/** RAIL-CHOOSER-ABOVE-001 — the project chooser is drawn above the open side rail, never under it. */
describe('project chooser layer', () => {
  it('sits on the overlay layer (z-[60]) like every modal', () => {
    const src = readFileSync(resolve(__dirname, 'ProjectChooser.tsx'), 'utf8')
    expect(src).toMatch(/data-testid="project-chooser"[\s\S]{0,300}fixed inset-0 z-\[60\]/)
  })
})
