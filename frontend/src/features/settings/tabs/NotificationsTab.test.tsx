import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { NotificationsTab } from './NotificationsTab'
import { renderWithProviders } from '@/test/utils'
import type { NotifPrefs } from '../api'

vi.mock('../api', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>)
  return { ...actual, useNotifPrefs: vi.fn(), useSaveNotifPrefs: vi.fn() }
})

import { useNotifPrefs, useSaveNotifPrefs } from '../api'
import * as fu from '@/features/notifications/followupApi'

const mutateAsync = vi.fn()

/** A payload shaped exactly like the server's, including the effective per-type map. */
function prefs(over: Partial<NotifPrefs> = {}): NotifPrefs {
  return {
    channels: { in_app: true, email: true },
    categories: {},
    types: {
      budget_pace: { email: true, in_app: true, rhythm: 'immediate' },
      daily_digest: { email: false, in_app: false, rhythm: 'immediate' },
      subscription: { email: true, in_app: true, rhythm: 'immediate' },
      password_reset: { email: true, in_app: true, rhythm: 'immediate' },
    },
    catalogue: [
      {
        key: 'budget',
        types: [{ key: 'budget_pace', mandatory: false, rhythms: ['immediate', 'daily', 'weekly'], digest_switch: null, sent_by: 'x' }],
      },
      {
        key: 'reports',
        types: [{ key: 'daily_digest', mandatory: false, rhythms: [], digest_switch: 'daily', sent_by: 'x' }],
      },
      {
        key: 'billing',
        types: [{ key: 'subscription', mandatory: false, rhythms: ['immediate'], digest_switch: null, sent_by: 'x' }],
      },
      {
        key: 'account',
        types: [{ key: 'password_reset', mandatory: true, rhythms: ['immediate'], digest_switch: null, sent_by: 'x' }],
      },
    ],
    quiet_hours: { enabled: false, start: '22:00', end: '08:00' },
    frequency: 'realtime',
    project_ids: null,
    projects: [
      { id: 'p1', name: 'Q3 Launch', client_name: 'Acme' },
      { id: 'p2', name: 'Q3 Launch', client_name: 'Globex' },
    ],
    digests: { daily: false, weekly: false, monthly: false, alerts: false, recommendations: false },
    available_digests: ['daily', 'weekly', 'monthly', 'alerts'],
    digest_weekday: 1,
    digest_monthday: 1,
    timezone: 'Asia/Riyadh',
    locale: 'ar',
    digest_hour: 8,
    available_timezones: ['Asia/Riyadh', 'Europe/London'],
    available_categories: [],
    ...over,
  }
}

function open(data: NotifPrefs = prefs()) {
  vi.mocked(useNotifPrefs).mockReturnValue({ data, isLoading: false } as ReturnType<typeof useNotifPrefs>)
  return renderWithProviders(<NotificationsTab />, { locale: 'ar' })
}

/**
 * MAIL-011 + NOTIF-ONE-PAGE-001 — the preferences centre: four tabs, a checkbox matrix, settings rows, and every change
 * saving itself.
 *
 * The assertions are about the ways this screen could lie: a box for something the person cannot decide, a rhythm
 * nothing implements, a setting it silently clears, a second copy of a setting somewhere else, and a change that is
 * never written.
 */
const tab = (name: string) => fireEvent.click(screen.getByRole('tab', { name }))
const written = () => waitFor(() => expect(mutateAsync).toHaveBeenCalled(), { timeout: 2500 })

