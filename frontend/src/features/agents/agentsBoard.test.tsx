import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { renderWithProviders, signInWith } from '@/test/utils'
import { useProject } from '@/stores/project'
import type { AgentRoutineRow, Proposal, TeamMember } from './api'

vi.mock('./api', () => ({
  getTeam: vi.fn(), listRoutines: vi.fn(), listProposals: vi.fn(), listThreads: vi.fn(), decideProposal: vi.fn(), sendToAgent: vi.fn(), setRoutine: vi.fn(),
}))

import { decideProposal, getTeam, listProposals, listRoutines, listThreads, sendToAgent, setRoutine } from './api'
import { AgentsTeamPage } from './AgentsTeamPage'
import { AgentsPerformancePage } from './AgentsPerformancePage'
import { AgentProfilePage } from './AgentProfilePage'

const today = (h: number) => { const d = new Date(); d.setHours(h, 0, 0, 0); return d.toISOString() }
const member = (key: TeamMember['key'], over: Partial<TeamMember> = {}): TeamMember => ({
  key, ar: key, en: key, job: 'watch', autonomy: 'suggests', job_ar: '', job_en: '', enabled: true, why_disabled: null, last_activity_at: null, pending_proposals: 0, schedule: 'none', ...over,
})
const routine = (over: Partial<AgentRoutineRow> = {}): AgentRoutineRow => ({
  key: 'budget_guard', agent: 'campaign', ar: 'حارس الميزانية', en: 'Budget guard', when_ar: 'كل ساعة', when_en: 'Hourly', enabled: true, last_run_at: today(8), last_outcome: 'queued', last_thread_id: null, next_run_at: today(23), ...over,
})
const proposal = (over: Partial<Proposal> = {}): Proposal => ({
  id: 'p1', agent: 'rules', provider: 'snapchat', external_account_id: 'a', target_type: 'campaign', target_external_id: 'c1', action: 'pause', payload: null, currency: 'SAR',
  reason: 'r', status: 'executed', violations: [], decided_at: today(9), decision_note: null, expires_at: null, executed_at: today(9), created_at: today(8),
  client: 'نصل', target: { name: 'حملة سناب', status: 'paused', campaign: null, ad_set: null }, ...over,
})

