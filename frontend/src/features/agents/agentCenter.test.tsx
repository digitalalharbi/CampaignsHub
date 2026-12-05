import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { AgentCenterPage } from './AgentCenterPage'
import type { AgentThread, AgentRoutineRow, LiveReply, TeamMember } from './api'
import { renderWithProviders, signInWith, signOut } from '@/test/utils'
import { useProject } from '@/stores/project'

vi.mock('./api', () => ({
  listThreads: vi.fn(), getThread: vi.fn(), sendToAgent: vi.fn(), getLive: vi.fn(), stopReply: vi.fn(), updateThread: vi.fn(), deleteThread: vi.fn(),
  listAiCredentials: vi.fn(), addAiCredential: vi.fn(), testAiCredential: vi.fn(), listRoutines: vi.fn(), setRoutine: vi.fn(), runRoutineNow: vi.fn(),
  getChatRetention: vi.fn(), setChatRetention: vi.fn(), getAssistantSettings: vi.fn(), saveAssistantSettings: vi.fn(),
  listMemories: vi.fn(), addMemory: vi.fn(), editMemory: vi.fn(), deleteMemory: vi.fn(), forgetAllMemories: vi.fn(), exportMemories: vi.fn(),
  listProposals: vi.fn(), decideProposal: vi.fn(), amendProposal: vi.fn(), bulkDecide: vi.fn(), getTeam: vi.fn(),
  getMyAiKey: vi.fn(), saveMyAiKey: vi.fn(), removeMyAiKey: vi.fn(), testMyAiKey: vi.fn(),
}))
vi.mock('@/features/projects/api', () => ({ listProjects: vi.fn().mockResolvedValue([{ id: 'proj', name: 'متجر الورد' }]) }))
vi.mock('@/features/funding/fundingApi', () => ({ useFinancialDisclaimer: () => ({ data: { ar: 'الأرقام تقديرية من المنصات.', en: 'Figures come from the platforms.' } }), useBudgets: () => ({ data: undefined }) }))

import {
  addMemory, getAssistantSettings, saveAssistantSettings, getLive, getTeam, getThread, listAiCredentials, listMemories, listProposals, listRoutines, listThreads,
  runRoutineNow, sendToAgent, stopReply, getChatRetention, getMyAiKey, saveMyAiKey, testMyAiKey,
} from './api'

