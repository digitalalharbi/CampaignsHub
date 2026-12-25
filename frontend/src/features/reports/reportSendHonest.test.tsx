import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { ReportsPage } from './ReportsPage'
import { api } from '@/lib/api/client'
import { renderWithProviders, signInWith, signOut } from '@/test/utils'
import { useProject } from '@/stores/project'

vi.mock('@/features/taxonomy/taxonomyApi', () => ({
  useTaxonomyOptions: () => ({ options: [], isPending: false, isError: false, refetch: vi.fn() }),
}))

vi.mock('./api', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>)
  return { ...actual, listReports: vi.fn(), listShares: vi.fn(), reportMailOptions: vi.fn(), sendReportMail: vi.fn(), createReportMailSchedule: vi.fn(), deleteReportMailSchedule: vi.fn() }
})

import { createReportMailSchedule, deleteReportMailSchedule, listReports, listShares, reportMailOptions, sendReportMail } from './api'

const report = (audience: string) => ({
  id: 'r1', name: 'Report r1', type: 'executive', form: 'detailed', mode: 'project',
  campaign_objective: null, version: 1, status: 'completed', audience,
  period: { from: '2026-07-01', to: '2026-07-31' }, currency: 'SAR', config: {},
  scope: null, is_demo: false, generated_at: null, last_sent_at: null,
  created_at: '2026-08-01T00:00:00+00:00', error: null, exports: [],
})

const listing = (audience: string) => ({
  reports: [report(audience)],
  summary: { total: 1, completed: 1, processing: 0, failed: 0 },
})