/** OPS-V2-AGENTS-001 — the team board, the agents’ performance and one agent’s file, from the records the server keeps. */
describe('the agents pages', () => {
  /*
    The records sit at 08:00–10:00 today, and «today» runs from midnight to now. On a clock before 10:00 (CI runs on UTC) they were in
    the future and the pages listed nothing: the test failed every morning. Only Date is pinned — timers stay real for React Query.
  */
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 21, 15, 0))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  beforeEach(() => {
    vi.clearAllMocks()
    useProject.setState({ currentProjectId: 'proj' })
    signInWith(['ai.view', 'ai.use', 'ai.manage', 'campaigns.view', 'campaigns.pause', 'campaigns.budget.change'])
    vi.mocked(getTeam).mockResolvedValue({ jobs: ['watch'], members: [member('campaign'), member('analyst'), member('builder', { enabled: false }), member('creative'), member('leads'), member('reports')] })
    vi.mocked(listRoutines).mockResolvedValue({ routines: [routine(), routine({ key: 'daily_analysis', agent: 'analyst', ar: 'التحليل اليومي', en: 'Daily analysis', enabled: false, last_run_at: null })] })
    vi.mocked(listProposals).mockResolvedValue({ proposals: [
      proposal(),
      proposal({ id: 'p2', status: 'pending', decided_at: null, executed_at: null, action: 'set_daily_budget', payload: { daily_budget: 240 }, current_daily_budget: 300, target: { name: 'إعادة الاستهداف', status: 'active', campaign: null, ad_set: null } }),
    ], limits: { max_increase_percent: 20, daily_budget_ceiling: null } })
    vi.mocked(listThreads).mockResolvedValue({ threads: [{ id: 't1', agent: 'analyst', title: 'قارن العائد بين المنصات', status: 'idle', updated_at: today(10) }] })
  })

  it('draws the department: you at the head, two teams, a desk per named agent, and the requests that wait', async () => {
    renderWithProviders(<AgentsTeamPage />, { locale: 'ar', route: '/agency/agents/team' })

    expect(await screen.findByTestId('agent-desk-campaign')).toHaveTextContent('راشد')
    for (const key of ['analyst', 'builder', 'creative', 'leads', 'reports']) expect(screen.getByTestId(`agent-desk-${key}`)).toBeInTheDocument()
    expect(screen.getByTestId('agents-squad-performance')).toHaveTextContent('فريق الأداء')
    await waitFor(() => expect(screen.getByTestId('agent-desk-builder')).toHaveAttribute('data-state', 'off'))
    expect(screen.getByTestId('agent-desk-campaign')).toHaveAttribute('data-state', 'on')
    await waitFor(() => expect(screen.getByTestId('agents-tile-waiting')).toHaveTextContent('1'))
    expect(screen.getByTestId('agent-desk-campaign-profile')).toHaveAttribute('href', '/agency/agents/team/campaign')

    vi.mocked(decideProposal).mockResolvedValue(proposal({ id: 'p2', status: 'approved' }))
    fireEvent.click(within(screen.getByTestId('agents-waiting')).getByTestId('waiting-approve'))
    await waitFor(() => expect(decideProposal).toHaveBeenCalledWith('proj', 'p2', 'approve'))
  })

  it('switches an agent’s scheduled rounds with its on-duty switch', async () => {
    vi.mocked(setRoutine).mockResolvedValue({ routines: [] })
    renderWithProviders(<AgentsTeamPage />, { locale: 'ar' })

    fireEvent.click(await screen.findByTestId('agent-duty-campaign'))
    await waitFor(() => expect(setRoutine).toHaveBeenCalledWith('proj', 'budget_guard', false))
  })

  it('hands a job to the agents through the assistant and opens its conversation', async () => {
    vi.mocked(sendToAgent).mockResolvedValue({ thread_id: 'th9', status: 'thinking' })
    renderWithProviders(<AgentsTeamPage />, { locale: 'ar' })

    fireEvent.change(await screen.findByTestId('agents-composer-input'), { target: { value: 'راجع حملات اليوم' } })
    fireEvent.click(screen.getByTestId('agents-composer-send'))
    await waitFor(() => expect(sendToAgent).toHaveBeenCalledWith('proj', { agent: undefined, message: 'راجع حملات اليوم' }))
  })

  it('shows what each agent finished, its effect only where the records state one, and its work with a way to follow it', async () => {
    renderWithProviders(<AgentsPerformancePage />, { locale: 'ar', route: '/agency/agents/performance' })

    const rashid = await screen.findByTestId('performance-row-campaign')
    await waitFor(() => expect(rashid).toHaveTextContent('إيقاف نُفّذ'))
    expect(screen.getByTestId('performance-row-reports')).toHaveTextContent('—')
    const items = screen.getAllByTestId('performance-item')
    expect(items).toHaveLength(2)
    expect(within(items[0]).getByTestId('performance-item-open')).toHaveAttribute('href', '/agency/agents/approvals?view=history')
    expect(within(items[1]).getByTestId('performance-item-open')).toHaveAttribute('href', '/agency/agents/approvals')
    expect(within(items[1]).getByTestId('performance-item-open')).toHaveTextContent('وقّع')
    // The chips count what was carried out, not what waits: the pending cut is listed but is not a «خفض» done.
    expect(screen.getByTestId('performance-kinds')).toHaveTextContent('إيقاف')
    expect(screen.getByTestId('performance-kinds')).not.toHaveTextContent('خفض')

    // The list holds the period's work, done or not, so it is named «عمله», not «ما أنجزه» (Owner, 2026-12-21).
    const detail = screen.getByTestId('performance-detail')
    expect(detail).toHaveTextContent('راشد · عمله اليوم')
    expect(detail).not.toHaveTextContent('ما أنجزه')
    expect(screen.getByTestId('performance-follow')).toHaveTextContent('تابع عمله')

    // لمى and ريم are women: the panel speaks of them as such.
    fireEvent.click(screen.getByTestId('performance-row-reports'))
    expect(screen.getByTestId('performance-detail')).toHaveTextContent('ريم · عملها اليوم')
    expect(screen.getByTestId('performance-follow')).toHaveTextContent('تابع عملها')
    expect(screen.getByTestId('performance-week')).toHaveTextContent('أنجزته آخر 7 أيام')

    fireEvent.click(screen.getByTestId('performance-row-analyst'))
    expect(within(screen.getByTestId('performance-detail')).getByText(/قارن العائد/)).toBeInTheDocument()
    expect(screen.getByTestId('performance-item-open')).toHaveAttribute('href', '/agency/agents?thread=t1')

    fireEvent.click(screen.getByTestId('performance-period-month'))
    expect(screen.getByTestId('performance-period-label')).toHaveTextContent('هذا الشهر')
  })

  it('opens one agent’s file with how often you accept his requests and his rounds', async () => {
    renderWithProviders(<AgentProfilePage />, { locale: 'ar', route: '/agency/agents/team/campaign', path: '/agency/agents/team/:agentKey' })

    expect(await screen.findByTestId('agent-profile-card')).toHaveTextContent('راشد')
    await waitFor(() => expect(screen.getByTestId('agent-tile-accept')).toHaveTextContent('100%'))
    expect(screen.getByTestId('agent-routine-budget_guard')).toHaveTextContent('حارس الميزانية')
    expect(within(screen.getByTestId('agent-profile-waiting')).getAllByTestId('waiting-request')).toHaveLength(1)
  })
})
