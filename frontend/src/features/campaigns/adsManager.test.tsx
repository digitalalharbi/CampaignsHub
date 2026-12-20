import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Link, useLocation } from 'react-router-dom'
import { renderWithProviders, signInWith, signOut } from '@/test/utils'
import { useProject } from '@/stores/project'

vi.mock('@/features/analytics/api', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>)
  return {
    ...actual,
    useSummary: vi.fn(), useTimeseries: vi.fn(), useCampaigns: vi.fn(), useEntities: vi.fn(), useAccounts: vi.fn(), useAccountPulse: vi.fn(),
    useCampaignTrend: vi.fn().mockReturnValue({ series: null, previous: null }),
  }
})
vi.mock('./BulkCampaignActions', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>)
  return { ...actual, runBulk: vi.fn() }
})
vi.mock('@/features/content/api', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>)
  return {
    ...actual,
    listCreatives: vi.fn().mockResolvedValue({ creatives: [
      { id: 'cr1', name: 'Taif reel', provider: 'snapchat', ad_account: { id: 'a1', name: 'Tamayoz' }, preview: { state: 'available', kind: 'video', thumbnail_url: 'https://x/t.jpg', image_url: null } },
    ] }),
  }
})
vi.mock('./writeControl', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>)
  return { ...actual, useCanWriteCampaigns: vi.fn().mockReturnValue(false) }
})
vi.mock('./api', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>)
  return { ...actual, getCampaign: vi.fn().mockResolvedValue({ id: 'c1', name: 'Taif' }) }
})
vi.mock('./CampaignControlPanel', () => ({ CampaignControlPanel: () => <div data-testid="control-panel-stub" /> }))
vi.mock('@/features/analytics/charts', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>)
  return { ...actual, MetricLineChart: (p: { series: Array<{ key: string; color?: string }>; area?: boolean }) => <div data-testid="chart" data-series={p.series.map((x) => `${x.key}:${x.color}`).join(',')} data-area={String(p.area === true)} /> }
})

import { useAccountPulse, useAccounts, useCampaignTrend, useCampaigns, useEntities, useSummary, useTimeseries } from '@/features/analytics/api'
import { listCreatives } from '@/features/content/api'
import { getCampaign } from './api'
import { runBulk } from './BulkCampaignActions'
import { CampaignsHome } from './CampaignsHome'
import { useCanWriteCampaigns } from './writeControl'

const ok = (data: unknown) => ({ data, isPending: false, isError: false, error: null, refetch: vi.fn() })
const totals = { spend: 447.26, impressions: 57038, clicks: 522, ctr: 0.0092, video_views: 468, conversions: 0, revenue: 0, leads: 50 }

