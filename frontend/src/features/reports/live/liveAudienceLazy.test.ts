import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * REPORT-AUDIENCE-LAZY-001 — the audience card statically imported into the live views put a shared link's first
 * load over its ceiling (`bundleBudget.ts`: 1,330,044 B against 1,327,600 B) and the production build stopped, so
 * nothing merged after it could deploy. The card is loaded with the view that draws it; this keeps it that way.
 */
describe('the live views load the audience card on demand', () => {
  const source = readFileSync(join(process.cwd(), 'src/features/reports/live/LiveViews.tsx'), 'utf8')

  it('never imports the audience blocks statically', () => {
    expect(source).not.toMatch(/^import\s+\{[^}]*\}\s+from\s+'@\/features\/audience\/AudienceBlocks'/m)
  })

  it('reaches them through the reloading lazy loader, behind a check that the link carries an audience part', () => {
    expect(source).toMatch(/lazyWithReload\(\(\) => import\('@\/features\/audience\/AudienceBlocks'\)/)
    expect(source).toMatch(/hasAudienceParts\([^)]*\) && \(\s*<Suspense/)
  })
})
