import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import * as fu from '@/features/notifications/followupApi'
import { HomeBrief } from './brief'
import { scopeBrief } from './briefScope'
import { useAgencyClient } from '@/stores/agencyClient'
import { useProject } from '@/stores/project'

/** HOME-BRIEF-001 — the morning brief drawn on the project manager's Home, and nothing when there is none. */
const brief: fu.Brief = {
  date: '2026-12-02', summary: '3 للمتابعة',
  sections: { tasks: { count: 1, items: [{ id: 't-1', kind: 'set_budget', params: {}, project_name: 'الهاجري', due_on: '2026-11-15' }] },
    budgets_ending: [{ project_id: 'p-1', project_name: 'فورساتو', days: 0, until: '2026-12-02' }], no_budget: [{ project_id: 'p-2', project_name: 'الهاجري' }],
    recommendations: 5, problems: [], external_yesterday: { sent: 0, held: 0, unsubscribed: 0 } },
}

describe('the brief on Home', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.spyOn(fu, 'listTasks').mockResolvedValue({ items: [], counts: { open: 3, snoozed: 0, done: 34 }, terms: { project: 'مشروع', client: 'عميل' }, workspace: 'SMARTCODE' })
  })

  it('draws the tiles, the follow-up ring, the gauges and the late bars', async () => {
    vi.spyOn(fu, 'getBrief').mockResolvedValue({ brief, terms: { project: 'مشروع', client: 'عميل' } })
    renderWithProviders(<HomeBrief portal="agency" />, { route: '/agency/dashboard', locale: 'ar' })

    expect((await screen.findByTestId('dash-panel-brief')).textContent).toContain('موجز الصباح')
    expect(screen.getByTestId('brief-reco').textContent).toContain('5')
    expect((await screen.findByTestId('brief-status')).textContent).toContain('92%')
    expect(screen.getByTestId('brief-ending').textContent).toContain('اليوم')
    expect(screen.getByTestId('brief-late').textContent).toContain('17')
    // BRIEF-LATE-SAYS-TASK-001 — the late bar says what is asked and opens where it is done.
    const late = screen.getByTestId('brief-late-t-1')
    expect(late).toHaveTextContent('سجّل ميزانية')
    expect(late.getAttribute('href')).toBe('/agency/budgets')
  })

  it('draws nothing when there is no brief', async () => {
    const get = vi.spyOn(fu, 'getBrief').mockResolvedValue({ brief: null, terms: { project: '', client: '' } })
    renderWithProviders(<HomeBrief portal="agency" />, { route: '/agency/dashboard', locale: 'ar' })

    await vi.waitFor(() => expect(get).toHaveBeenCalled())
    expect(screen.queryByTestId('dash-panel-brief')).toBeNull()
  })
})

describe('the brief follows the client and project chosen on Home (HOME-BRIEF-SCOPE-001)', () => {
  it('asks the server for the chosen client and project only', async () => {
    vi.restoreAllMocks()
    vi.spyOn(fu, 'listTasks').mockResolvedValue({ items: [], counts: { open: 3, snoozed: 0, done: 34 }, terms: { project: 'مشروع', client: 'عميل' }, workspace: 'SMARTCODE' })
    const get = vi.spyOn(fu, 'getBrief').mockResolvedValue({ brief: null, terms: { project: '', client: '' } })
    useAgencyClient.setState({ currentClientId: 'c-1' })
    useProject.setState({ currentProjectId: 'p-1' })
    renderWithProviders(<HomeBrief portal="agency" focus="money" />, { route: '/agency/dashboard', locale: 'ar' })

    await vi.waitFor(() => expect(get).toHaveBeenCalledWith(undefined, { client: 'c-1', project: 'p-1' }))
    useAgencyClient.setState({ currentClientId: null })
    useProject.setState({ currentProjectId: null })
  })
})

describe('the brief follows the member\'s permissions', () => {
  const full: fu.Brief = { ...brief, sections: { ...brief.sections, problems: [{ project_id: 'p-3', project_name: 'Buzz' }], external_yesterday: { sent: 2, held: 1, unsubscribed: 0 },
    tasks: { count: 2, items: [...brief.sections.tasks.items, { id: 't-2', kind: 'decide_recommendation', params: {}, project_name: 'Karam', due_on: '2026-11-17' }] } } }

  it('a project manager (budgets only) keeps the budget parts and the budget follow-ups, nothing he cannot open', () => {
    const { brief: b, status } = scopeBrief(full, (p) => p === '/budgets', 'all')
    expect(b.sections.tasks.items.map((t) => t.id)).toEqual(['t-1'])
    expect(b.sections.tasks.count).toBe(1)
    expect(b.sections.budgets_ending).toHaveLength(1)
    expect(b.sections.recommendations).toBe(0)
    expect(b.sections.problems).toEqual([])
    expect(b.sections.external_yesterday.sent).toBe(0)
    expect(status).toBe(false)
  })

  it('the finance Home keeps budgets only, even for someone who may open everything', () => {
    const { brief: b, status } = scopeBrief(full, () => true, 'money')
    expect(b.sections.tasks.items.map((t) => t.kind)).toEqual(['set_budget'])
    expect(b.sections.no_budget).toHaveLength(1)
    expect(b.sections.recommendations).toBe(0)
    expect(b.sections.problems).toEqual([])
    expect(status).toBe(false)
  })

  it('a member without the budgets page sees no budget part', () => {
    const { brief: b } = scopeBrief(full, (p) => p !== '/budgets', 'all')
    expect(b.sections.budgets_ending).toEqual([])
    expect(b.sections.no_budget).toEqual([])
    expect(b.sections.tasks.items.map((t) => t.id)).toEqual(['t-2'])
    expect(b.sections.recommendations).toBe(5)
  })
})

