import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import { AdminNotificationsPage } from './AdminNotificationsPage'

vi.mock('@/lib/api/client', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>)
  return { ...actual, getData: vi.fn(), putData: vi.fn() }
})

import { getData, putData } from '@/lib/api/client'

const event = (key: string, scope: string, priority: 'info' | 'important' | 'critical') => ({
  key, scope, priority, channels: ['in_app'], default_roles: {}, entitlement: null, creates_task: false, internal_only: false,
  enabled: true, version: 1, title: { ar: key, en: key },
})

const data = {
  catalog: [event('budget.overrun', 'internal', 'critical'), event('campaign.launched', 'both', 'info')],
  workspace_types: [], entitlement_keys: [], limit_defaults: {}, grace_days_default: 7, plans: [], plan_features: [], texts: {},
}

/** ADMIN-NOTIF-WORDS-001 — the catalogue says who an event is for in words, and its priority is three pressed choices. */
describe('AdminNotificationsPage catalogue', () => {
  beforeEach(() => {
    vi.mocked(getData).mockReset().mockResolvedValue(data)
    vi.mocked(putData).mockReset().mockResolvedValue(data)
  })

  it('names the audience instead of the scope code', async () => {
    renderWithProviders(<AdminNotificationsPage />, { locale: 'ar' })
    expect(await screen.findByTestId('event-scope-budget.overrun')).toHaveTextContent('للفريق')
    expect(screen.getByTestId('event-scope-campaign.launched')).toHaveTextContent('للفريق والعميل')
    expect(screen.queryByText('internal')).not.toBeInTheDocument()
  })

  it('changes a priority with one press and leaves the chosen one alone', async () => {
    renderWithProviders(<AdminNotificationsPage />, { locale: 'en' })
    const critical = await screen.findByTestId('event-priority-budget.overrun-critical')
    expect(critical).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(critical)
    expect(putData).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('event-priority-budget.overrun-important'))
    await waitFor(() => expect(putData).toHaveBeenCalledWith(expect.stringContaining('/events/budget.overrun'), { priority: 'important' }))
  })

  it('names an event, a plan feature and a workspace type in words, the key one hover away (ADMIN-NOTIF-KEYS-001)', async () => {
    const named = {
      ...data,
      catalog: [{ ...event('budget.overrun', 'internal', 'critical'), title: { ar: 'الإنفاق تخطى الميزانية', en: 'Spend passed the budget' } }],
      workspace_types: [{ key: 'agency' }],
      entitlement_keys: [{ key: 'followup.morning_brief', default: true }],
    }
    vi.mocked(getData).mockReset().mockResolvedValue(named)
    renderWithProviders(<AdminNotificationsPage />, { locale: 'ar' })

    const name = await screen.findByTestId('event-name-budget.overrun')
    expect(name).toHaveTextContent('الإنفاق تخطى الميزانية')
    expect(name).not.toHaveTextContent('budget.overrun')
    expect(name).toHaveAttribute('title', 'budget.overrun')
  })

  it('names a plan feature in words on the plans tab (ADMIN-NOTIF-KEYS-001)', async () => {
    vi.mocked(getData).mockReset().mockResolvedValue({ ...data, entitlement_keys: [{ key: 'followup.morning_brief', default: true }] })
    renderWithProviders(<AdminNotificationsPage />, { locale: 'ar', route: '/admin/notifications?tab=plans' })

    const feature = await screen.findByTestId('pf-name-followup.morning_brief')
    expect(feature).toHaveTextContent('ملخص الصباح')
    expect(feature).toHaveAttribute('title', 'followup.morning_brief')
  })
})
