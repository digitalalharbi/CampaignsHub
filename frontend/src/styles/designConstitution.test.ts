import { describe, expect, it } from 'vitest'

/**
 * DESIGN-CONSTITUTION-001 — the Owner's design constitution (2026-12-17) stays written down where every agent reads it.
 * The files live outside `frontend/`, so they are read from disk (see motion.test.ts for why).
 */
const FS_MODULE = 'node:fs'
const { readFileSync, existsSync } = (await import(/* @vite-ignore */ FS_MODULE)) as {
  readFileSync: (path: string, enc: string) => string
  existsSync: (path: string) => boolean
}
const HERE = import.meta.url.replace(/^file:\/\//, '').replace(/\/[^/]*$/, '')
const root = (name: string): string => `${HERE}/../../../${name}`

describe('design constitution', () => {
  it('has AGENTS.md pointing at the constitution, and CLAUDE.md pointing at both', () => {
    expect(existsSync(root('AGENTS.md'))).toBe(true)
    expect(readFileSync(root('AGENTS.md'), 'utf8')).toContain('docs/rules/design-constitution.md')
    expect(readFileSync(root('CLAUDE.md'), 'utf8')).toContain('docs/rules/design-constitution.md')
  })

  it('keeps the four principles and the mandatory standards', () => {
    const doc = readFileSync(root('docs/rules/design-constitution.md'), 'utf8')
    for (const needle of ['القياس اليومي', 'الأداء حسب الهدف', 'البطاقات الذكية', 'الذكاء البصري', 'ProviderMark', 'الأخضر للتحسن', 'منع التجزئة']) {
      expect(doc, needle).toContain(needle)
    }
  })
})
