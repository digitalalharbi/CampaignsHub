import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, within } from '@testing-library/react'
import { AlertsPage } from './AlertsPage'
import type { AlertEvent } from './api'
import { renderWithProviders } from '@/test/utils'

vi.mock('@/features/taxonomy/taxonomyApi', () => ({
  useTaxonomyOptions: () => ({ options: [], isPending: false, isError: false, refetch: vi.fn() }),
}))
vi.mock('./api', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  listAlertEvents: vi.fn(), listAlertRules: vi.fn(), listRuleRecipients: vi.fn().mockResolvedValue([]),
}))
vi.mock('@/features/notifications/api', () => ({ listDeliveries: vi.fn().mockResolvedValue([]) }))
vi.mock('@/features/projects/api', () => ({
  listProjects: vi.fn().mockResolvedValue([{ id: 'p1', name: 'NASEL' }]),
  listClientWorkspaces: vi.fn().mockResolvedValue([]),
}))
vi.mock('@/lib/api/client', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  getData: vi.fn().mockResolvedValue({ channels: { in_app: true, email: true }, quiet_hours: { enabled: false, start: '22:00', end: '07:00' }, categories: {} }),
}))

import { listAlertEvents, listAlertRules } from './api'
import { listDeliveries } from '@/features/notifications/api'

/**
 * ALERTS-ONE-PAGE-001 (Owner, 2026-12-21) — «ادمج التنبيهات والقواعد والتفضيلات وسجل التسليم في صفحة واحدة».
 *
 * The page is one page: no second row of view pills beside the title, the settings and the delivery log in pop-ups, the rules on
 * the page, no «يحتاج قرارك» block of symbols, and every alert a table row said in the reader's language with ONE required action.
 */
const budget: AlertEvent = {
  id: 'b1', project_id: 'p1', rule_id: 'r1', type: 'budget_risk', entity_type: 'campaign', entity_id: 'c1', status: 'open', severity: 'critical',
  context: { title: 'Campaign budget ran out', message: '06Dec 2026 ــ Nasel has spent 139% of its budget.', spend: 555.11, budget: 400, ratio: 1.39 },
  notification_id: null, task_id: null, last_triggered_at: '2026-12-21T00:15:00Z', snoozed_until: null, resolved_at: null, created_at: null,
  priority: 'P1',
  said: {
    ar: { title: 'خلصت ميزانية سناب شات', detail: 'الإنفاق وصل الميزانية كاملة حسب بيانات المنصة.', numbers: 'الإنفاق $555.11 / $400.00 (139%)', action: 'جدّد الميزانية ← أو اتركها تنتهي.', where: '' },
    en: { title: 'The Snapchat budget ran out', detail: 'Spend reached the whole budget.', numbers: 'Spent $555.11 / $400.00 (139%)', action: 'Renew the budget, or let the campaign end.', where: '' },
  },
  campaign_name: '06Dec 2026 ــ Nasel ــ Marketers ــ LandingPage ــ Snap',
  platforms: ['snapchat'],
}
const quiet: AlertEvent = { ...budget, id: 'w1', severity: 'warning', priority: 'P2', type: 'not_spending', said: null, context: { title: 'Not spending', message: 'Sales is running and spent nothing.' } }

