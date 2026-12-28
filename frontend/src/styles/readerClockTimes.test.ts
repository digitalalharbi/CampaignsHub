import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * TIME-READER-CLOCK-001 — a stored instant is shown in the reader's clock, never cut out of its ISO string.
 *
 * `at.slice(0, 16).replace('T', ' ')` prints the stored UTC time as if it were local: on 2026-12-28 the mail ledger showed a
 * 09:45 Riyadh alert as 06:45 and the Owner read the audit trail's times as wrong. `fmtDateTime` (lib/datetime) reads the instant
 * in the reader's clock. The files listed here cut a string that is already local (an input's own value) or are a fallback.
 */
const ALLOWED = new Set([
  'components/Watermark.tsx', // the print stamp states UTC on purpose
  'components/ui/DateField.tsx', // an input's own local value
  'features/launch/LaunchPage.tsx', // a datetime-local input's value
  'features/reports/LinkInsights.tsx', // only when the browser refuses the report's time zone
])

const CUT = /\.slice\(0, ?1[69]\)\.replace\('T', ' '\)|\.slice\(5, ?16\)\.replace\('T', ' '\)/

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return files(path)
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : []
  })
}

describe('stored instants read in the reader’s clock', () => {
  it('no screen cuts an ISO instant into a time', () => {
    const root = join(__dirname, '..')
    const offenders = files(root)
      .map((p) => relative(root, p))
      .filter((p) => !ALLOWED.has(p) && CUT.test(readFileSync(join(root, p), 'utf8')))
    expect(offenders).toEqual([])
  })
})
