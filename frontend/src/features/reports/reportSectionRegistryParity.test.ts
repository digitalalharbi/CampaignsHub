import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * REPORT-SECTIONS-AUTO-REGISTER-001 (Owner 2026-12-19, permanent) — «كل مكوّن تحليلي جديد يُسجَّل تلقائيًا في إعدادات التقرير».
 *
 * The server's registry (`ReportSectionRegistry`) is the one list of report components; the settings screen reads it, so a new
 * section appears there by itself. What cannot be automatic is this side's type of the same list, which the report surfaces check
 * with: a section added to the registry and not here would be hideable on the server and invisible to the page that draws it. This
 * test fails the build in that case, naming the key — the guard the parity audit asked for.
 */
const registry = readFileSync(join(__dirname, '..', '..', '..', '..', 'backend', 'app', 'Domains', 'Reports', 'Sections', 'ReportSectionRegistry.php'), 'utf8')
const sections = readFileSync(join(__dirname, 'reportSections.ts'), 'utf8')

/** Sections this module does not type, with why. The audience family is read by its own module under its own key list. */
const ELSEWHERE: Record<string, string> = Object.fromEntries(
  ['audience_targeting', 'audience_regions', 'audience_cities', 'audience_gender', 'audience_age', 'audience_devices', 'audience_placements', 'audience_interests', 'audience_professional', 'audience_site', 'audience_spend']
    .map((k) => [k, 'AUDIENCE-001 — drawn and typed by the audience module (`AudienceBlocks`), not by `sectionShown`']),
)

const registered = [...registry.matchAll(/key:\s*'([a-z0-9_]+)'/g)].map((m) => m[1])
const typed = new Set([...sections.slice(sections.indexOf('export type ReportSectionKey')).split('\n\n')[0].matchAll(/\|\s*'([a-z0-9_]+)'/g)].map((m) => m[1]))

describe('every report component the server registers is known to the report surfaces', () => {
  it('reads the registry (a test that finds nothing proves nothing)', () => {
    expect(registered.length).toBeGreaterThan(30)
    expect(typed.size).toBeGreaterThan(20)
  })

  it('has every registered section in ReportSectionKey, or names where else it is typed', () => {
    const unknown = registered.filter((k) => !typed.has(k) && !(k in ELSEWHERE))

    expect(unknown, 'a new report section must be added to `ReportSectionKey` in reportSections.ts (or listed here with its reason):\n  ' + unknown.join('\n  ')).toEqual([])
  })

  it('lists nothing that is typed already or no longer registered, so the exemptions keep shrinking', () => {
    const stale = Object.keys(ELSEWHERE).filter((k) => typed.has(k) || !registered.includes(k))

    expect(stale).toEqual([])
  })

  it('types no section the server does not register', () => {
    expect([...typed].filter((k) => !registered.includes(k))).toEqual([])
  })
})