describe('the finance Home says what finance must do', () => {
  beforeEach(() => vi.restoreAllMocks())
  const money: fu.Brief = { ...brief, sections: { ...brief.sections,
    tasks: { count: 2, items: [
      { id: 't-1', kind: 'set_budget', params: {}, project_id: 'p-2', project_name: 'الهاجري', due_on: '2026-11-15' },
      { id: 't-2', kind: 'renew_budget', params: {}, project_id: 'p-1', project_name: 'فورساتو', due_on: '2026-11-19' },
    ] },
    budgets_ending: [{ project_id: 'p-1', project_name: 'فورساتو', days: 0, until: '2026-12-02' }, { project_id: 'p-4', project_name: 'برديسي', days: 3, until: '2026-12-05' }] } }

  it('one row per project with its action and days, opening its budget; three even tiles', async () => {
    vi.spyOn(fu, 'getBrief').mockResolvedValue({ brief: money, terms: { project: 'مشروع', client: 'عميل' } })
    renderWithProviders(<HomeBrief portal="agency" focus="money" />, { route: '/agency/dashboard', locale: 'ar' })

    const set = await screen.findByTestId('finance-brief-row-p-2')
    expect(set.textContent).toContain('سجّل ميزانية')
    expect(set.textContent).toContain('متأخرة 17 يوم')
    expect(set).toHaveAttribute('href', '/agency/budgets?project=p-2')
    expect(screen.getByTestId('finance-brief-row-p-1').textContent).toContain('جدّد الميزانية')
    expect(screen.getByTestId('finance-brief-row-p-4').textContent).toContain('باقي 3 أيام')
    expect(screen.getByTestId('finance-brief-tiles').children).toHaveLength(3)
    expect(screen.getByTestId('finance-brief-set').textContent).toContain('1')
    expect(screen.getByTestId('finance-brief-renew').textContent).toContain('2')
    expect(screen.getByTestId('finance-brief-late').textContent).toContain('2')
    expect(screen.queryByTestId('brief-late')).toBeNull()
  })

  it('each row reads «ماذا حدث» → «المطلوب» in its own colour (FOLLOWUP-CARDS-001)', async () => {
    vi.spyOn(fu, 'getBrief').mockResolvedValue({ brief: money, terms: { project: 'مشروع', client: 'عميل' } })
    renderWithProviders(<HomeBrief portal="agency" focus="money" />, { route: '/agency/dashboard', locale: 'ar' })

    expect((await screen.findByTestId('finance-brief-sentence-p-2')).textContent).toContain('لا توجد ميزانية مسجّلة لهذه الفترة.')
    const setNeed = screen.getByTestId('finance-brief-required-p-2')
    expect(setNeed.textContent).toContain('سجّل ميزانية')
    expect(setNeed).toHaveAttribute('data-tone', 'danger')
    expect(setNeed.className).toContain('bg-danger')
    expect(screen.getByTestId('finance-brief-sentence-p-1').textContent).toContain('انتهت الميزانية ولم تُجدَّد.')
    expect(screen.getByTestId('finance-brief-sentence-p-4').textContent).toContain('الميزانية تنتهي بعد 3 أيام.')
    const renewNeed = screen.getByTestId('finance-brief-required-p-4')
    expect(renewNeed.textContent).toContain('جدّد الميزانية')
    expect(renewNeed).toHaveAttribute('data-tone', 'warning')
  })
})

describe('the project manager reads what he shares with finance (PM-BRIEF-BUDGET-ONLY-001)', () => {
  beforeEach(() => vi.restoreAllMocks())

  it('his Home brief is the budgets brief, with no recommendation follow-up or count', async () => {
    const mixed: fu.Brief = { ...brief, sections: { ...brief.sections, problems: [{ project_id: 'p-3', project_name: 'Buzz' }],
      tasks: { count: 2, items: [...brief.sections.tasks.items, { id: 't-2', kind: 'decide_recommendation', params: {}, project_id: 'p-9', project_name: 'Karam', due_on: '2026-11-17' }] } } }
    vi.spyOn(fu, 'getBrief').mockResolvedValue({ brief: mixed, terms: { project: 'مشروع', client: 'عميل' } })
    renderWithProviders(<HomeBrief portal="agency" focus="money" />, { route: '/agency/dashboard', locale: 'ar' })

    expect(await screen.findByTestId('finance-brief-tiles')).toBeInTheDocument()
    expect(screen.queryByTestId('finance-brief-row-p-9')).toBeNull()
    expect(screen.queryByTestId('brief-reco')).toBeNull()
    expect(document.body.textContent).not.toContain('Karam')
  })

  it('PmView asks for the budgets brief', async () => {
    const src = (await import('./PmView.tsx?raw')).default
    expect(src).toContain('<HomeBrief portal={portal} focus="money" />')
  })
})