describe('the alerts page is one page', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(listAlertRules).mockResolvedValue({ rules: [], total: 0 })
    vi.mocked(listAlertEvents).mockResolvedValue({ events: [budget, quiet], total: 2, counts: { open: 2, snoozed: 0, resolved: 0, open_critical: 1 } })
  })

  it('waits for the ledger instead of reading «0» and «no open alerts» while it loads (ALERTS-LOADING-001)', async () => {
    let answer: (v: unknown) => void = () => {}
    vi.mocked(listAlertEvents).mockReturnValue(new Promise((r) => { answer = r }) as never)
    renderWithProviders(<AlertsPage />, { locale: 'ar' })

    expect(await screen.findByTestId('alerts-tiles-loading')).toBeInTheDocument()
    expect(screen.getByTestId('alert-ledger-loading')).toBeInTheDocument()
    expect(screen.queryByTestId('alert-ledger-empty')).toBeNull()

    answer({ events: [budget, quiet], total: 2, counts: { open: 2, snoozed: 0, resolved: 0, open_critical: 1 } })
    expect(await screen.findByTestId('alerts-cards')).toBeInTheDocument()
    expect(screen.queryByTestId('alerts-tiles-loading')).toBeNull()
  })

  it('has no second row of view pills, no «needs your decision» block, and the rules on the page', async () => {
    renderWithProviders(<AlertsPage />, { locale: 'ar' })

    await screen.findByTestId('alerts-cards')
    for (const name of [/^القواعد$/, /^التفضيلات$/, /^سجل التسليم$/]) expect(screen.queryByRole('button', { name })).toBeNull()
    expect(screen.queryByTestId('alert-board')).toBeNull()
    expect(screen.queryByText('يحتاج قرارك')).toBeNull()
    expect(screen.getByTestId('alert-rules')).toBeInTheDocument()
    expect(screen.getByTestId('alert-rules-empty')).toBeInTheDocument()
  })

  it('says each alert in Arabic, names where it is, and states the one thing required', async () => {
    renderWithProviders(<AlertsPage />, { locale: 'ar' })

    const row = await screen.findByTestId('alert-row-b1')
    expect(within(row).getByTestId('alert-title-b1')).toHaveTextContent('خلصت ميزانية سناب شات')
    expect(row).not.toHaveTextContent('Campaign budget ran out')
    expect(row).toHaveTextContent('NASEL')
    expect(row).toHaveTextContent('06Dec 2026 ــ Nasel')
    expect(row).toHaveTextContent('$555.11 / $400.00')
    expect(within(row).getByTestId('alert-action-b1')).toHaveTextContent('جدّد الميزانية')
    expect(within(row).getByTestId('alert-priority-b1')).toHaveTextContent('P1')
    expect(within(row).getByTestId('alert-details-b1')).toHaveTextContent('قرار')
  })

  it('reads a row the server could not say from its stored anatomy, never as the stored English', async () => {
    vi.mocked(listAlertEvents).mockResolvedValue({
      events: [{ ...quiet, anatomy: { problem: { ar: 'ما تصرف على المنصة', en: 'Not spending' }, numbers: { ar: '', en: '' }, impact: null, action: null, insufficient_note: null } }],
      total: 1, counts: { open: 1, snoozed: 0, resolved: 0, open_critical: 0 },
    })
    renderWithProviders(<AlertsPage />, { locale: 'ar' })

    const row = await screen.findByTestId('alert-row-w1')
    expect(within(row).getByTestId('alert-title-w1')).toHaveTextContent('ما تصرف على المنصة')
    expect(row).not.toHaveTextContent('Not spending')
  })

  it('narrows the list to the critical queue from its tile', async () => {
    renderWithProviders(<AlertsPage />, { locale: 'ar' })

    await screen.findByTestId('alert-row-w1')
    fireEvent.click(screen.getByTestId('alert-summary-critical'))
    expect(screen.getByTestId('alert-row-b1')).toBeInTheDocument()
    expect(screen.queryByTestId('alert-row-w1')).toBeNull()
  })

  it('opens the settings and the delivery log as pop-ups from the title row', async () => {
    renderWithProviders(<AlertsPage />, { locale: 'ar' })

    fireEvent.click(await screen.findByTestId('alerts-settings-open'))
    expect(await screen.findByTestId('alert-settings')).toHaveTextContent('تفعيل ساعات الهدوء')
    fireEvent.keyDown(document, { key: 'Escape' })
    fireEvent.click(screen.getByTestId('alerts-deliveries-open'))
    expect(await screen.findByTestId('alert-deliveries')).toHaveTextContent('التسليم صادق')
  })

  it('says every delivery status and channel in words, never as a code', async () => {
    vi.mocked(listDeliveries).mockResolvedValueOnce([
      { id: 'd1', channel: 'email', status: 'queued', attempts: 0, type: 'project_budget', title: 'تجاوز الميزانية', created_at: '2026-12-21T00:00:00Z' },
      { id: 'd2', channel: 'whatsapp', status: 'some_new_state', attempts: 0, type: 'report_ready', title: 'التقرير جاهز', created_at: '2026-12-21T00:00:00Z' },
    ] as never)
    renderWithProviders(<AlertsPage />, { locale: 'ar' })

    fireEvent.click(await screen.findByTestId('alerts-deliveries-open'))
    const log = await screen.findByTestId('alert-deliveries')
    expect(await within(log).findByText('بانتظار الإرسال')).toBeInTheDocument()
    expect(within(log).getByText('غير معروفة')).toBeInTheDocument()
    expect(within(log).getByText('واتساب')).toBeInTheDocument()
    expect(log.textContent).not.toMatch(/queued|some_new_state/)
  })

  it('draws the open alerts by platform with the platform named', async () => {
    renderWithProviders(<AlertsPage />, { locale: 'ar' })

    expect(await screen.findByTestId('alerts-platform-snapchat')).toHaveTextContent('سناب شات')
  })
})
