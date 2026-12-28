import { describe, expect, it } from 'vitest'

/**
 * ADMIN-SAVE-NEVER-SILENT-001 — no console button greys out for want of a reason or a change.
 *
 * Owner 2026-12-28: «لا يعمل الحفظ», then «تحقق 100% من ان جميع الاعدادات تعمل». The cause was one pattern in fifteen panels: a
 * button disabled until a reason of N letters was typed, or until something changed, with no word on screen. Every such button
 * now goes through `ReasonedSave` or `useReasonGate`, which keep it pressable and say what is missing. This test keeps the
 * pattern from coming back: a `disabled` that reads the reason's length, or a «changed» flag, fails here.
 */
const FILES: Record<string, string> = import.meta.glob('./**/*.tsx', { query: '?raw', import: 'default', eager: true })

const SILENT = [
  /disabled=\{[^}]*\b(reason|why|note)\.trim\(\)/,
  /disabled=\{[^}]*\.trim\(\)\.length\s*</,
  /disabled=\{[^}]*!(changed|valid|ok|ready|canGrant|canSave)\b/,
]

describe('no console save greys out without a word', () => {
  it('reads no reason, length or «changed» flag in a disabled rule', () => {
    const offenders: string[] = []
    for (const [path, src] of Object.entries(FILES)) {
      if (path.includes('.test.')) continue
      src.split('\n').forEach((line, i) => {
        if (SILENT.some((rx) => rx.test(line))) offenders.push(`${path}:${i + 1}  ${line.trim()}`)
      })
    }
    expect(offenders).toEqual([])
  })
})
