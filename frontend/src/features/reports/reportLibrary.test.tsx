import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { ReportsPage } from './ReportsPage'
import { inFilter, libraryOrder } from './ReportLibrary'
import { renderWithProviders, signInWith, signOut } from '@/test/utils'
import { useProject } from '@/stores/project'
import type { ReportLinkSummary, ReportRow } from './api'

vi.mock('@/features/taxonomy/taxonomyApi', () => ({
  useTaxonomyOptions: () => ({ options: [], isPending: false, isError: false, refetch: vi.fn() }),
}))
vi.mock('./ReportScopePicker', () => ({ ReportScopePicker: () => null, ReportObjectiveChips: () => null }))
vi.mock('./ReportIdentityCards', () => ({ ReportIdentityCards: () => null }))
vi.mock('./api', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>)
  return {
    ...actual,
    listReports: vi.fn(), listReportLinks: vi.fn(), markLinkSharedWithClient: vi.fn(), getCurrentShareLink: vi.fn(), listShares: vi.fn(),
    createShare: vi.fn(), revokeShare: vi.fn(), deleteReport: vi.fn(), regenerateReport: vi.fn(), startDuplicate: vi.fn(), createReport: vi.fn(), listReportSections: vi.fn(),
  }
})
import { createReport, createShare, revokeShare, getCurrentShareLink, listReportLinks, listReportSections, listReports, listShares, markLinkSharedWithClient, regenerateReport, startDuplicate } from './api'

/*
 * REPORTS-BY-CLIENT-001 (Owner 2026-12-24) — the reports page as the project team uses it: find the client's report, copy its link,
 * make another link, copy it for a new period, export. And remember which link the client holds — without touching the link.
 */
const row = (id: string, name: string, over: Partial<ReportRow> = {}): ReportRow => ({
  id, name, type: 'custom', status: 'completed', audience: 'client', period: { from: '2026-12-01', to: '2026-12-07' }, currency: 'SAR',
  is_demo: false, generated_at: '2026-12-08T10:00:00Z', last_sent_at: null, created_at: '2026-12-08T10:00:00Z', error: null, exports: [],
  ...over,
})
const link = (id: string, over: Partial<ReportLinkSummary> = {}): ReportLinkSummary => ({
  id, state: 'active', mode: 'live', form: null, view_count: 12, last_viewed_at: null, expires_at: null, created_at: '2026-12-08T10:00:00Z',
  shared_with_client_at: null, ...over,
})

const rows = [
  row('r-old', 'Week 1', { created_at: '2026-12-01T10:00:00Z' }),
  row('r-sent', 'Week 2', { created_at: '2026-12-02T10:00:00Z' }),
  row('r-none', 'Internal draft copy', { created_at: '2026-12-09T10:00:00Z' }),
  row('d1', 'Draft', { status: 'draft', is_draft: true, created_at: '2026-12-10T10:00:00Z' }),
]
const links: Record<string, ReportLinkSummary[]> = {
  'r-old': [link('s-old', { view_count: 95 })],
  'r-sent': [link('s-sent', { shared_with_client_at: '2026-12-03T09:00:00Z', view_count: 114 }), link('s-paused', { state: 'paused', mode: 'snapshot' })],
}

describe('the reports library — groups and order', () => {
  const linksOf = (id: string) => links[id] ?? []
  it('puts the report with the client first, then any with a link, then the rest, newest first, drafts last', () => {
    expect(libraryOrder(rows, linksOf).map((r) => r.id)).toEqual(['r-sent', 'r-old', 'r-none', 'd1'])
  })
  it('each group holds what its name says', () => {
    const ids = (f: Parameters<typeof inFilter>[2]) => rows.filter((r) => inFilter(r, linksOf(r.id), f)).map((r) => r.id)
    expect(ids('shared')).toEqual(['r-sent'])
    expect(ids('linked')).toEqual(['r-old', 'r-sent'])
    expect(ids('nolink')).toEqual(['r-none'])
    expect(ids('draft')).toEqual(['d1'])
    expect(ids('all')).toHaveLength(4)
  })
})