const settings = { model: 'claude-sonnet-5-5', models: ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5'], default_model: 'claude-sonnet-5-5', daily_token_cap: 200000, cap_min: 10000, cap_max: 5000000, used_today: 12000, max_tool_rounds: 6, engine: { source: 'own' as const, provider: 'anthropic' } }
const noKey = { key: null, providers: ['openai', 'anthropic', 'gemini', 'deepseek', 'kimi', 'openrouter'], needs_model: ['openai', 'gemini', 'deepseek', 'kimi', 'openrouter'] }
const live = (over: Partial<LiveReply> = {}): LiveReply => ({ status: 'thinking', error: null, phase: 'writing', specialist: 'analyst', text: '', tools: [], seq: 1, ...over })
const answered = (over: Partial<AgentThread> = {}): AgentThread => ({
  id: 't1', agent: 'assistant', title: 'Q', status: 'idle', error: null, context: { days: 7 },
  messages: [
    { id: 'm1', role: 'user', text: 'كيف الأداء؟', tools: null, at: null },
    {
      id: 'm2', role: 'assistant', text: 'الربيع أنفق 80 ر.س آخر 7 أيام.', tools: null, at: null, specialist: 'analyst',
      meta: {
        cards: [{ type: 'campaigns', window: { from: '2026-11-08', to: '2026-11-14' }, currency: 'SAR', count: 1, rows: [{ id: 'c1', name: 'الربيع', objective: 'sales', spend: 80, results: 4, cpa: 20, roas: null }] }],
        sources: [{ tool: 'list_campaigns', from: '2026-11-08', to: '2026-11-14' }],
      },
    },
  ],
  ...over,
})
const routine = (over: Partial<AgentRoutineRow> = {}): AgentRoutineRow => ({
  key: 'daily_analysis', agent: 'analyst', ar: 'التحليل اليومي', en: 'Daily analysis', when_ar: 'كل يوم 08:45 بتوقيت الرياض', when_en: 'Every day 08:45 Riyadh time',
  enabled: true, last_run_at: null, last_outcome: null, last_thread_id: null, next_run_at: '2026-11-16T05:45:00+00:00', ...over,
})
const member = (key: TeamMember['key'], over: Partial<TeamMember> = {}): TeamMember => ({
  key, ar: key, en: key, job: 'analyse', autonomy: 'suggests', job_ar: 'يقرأ الأداء', job_en: 'Reads performance', enabled: true, why_disabled: null,
  last_activity_at: null, pending_proposals: 0, schedule: 'none', ...over,
})

/** AGENTS-ASSISTANT-001 — the screen shows what the server stored or is writing; it never invents a reply. */
describe('the agent center', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useProject.setState({ currentProjectId: 'proj' })
    signInWith(['ai.view', 'ai.use'])
    vi.mocked(listThreads).mockResolvedValue({ threads: [] })
    vi.mocked(getAssistantSettings).mockResolvedValue(settings)
    vi.mocked(listProposals).mockResolvedValue({ proposals: [], limits: { max_increase_percent: 20, daily_budget_ceiling: null } })
    vi.mocked(listAiCredentials).mockResolvedValue([])
    vi.mocked(listRoutines).mockResolvedValue({ routines: [routine()] })
    vi.mocked(listMemories).mockResolvedValue({ memories: [], max: 30, max_chars: 280 })
    vi.mocked(getChatRetention).mockResolvedValue({ days: 90, min: 7, max: 730, default: 90 })
    vi.mocked(getMyAiKey).mockResolvedValue(noKey)
  })
  afterEach(() => { signOut(); vi.useRealTimers() })

  it('opens on one assistant with four smart prompts, the context it can see, and today’s usage', async () => {
    renderWithProviders(<AgentCenterPage />, { locale: 'ar' })

    expect(await screen.findByTestId('assistant-empty')).toBeInTheDocument()
    expect(screen.getAllByTestId('assistant-prompt')).toHaveLength(4)
    expect(await screen.findByTestId('context-project')).toHaveTextContent('متجر الورد')
    expect(screen.getByTestId('context-period')).toHaveTextContent('آخر 7 أيام')
    expect(await screen.findByTestId('usage-chip')).toHaveTextContent('12k / 200k')
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['المساعد', 'الفريق', 'الاقتراحات'])
  })

  it('sends with Enter, keeps Shift+Enter for a new line, streams the reply and ends on the stored answer with its specialist, cards and source', async () => {
    vi.mocked(sendToAgent).mockResolvedValue({ thread_id: 't1', status: 'thinking' })
    let thinking = true
    vi.mocked(getThread).mockImplementation(async () => (thinking ? answered({ status: 'thinking', messages: [answered().messages[0]] }) : answered()))
    vi.mocked(getLive).mockResolvedValue(live({ text: 'الربيع أنفق', seq: 3 }))

    renderWithProviders(<AgentCenterPage />, { locale: 'ar' })
    const input = await screen.findByTestId('agent-input')
    fireEvent.change(input, { target: { value: 'كيف الأداء؟' } })
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true })
    expect(sendToAgent).not.toHaveBeenCalled()
    fireEvent.keyDown(input, { key: 'Enter' })

    await waitFor(() => expect(sendToAgent).toHaveBeenCalledWith('proj', { agent: 'assistant', message: 'كيف الأداء؟', context: { days: 7 } }))
    expect(await screen.findByTestId('agent-stream-text')).toHaveTextContent('الربيع أنفق')
    expect(within(screen.getByTestId('agent-streaming')).getByTestId('specialist-chip')).toHaveTextContent('تحليل')

    thinking = false
    vi.mocked(getLive).mockResolvedValue(live({ status: 'idle', text: '', seq: 4 }))
    await waitFor(() => expect(screen.getByTestId('agent-message-assistant')).toHaveTextContent('الربيع أنفق 80'), { timeout: 4000 })
    const bubble = screen.getByTestId('agent-message-assistant')
    expect(within(bubble).getByTestId('specialist-chip')).toHaveTextContent('تحليل')
    expect(within(bubble).getByTestId('card-campaigns')).toHaveTextContent('ر.س')
    expect(within(bubble).getByTestId('answer-sources')).toHaveTextContent('8 نوفمبر – 14 نوفمبر 2026')
    expect(within(bubble).getByTestId('financial-disclaimer')).toBeInTheDocument()
    expect(within(bubble).getByTestId('agent-retry')).toBeInTheDocument()
  })

  it('stops a reply in progress', async () => {
    vi.mocked(listThreads).mockResolvedValue({ threads: [{ id: 't1', agent: 'assistant', title: 'Q', status: 'thinking', updated_at: new Date().toISOString() }] })
    vi.mocked(getThread).mockResolvedValue(answered({ status: 'thinking', messages: [answered().messages[0]] }))
    vi.mocked(getLive).mockResolvedValue(live({ text: 'جزء', seq: 2 }))
    vi.mocked(stopReply).mockResolvedValue({ status: 'thinking', stopping: true })

    renderWithProviders(<AgentCenterPage />, { locale: 'en' })
    fireEvent.click(await screen.findByTestId('rail-open-t1'))
    fireEvent.click(await screen.findByTestId('agent-stop'))

    await waitFor(() => expect(stopReply).toHaveBeenCalledWith('proj', 't1'))
  })

  it('offers an «always» instruction as a memory and saves it only when accepted', async () => {
    vi.mocked(sendToAgent).mockResolvedValue({ thread_id: 't1', status: 'thinking', suggested_memory: 'اختصر دائمًا' })
    vi.mocked(getThread).mockResolvedValue(answered())
    vi.mocked(getLive).mockResolvedValue(live({ status: 'idle' }))
    vi.mocked(addMemory).mockResolvedValue({ id: 'm', text: 'اختصر دائمًا', source: 'suggested', updated_at: null })

    renderWithProviders(<AgentCenterPage />, { locale: 'ar' })
    fireEvent.change(await screen.findByTestId('agent-input'), { target: { value: 'اختصر دائمًا' } })
    fireEvent.click(screen.getByTestId('agent-send'))

    expect(await screen.findByTestId('memory-suggestion')).toHaveTextContent('اختصر دائمًا')
    expect(addMemory).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('memory-accept'))
    await waitFor(() => expect(addMemory).toHaveBeenCalledWith('اختصر دائمًا', 'suggested'))
  })

  it('names the daily limit instead of a reply', async () => {
    vi.mocked(listThreads).mockResolvedValue({ threads: [{ id: 't1', agent: 'assistant', title: 'Q', status: 'failed', updated_at: null }] })
    vi.mocked(getThread).mockResolvedValue(answered({ status: 'failed', error: 'daily_token_cap_reached', messages: [] }))

    renderWithProviders(<AgentCenterPage />, { locale: 'ar' })
    fireEvent.click(await screen.findByTestId('rail-open-t1'))
    expect(await screen.findByTestId('agent-failed')).toHaveTextContent('حدّك اليومي')
  })

  it('is read-only without ai.use', async () => {
    signInWith(['ai.view'])
    renderWithProviders(<AgentCenterPage />, { locale: 'ar' })

    expect(await screen.findByTestId('agent-read-only')).toBeInTheDocument()
    expect(screen.queryByTestId('agent-input')).not.toBeInTheDocument()
  })

  it('shows the team by job and autonomy as cards', async () => {
    vi.mocked(getTeam).mockResolvedValue({
      jobs: ['watch', 'analyse', 'content', 'reports', 'build'],
      members: [
        member('campaign', { job: 'watch', autonomy: 'acts_after_approval', pending_proposals: 2, schedule: 'off' }),
        member('analyst', { schedule: 'on', last_activity_at: '2026-11-15T07:00:00Z' }),
        member('builder', { job: 'build', autonomy: 'acts_after_approval' }),
      ],
    })
    renderWithProviders(<AgentCenterPage />, { locale: 'ar' })
    fireEvent.click(await screen.findByRole('tab', { name: 'الفريق' }))

    const watch = await screen.findByTestId('team-job-watch')
    expect(within(watch).getByTestId('team-autonomy')).toHaveTextContent('ينفّذ بعد موافقتك')
    expect(within(watch).getByTestId('team-pending')).toHaveTextContent('2')
    expect(within(screen.getByTestId('team-member-analyst')).getByTestId('team-autonomy')).toHaveTextContent('يقترح فقط')
    expect(within(screen.getByTestId('team-member-analyst')).getByTestId('team-schedule')).toHaveTextContent('تعمل')
    expect(screen.queryByTestId('team-job-content')).not.toBeInTheDocument()
  })

  it('opens one settings drawer: no workspace key to manage, the model, routines with the next run and run now', async () => {
    signInWith(['ai.view', 'ai.use', 'ai.manage'])
    vi.mocked(runRoutineNow).mockResolvedValue({ outcome: 'queued', thread_id: 'r1', routines: [routine({ last_outcome: 'queued' })] })
    vi.mocked(getThread).mockResolvedValue(answered({ id: 'r1' }))

    renderWithProviders(<AgentCenterPage />, { locale: 'ar' })
    fireEvent.click(await screen.findByTestId('open-settings'))
    const drawer = await screen.findByTestId('settings-drawer')

    // AI-PLATFORM-AGENT-001 — no workspace manages a key: the drawer has no key section and never asks for one.
    expect(within(drawer).queryByTestId('settings-key')).not.toBeInTheDocument()
    expect(within(drawer).queryByTestId('agent-ai-key-input')).not.toBeInTheDocument()
    expect(await within(drawer).findByTestId('settings-model-claude-sonnet-5-5')).toHaveAttribute('aria-checked', 'true')
    const r = await within(drawer).findByTestId('routine-daily_analysis')
    expect(r).toHaveTextContent('التحليل اليومي — كل يوم 08:45 بتوقيت الرياض')
    expect(r).toHaveTextContent('2026-11-16 08:45')
    fireEvent.click(within(drawer).getByTestId('routine-run-daily_analysis'))
    await waitFor(() => expect(runRoutineNow).toHaveBeenCalledWith('proj', 'daily_analysis'))
    await waitFor(() => expect(screen.queryByTestId('settings-drawer')).not.toBeInTheDocument())
  })

  it('AI-PLATFORM-AGENT-001 — on the platform agent the drawer offers no Claude models, no key and no scheduled tasks; with nothing switched on it only says so', async () => {
    signInWith(['ai.view', 'ai.use', 'ai.manage'])
    const wa = { available: true, model: 'claude-haiku-5-5', default_model: 'claude-haiku-5-5', approvals: false }
    vi.mocked(getAssistantSettings).mockResolvedValue({ ...settings, engine: { source: 'platform', provider: 'deepseek' }, whatsapp: wa })

    const view = renderWithProviders(<AgentCenterPage />, { locale: 'ar' })
    fireEvent.click(await screen.findByTestId('open-settings'))
    const drawer = await screen.findByTestId('settings-drawer')
    expect(await within(drawer).findByTestId('settings-model')).toBeInTheDocument()
    expect(within(drawer).queryByTestId('settings-model-claude-sonnet-5-5')).not.toBeInTheDocument()
    expect(within(drawer).queryByTestId('settings-whatsapp-model-claude-haiku-5-5')).not.toBeInTheDocument()
    expect(within(drawer).queryByTestId('settings-routines')).not.toBeInTheDocument()
    expect(within(drawer).queryByTestId('settings-unavailable')).not.toBeInTheDocument()
    // AI-PERSONAL-KEY-001 — still no WORKSPACE key to manage; a person's own key is the only key the drawer offers.
    expect(within(drawer).queryByTestId('settings-key')).not.toBeInTheDocument()
    expect(within(drawer).queryByTestId('agent-ai-key-input')).not.toBeInTheDocument()
    view.unmount()

    vi.mocked(getAssistantSettings).mockResolvedValue({ ...settings, engine: { source: 'none', provider: null } })
    renderWithProviders(<AgentCenterPage />, { locale: 'ar' })
    fireEvent.click(await screen.findByTestId('open-settings'))
    expect(await screen.findByTestId('settings-unavailable')).toHaveTextContent('«مساعدك» غير متاح الآن')
  })

  it('AI-PERSONAL-KEY-001 — «مفتاحك الخاص»: a person saves their own OpenAI key with its model, then switches and tests it', async () => {
    signInWith(['ai.view', 'ai.use'])
    const saved = { ...noKey, key: { provider: 'openai', key: '••••wxyz', model: 'gpt-own', enabled: true, in_use: true, last_used_at: null } }
    vi.mocked(saveMyAiKey).mockResolvedValue(saved)
    vi.mocked(testMyAiKey).mockResolvedValue({ ok: true, status: 200, model_listed: true, models: 40 })

    renderWithProviders(<AgentCenterPage />, { locale: 'ar' })
    fireEvent.click(await screen.findByTestId('open-settings'))
    const drawer = await screen.findByTestId('settings-drawer')
    const form = await within(drawer).findByTestId('personal-key-form')
    expect(within(form).getByTestId('personal-key-provider-openai')).toHaveAttribute('aria-checked', 'true')
    expect(within(form).getByTestId('personal-key-save')).toBeDisabled()
    fireEvent.change(within(form).getByTestId('personal-key-secret'), { target: { value: 'sk-proj-mine-0000000000000000wxyz' } })
    expect(within(form).getByTestId('personal-key-save')).toBeDisabled()   // OpenAI needs its model named
    fireEvent.change(within(form).getByTestId('personal-key-model'), { target: { value: 'gpt-own' } })
    fireEvent.click(within(form).getByTestId('personal-key-save'))
    await waitFor(() => expect(vi.mocked(saveMyAiKey).mock.calls[0]?.[0]).toEqual({ provider: 'openai', secret: 'sk-proj-mine-0000000000000000wxyz', model: 'gpt-own', enabled: true }))

    const card = await within(drawer).findByTestId('personal-key')
    expect(card).toHaveTextContent('••••wxyz')
    expect(card).not.toHaveTextContent('sk-proj')
    expect(within(card).getByTestId('personal-key-state')).toHaveTextContent('يرد عليك')
    fireEvent.click(within(card).getByTestId('personal-key-test'))
    expect(await within(card).findByTestId('personal-key-result')).toHaveTextContent('يعمل')
  })

  it('WHATSAPP-AGENT-001 — «مساعدك على واتساب»: connected, its model, and approval from WhatsApp switched by a manager', async () => {
    signInWith(['ai.view', 'ai.use', 'ai.manage'])
    const wa = { available: true, model: 'claude-haiku-5-5', default_model: 'claude-haiku-5-5', approvals: false }
    vi.mocked(getAssistantSettings).mockResolvedValue({ ...settings, whatsapp: wa })
    vi.mocked(saveAssistantSettings).mockResolvedValue({ ...settings, whatsapp: { ...wa, approvals: true } })

    renderWithProviders(<AgentCenterPage />, { locale: 'ar' })
    fireEvent.click(await screen.findByTestId('open-settings'))
    const section = await screen.findByTestId('settings-whatsapp')

    expect(within(section).getByTestId('settings-whatsapp-state')).toHaveTextContent('متصل')
    expect(within(section).getByTestId('settings-whatsapp-model-claude-haiku-5-5')).toHaveAttribute('aria-checked', 'true')
    const approvals = within(section).getByTestId('settings-whatsapp-approvals')
    expect(approvals).toHaveAttribute('aria-checked', 'false')
    fireEvent.click(approvals)
    await waitFor(() => expect(vi.mocked(saveAssistantSettings).mock.calls[0]?.[0]).toEqual({ whatsapp_approvals: true }))
    await waitFor(() => expect(within(section).getByTestId('settings-whatsapp-approvals')).toHaveAttribute('aria-checked', 'true'))
  })

  it('keeps the drawer’s switches read-only for someone who does not manage the agents', async () => {
    renderWithProviders(<AgentCenterPage />, { locale: 'ar' })
    fireEvent.click(await screen.findByTestId('open-settings'))

    expect(await screen.findByTestId('routine-toggle-daily_analysis')).toBeDisabled()
    expect(screen.queryByTestId('routine-run-daily_analysis')).not.toBeInTheDocument()
    expect(screen.queryByTestId('agent-ai-key-input')).not.toBeInTheDocument()
    vi.mocked(getAssistantSettings).mockResolvedValue({ ...settings, whatsapp: { available: false, model: 'claude-haiku-5-5', default_model: 'claude-haiku-5-5', approvals: false } })
    await act(async () => { fireEvent.keyDown(document, { key: 'Escape' }) })
    expect(screen.queryByTestId('settings-drawer')).not.toBeInTheDocument()
  })
})
