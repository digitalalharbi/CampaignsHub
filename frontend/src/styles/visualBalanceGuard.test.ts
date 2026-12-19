import { describe, expect, it } from 'vitest'

/**
 * VISUAL-BALANCE-001 (Owner, 2026-12-19) — visual balance is a property of the SHARED components, enforced here, not a hand-tuned
 * fix per card. These guards read the sources of the shared boards and fail when one starts to overflow its container, clips a
 * name without revealing it, stops sharing its neighbour's height, or when a surface stops feeding a board the same data.
 */
const SOURCES = import.meta.glob('/src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const files = Object.entries(SOURCES).filter(([path]) => !/\.test\.tsx?$/.test(path))
const read = (suffix: string): string => files.find(([path]) => path.endsWith(suffix))?.[1] ?? ''

/** The shared boards and the shared card: every board a surface imports rather than draws. */
const BOARDS = files.filter(([path]) => /\/features\/analytics\/[A-Za-z]+Board\.tsx$/.test(path) || path.endsWith('/components/ui/StatCard.tsx'))

describe('shared boards never outgrow their container', () => {
  it('finds the boards it guards', () => {
    expect(BOARDS.length).toBeGreaterThanOrEqual(6)
  })

  for (const [path, src] of BOARDS) {
    const name = path.split('/').pop()
    it(`${name} uses no fixed width of 280px or more`, () => {
      const lines = src.split('\n')
      const wide = lines.flatMap((line, i) =>
        [...line.matchAll(/(?<![\w-])(?:min-|max-)?w-\[(\d{3,})px\]/g)]
          .filter((m) => Number(m[1]) >= 280)
          // The one permitted pattern: a wide grid directly inside a wrapper that scrolls ITSELF (the 24-hour heat map), never the page.
          .filter(() => !lines.slice(Math.max(0, i - 3), i).some((l) => l.includes('overflow-x-auto')))
          .map((m) => m[0]),
      )
      expect(wide, 'a fixed wide width overflows a narrow card or a phone — use a fraction, min-w-0 or a container query, or scroll inside its own wrapper').toEqual([])
    })

    it(`${name} reveals every name it clips`, () => {
      const clipped = (src.match(/\btruncate\b/g) ?? []).length
      const revealed = (src.match(/\btitle=\{/g) ?? []).length
      if (clipped > 0) expect(revealed, 'a name cut with an ellipsis must show its full text on hover').toBeGreaterThan(0)
    })
  }
})

describe('the funnel board balances itself and every surface feeds it the same way', () => {
  it('stretches its columns and lets the side cards share the funnel’s height', () => {
    const src = read('features/analytics/FunnelBoard.tsx')
    expect(src).toContain('items-stretch')
    expect(src).toContain('@3xl:flex-1')
    expect(src).not.toContain('content-start')
  })

  it('draws the rate over time and the change only from the report’s own data', () => {
    const src = read('features/analytics/FunnelBoard.tsx')
    expect(src).toContain('funnelRateSeries(')
    expect(src).toContain('funnelPreviousRate(')
    expect(src).toContain("metric: 'conversion_rate'")
  })

  it('every surface that draws the platforms funnel from a report payload hands it the one shared trend input', () => {
    for (const surface of ['features/reports/live/ExecutiveSummary.tsx', 'features/reports/live/LiveSections.tsx', 'features/analyticsReport/ReportBoard.tsx']) {
      expect(read(surface), `${surface} must spread funnelTrendInput(payload) into FunnelBoard`).toContain('funnelTrendInput(')
    }
  })
})

describe('the saved report draws the same funnel trend as the live link', () => {
  it('its funnel slide hands the board the report’s own stored daily series (history is kept; no previous window is invented)', () => {
    const src = read('features/reports/InteractiveReport.tsx')
    expect(src).toMatch(/<FunnelBoard[^>]*series=\{data\.timeseries\}/)
  })
})

describe('a clipped name in a report table always shows its full text on hover', () => {
  it('every truncate span in the live tables carries a title (the content names read 7 clipped with none on Production)', () => {
    const lines = read('features/reports/live/LiveTables.tsx').split('\n')
    const bare = lines.filter((l) => /\btruncate\b/.test(l) && /<span /.test(l) && !/title=/.test(l))
    expect(bare.map((l) => l.trim().slice(0, 90))).toEqual([])
  })
})

