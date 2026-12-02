import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { TeamNotifications } from './TeamNotifications'
import { renderWithProviders } from '@/test/utils'
import type { TeamNotifications as Data, TeamNotificationPerson } from '../api'

vi.mock('../api', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>)
  return { ...actual, useTeamNotifications: vi.fn(), useUpdateMemberReach: vi.fn() }
})

import { useTeamNotifications, useUpdateMemberReach } from '../api'

const mutate = vi.fn()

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
  vi.mocked(useUpdateMemberReach).mockReturnValue({ mutate, isPending: false, variables: undefined } as unknown as ReturnType<typeof useUpdateMemberReach>)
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

    expect(screen.getByRole('group', { name: 'التشغيل: داخل النظام 8 من 8 · البريد 3 من 8' })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'الأداء: داخل النظام 0 من 2 · البريد 0 من 2' })).toBeInTheDocument()
    // The member's own budget alerts sit beside the role that brings the budget notices.
    expect(screen.getByRole('group', { name: 'الميزانية: داخل النظام 2 من 6 · البريد 4 من 6' })).toBeInTheDocument()
    expect(screen.getByText('مدير مشروع')).toBeInTheDocument()
  })

  it('reads a channel the member switched off as nothing on it, whatever the types say', () => {
    open({ people: [person({ reach: { ...person().reach!, channels: { in_app: true, email: false } } })] })

    expect(screen.getByRole('group', { name: /التشغيل: داخل النظام 8 من 8 · البريد 0 من 8/ })).toBeInTheDocument()
  })

  it('names the role that brings budget notices, and marks the finance chase', () => {
    open({ people: [person({ reach: { ...person().reach!, budget: { via: ['finance'], chase: 'to' } } })] })

    expect(screen.getByText('المالية')).toBeInTheDocument()
    expect(screen.getByText('مطالبة')).toBeInTheDocument()
  })

  it('marks the administrator as copied on the chase, beside the role that brings the notices', () => {
    open({ people: [person({ reach: { ...person().reach!, budget: { via: ['admin'], chase: 'cc' } } })] })

    expect(screen.getByText('الإدارة')).toBeInTheDocument()
    expect(screen.getByTitle('نسخة من مطالبة المالية')).toHaveTextContent('نسخة')
    expect(screen.queryByText('مطالبة')).not.toBeInTheDocument()
  })

  it('names every role that brings budget notices in one chip, not one chip each', () => {
    open({ people: [person({ reach: { ...person().reach!, budget: { via: ['pm', 'manager'], chase: null } } })] })

    expect(screen.getByText('مدير مشروع · مسؤول المشروع')).toBeInTheDocument()
  })

  it('turns each member into a card with every kind as a tile on a narrow card, with the same switches', () => {
    class Narrow { cb: ResizeObserverCallback; constructor(cb: ResizeObserverCallback) { this.cb = cb } observe() { this.cb([{ contentRect: { width: 360 } } as ResizeObserverEntry], this as unknown as ResizeObserver) } disconnect() {} unobserve() {} }
    vi.stubGlobal('ResizeObserver', Narrow)
    try {
      open({ people: [person()] })

      expect(screen.getByTestId('reach-cards')).toBeInTheDocument()
      expect(screen.queryByRole('table')).not.toBeInTheDocument()
      expect(screen.getAllByRole('group').length).toBeGreaterThan(1)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('lists only the summaries the member receives, and quiet hours as a mark', () => {
    open()

    expect(screen.getByRole('button', { name: 'سارة — يومي' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'سارة — شهري' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'سارة — أسبوعي — لا يصله' })).toHaveAttribute('aria-pressed', 'false')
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

  it('switches a kind on a channel for the member from its icon: a lit one off, a dim one on', () => {
    mutate.mockReset()
    open()

    fireEvent.click(screen.getByRole('button', { name: 'سارة — التشغيل — البريد' }))
    expect(mutate).toHaveBeenLastCalledWith({ userId: 1, change: { category: 'operations', channel: 'email', on: false } })

    fireEvent.click(screen.getByRole('button', { name: 'سارة — الأداء — داخل النظام' }))
    expect(mutate).toHaveBeenLastCalledWith({ userId: 1, change: { category: 'performance', channel: 'in_app', on: true } })
  })

  it('switches a summary for the member from its pill', () => {
    mutate.mockReset()
    open()

    fireEvent.click(screen.getByRole('button', { name: 'سارة — أسبوعي — لا يصله' }))
    expect(mutate).toHaveBeenLastCalledWith({ userId: 1, change: { digest: 'weekly', on: true } })
    fireEvent.click(screen.getByRole('button', { name: 'سارة — يومي' }))
    expect(mutate).toHaveBeenLastCalledWith({ userId: 1, change: { digest: 'daily', on: false } })
  })
})
