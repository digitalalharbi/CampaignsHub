import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import { TeamNotifications } from './TeamNotifications'
import { renderWithProviders } from '@/test/utils'
import type { TeamNotifications as Data, TeamNotificationPerson } from '../api'

vi.mock('../api', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>)
  return { ...actual, useTeamNotifications: vi.fn() }
})

import { useTeamNotifications } from '../api'

function person(over: Partial<TeamNotificationPerson> = {}): TeamNotificationPerson {
  return {
    user_id: 1,
    name: 'سارة',
    email: 'sara@example.com',
    roles: ['مدير'],
    portal: 'agency',
    projects: ['Acme · Q3 Launch'],
    categories: ['budget'],
    rhythms: { daily: true, weekly: false, alerts: true },
    arranged_by_manager: false,
    last_message: null,
    state: 'never_sent',
    reach: {
      channels: { in_app: true, email: true },
      groups: {
        budget: { total: 6, email: 4, in_app: 2 },
        performance: { total: 2, email: 0, in_app: 0 },
        operations: { total: 8, email: 3, in_app: 8 },
      },
      digests: { daily: true, weekly: false, monthly: true, per_project: false, spend_summary: false },
      budget: { via: ['pm'], chase: null },
      quiet_hours: true,
    },
    ...over,
  }
}

function open(data: Partial<Data> = {}) {
  vi.mocked(useTeamNotifications).mockReturnValue({
    data: { people: [person()], email_provider_configured: true, available_categories: [], ...data },
    isLoading: false,
  } as ReturnType<typeof useTeamNotifications>)
  return renderWithProviders(<TeamNotifications />, { locale: 'ar' })
}

/**
 * MAIL-012 — the read a manager does when somebody says they never get the alerts.
 *
 * The assertions are about the states that look the same from outside. Everything else on this
 * screen is a listing, and a listing that renders is not worth a test.
 */
describe('who receives what (TEAM-REACH-001)', () => {
  beforeEach(() => vi.mocked(useTeamNotifications).mockReset())

  it('lights the bell and the envelope per kind of message, with the counts behind them', () => {
    open()

    expect(screen.getByRole('img', { name: 'التشغيل: داخل النظام 8 من 8 · البريد 3 من 8' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'الأداء: داخل النظام 0 من 2 · البريد 0 من 2' })).toBeInTheDocument()
    // The member's own budget alerts sit beside the role that brings the budget notices.
    expect(screen.getByRole('img', { name: 'الميزانية: داخل النظام 2 من 6 · البريد 4 من 6' })).toBeInTheDocument()
    expect(screen.getByText('مدير مشروع')).toBeInTheDocument()
  })

  it('reads a channel the member switched off as nothing on it, whatever the types say', () => {
    open({ people: [person({ reach: { ...person().reach!, channels: { in_app: true, email: false } } })] })

    expect(screen.getByRole('img', { name: /التشغيل: داخل النظام 8 من 8 · البريد 0 من 8/ })).toBeInTheDocument()
  })

  it('names the role that brings budget notices, and marks the finance chase', () => {
    open({ people: [person({ reach: { ...person().reach!, budget: { via: ['finance'], chase: 'to' } } })] })

    expect(screen.getByText('المالية')).toBeInTheDocument()
    expect(screen.getByText('مطالبة')).toBeInTheDocument()
  })

  it('shows the administrator as copied on the chase when no budget role brings notices', () => {
    open({ people: [person({ reach: { ...person().reach!, budget: { via: [], chase: 'cc' } } })] })

    expect(screen.getByText('نسخة من المطالبة')).toBeInTheDocument()
  })

  it('lists only the summaries the member receives, and quiet hours as a mark', () => {
    open()

    expect(screen.getByText('يومي')).toBeInTheDocument()
    expect(screen.getByText('شهري')).toBeInTheDocument()
    expect(screen.queryByText('أسبوعي')).toBeNull()
    expect(screen.getByLabelText('ساعات الهدوء مفعّلة')).toBeInTheDocument()
  })

  it('states the delivery state of the last message, and the portal beside the role', () => {
    open({ people: [person({ state: 'silent', portal: 'portal' })] })

    expect(screen.getByText('لا يصله شيء')).toBeInTheDocument()
    expect(screen.getByText(/بوابة العميل/)).toBeInTheDocument()
  })

  it('warns once when no mail provider is wired', () => {
    open({ email_provider_configured: false })

    expect(screen.getByText('لا يوجد مزوّد بريد مربوط')).toBeInTheDocument()
  })

  it('marks a member who is on a recipient list', () => {
    open({ people: [person({ arranged_by_manager: true })] })

    expect(screen.getByText(/مضاف من قائمة المستلمين/)).toBeInTheDocument()
  })
})