/** REPORT-SEND-HONEST-001 — where mail is not set up the row says so instead of collecting addresses; REPORT-MAIL-NOW-001 sends where it is. */
describe('the row action for sending a report', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useProject.setState({ currentProjectId: 'p1' })
    signInWith(['reports.view', 'reports.manage', 'reports.share'])
    vi.mocked(listShares).mockResolvedValue([] as never)
    vi.mocked(reportMailOptions).mockResolvedValue({ members: [], links: [], mail_ready: false, outside_allowed: false, ready: true })
  })
  afterEach(() => {
    vi.restoreAllMocks()
    signOut()
  })

  it('asks for no addresses, posts nothing, and says the report was not sent', async () => {
    vi.mocked(listReports).mockResolvedValue(listing('client') as never)
    const prompt = vi.spyOn(window, 'prompt').mockReturnValue('client@external.test')
    const post = vi.spyOn(api, 'post')
    renderWithProviders(<ReportsPage />, { locale: 'en' })

    fireEvent.click(await screen.findByTestId('report-more-open-r1')); fireEvent.click(await screen.findByTestId('report-send-r1'))

    expect(await screen.findByTestId('report-send-notice')).toHaveTextContent('was not sent')
    expect(screen.getByTestId('report-send-notice')).toHaveTextContent('Report r1')
    expect(prompt).not.toHaveBeenCalled()
    expect(post).not.toHaveBeenCalled()
  })

  it('says it in Arabic by default', async () => {
    vi.mocked(listReports).mockResolvedValue(listing('client') as never)
    renderWithProviders(<ReportsPage />, { locale: 'ar' })

    fireEvent.click(await screen.findByTestId('report-more-open-r1')); fireEvent.click(await screen.findByTestId('report-send-r1'))

    expect(await screen.findByTestId('report-send-notice')).toHaveTextContent('لم يُرسل')
  })

  it('offers the secure link instead, through the existing link manager', async () => {
    vi.mocked(listReports).mockResolvedValue(listing('client') as never)
    renderWithProviders(<ReportsPage />, { locale: 'en' })

    fireEvent.click(await screen.findByTestId('report-more-open-r1')); fireEvent.click(await screen.findByTestId('report-send-r1'))
    fireEvent.click(await screen.findByTestId('report-send-notice-share'))

    await waitFor(() => expect(listShares).toHaveBeenCalledWith('p1', 'r1'))
    expect(screen.queryByTestId('report-send-notice')).not.toBeInTheDocument()
  })

  it('offers no link on an internal report, which the server refuses to share', async () => {
    vi.mocked(listReports).mockResolvedValue(listing('internal') as never)
    renderWithProviders(<ReportsPage />, { locale: 'en' })

    fireEvent.click(await screen.findByTestId('report-more-open-r1')); fireEvent.click(await screen.findByTestId('report-send-r1'))

    expect(await screen.findByTestId('report-send-notice')).toHaveTextContent('was not sent')
    expect(screen.queryByTestId('report-send-notice-share')).not.toBeInTheDocument()
  })

  it('no longer describes the library as something that sends', async () => {
    vi.mocked(listReports).mockResolvedValue(listing('client') as never)
    renderWithProviders(<ReportsPage />, { locale: 'en' })

    await screen.findAllByText('Report r1')
    expect(screen.queryByText(/generate, export and send/)).not.toBeInTheDocument()
  })

  const link = (id: string, extra: Partial<{ with_client: boolean; views: number; available: boolean; mode: 'live' | 'snapshot' }> = {}) => ({
    id, mode: 'live' as 'live' | 'snapshot', available: true, with_client: false, views: 0, trace_mark: id.toUpperCase(), created_at: null, ...extra,
  })

  it('REPORT-MAIL-SUMMARY-001 — the client\'s address is typed, the link the client has is chosen, and each address says what became of it', async () => {
    vi.mocked(listReports).mockResolvedValue(listing('client') as never)
    vi.mocked(reportMailOptions).mockResolvedValue({
      members: [{ id: 'u1', name: 'Sara', email: 'sara@a.test', is_self: false }],
      links: [link('l1', { views: 9 }), link('l2', { with_client: true, views: 2 })],
      mail_ready: true, outside_allowed: true, ready: true,
    })
    vi.mocked(sendReportMail).mockResolvedValue({ results: [{ email: 'client@ext.test', state: 'sending', reason: null }, { email: 'sara@a.test', state: 'sending', reason: null }] })
    renderWithProviders(<ReportsPage />, { locale: 'ar' })

    fireEvent.click(await screen.findByTestId('report-more-open-r1')); fireEvent.click(await screen.findByTestId('report-send-r1'))
    // The link the client already has is the one the message opens, unless another is pressed.
    expect(await screen.findByTestId('report-mail-link-l2')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('report-mail-link-l1')).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByTestId('report-mail-send')).toBeDisabled()
    // An address left in the box is sent too: the client's address is never lost for not pressing «إضافة».
    fireEvent.change(screen.getByTestId('report-mail-address'), { target: { value: 'Client@Ext.test' } })
    fireEvent.click(screen.getByTestId('report-mail-member-sara@a.test'))
    fireEvent.click(screen.getByTestId('report-mail-send'))

    await waitFor(() => expect(sendReportMail).toHaveBeenCalledWith('p1', 'r1', ['client@ext.test', 'sara@a.test'], 'l2', 'Report r1'))
    expect(await screen.findByTestId('report-mail-results')).toHaveTextContent('في الطريق')
    expect(document.querySelector('select')).toBeNull()
  })

  it('REPORT-MAIL-SUMMARY-001 — a report with no open link asks for one instead of sending a message that opens nothing', async () => {
    vi.mocked(listReports).mockResolvedValue(listing('client') as never)
    vi.mocked(reportMailOptions).mockResolvedValue({ members: [], links: [link('old', { available: false })], mail_ready: true, outside_allowed: true, ready: true })
    renderWithProviders(<ReportsPage />, { locale: 'en' })

    fireEvent.click(await screen.findByTestId('report-more-open-r1')); fireEvent.click(await screen.findByTestId('report-send-r1'))

    expect(await screen.findByTestId('report-mail-no-link')).toBeInTheDocument()
    expect(screen.queryByTestId('report-mail-send')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('report-send-notice-share'))
    await waitFor(() => expect(listShares).toHaveBeenCalledWith('p1', 'r1'))
  })

  it('REPORT-MAIL-SUMMARY-001 — an internal report reaches the team only', async () => {
    vi.mocked(listReports).mockResolvedValue(listing('internal') as never)
    vi.mocked(reportMailOptions).mockResolvedValue({ members: [{ id: 'u1', name: 'Sara', email: 'sara@a.test', is_self: false }], links: [link('l1')], mail_ready: true, outside_allowed: false, ready: true })
    renderWithProviders(<ReportsPage />, { locale: 'en' })

    fireEvent.click(await screen.findByTestId('report-more-open-r1')); fireEvent.click(await screen.findByTestId('report-send-r1'))
    expect(await screen.findByTestId('report-mail-team-only')).toBeInTheDocument()
    expect(screen.queryByTestId('report-mail-address')).not.toBeInTheDocument()
  })

  it('REPORT-MAIL-SCHEDULE-001 — a weekly rhythm on a chosen day offers live links only and is scheduled, then listed to stop', async () => {
    vi.mocked(listReports).mockResolvedValue(listing('client') as never)
    vi.mocked(reportMailOptions).mockResolvedValue({
      members: [], links: [link('snap', { mode: 'snapshot', with_client: true, views: 20 }), link('live1', { views: 3 })],
      schedules: [{ id: 's1', cadence: 'monthly', weekday: null, recipients: ['old@ext.test'], share_id: 'live1', active: true, next_run_at: '2027-01-01T05:00:00+00:00', last_run_at: null, last_result: null, created_by: 'Owner' }],
      mail_ready: true, outside_allowed: true, ready: true,
    })
    vi.mocked(createReportMailSchedule).mockResolvedValue({ id: 's2', cadence: 'weekly', weekday: 2, recipients: ['client@ext.test'], share_id: 'live1', active: true, next_run_at: '2026-12-29T05:00:00+00:00', last_run_at: null, last_result: null, created_by: 'Owner' })
    vi.mocked(deleteReportMailSchedule).mockResolvedValue(null)
    renderWithProviders(<ReportsPage />, { locale: 'ar' })

    fireEvent.click(await screen.findByTestId('report-more-open-r1')); fireEvent.click(await screen.findByTestId('report-send-r1'))
    // Once, the link the client holds is chosen, whatever its kind.
    expect(await screen.findByTestId('report-mail-link-snap')).toHaveAttribute('aria-pressed', 'true')
    fireEvent.change(screen.getByTestId('report-mail-address'), { target: { value: 'client@ext.test' } })
    fireEvent.click(screen.getByTestId('report-mail-when-weekly'))
    // On a rhythm the fixed link is not offered: the live one is chosen.
    expect(screen.queryByTestId('report-mail-link-snap')).not.toBeInTheDocument()
    expect(screen.getByTestId('report-mail-link-live1')).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByTestId('report-mail-weekday-2'))
    expect(screen.getByTestId('report-mail-when-note')).toHaveTextContent('الثلاثاء')
    expect(screen.getByTestId('report-mail-send')).toHaveTextContent('جدولة')
    fireEvent.click(screen.getByTestId('report-mail-send'))

    await waitFor(() => expect(createReportMailSchedule).toHaveBeenCalledWith('p1', 'r1', { recipients: ['client@ext.test'], share_id: 'live1', cadence: 'weekly', weekday: 2, subject: 'Report r1' }))
    expect(sendReportMail).not.toHaveBeenCalled()
    expect(await screen.findByTestId('report-mail-scheduled')).toHaveTextContent('29 ديسمبر')
    expect(document.querySelector('select')).toBeNull()
  })

  it('REPORT-MAIL-SCHEDULE-001 — a rhythm already set is listed and stopped from the dialog', async () => {
    vi.mocked(listReports).mockResolvedValue(listing('client') as never)
    vi.mocked(reportMailOptions).mockResolvedValue({
      members: [], links: [link('live1')],
      schedules: [{ id: 's1', cadence: 'weekly', weekday: 0, recipients: ['old@ext.test'], share_id: 'live1', active: true, next_run_at: '2026-12-27T05:00:00+00:00', last_run_at: null, last_result: null, created_by: 'Owner' }],
      mail_ready: true, outside_allowed: true, ready: true,
    })
    vi.mocked(deleteReportMailSchedule).mockResolvedValue(null)
    renderWithProviders(<ReportsPage />, { locale: 'ar' })

    fireEvent.click(await screen.findByTestId('report-more-open-r1')); fireEvent.click(await screen.findByTestId('report-send-r1'))
    expect(await screen.findByTestId('report-mail-schedule-s1')).toHaveTextContent('كل أسبوع · الأحد')
    fireEvent.click(screen.getByTestId('report-mail-schedule-stop-s1'))
    await waitFor(() => expect(deleteReportMailSchedule).toHaveBeenCalledWith('p1', 'r1', 's1'))
  })

  it('REPORT-MAIL-SCHEDULE-001 — a rhythm with no live link asks for one', async () => {
    vi.mocked(listReports).mockResolvedValue(listing('client') as never)
    vi.mocked(reportMailOptions).mockResolvedValue({ members: [], links: [link('snap', { mode: 'snapshot' })], mail_ready: true, outside_allowed: true, ready: true })
    renderWithProviders(<ReportsPage />, { locale: 'en' })

    fireEvent.click(await screen.findByTestId('report-more-open-r1')); fireEvent.click(await screen.findByTestId('report-send-r1'))
    fireEvent.change(await screen.findByTestId('report-mail-address'), { target: { value: 'client@ext.test' } })
    fireEvent.click(screen.getByTestId('report-mail-when-daily'))
    expect(screen.getByTestId('report-mail-no-live')).toBeInTheDocument()
    expect(screen.getByTestId('report-mail-send')).toBeDisabled()
  })
})
