import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { AgencyAlerts, AgencyHeadline, AgencyTrendAndPlatforms } from './AgencyHeadline'
import type { AgencyOverview } from './api'
import type { AlertEvent } from '@/features/alerts/api'
import { renderWithProviders, signInWith, signOut, textWithTips } from '@/test/utils'
import { resetPeriodSession } from '@/lib/period/usePeriod'

vi.mock('./api', () => ({ fetchAgencyOverview: vi.fn() }))
vi.mock('@/features/alerts/api', async (orig) => ({ ...(await orig<Record<string, unknown>>()), listAlertEvents: vi.fn() }))
import { fetchAgencyOverview } from './api'
import { listAlertEvents } from '@/features/alerts/api'

/**
 * DASHBOARD-FIRST-SCREEN-001 — the first screen states money, results, cost and movement under the
 * money and coverage contracts, and opens the surface that answers each in depth.
 */
const PROVIDERS = ['meta', 'google']
const complete = { state: 'complete', expected_contributors: PROVIDERS, included_contributors: PROVIDERS, excluded_contributors: [], partial_contributors: [], reported_through: {} }
const truncated = { state: 'partial', expected_contributors: PROVIDERS, included_contributors: [], excluded_contributors: PROVIDERS, partial_contributors: PROVIDERS, reported_through: { meta: '2026-09-27', google: '2026-09-27' } }

const totals = (spend: number, conversions: number, coverage: object) => ({
  spend, revenue: spend * 4, conversions, clicks: 1000, impressions: 50000, cpa: spend / conversions, roas: 4,
  spend_withheld_rows: 0, spend_original: 0, revenue_withheld_rows: 0, revenue_original: 0, money_original_currencies: 0, money_original_currency: null,
  coverage, spend_coverage: coverage, revenue_coverage: coverage,
})

const overview = (over: Partial<AgencyOverview> = {}): AgencyOverview => ({
  scope: { client_count: 2, project_count: 3, is_restricted: false },
  period: { from: '2026-09-11', to: '2026-10-10' },
  previous_period: { from: '2026-08-12', to: '2026-09-10' },
  currency: 'SAR',
  current: totals(61_200, 741, complete),
  previous: totals(50_000, 600, complete),
  by_objective: objectives,
  by_provider: [
    { provider: 'google', ...totals(24_700, 300, complete) },
    { provider: 'meta', ...totals(21_900, 441, complete) },
  ],
  timeseries: [{ date: '2026-09-11', spend: 2000, revenue: 8000 }, { date: '2026-09-12', spend: 2100, revenue: 8300 }],
  freshness: { last_synced_at: '2026-10-09T20:03:00Z' },
  ...over,
})

const objectives: AgencyOverview['by_objective'] = [
  { family: 'traffic', campaigns: 2, spend: 100, result: 50, result_key: 'clicks', result_label: { ar: 'النقرات', en: 'Clicks' }, cost_per_result: 2, cost_per_result_label: { ar: 'تكلفة النقرة (CPC)', en: 'Cost per click (CPC)' }, missing_reason: null, missing_label: null, roas: null, roas_campaigns: null, sales_campaigns: null },
  { family: 'leads', campaigns: 1, spend: 400, result: 20, result_key: 'leads', result_label: { ar: 'المهتمين', en: 'Leads' }, cost_per_result: 20, cost_per_result_label: { ar: 'تكلفة المهتم (CPL)', en: 'Cost per lead (CPL)' }, missing_reason: null, missing_label: null, roas: null, roas_campaigns: null, sales_campaigns: null },
  { family: 'sales', campaigns: 3, spend: 1500, result: 12, result_key: 'conversions', result_label: { ar: 'الطلبات', en: 'Orders' }, cost_per_result: 125, cost_per_result_label: { ar: 'تكلفة الطلب (CPA)', en: 'Cost per order (CPA)' }, missing_reason: null, missing_label: null, roas: 4, roas_campaigns: 2, sales_campaigns: 3 },
  { family: 'video', campaigns: 1, spend: 80, result: null, result_key: 'video_views', result_label: { ar: 'المشاهدات', en: 'Video views' }, cost_per_result: null, cost_per_result_label: { ar: 'تكلفة المشاهدة (CPV)', en: 'Cost per view (CPV)' }, missing_reason: 'not_reported', missing_label: { ar: 'بدون بيانات: المنصة لم ترسل هذا المؤشر', en: 'No data: the platform did not send this metric' }, roas: null, roas_campaigns: null, sales_campaigns: null },
]

