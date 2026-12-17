import { fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'

vi.mock('./api', async (orig) => {
  const real = await orig<typeof import('./api')>()
  const base = { spend: 100, purchases: 10, revenue: 400, cpa: 10, roas: 4, clicks: 500, impressions: 9000 }
  return {
    ...real,
    useSummary: () => ({ isLoading: false, data: { current: base, previous: base, currency: 'USD', delta: { spend: 0.1, cpa: 0.2, roas: -0.1 } } }),
    usePlatforms: () => ({ data: [{ ...base, provider: 'snapchat', spend: 70 }, { ...base, provider: 'tiktok', spend: 30 }] }),
    usePlatformTimeseries: (_p: unknown, _r: unknown, providers: string[]) => providers.map((prov) => ({ data: [{ date: '2026-12-01', spend: prov === 'snapchat' ? 10 : 4 }, { date: '2026-12-02', spend: prov === 'snapchat' ? 30 : 9 }, { date: '2026-12-03', spend: 20 }] })),
  }
})

import { PerformanceMarket } from './PerformanceMarket'

const wrap = (ui: React.ReactElement) => <QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>

describe('PerformanceMarket', () => {
  it('offers the metrics that have figures and ranks the platforms for the chosen one', () => {
    render(wrap(<PerformanceMarket projectId="p" range={{ from: '2026-12-01', to: '2026-12-03' } as never} ar />))
    expect(screen.getByTestId('market-chip-spend')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('market-row-snapchat')).toBeInTheDocument()
    expect(screen.getByTestId('market-row-tiktok')).toBeInTheDocument()
    expect(screen.getByTestId('market-line')).toBeInTheDocument()
    expect(screen.getByTestId('market-line-snapchat')).toBeInTheDocument()
    expect(screen.getByTestId('market-line-tiktok')).toBeInTheDocument()
    expect(screen.getByTestId('market-contribution')).toBeInTheDocument()
  })

  it('switches a platform off from its legend and re-draws without its line', () => {
    render(wrap(<PerformanceMarket projectId="p" range={{ from: '2026-12-01', to: '2026-12-03' } as never} ar />))
    fireEvent.click(screen.getByTestId('market-toggle-tiktok'))
    expect(screen.queryByTestId('market-line-tiktok')).toBeNull()
    expect(screen.getByTestId('market-line-snapchat')).toBeInTheDocument()
  })

  it('re-draws for the metric that is pressed', () => {
    render(wrap(<PerformanceMarket projectId="p" range={{ from: '2026-12-01', to: '2026-12-03' } as never} ar />))
    fireEvent.click(screen.getByTestId('market-chip-cpa'))
    expect(screen.getByTestId('market-chip-cpa')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('market-chip-spend')).toHaveAttribute('aria-pressed', 'false')
  })
})
