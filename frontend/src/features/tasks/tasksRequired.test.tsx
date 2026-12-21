import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { TasksPage } from './TasksPage'
import type { Task, TaskPage } from './api'
import { renderWithProviders, signInWith } from '@/test/utils'

vi.mock('./api', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>)
  return { ...actual, listTasks: vi.fn(), createTask: vi.fn(), updateTask: vi.fn(), listAssignees: vi.fn() }
})

import { createTask, listTasks, updateTask } from './api'

const task = (over: Partial<Task> = {}): Task => ({
  id: 't1', title: 'Set the Snapchat cap', description: null, status: 'todo', priority: 'high', due_date: null, is_overdue: false, assignee_id: null,
  project_id: 'p1', client_workspace_id: null, checklist: [], created_at: null, ...over,
} as Task)
const page = (tasks: Task[]): TaskPage => ({ tasks, total: tasks.length, page: 1, lastPage: 1, counts: { open: tasks.length, overdue: 0, done: 0 } })

/**
 * OPS-V2-TASKS-001 (Owner, 2026-12-20: «أي إجراء يجب يكون واضح جدا أي وش المطلوب») — each task says, in its own column, what it
 * must deliver; a task that does not say it offers to set it; the step that moves it leads as the filled verb.
 */
describe('a task says what it requires', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    signInWith(['tasks.view', 'tasks.create', 'tasks.update'])
  })

  it('shows «المطلوب» beside the task, and its progress from the checklist', async () => {
    vi.mocked(listTasks).mockResolvedValue(page([task({ required_outcome: 'حد 7,750 ر.س', checklist: [{ done: true }, { done: false }] })]))
    renderWithProviders(<TasksPage />, { locale: 'ar' })

    expect(await screen.findByTestId('task-required-t1')).toHaveTextContent('حد 7,750 ر.س')
    expect(screen.getByTestId('task-progress-t1')).toHaveAttribute('aria-label', 'الإنجاز 50%')
    const row = screen.getByTestId('task-row')
    expect(within(row).getByTestId('task-step-in_progress-t1')).toHaveTextContent('بدء التنفيذ')
    expect(within(row).getByTestId('task-origin-mark-t1')).toHaveAttribute('title', 'يدوية')
  })

  it('offers to set it where nobody wrote it, and saves it from the task’s card', async () => {
    vi.mocked(listTasks).mockResolvedValue(page([task()]))
    vi.mocked(updateTask).mockResolvedValue(task({ required_outcome: 'SAR بدل USD' }))
    renderWithProviders(<TasksPage />, { locale: 'ar' })

    fireEvent.click(await screen.findByTestId('task-required-set-t1'))
    const form = await screen.findByTestId('task-drawer-required')
    fireEvent.change(within(form).getByRole('textbox'), { target: { value: ' SAR بدل USD ' } })
    fireEvent.click(within(form).getByRole('button', { name: 'حفظ' }))
    await waitFor(() => expect(updateTask).toHaveBeenCalledWith('t1', { required_outcome: 'SAR بدل USD' }))
  })

  it('asks for it when a task is created', async () => {
    vi.mocked(listTasks).mockResolvedValue(page([]))
    vi.mocked(createTask).mockResolvedValue(task())
    renderWithProviders(<TasksPage />, { locale: 'ar' })

    fireEvent.click(await screen.findByRole('button', { name: /مهمة جديدة/ }))
    fireEvent.change(screen.getByLabelText('العنوان'), { target: { value: 'اضبط حد سناب' } })
    fireEvent.change(screen.getByTestId('task-new-required'), { target: { value: 'حد 7,750 ر.س' } })
    fireEvent.click(screen.getByRole('button', { name: 'إنشاء المهمة' }))
    await waitFor(() => expect(createTask).toHaveBeenCalledWith(expect.objectContaining({ title: 'اضبط حد سناب', required_outcome: 'حد 7,750 ر.س' })))
  })

  /* OPS-V2-TASKS-CARDS-001 (Owner, 2026-12-21: «ابي بكل النظام والاجزاء بنفس المنطق بشكل واضح») — the alerts' card logic. */
  it('is a card: «الاستحقاق» drawn → «المطلوب» in the task’s colour, in a two-column grid', async () => {
    vi.mocked(listTasks).mockResolvedValue(page([
      task({ required_outcome: 'حد 7,750 ر.س', priority: 'urgent', is_overdue: true, due_date: '2026-12-01' }),
      task({ id: 't2', title: 'Done one', required_outcome: 'أرسل التقرير', status: 'completed' }),
    ]))
    renderWithProviders(<TasksPage />, { locale: 'ar' })

    const sentence = await screen.findByTestId('task-sentence-t1')
    expect(sentence).toHaveTextContent('الاستحقاق')
    expect(within(sentence).getByTestId('task-late-t1')).toBeInTheDocument()
    expect(screen.getByTestId('task-required-t1').className).toMatch(/bg-danger/)
    expect(screen.getByTestId('task-required-t1')).toHaveTextContent('المطلوب')
    expect(screen.getByTestId('task-required-t2').className).toMatch(/bg-success/)
    expect(screen.getByTestId('tasks-list').className).toMatch(/lg:grid-cols-2/)
    expect(screen.getAllByTestId('task-row')[0]?.querySelector('article')).not.toBeNull()
  })
})