const alert = (id: string, severity: AlertEvent['severity'], type = 'budget_risk'): AlertEvent => ({
  id, project_id: 'p1', rule_id: 'r', type, entity_type: 'App\\Domains\\Campaigns\\Models\\UnifiedCampaign', entity_id: 'c1',
  status: 'open', severity, context: {}, notification_id: null, task_id: null, last_triggered_at: null, snoozed_until: null, resolved_at: null, created_at: '2026-10-09T00:00:00Z',
})

describe('the agency headline', () => {
  beforeEach(() => {
    signInWith(['clients.view'])
    vi.mocked(listAlertEvents).mockResolvedValue({ events: [], total: 0, counts: { open: 0, snoozed: 0, resolved: 0, open_critical: 0 } })
  })
  afterEach(() => signOut())

  it('states spend, a result and its own cost per objective, and ROAS over sales only with how many entered it', async () => {
    vi.mocked(fetchAgencyOverview).mockResolvedValue(overview())
    renderWithProviders(<AgencyHeadline ar={true} />, { locale: 'ar' })
    const spend = await screen.findByTestId('agency-kpi-spend')
    expect(spend).toHaveTextContent('61.2K ر.س')
    // Each objective has its own result and its own cost — never one «cost per result» across them.
    expect(screen.getByTestId('agency-kpi-result-sales')).toHaveTextContent('12')
    expect(screen.getByTestId('agency-kpi-result-sales')).toHaveTextContent('تكلفة الطلب (CPA)')
    expect(screen.getByTestId('agency-kpi-result-leads')).toHaveTextContent('تكلفة المهتم (CPL)')
    expect(screen.getByTestId('agency-kpi-result-traffic')).toHaveTextContent('تكلفة النقرة (CPC)')
    expect(textWithTips(screen.getByTestId('agency-kpi-result-video'))).toContain('بدون بيانات')
    expect(screen.queryByTestId('agency-kpi-cpa')).not.toBeInTheDocument()
    expect(screen.queryByTestId('agency-kpi-results')).not.toBeInTheDocument()
    expect(screen.queryByText('تحويلات المنصة')).not.toBeInTheDocument()
    const roas = screen.getByTestId('agency-kpi-roas')
    expect(roas).toHaveTextContent('4.00×')
    expect(textWithTips(roas)).toMatch(/دخلت 2 من 3 حملات مبيعات/) // 3–10 take the plural (lib/counted)
    // Movement against the previous window, shown because both windows are complete.
    expect(within(spend).getByText(/22/)).toBeInTheDocument()
    expect(screen.queryByTestId('agency-coverage-note')).not.toBeInTheDocument()
    expect(screen.getByTestId('agency-compared-with')).toHaveTextContent('12 أغسطس – 10 سبتمبر 2026')
    expect(screen.getByTestId('agency-freshness')).toBeInTheDocument()
  })

  it('prints no ROAS when no sales campaign reported revenue', async () => {
    vi.mocked(fetchAgencyOverview).mockResolvedValue(overview({ by_objective: (objectives ?? []).filter((o) => o.family !== 'sales') }))
    renderWithProviders(<AgencyHeadline ar={false} />, { locale: 'en' })
    const roas = await screen.findByTestId('agency-kpi-roas')
    expect(roas).toHaveTextContent('—')
    expect(roas).toHaveTextContent('No sales campaign reported revenue')
  })

  /** UX-COMPACT-CHARTS-001 — each card carries the window's daily shape, and only for a metric the series holds. */
  it('draws a sparkline under a figure the daily series carries and none under one it does not', async () => {
    vi.mocked(fetchAgencyOverview).mockResolvedValue(overview({
      timeseries: [
        { date: '2026-09-11', spend: 2000, conversions: 20 },
        { date: '2026-09-12', spend: 2100, conversions: 25 },
        { date: '2026-09-13', spend: 1900, conversions: 22 },
      ],
    }))
    renderWithProviders(<AgencyHeadline ar={false} />, { locale: 'en' })
    const spend = await screen.findByTestId('agency-kpi-spend')
    expect(within(spend).getByTestId('agency-kpi-spend-spark')).toBeInTheDocument()
    // No blended results or cost cards exist any more, so no blended line is drawn either.
    expect(screen.queryByTestId('agency-kpi-conversions-spark')).not.toBeInTheDocument()
    expect(screen.queryByTestId('agency-kpi-cpa-spark')).not.toBeInTheDocument()
    expect(screen.queryByTestId('agency-kpi-roas-spark')).not.toBeInTheDocument()
  })

  it('withholds the movement and says why when the current window stopped short', async () => {
    vi.mocked(fetchAgencyOverview).mockResolvedValue(overview({ current: totals(40_000, 500, truncated) }))
    renderWithProviders(<AgencyHeadline ar={false} />, { locale: 'en' })
    const spend = await screen.findByTestId('agency-kpi-spend')
    expect(spend).toHaveTextContent('40K ر.س')
    expect(within(spend).queryByText(/%/)).not.toBeInTheDocument()
    expect(screen.queryByTestId('agency-compared-with')).not.toBeInTheDocument()
    expect(screen.getByTestId('agency-coverage-note')).toHaveTextContent('2026-09-27')
  })

  it('prints bare figures and says so when the rows name no single currency', async () => {
    vi.mocked(fetchAgencyOverview).mockResolvedValue(overview({ currency: null }))
    renderWithProviders(<AgencyHeadline ar={false} />, { locale: 'en' })
    const spend = await screen.findByTestId('agency-kpi-spend')
    expect(spend).not.toHaveTextContent(/SAR|ر\.س/)
    expect(screen.getByTestId('agency-currency-note')).toBeInTheDocument()
  })

  it('ranks the platforms and links each to the library filtered to it', async () => {
    vi.mocked(fetchAgencyOverview).mockResolvedValue(overview())
    renderWithProviders(<AgencyTrendAndPlatforms ar={false} />, { locale: 'en' })
    const google = await screen.findByTestId('agency-platform-google')
    expect(google).toHaveAttribute('href', '/agency/content?providers=google')
    expect(screen.getByTestId('agency-platforms')).toHaveTextContent('24.7K ر.س')
  })

  it('lists the open alerts most severe first, each opening its campaign', async () => {
    vi.mocked(fetchAgencyOverview).mockResolvedValue(overview())
    vi.mocked(listAlertEvents).mockResolvedValue({ events: [alert('a1', 'info'), alert('a2', 'critical'), alert('a3', 'warning')], total: 3, counts: { open: 3, snoozed: 0, resolved: 0, open_critical: 1 } })
    renderWithProviders(<AgencyAlerts ar={false} />, { locale: 'en' })
    await screen.findByTestId('agency-alert-a2')
    const list = screen.getByTestId('agency-alerts')
    const links = within(list).getAllByRole('link').filter((l) => l.getAttribute('data-testid')?.startsWith('agency-alert-'))
    expect(links.map((l) => l.getAttribute('data-testid'))).toEqual(['agency-alert-a2', 'agency-alert-a3', 'agency-alert-a1'])
    expect(links[0]).toHaveAttribute('href', '/agency/campaigns/p1/c1')
  })

  /** DATE-RANGE-001 — the window is the system's period: seven complete days to start, ending YESTERDAY. */
  it('lets the operator choose the window, and asks the server for exactly that window', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-15T06:00:00Z'))
    resetPeriodSession()
    window.localStorage.clear()
    try {
      // RIYADH-DAY-001 — calls[0] must be THIS render's: the earlier tests run on the real clock, and from 00:00 to 03:00
      // Riyadh their window is a day later than this frozen one, which is how this read another test's call.
      vi.mocked(fetchAgencyOverview).mockClear()
      vi.mocked(fetchAgencyOverview).mockResolvedValue(overview())
      renderWithProviders(<AgencyHeadline ar={false} />, { route: '/agency/dashboard', locale: 'en' })
      await screen.findByTestId('agency-kpi-spend')
      expect(vi.mocked(fetchAgencyOverview).mock.calls[0]![0]).toEqual({ from: '2026-11-08', to: '2026-11-14' })
      fireEvent.click(screen.getByTestId('agency-period-picker-button'))
      fireEvent.click(await screen.findByTestId('agency-period-picker-preset-last_30'))
      fireEvent.click(screen.getByTestId('agency-period-picker-compare-toggle'))
      fireEvent.click(screen.getByTestId('agency-period-picker-apply'))
      await waitFor(() => expect(vi.mocked(fetchAgencyOverview).mock.calls.length).toBeGreaterThan(1))
      const last = vi.mocked(fetchAgencyOverview).mock.calls.at(-1)!
      expect(last[0]).toEqual({ from: '2026-10-16', to: '2026-11-14' })
      expect(last[1]).toEqual({ from: '2026-09-16', to: '2026-10-15' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('says there is nothing to read when the operator reaches no project', async () => {
    vi.mocked(fetchAgencyOverview).mockResolvedValue(overview({ current: null, previous: null, by_provider: [], timeseries: [], currency: null }))
    renderWithProviders(<><AgencyHeadline ar={false} /><AgencyTrendAndPlatforms ar={false} /></>, { locale: 'en' })
    expect(await screen.findByTestId('agency-headline-empty')).toBeInTheDocument()
    expect(await screen.findByTestId('agency-trend-empty')).toBeInTheDocument()
  })
})