describe('the notification preferences centre', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    mutateAsync.mockReset().mockResolvedValue(undefined)
    vi.mocked(useSaveNotifPrefs).mockReturnValue({ mutateAsync, isPending: false } as unknown as ReturnType<typeof useSaveNotifPrefs>)
    vi.spyOn(fu, 'getBriefSettings').mockResolvedValue({ brief_enabled: true, brief_time: '08:00', brief_channels: ['in_app'], timezone: 'Asia/Riyadh' })
  })

  it('is one card with four tabs and no save button: every change saves itself', async () => {
    open()

    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['التنبيهات', 'الملخصات', 'القنوات', 'الجدولة'])
    expect(screen.queryByText('حفظ التفضيلات')).toBeNull()

    fireEvent.click(screen.getByLabelText('سرعة صرف الميزانية — بريد'))
    await written()
    expect(mutateAsync.mock.calls[0][0].types.budget_pace.email).toBe(false)
    await waitFor(() => expect(screen.getByTestId('notif-save-state')).toHaveTextContent('تم الحفظ'))
  })

  it('writes a burst of changes once', async () => {
    open()

    fireEvent.click(screen.getByLabelText('سرعة صرف الميزانية — بريد'))
    fireEvent.click(screen.getByLabelText('سرعة صرف الميزانية — داخل النظام'))
    await written()
    expect(mutateAsync).toHaveBeenCalledTimes(1)
    expect(mutateAsync.mock.calls[0][0].types.budget_pace).toMatchObject({ email: false, in_app: false })
  })

  it('says so, with a retry, when the save is refused', async () => {
    mutateAsync.mockRejectedValueOnce(new Error('500'))
    open()

    fireEvent.click(screen.getByLabelText('سرعة صرف الميزانية — بريد'))
    await waitFor(() => expect(screen.getByTestId('notif-save-state')).toHaveTextContent('تعذّر الحفظ'), { timeout: 2500 })
    fireEvent.click(screen.getByText(/أعد المحاولة/))
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(2))
  })

  it('shows an account message as always sent, with no box', () => {
    open()
    fireEvent.click(screen.getByTestId('alert-group-account'))

    expect(screen.queryByRole('checkbox', { name: /إعادة تعيين كلمة المرور/ })).not.toBeInTheDocument()
    expect(screen.getByRole('img', { name: /إعادة تعيين كلمة المرور — بريد: دائم/ })).toBeInTheDocument()
  })

  it('lists the alerts by group, and keeps the summaries off the alerts tab', () => {
    open()

    expect(screen.getByTestId('alert-group-budget')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByTestId('alert-group-reports')).not.toBeInTheDocument()
    expect(screen.getByTestId('alert-row-budget_pace')).toBeInTheDocument()
    expect(screen.queryByTestId('alert-row-subscription')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('alert-group-billing'))
    expect(screen.getByTestId('alert-row-subscription')).toBeInTheDocument()
  })

  it('offers a rhythm for a finding the digest carries, and none for an event', () => {
    open()

    expect(screen.getByLabelText('سرعة صرف الميزانية — التوقيت')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('alert-group-billing'))
    expect(screen.queryByLabelText('الاشتراك والفواتير — التوقيت')).not.toBeInTheDocument()
  })

  it('warns when a message is routed into a summary the person does not receive', () => {
    open(prefs({ types: { ...prefs().types, budget_pace: { email: true, in_app: true, rhythm: 'daily' } } }))

    expect(screen.getByRole('img', { name: /لن تصلك هذه الرسالة لأن الملخص يومي غير مفعّل/ })).toBeInTheDocument()
  })

  it('sends the daily summary as a digest opt-in when it is ticked', async () => {
    open()
    tab('الملخصات')

    fireEvent.click(screen.getByLabelText('ملخص المشاريع اليومي'))
    await written()
    const body = mutateAsync.mock.calls[0][0]
    expect(body.digests.daily).toBe(true)
    // The digest is not also written as a per-type choice, and mandatory types are never sent.
    expect(body.types).not.toHaveProperty('daily_digest')
    expect(body.types).not.toHaveProperty('password_reset')
  })

  it('sends the timing and language settings with every save, so a save cannot clear them', async () => {
    open(prefs({ digest_hour: 7, timezone: 'Europe/London', locale: 'en' }))
    tab('الجدولة')

    fireEvent.click(screen.getByRole('switch', { name: 'ساعات الهدوء' }))
    await written()
    expect(mutateAsync.mock.calls[0][0]).toMatchObject({ digest_hour: 7, timezone: 'Europe/London', locale: 'en', digest_weekday: 1, digest_monthday: 1, quiet_hours: { enabled: true } })
  })

  it('has quiet hours once, on the schedule and projects tab', () => {
    open()
    tab('الجدولة')

    expect(screen.getAllByLabelText(/ساعات الهدوء — من/)).toHaveLength(1)
    tab('القنوات')
    expect(screen.queryByLabelText(/ساعات الهدوء/)).toBeNull()
  })

  it('names the client beside each project, and narrows by one untick', async () => {
    open()
    tab('الجدولة')

    expect(screen.getByTestId('projects-picker')).toHaveTextContent('كل المشاريع')
    fireEvent.click(screen.getByTestId('projects-picker'))
    expect(screen.getByLabelText('Acme · Q3 Launch')).toBeChecked()
    fireEvent.click(screen.getByLabelText('Globex · Q3 Launch'))
    expect(screen.getByLabelText('Globex · Q3 Launch')).not.toBeChecked()
    expect(screen.getByTestId('projects-picker')).toHaveTextContent('1 من 2')

    await written()
    expect(mutateAsync.mock.calls[0][0].project_ids).toEqual(['p1'])
  })

  it('never lets the last project go: an empty list would mean every project', () => {
    open(prefs({ project_ids: ['p1'] }))
    tab('الجدولة')

    fireEvent.click(screen.getByTestId('projects-picker'))
    fireEvent.click(screen.getByLabelText('Acme · Q3 Launch'))
    expect(screen.getByLabelText('Acme · Q3 Launch')).toBeChecked()
  })

  it('disables the per-message email boxes when email is switched off entirely', () => {
    open(prefs({ channels: { in_app: true, email: false } }))

    expect(screen.getByLabelText('سرعة صرف الميزانية — بريد')).toBeDisabled()
    expect(screen.getByText(/البريد مغلق كليًا/)).toBeInTheDocument()
  })

  it('saves the recommendations choice with everything else', async () => {
    open()
    tab('الملخصات')

    fireEvent.click(screen.getByRole('switch', { name: 'أدرج التوصيات المعتمدة في الملخص' }))
    await written()
    expect(mutateAsync.mock.calls[0][0].digests.recommendations).toBe(true)
  })

  it('offers the per-project report on each rhythm and saves the one that was ticked', async () => {
    open(prefs({ digests: { daily: false, weekly: false, monthly: false, alerts: false, recommendations: false, per_project: true, per_project_weekly: true, per_project_monthly: false } }))
    tab('الملخصات')

    expect(screen.getByTestId('per-project-reports')).toBeInTheDocument()
    expect(screen.getByTestId('digest-per_project_weekly')).toBeChecked()
    fireEvent.click(screen.getByTestId('digest-per_project_monthly'))
    await written()
    expect(mutateAsync.mock.calls[0][0].digests.per_project_monthly).toBe(true)
  })

  it('saves the morning brief by itself, through its own endpoint, and leaves the preferences alone', async () => {
    const saveBrief = vi.spyOn(fu, 'saveBriefSettings').mockResolvedValue({ brief_enabled: true, brief_time: '07:30', brief_channels: ['in_app', 'email'], timezone: 'Asia/Riyadh' })
    open()
    tab('الملخصات')

    fireEvent.change(await screen.findByTestId('brief-time'), { target: { value: '07:30' } })
    fireEvent.click(screen.getByTestId('brief-channel-email'))

    await waitFor(() => expect(saveBrief).toHaveBeenCalledWith({ brief_enabled: true, brief_time: '07:30', brief_channels: ['in_app', 'email'] }), { timeout: 2500 })
    expect(saveBrief).toHaveBeenCalledTimes(1)
    expect(mutateAsync).not.toHaveBeenCalled()
  })

  it('shows the lock instead of the brief when the plan has no brief', async () => {
    vi.spyOn(fu, 'getBriefSettings').mockRejectedValue({ response: { status: 403, data: { meta: { upgrade: true } } } })
    open()
    tab('الملخصات')

    expect(await screen.findByTestId('upgrade-lock')).toBeInTheDocument()
    expect(screen.queryByTestId('brief-time')).toBeNull()
  })

  it('turns both grids into lists on a narrow card, with the same boxes', async () => {
    class Narrow { cb: ResizeObserverCallback; constructor(cb: ResizeObserverCallback) { this.cb = cb } observe() { this.cb([{ contentRect: { width: 360 } } as ResizeObserverEntry], this as unknown as ResizeObserver) } disconnect() {} unobserve() {} }
    vi.stubGlobal('ResizeObserver', Narrow)
    open()

    expect(await screen.findByTestId('alerts-list')).toBeInTheDocument()
    expect(screen.queryByRole('table')).toBeNull()
    fireEvent.click(screen.getByLabelText('سرعة صرف الميزانية — بريد'))
    tab('الملخصات')
    expect(screen.getByTestId('summaries-list')).toBeInTheDocument()
    expect(screen.getByLabelText('ملخص المشاريع اليومي')).not.toBeChecked()
    await written()
    vi.unstubAllGlobals()
  })
})