describe('the reports page — a table, one row per report, with its links', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useProject.setState({ currentProjectId: 'p1' })
    vi.mocked(listReports).mockResolvedValue({ reports: rows, summary: { total: 4, completed: 3, processing: 0, failed: 0, draft: 1 } })
    vi.mocked(listReportLinks).mockResolvedValue({ links })
    signInWith(['reports.view', 'reports.create', 'reports.share', 'reports.manage', 'reports.delete'])
  })
  afterEach(() => signOut())

  it('a table, one row per report: its links open under it, each with its opens, and no select list anywhere', async () => {
    renderWithProviders(<ReportsPage />, { locale: 'ar' })
    const row = within(await screen.findByTestId('report-row-r-sent'))
    await waitFor(() => expect(row.getByTestId('report-sent-quick-r-sent')).toHaveTextContent('عند العميل'))
    expect(row.getByTestId('report-links-toggle-r-sent')).toHaveTextContent('1 فعّال')
    expect(row.getByTestId('report-links-toggle-r-sent')).toHaveTextContent('1 موقوف')
    fireEvent.click(row.getByTestId('report-links-toggle-r-sent'))
    expect(screen.getByTestId('report-link-s-sent')).toHaveTextContent('114')
    expect(screen.getByTestId('report-link-sent-s-sent')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('report-link-s-paused')).toHaveTextContent('موقوف')
    expect(within(screen.getByTestId('report-row-r-none')).getByTestId('report-new-link-empty-r-none')).toHaveTextContent('إنشاء رابط')
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(document.querySelector('select')).toBeNull()
    expect(document.querySelector('table')).not.toBeNull()
  })

  it('the unused links are picked for removal in one press, and only a confirmation removes them — the report and its sent link untouched', async () => {
    vi.mocked(revokeShare).mockResolvedValue({} as never)
    renderWithProviders(<ReportsPage />, { locale: 'ar' })
    // s-paused is off and not with the client; s-old and s-sent are open and opened, so they are not «unused».
    fireEvent.click(await screen.findByTestId('reports-pick-unused-links'))
    expect(screen.getByTestId('reports-links-bulk-bar')).toHaveTextContent('1')
    expect(revokeShare).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('reports-links-bulk-delete'))
    const dialog = within(await screen.findByTestId('reports-links-delete-dialog'))
    expect(dialog.getByText('Week 2')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('reports-links-delete-confirm'))
    await waitFor(() => expect(revokeShare).toHaveBeenCalledTimes(1))
    expect(revokeShare).toHaveBeenCalledWith('p1', 'r-sent', 's-paused')
    expect(await screen.findByTestId('reports-row-note')).toHaveTextContent('التقارير نفسها لم تتغير')
  })

  it('a link with the client picked by hand is named in the confirmation', async () => {
    renderWithProviders(<ReportsPage />, { locale: 'ar' })
    fireEvent.click(await screen.findByTestId('report-links-toggle-r-sent'))
    fireEvent.click(screen.getByTestId('report-link-pick-s-sent'))
    fireEvent.click(screen.getByTestId('reports-links-bulk-delete'))
    expect(await screen.findByTestId('reports-links-delete-dialog')).toHaveTextContent('هذا الرابط عند العميل')
    expect(revokeShare).not.toHaveBeenCalled()
  })

  it('the groups narrow the cards and carry their counts', async () => {
    renderWithProviders(<ReportsPage />, { locale: 'ar' })
    await screen.findByTestId('report-row-r-sent')
    await waitFor(() => expect(screen.getByTestId('reports-group-shared')).toHaveTextContent('1'))
    fireEvent.click(screen.getByTestId('reports-group-shared'))
    expect(screen.getByTestId('report-row-r-sent')).toBeInTheDocument()
    expect(screen.queryByTestId('report-row-r-old')).toBeNull()
    fireEvent.click(screen.getByTestId('reports-group-nolink'))
    expect(screen.getByTestId('report-row-r-none')).toBeInTheDocument()
    expect(screen.queryByTestId('report-row-r-sent')).toBeNull()
  })

  it('«أُرسل للعميل» marks the link beside it and creates, rebuilds or shares nothing', async () => {
    vi.mocked(markLinkSharedWithClient).mockResolvedValue({ id: 's-old', shared_with_client_at: '2026-12-24T17:00:00Z' })
    renderWithProviders(<ReportsPage />, { locale: 'ar' })
    const toggle = await screen.findByTestId('report-sent-quick-r-old')
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(toggle)
    await waitFor(() => expect(markLinkSharedWithClient).toHaveBeenCalledWith('p1', 'r-old', 's-old', true))
    expect(createShare).not.toHaveBeenCalled()
    expect(regenerateReport).not.toHaveBeenCalled()
  })

  it('«نسخ الرابط» copies the link the client holds, without asking which', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.assign(navigator, { clipboard: { writeText } })
    vi.mocked(getCurrentShareLink).mockResolvedValue({ available: true, reason: null, url: 'https://campaignshub.io/r/sent', path: '/r/sent', mode: 'live', active: true })
    renderWithProviders(<ReportsPage />, { locale: 'ar' })
    await waitFor(() => expect(screen.getByTestId('report-sent-quick-r-sent')).toBeInTheDocument())
    fireEvent.click(screen.getByTestId('report-copy-link-r-sent'))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('https://campaignshub.io/r/sent'))
    expect(getCurrentShareLink).toHaveBeenCalledWith('p1', 'r-sent', 's-sent')
    expect(listShares).not.toHaveBeenCalled()
    expect(createShare).not.toHaveBeenCalled()
  })

  it('«تكرار لفترة جديدة» — once the published copy is ready, its link window opens, and nothing is shared before the person creates it', async () => {
    vi.mocked(listReportSections).mockResolvedValue({ sections: [] })
    vi.mocked(listShares).mockResolvedValue([])
    vi.mocked(startDuplicate).mockResolvedValue({
      source: { id: 'r-sent', name: 'Week 2', status: 'completed' },
      suggested_name: { ar: 'Week 3', en: 'Week 3' },
      draft: {
        id: null, name: null, description: null, type: 'custom', mode: 'snapshot', form: 'detailed', detail_level: 'detailed', audience: 'client',
        campaign_objective: 'sales', period_start: '2026-12-15', period_end: '2026-12-21', period_mode: 'fixed', period_kind: 'custom',
        branding_identity: 'agency', prepared_for_name: null, prepared_by_name: null, columns: {}, sections: {}, scope: { account_ids: ['a1'] },
      },
    } as never)
    vi.mocked(createReport).mockResolvedValue(row('n1', 'Week 3', { status: 'processing' }))
    renderWithProviders(<ReportsPage />, { locale: 'ar' })
    fireEvent.click(await screen.findByTestId('report-duplicate-r-sent'))
    // The server now lists the copy as being generated, which keeps the page asking.
    vi.mocked(listReports).mockResolvedValue({ reports: [...rows, row('n1', 'Week 3', { status: 'processing' })], summary: { total: 5, completed: 3, processing: 1, failed: 0, draft: 1 } })
    fireEvent.click(await screen.findByTestId('rb-publish'))
    expect(await screen.findByTestId('reports-link-when-ready')).toBeInTheDocument()
    expect(screen.queryByTestId('share-row')).toBeNull()

    vi.mocked(listReports).mockResolvedValue({ reports: [...rows, row('n1', 'Week 3', { status: 'completed' })], summary: { total: 5, completed: 4, processing: 0, failed: 0, draft: 1 } })
    await waitFor(() => expect(listShares).toHaveBeenCalledWith('p1', 'n1'), { timeout: 6000 })
    expect(screen.queryByTestId('reports-link-when-ready')).toBeNull()
    expect(createShare).not.toHaveBeenCalled()
  }, 15000)

  it('reads in English', async () => {
    renderWithProviders(<ReportsPage />, { locale: 'en' })
    const row = within(await screen.findByTestId('report-row-r-sent'))
    await waitFor(() => expect(row.getByTestId('report-sent-quick-r-sent')).toHaveTextContent('With client'))
    expect(row.getByTestId('report-duplicate-r-sent')).toHaveTextContent('Duplicate')
    expect(screen.getByTestId('reports-group-shared')).toHaveTextContent('With the client')
  })
})
