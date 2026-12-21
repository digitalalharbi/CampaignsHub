import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import { renderWithProviders, signInWith, signOut } from '@/test/utils'
import { RequestsDashboardPage } from './RequestsDashboardPage'
import { listRequests, type RequestRow } from './internalApi'
import { requestNeed } from './requestNeed'

vi.mock('./internalApi', async (orig) => ({ ...(await orig<Record<string, unknown>>()), listRequests: vi.fn() }))
vi.mock('@/features/taxonomy/taxonomyApi', () => ({
  useTaxonomyOptions: (k: string) => ({ options: k === 'request.status' ? [{ value: 'new', label_ar: 'جديد', label_en: 'New' }] : [{ value: 'high', label_ar: 'عالية', label_en: 'High' }], isPending: false, error: null, refetch: vi.fn() }),
}))

const row = (id: string, over: Partial<RequestRow> = {}): RequestRow => ({
  id, reference: `REQ-2026-${id.toUpperCase()}`, service: 'Campaign management', service_ar: 'إدارة حملة قائمة', module: 'paid_media', status: 'new',
  status_label: 'جديد', status_label_en: 'New', priority: 'high', priority_label: 'عالية', priority_label_en: 'High', contact: 'Contact', client: 'NASEL',
  project: null, waiting_on: 'agency', assignee: 'Sara', assigned_to: 1, source: 'web', sla_due_at: null, sla_breached: false,
  submitted_at: '2026-12-20 09:00:00', last_activity_at: '2026-12-21 10:00:00', ...over,
})

/** REQUESTS-CARDS-001 — each request a card: what was asked → what it needs now, in that state's colour; filters pressed. */
describe('the requests inbox reads like the automation board', () => {
  beforeEach(() => {
    signInWith(['requests.view'])
    localStorage.clear()
    vi.mocked(listRequests).mockResolvedValue({
      data: [row('aaaaaa'), row('bbbbbb', { assignee: null, assigned_to: null, sla_breached: true }), row('cccccc', { status: 'completed', status_label: 'مكتمل' })],
      meta: { total: 3, per_page: 100, current_page: 1, last_page: 1 },
    })
  })
  afterEach(() => { signOut(); vi.clearAllMocks(); localStorage.clear() })

  it('opens on the cards, each with what was asked and what it needs now', async () => {
    renderWithProviders(<RequestsDashboardPage />, { route: '/agency/requests', locale: 'ar' })

    const first = await screen.findByTestId('request-card-aaaaaa')
    expect(first).toHaveAttribute('data-need', 'step')
    expect(within(first).getByTestId('request-sentence-aaaaaa')).toHaveTextContent('إدارة حملة قائمة')
    expect(within(first).getByTestId('request-required-aaaaaa')).toHaveTextContent('راجع الطلب')
    const late = screen.getByTestId('request-required-bbbbbb')
    expect(late).toHaveTextContent('أسند الطلب')
    expect(late).toHaveTextContent('متأخر')
    expect(late.className).toMatch(/bg-danger/)
    expect(screen.getByTestId('request-required-cccccc')).toHaveTextContent('لا شيء الآن')
    expect(document.querySelector('select')).toBeNull()
    expect(screen.getByTestId('requests-status-new')).toHaveAttribute('aria-pressed', 'false')
  })

  it('reads a pause as the client\u2019s turn, never as the agency\u2019s', () => {
    expect(requestNeed({ status: 'quoted', assignee: null, sla_breached: false, waiting_on: 'client' }).key).toBe('wait')
    expect(requestNeed({ status: 'approved', assignee: 'x', sla_breached: false, waiting_on: 'agency' }).ar).toBe('ابدأ التنفيذ')
  })
})
