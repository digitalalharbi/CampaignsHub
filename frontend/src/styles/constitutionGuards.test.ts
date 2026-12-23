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
  { name: 'IntegrationNetwork', owner: 'features/integrations/IntegrationNetwork.tsx', usedBy: ['features/integrations/IntegrationsPage.tsx', 'features/projects/IntegrationsControlCenter.tsx'] },
  { name: 'StoreHeadline', owner: 'features/analytics/StoreHeadline.tsx', usedBy: ['features/analytics/OverviewCompositions.tsx', 'features/reports/live/LiveViews.tsx'] },
  { name: 'JourneyFunnel', owner: 'features/analytics/JourneyFunnel.tsx', usedBy: ['features/analytics/StoreFunnelTab.tsx', 'features/reports/live/LiveSections.tsx'] },
  { name: 'PerformanceMarket', owner: 'features/analytics/PerformanceMarket.tsx', usedBy: ['features/analytics/AnalyticsPage.tsx', 'features/reports/live/LiveViews.tsx'] },
  { name: 'CreativeTrendBoard', owner: 'features/content/CreativeTrendBoard.tsx', usedBy: ['features/content/CreativeDetailPage.tsx', 'features/content/AdPreviewDialog.tsx'] },
  { name: 'CreativePulseBoard', owner: 'features/content/CreativePulseSection.tsx', usedBy: ['features/content/CreativePulseSection.tsx', 'features/reports/SharedCreativeSection.tsx'] },
  { name: 'FunnelBoard', owner: 'features/analytics/FunnelBoard.tsx', usedBy: ['features/reports/InteractiveReport.tsx', 'features/reports/live/ExecutiveSummary.tsx', 'features/reports/live/LiveSections.tsx', 'features/campaigns/CampaignCommandCenter.tsx', 'features/roleDashboard/WatchBoard.tsx', 'features/analyticsReport/ReportBoard.tsx', 'features/reports/WebsiteVisuals.tsx', 'features/analytics/ga4/Ga4StoreView.tsx', 'features/content/CreativeDetailPage.tsx', 'features/reports/SharedCreativeSection.tsx'] },
  // BUDGETS-PREVIOUS-LOOK-001 (Owner, 2026-12-21 21:57): the budgets page keeps its earlier look, so its drawer is not held to this board.
  { name: 'ContributionBoard', owner: 'features/analytics/ContributionBoard.tsx', usedBy: ['features/analytics/PerformanceMarket.tsx', 'features/analytics/StoreSourcesVisual.tsx', 'features/content/FormatBoard.tsx', 'features/reports/ShareBoard.tsx', 'features/clients/TabAnalytics.tsx'] },
  { name: 'AttributionBoard', owner: 'features/analytics/AttributionBoard.tsx', usedBy: ['features/reports/WebsiteVisuals.tsx'] },
  // SITE-HIGHLIGHTS-001 — the website's days, visitors, countries and pages: the analytics site tab and the report's website tab.
  { name: 'SiteHighlights', owner: 'features/analytics/ga4/SiteHighlights.tsx', usedBy: ['features/analytics/ga4/Ga4StoreSection.tsx', 'features/reports/Ga4ReportBlocks.tsx'] },
  { name: 'TrendsBoard', owner: 'features/analytics/TrendsBoard.tsx', usedBy: ['features/reports/InteractiveReport.tsx', 'features/reports/live/LiveKpis.tsx', 'features/analytics/TrendsPanel.tsx'] },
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

  it('the ad-analysis board is drawn from one place: no surface carries its own copy of its views', () => {
    // Each view's test id belongs to the shared board alone — a lookalike elsewhere is exactly the fragmentation this guard exists to stop.
    for (const id of ['content-view-moves', 'content-view-compare']) {
      const drawers = files.filter(([, text]) => text.includes(`data-testid="${id}"`)).map(([path]) => path)
      expect(drawers, `${id} must be drawn by the shared board only`).toHaveLength(1)
    }
    const report = read('features/reports/SharedCreativeSection.tsx')
    expect(report).not.toMatch(/function (WinnerCards|MoveList|FatigueBlock|InsightList)\b/)
  })

  it('no surface draws the bare funnel bars on its own any more: the funnel is the shared board', () => {
    const bare = files.filter(([path, text]) => !/analytics\/(charts|FunnelBoard)\.tsx$/.test(path) && /<ConversionFunnelChart/.test(text)).map(([path]) => path)
    expect(bare).toEqual([])
  })

  it('content types are compared by one board: no surface draws its own comparison of types', () => {
    // The old per-surface comparison is gone: nothing may bring back a second one.
    expect(files.filter(([path]) => /content\/ContentTypesComparison\.tsx$/.test(path))).toEqual([])
    expect(read('features/reports/FormatComparisonInteractive.tsx')).toContain('<FormatBoard')
  })
})
