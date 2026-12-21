import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import { renderWithProviders, signInWith, signOut } from '@/test/utils'
import { ClientsPortfolioPage } from './ClientsPortfolioPage'
import { listClients, type ClientCard } from './api'
import { clientRequired } from './clientRequired'

vi.mock('./api', async (orig) => ({ ...(await orig<Record<string, unknown>>()), listClients: vi.fn(), getTaxonomy: vi.fn().mockResolvedValue({ assignable_users: [] }) }))
vi.mock('@/features/taxonomy/taxonomyApi', () => ({ useTaxonomyOptions: () => ({ options: [], isPending: false, error: null, refetch: vi.fn() }) }))

const client = (n: number, over: Partial<ClientCard> = {}): ClientCard => ({
  id: `c${n}`, name: `عميل ${n}`, client_status: 'active', service_level: null, industry: null, priority: null, owner_id: null,
  is_archived: false, projects: 1, active_campaigns: 2, open_requests: 0, alerts: 0, spend: 100, spend_currency_mode: 'single',
  currency: 'SAR', data_sources: ['meta'], last_report_at: null, last_sync_at: '2026-12-21 10:30:00', ...over,
})

/** CLIENTS-CARDS-001 — each client a card: its state in a box → an arrow → what it needs now, in that state's colour. */
describe('the client cards read like the automation board', () => {
  beforeEach(() => {
    signInWith(['clients.view'])
    vi.mocked(listClients).mockResolvedValue({
      data: [client(1, { alerts: 34 }), client(2, { open_requests: 2 }), client(3)],
      meta: { total: 3, per_page: 24, current_page: 1, last_page: 1 },
    })
  })
  afterEach(() => { signOut(); vi.clearAllMocks(); localStorage.clear() })

  it('draws the state, an arrow and the required step on every card', async () => {
    renderWithProviders(<ClientsPortfolioPage />, { route: '/agency/clients', locale: 'ar' })

    const cards = await screen.findAllByTestId('client-card')
    expect(cards.map((c) => c.getAttribute('data-required'))).toEqual(['alerts', 'requests', 'none'])
    const first = within(cards[0]!)
    expect(first.getByTestId('client-card-sentence')).toBeInTheDocument()
    expect(first.getByTestId('client-card-required')).toHaveTextContent('تابع التنبيهات')
    expect(first.getByTestId('client-card-required')).toHaveTextContent('34 تنبيه مفتوح')
    expect(first.getByTestId('client-card-required').className).toMatch(/bg-warning/)
    expect(within(cards[1]!).getByTestId('client-card-required')).toHaveTextContent('رد على الطلبات')
    expect(within(cards[2]!).getByTestId('client-card-required')).toHaveTextContent('لا شيء الآن')
    expect(within(cards[2]!).getByTestId('client-card-required').className).toMatch(/bg-success/)
  })

  it('puts a spent budget before every other need', () => {
    const c = client(9, { alerts: 5, open_requests: 3, client_status: 'needs_attention' })
    expect(clientRequired(c, { worst: 'danger' }).key).toBe('budget')
    expect(clientRequired(c, { worst: 'warning' }).key).toBe('alerts')
    expect(clientRequired({ ...c, alerts: 0 }, { worst: 'warning' }).key).toBe('budget_low')
    expect(clientRequired({ ...c, alerts: 0 }, null).key).toBe('follow_up')
    expect(clientRequired({ ...c, alerts: 0, client_status: 'active' }, null).key).toBe('requests')
  })
})
