import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import { RebalancePlansCard } from './RebalancePlansCard'
import type { RebalancePlanRow } from './api'
import { renderWithProviders, signInWith, signOut } from '@/test/utils'

vi.mock('./api', () => ({ getRebalancePlans: vi.fn() }))
import { getRebalancePlans } from './api'

const line = (provider: string, from: number, to: number) => ({ provider, campaign_name: `c-${provider}`, family: 'sales', from, to, delta: to - from, reason: null, request_status: 'executed' })
const PLAN: RebalancePlanRow = { id: 'p1', status: 'done_partial', currency: 'SAR', days: 7, shift_percent: 20, freed: 20, raised: 10, note: null, cuts: [line('meta', 100, 80)], raises: [line('tiktok', 50, 60)], created_at: '2026-12-10T10:00:00+03:00' }

describe('the rebalance plans card', () => {
  beforeEach(() => { vi.clearAllMocks(); signInWith(['ai.view']) })
  afterEach(() => signOut())

  it('shows what a plan cuts and raises and where it stands', async () => {
    vi.mocked(getRebalancePlans).mockResolvedValue({ plans: [PLAN] })
    renderWithProviders(<RebalancePlansCard projectId="proj" ar />, { locale: 'ar' })
    expect(await screen.findByTestId('rebalance-plan-p1')).toHaveTextContent('تمت جزئيًا')
    expect(screen.getByTestId('rebalance-cut-meta')).toHaveTextContent('100')
    expect(screen.getByTestId('rebalance-raise-tiktok')).toHaveTextContent('60')
  })

  it('draws nothing for a project that never moved budget, and no control that changes one', async () => {
    vi.mocked(getRebalancePlans).mockResolvedValue({ plans: [] })
    const { container } = renderWithProviders(<RebalancePlansCard projectId="proj" ar={false} />, { locale: 'en' })
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.queryByTestId('agent-rebalance-plans')).not.toBeInTheDocument()
    expect(container.querySelector('button')).toBeNull()
  })
})