/** ADS-MANAGER-001 — one simple page: figures over a chart, levels, a table with a switch and totals, advanced one click away. */
describe('the ads manager', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.removeItem('ch-campaigns-layout')
    localStorage.removeItem('ch-ads-manager-kpis')
    localStorage.removeItem('ch-ads-manager-preset')
    signInWith(['campaigns.view', 'campaigns.create', 'campaigns.pause'])
    useProject.setState({ currentProjectId: 'p1' } as never)
    vi.mocked(useSummary).mockReturnValue(ok({ current: totals, previous: totals, currency: 'USD', delta: {}, reported: {}, rows_in_scope: true }) as never)
    vi.mocked(useTimeseries).mockReturnValue(ok([{ date: '2026-11-17', ...totals }]) as never)
    vi.mocked(useCampaigns).mockReturnValue(ok([
      { campaign_id: 'c1', campaign_name: '22Nov 2026 ــ Tamayoz Land Taif ــ LeadForm', provider: 'snapchat', objective: 'LEAD_GENERATION', objective_family: 'leads', status: 'active', last_active_on: '2099-01-01', ...totals, leads: 2 },
      { campaign_id: 'c2', campaign_name: 'Old', provider: 'meta', objective: 'OUTCOME_SALES', objective_family: 'sales', status: 'paused', last_active_on: null, ...totals },
    ]) as never)
    vi.mocked(useEntities).mockReturnValue(ok({ entities: [] }) as never)
    vi.mocked(useAccounts).mockReturnValue(ok([{ account_id: 'a1', provider: 'snapchat', account_name: 'Tamayoz', ...totals }]) as never)
    vi.mocked(useAccountPulse).mockReturnValue(ok([{ account_id: 'a1', provider: 'snapchat', state: 'running', active_campaigns: 3, daily: [] }]) as never)
  })
  afterEach(() => { signOut(); useProject.setState({ currentProjectId: null } as never) })

  it('opens on the simple page with the figures, the delivery filter and the campaigns table with totals', async () => {
    renderWithProviders(<CampaignsHome />, { locale: 'en', route: '/agency/campaigns' })

    expect(await screen.findByTestId('ads-manager')).toBeInTheDocument()
    expect(screen.getByTestId('ads-manager-kpi-1')).toHaveAttribute('data-metric', 'impressions')
    expect(screen.getAllByTestId('ads-manager-row')).toHaveLength(2)
    expect(screen.getByTestId('ads-manager-totals')).toHaveTextContent('Total · 2')

    fireEvent.click(screen.getByTestId('ads-manager-delivery-serving'))
    expect(screen.getAllByTestId('ads-manager-row')).toHaveLength(1)

    fireEvent.change(screen.getByTestId('ads-manager-search'), { target: { value: 'nothing-like-this' } })
    expect(screen.getByTestId('ads-manager-empty')).toBeInTheDocument()
  })

  it('pages long lists without changing whole-list totals or selection', async () => {
    vi.mocked(useCampaigns).mockReturnValue(ok(Array.from({ length: 25 }, (_, i) => ({
      campaign_id: `c${i}`, campaign_name: `Campaign ${i}`, provider: 'meta', objective: 'OUTCOME_SALES', objective_family: 'sales', status: 'active', last_active_on: '2099-01-01', ...totals,
    }))) as never)
    renderWithProviders(<CampaignsHome />, { locale: 'en', route: '/agency/campaigns' })
    expect(await screen.findAllByTestId('ads-manager-row')).toHaveLength(12)
    expect(screen.getByTestId('ads-manager-totals')).toHaveTextContent('Total · 25')
    fireEvent.click(screen.getByTestId('ads-manager-select-all'))
    expect(screen.getByTestId('ads-manager-select-all').parentElement).toHaveTextContent('25')
    fireEvent.click(screen.getByTestId('ads-manager-table-campaigns-next'))
    expect(screen.getAllByTestId('ads-manager-row')).toHaveLength(12)
    expect(screen.getAllByTestId('ads-manager-select').every((box) => (box as HTMLInputElement).checked)).toBe(true)
    expect(screen.getByTestId('ads-manager-totals')).toHaveTextContent('Total · 25')
  })

  it('pauses a campaign on the platform only after the confirmation', async () => {
    vi.mocked(runBulk).mockResolvedValue([{ campaignId: 'c1', name: 'Taif', provider: 'snapchat', result: 'done', message: null }])
    renderWithProviders(<CampaignsHome />, { locale: 'en', route: '/agency/campaigns' })

    const first = (await screen.findAllByTestId('ads-manager-switch'))[0]!
    expect(first).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(first)
    expect(runBulk).not.toHaveBeenCalled()
    fireEvent.click(within(screen.getByTestId('ads-manager-switch-dialog').closest('[role="dialog"]') as HTMLElement).getByTestId('ads-manager-switch-confirm'))
    await waitFor(() => expect(runBulk).toHaveBeenCalledWith('p1', [{ id: 'c1', name: expect.any(String) }], 'pause'))
    expect(await screen.findByTestId('ads-manager-outcome')).toHaveTextContent('Platform confirmed')
  })

  it('lists the accounts as a level, and there is no advanced view to switch to', async () => {
    renderWithProviders(<CampaignsHome />, { locale: 'en', route: '/agency/campaigns' })

    fireEvent.click(await screen.findByTestId('ads-manager-level-accounts'))
    const table = screen.getByTestId('ads-manager-table-accounts-total').closest('table') as HTMLElement
    expect(within(table).getByTestId('ads-manager-row')).toHaveTextContent('Tamayoz')
    expect(within(table).getByTestId('ads-manager-account-campaigns')).toHaveTextContent('Active 3')
    expect(await within(table).findByTestId('ads-manager-account-creative')).toHaveAttribute('title', 'Taif reel')

    fireEvent.click(within(table).getByTestId('ads-manager-account-campaigns'))
    expect(screen.getByTestId('ads-manager-level-campaigns')).toHaveAttribute('aria-selected', 'true')
    expect(vi.mocked(useCampaigns)).toHaveBeenLastCalledWith('p1', expect.anything(), { provider: ['snapchat'] })

    expect(screen.queryByTestId('ads-manager-advanced')).toBeNull()
  })

  it('gives an account its short name column, so the three visual columns fit the card', async () => {
    renderWithProviders(<CampaignsHome />, { locale: 'en', route: '/agency/campaigns' })

    const campaignsHead = (await screen.findByTestId('ads-manager-table-campaigns-total')).closest('table')!.querySelector('thead th') as HTMLElement
    expect(campaignsHead.style.minWidth).toBe('240px')
    fireEvent.click(screen.getByTestId('ads-manager-level-accounts'))
    const accountsHead = screen.getByTestId('ads-manager-table-accounts-total').closest('table')!.querySelector('thead th') as HTMLElement
    expect(accountsHead.style.minWidth).toBe('150px')
  })

  it('lets each figure over the chart be chosen, and the columns follow the chosen objective', async () => {
    renderWithProviders(<CampaignsHome />, { locale: 'en', route: '/agency/campaigns' })

    fireEvent.click(await screen.findByTestId('ads-manager-kpi-pick-4-open'))
    fireEvent.click(screen.getByTestId('ads-manager-kpi-pick-4-leads'))
    expect(screen.getByTestId('ads-manager-kpi-4')).toHaveAttribute('data-metric', 'leads')
    expect(JSON.parse(localStorage.getItem('ch-ads-manager-kpis') ?? '[]')[4]).toBe('leads')

    fireEvent.click(screen.getByTestId('ads-manager-preset-open'))
    fireEvent.click(screen.getByTestId('ads-manager-preset-sales'))
    expect(screen.getByTestId('ads-manager-kpi-1')).toHaveAttribute('data-metric', 'purchases')
    expect(screen.getByTestId('ads-manager-kpi-1')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('ads-manager-kpi-2')).toHaveAttribute('data-metric', 'revenue')

    fireEvent.click(screen.getByTestId('ads-manager-preset-open'))
    fireEvent.click(screen.getByTestId('ads-manager-preset-leads'))
    expect(localStorage.getItem('ch-ads-manager-preset')).toBe('leads')
    expect(screen.getByTestId('ads-manager-kpi-1')).toHaveAttribute('data-metric', 'leads')
    expect(screen.getByTestId('ads-manager-table-campaigns-total').closest('table')).toHaveTextContent('Cost per lead')
  })

  it('draws the card\'s figure in purple against ONE compared figure in blue, lines only, chosen in a closed «compare with» filter', async () => {
    renderWithProviders(<CampaignsHome />, { locale: 'en', route: '/agency/campaigns' })

    const chart = await screen.findByTestId('chart')
    expect(chart).toHaveAttribute('data-series', 'spend:var(--purple),impressions:var(--info)')
    expect(chart).toHaveAttribute('data-area', 'false')
    expect(screen.getByTestId('ads-manager-chart-main')).toHaveTextContent('Amount spent')
    const group = screen.getByTestId('ads-manager-chart-compare')
    expect(within(group).queryByRole('combobox')).toBeNull()
    // The choices sit in a closed filter, not as a row of chips on the page (Owner 2026-12-09 11:36).
    const menu = screen.getByTestId('ads-manager-compare-menu')
    expect(menu).not.toHaveAttribute('open')
    expect(screen.getByTestId('ads-manager-compare-menu-open')).toHaveTextContent('Impressions')
    expect(within(menu).queryByTestId('ads-manager-compare-spend')).toBeNull()

    fireEvent.click(screen.getByTestId('ads-manager-compare-menu-open'))
    expect(menu).toHaveAttribute('open')
    expect(screen.getByTestId('ads-manager-compare-impressions')).toHaveAttribute('aria-checked', 'true')

    fireEvent.click(screen.getByTestId('ads-manager-compare-clicks'))
    expect(screen.getByTestId('chart')).toHaveAttribute('data-series', 'spend:var(--purple),clicks:var(--info)')
    expect(menu).not.toHaveAttribute('open')
    expect(screen.getByTestId('ads-manager-compare-menu-open')).toHaveTextContent('Clicks')

    fireEvent.click(screen.getByTestId('ads-manager-compare-none'))
    expect(screen.getByTestId('chart')).toHaveAttribute('data-series', 'spend:var(--purple)')

    fireEvent.click(screen.getByTestId('ads-manager-kpi-1'))
    expect(screen.getByTestId('ads-manager-chart-main')).toHaveTextContent('Impressions')
  })

  it('keeps the level in the address: a tab writes it, the rail\'s «الحملات» on the same page brings the campaigns back', async () => {
    // CAMPAIGNS-LEVEL-URL-001 (Owner 2026-12-09 12:33) — on Production the rail's «الحملات» on ?level=ad_sets left the ad sets on screen.
    function Where() {
      const l = useLocation()
      return <><span data-testid="where">{l.pathname + l.search}</span><Link to="/agency/campaigns" data-testid="rail-campaigns">rail</Link></>
    }
    renderWithProviders(<><CampaignsHome /><Where /></>, { locale: 'en', route: '/agency/campaigns?level=ad_sets' })

    expect(await screen.findByTestId('ads-manager-level-ad_sets')).toHaveAttribute('aria-selected', 'true')
    fireEvent.click(screen.getByTestId('rail-campaigns'))
    expect(screen.getByTestId('ads-manager-level-campaigns')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getAllByTestId('ads-manager-row')).toHaveLength(2)

    const level = () => new URL(screen.getByTestId('where').textContent ?? '', 'https://x').searchParams.get('level')
    fireEvent.click(screen.getByTestId('ads-manager-level-ads'))
    expect(level()).toBe('ads')
    fireEvent.click(screen.getByTestId('ads-manager-level-campaigns'))
    expect(level()).toBeNull()
  })

  it('opens a row into its details with the way down to its ad sets', async () => {
    renderWithProviders(<CampaignsHome />, { locale: 'en', route: '/agency/campaigns' })

    fireEvent.click((await screen.findAllByTestId('ads-manager-row'))[0]!)
    const details = screen.getByTestId('ads-manager-details')
    expect(details).toHaveTextContent('Campaign')
    fireEvent.click(within(details).getByTestId('ads-manager-drill-ad_sets'))
    expect(screen.getByTestId('ads-manager-level-ad_sets')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('ads-manager-parent')).toHaveTextContent('Tamayoz Land Taif')
  })

  it('opens a campaign as cards: its covers, its result once beside its cost, the other figures on full rows', async () => {
    localStorage.setItem('ch-ads-manager-preset', 'leads')
    vi.mocked(useCampaignTrend).mockReturnValue({ series: [{ date: '2026-11-16', ...totals, leads: 1 }, { date: '2026-11-17', ...totals, leads: 1 }], previous: { ...totals, leads: 1 } } as never)
    vi.mocked(useCampaigns).mockReturnValue(ok([
      { campaign_id: 'c1', campaign_name: '22Nov 2026 ــ Taif ــ LeadForm', provider: 'snapchat', objective: 'leads', objective_family: 'leads', status: 'active', last_active_on: '2099-01-01', ...totals, leads: 2 },
    ]) as never)
    renderWithProviders(<CampaignsHome />, { locale: 'en', route: '/agency/campaigns' })

    fireEvent.click((await screen.findAllByTestId('ads-manager-row'))[0]!)
    const details = screen.getByTestId('ads-manager-details')
    // ENTITY-COVERS-001 — what the campaign is made of, by its covers, not its name alone.
    expect(await within(details).findByTestId('ads-manager-details-covers')).toBeInTheDocument()
    // ENTITY-POPUP-CARDS-001 — the result leads, beside what each cost; neither is drawn again below.
    expect(within(details).getByTestId('ads-manager-details-lead-figure')).toHaveTextContent('Leads')
    expect(within(details).getByTestId('ads-manager-details-lead-second')).toHaveTextContent('Cost per lead')
    const figures = within(details).getByTestId('ads-manager-details-figures')
    expect(within(figures).queryByTestId('ads-manager-details-figure-leads')).toBeNull()
    expect(within(figures).queryByTestId('ads-manager-details-figure-cpl')).toBeNull()
    expect(within(figures).getByTestId('ads-manager-details-figure-spend')).toBeInTheDocument()
    expect(within(details).getByTestId('ads-manager-details-ways')).toBeInTheDocument()
    // Its own figures move against its previous period, asked for this campaign alone.
    expect(useCampaignTrend).toHaveBeenLastCalledWith('p1', expect.anything(), 'c1')
    expect(within(details).getByTestId('ads-manager-details-lead-figure-delta')).toBeInTheDocument()
  })

  it('opens the platform control as its own step, asking for the campaign only then', async () => {
    vi.mocked(useCanWriteCampaigns).mockReturnValue(true)
    renderWithProviders(<CampaignsHome />, { locale: 'en', route: '/agency/campaigns' })

    fireEvent.click((await screen.findAllByTestId('ads-manager-row'))[0]!)
    const details = screen.getByTestId('ads-manager-details')
    // ENTITY-POPUP-FITS-001 — the figures fit the popup; the control (read live per entity) waits for its card.
    expect(screen.queryByTestId('ads-manager-manage')).toBeNull()
    expect(getCampaign).not.toHaveBeenCalled()

    fireEvent.click(within(details).getByTestId('ads-manager-open-manage'))
    expect(await screen.findByTestId('control-panel-stub')).toBeInTheDocument()
    expect(getCampaign).toHaveBeenCalledWith('p1', 'c1')
    expect(screen.queryByTestId('ads-manager-details')).toBeNull()

    fireEvent.click(screen.getByTestId('ads-manager-manage-back'))
    expect(screen.getByTestId('ads-manager-details')).toBeInTheDocument()
    vi.mocked(useCanWriteCampaigns).mockReturnValue(false)
  })

  it('asks an ad set\'s content by its own id in CampaignsHub, not the platform\'s', async () => {
    vi.mocked(useEntities).mockReturnValue(ok({ entities: [
      { entity_id: 'as-1', external_id: 'squad-on-snap', name: 'Riyadh squad', provider: 'snapchat', objective: 'traffic', unified_campaign_id: 'c1', ...totals },
    ] }) as never)
    renderWithProviders(<CampaignsHome />, { locale: 'en', route: '/agency/campaigns?level=ad_sets' })

    fireEvent.click((await screen.findAllByTestId('ads-manager-row'))[0]!)
    await waitFor(() => expect(listCreatives).toHaveBeenCalledWith(expect.objectContaining({ ad_set_ids: ['as-1'] }), 'p1'))
    expect(listCreatives).not.toHaveBeenCalledWith(expect.objectContaining({ ad_set_ids: ['squad-on-snap'] }), expect.anything())
  })

  it('lays the figures out on full rows, never a row with a gap', async () => {
    const { evenRows } = await import('./adsManagerColumns')
    expect(evenRows(6)).toEqual([3, 3, 3, 3, 3, 3])
    expect(evenRows(5)).toEqual([3, 3, 3, 2, 2])
    expect(evenRows(7)).toEqual([4, 4, 4, 4, 3, 3, 3])
    expect(evenRows(8)).toEqual([4, 4, 4, 4, 4, 4, 4, 4])
    expect(evenRows(3)).toEqual([3, 3, 3])
  })

  it('offers no lead figure by hand where no campaign was bought for leads, yet offers every objective with its count', async () => {
    vi.mocked(useCampaigns).mockReturnValue(ok([
      { campaign_id: 'c9', campaign_name: 'Sales only', provider: 'meta', objective: 'OUTCOME_SALES', objective_family: 'sales', status: 'active', last_active_on: '2099-01-01', ...totals, leads: 22 },
    ]) as never)
    localStorage.setItem('ch-ads-manager-kpis', JSON.stringify(['spend', 'leads', 'clicks', 'ctr', 'video_views']))
    renderWithProviders(<CampaignsHome />, { locale: 'en', route: '/agency/campaigns' })

    const slot = await screen.findByTestId('ads-manager-kpi-1')
    expect(slot).toHaveAttribute('data-metric', 'impressions')
    // No list anywhere (Owner 2026-12-09): the figure and the objective are picked from menus of buttons.
    expect(screen.queryAllByRole('combobox')).toHaveLength(0)
    fireEvent.click(screen.getByTestId('ads-manager-kpi-pick-1-open'))
    const options = within(screen.getByTestId('ads-manager-kpi-pick-1')).getAllByRole('menuitemradio').map((o) => o.getAttribute('data-testid'))
    expect(options).not.toContain('ads-manager-kpi-pick-1-leads')
    expect(options).not.toContain('ads-manager-kpi-pick-1-cpl')
    expect(options).toContain('ads-manager-kpi-pick-1-purchases')

    // CAMPAIGNS-OBJECTIVE-ALL-001 (Owner 2026-12-09 12:12, 12:30) — «المؤشرات» offers every objective's set, whatever was bought.
    fireEvent.click(screen.getByTestId('ads-manager-preset-open'))
    expect(screen.getByTestId('ads-manager-preset-open')).toHaveTextContent('Metrics')
    const presets = within(screen.getByTestId('ads-manager-preset')).getAllByRole('menuitemradio').map((o) => o.getAttribute('data-testid'))
    expect(presets).toEqual(['performance', 'sales', 'awareness', 'traffic', 'leads', 'app', 'video', 'engagement'].map((k) => `ads-manager-preset-${k}`))

    // Choosing one switches the figures to its own; the data stays the same campaigns.
    fireEvent.click(screen.getByTestId('ads-manager-preset-app'))
    expect(screen.getByTestId('ads-manager-kpi-1')).toHaveAttribute('data-metric', 'installs')
    expect(screen.getByTestId('ads-manager-table-campaigns-total').closest('table')).toHaveTextContent('Cost per install')
    expect(vi.mocked(useSummary)).toHaveBeenLastCalledWith('p1', expect.anything(), {})
    expect(screen.getAllByTestId('ads-manager-row')).toHaveLength(1)
  })

  it('keeps every platform to choose from after one is picked', async () => {
    vi.mocked(useAccountPulse).mockReturnValue(ok([
      { account_id: 'a1', provider: 'snapchat', state: 'running', active_campaigns: 3, daily: [] },
      { account_id: 'a2', provider: 'meta', state: 'running', active_campaigns: 1, daily: [] },
      { account_id: 'a3', provider: 'tiktok', state: 'stopped', active_campaigns: 0, daily: [] },
    ]) as never)
    const all = vi.mocked(useCampaigns).getMockImplementation()?.('p1' as never, {} as never) ?? ok([])
    // The campaigns answer is narrowed by the chosen platform, as the server narrows it.
    vi.mocked(useCampaigns).mockImplementation(((_p: unknown, _r: unknown, f?: { provider?: string[] }) =>
      (f?.provider?.length ? ok([]) : all)) as never)
    renderWithProviders(<CampaignsHome />, { locale: 'en', route: '/agency/campaigns' })

    const strip = await screen.findByTestId('ads-manager-platforms')
    fireEvent.click(within(strip).getByRole('button', { name: /snapchat/i }))
    const after = screen.getByTestId('ads-manager-platforms')
    expect(within(after).getByRole('button', { name: /meta/i })).toBeInTheDocument()
    expect(within(after).getByRole('button', { name: /tiktok/i })).toBeInTheDocument()
    expect(within(after).getByRole('button', { name: /all platforms/i })).toBeInTheDocument()
  })

  it('brings the advanced tools in: ticked campaigns get bulk actions and a comparison', async () => {
    renderWithProviders(<CampaignsHome />, { locale: 'en', route: '/agency/campaigns' })

    const boxes = await screen.findAllByTestId('ads-manager-select')
    expect(screen.queryByTestId('ads-manager-compare-open')).toBeNull()
    fireEvent.click(boxes[0]!)
    expect(screen.getByTestId('campaigns-bulk-count')).toHaveTextContent('1')
    fireEvent.click(boxes[1]!)
    expect(screen.getByTestId('ads-manager-compare-open')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('ads-manager-select-all'))
    expect(screen.queryByTestId('campaigns-bulk')).toBeNull()
    expect(screen.queryByTestId('ads-manager-history')).toBeNull()
    expect(screen.queryByTestId('ads-manager-export')).toBeNull()
  })

  it('opens on the level an old address named', async () => {
    renderWithProviders(<CampaignsHome />, { locale: 'en', route: '/agency/campaigns?level=ad_sets' })
    expect(await screen.findByTestId('ads-manager-level-ad_sets')).toHaveAttribute('aria-selected', 'true')
  })
})
