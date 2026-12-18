import { describe, expect, it } from 'vitest'

/**
 * CONSTITUTION-GUARDS-001 (Owner, 2026-12-18) — development is never separate. A component that analytics and the live / saved reports both show is ONE
 * component imported by both, never a lookalike written twice. These guards read the sources and fail when a shared piece is drawn from two places
 * or when a surface stops using it.
 */
const SOURCES = import.meta.glob('/src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const files = Object.entries(SOURCES).filter(([path]) => !/\.test\.tsx?$/.test(path))
const read = (suffix: string): string => files.find(([path]) => path.endsWith(suffix))?.[1] ?? ''

/** Each shared component: where it lives, and every surface that must draw it. */
const SHARED: Array<{ name: string; owner: string; usedBy: string[] }> = [
  { name: 'StoreHeadline', owner: 'features/analytics/StoreHeadline.tsx', usedBy: ['features/analytics/OverviewCompositions.tsx', 'features/reports/live/LiveViews.tsx'] },
  { name: 'JourneyFunnel', owner: 'features/analytics/JourneyFunnel.tsx', usedBy: ['features/analytics/StoreFunnelTab.tsx', 'features/reports/live/LiveSections.tsx'] },
  { name: 'PerformanceMarket', owner: 'features/analytics/PerformanceMarket.tsx', usedBy: ['features/analytics/AnalyticsPage.tsx', 'features/reports/live/LiveViews.tsx'] },
]

describe('one shared component, every surface', () => {
  for (const shared of SHARED) {
    it(`${shared.name} is defined once and drawn by every surface that shows it`, () => {
      const owner = read(shared.owner)
      expect(owner, `${shared.owner} must exist`).not.toBe('')

      // Defined exactly once across the app.
      const definitions = files.filter(([, text]) => new RegExp(`export (function|const) ${shared.name}\\b`).test(text)).map(([path]) => path)
      expect(definitions, `${shared.name} must have a single definition`).toHaveLength(1)

      for (const surface of shared.usedBy) {
        expect(read(surface), `${surface} must use the shared ${shared.name}, not a lookalike`).toContain(shared.name)
      }
    })
  }

  it('no second store headline is drawn by a surface of its own', () => {
    // The headline's test id belongs to the shared component alone.
    const drawers = files.filter(([, text]) => /data-testid="store-headline"/.test(text)).map(([path]) => path)
    expect(drawers).toHaveLength(1)
  })
})
