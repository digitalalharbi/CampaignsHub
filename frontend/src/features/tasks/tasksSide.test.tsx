import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import { TasksPage } from './TasksPage'
import { renderWithProviders } from '@/test/utils'

vi.mock('./api', async (orig) => ({ ...(await orig<Record<string, unknown>>()), listTasks: vi.fn(), createTask: vi.fn(), updateTask: vi.fn() }))

import { listTasks } from './api'

/** OPS-V2-TASKS-SIDE-001 — the approved design's side board: where the open tasks came from, per person, closed today. */
const page = (board?: unknown) => ({
  tasks: [], total: 9, page: 1, lastPage: 1, counts: { open: 6, done: 3, overdue: 1 }, board,
})

const BOARD = {
  sources: { alert: 3, manual: 2, delivery: 1 },
  owners: [{ id: 7, name: 'راشد', n: 4 }, { id: null, name: null, n: 2 }],
  closed_today: { n: 2, items: [{ id: 't1', title: 'أُرسل ملخص الأسبوع', holder: 'ريم' }, { id: 't2', title: 'وُحّدت العملة', holder: null }] },
}

describe('the tasks side board', () => {
  beforeEach(() => vi.clearAllMocks())

  it('draws the sources in the cards’ words, each person’s open tasks and what was closed today', async () => {
    vi.mocked(listTasks).mockResolvedValue(page(BOARD) as never)
    renderWithProviders(<TasksPage />, { locale: 'ar' })

    const ring = await screen.findByTestId('tasks-side-sources')
    expect(ring).toHaveTextContent('من التنبيهات')
    expect(ring).toHaveTextContent('يدوية')
    expect(ring).toHaveTextContent('من التسليم')
    // The first source's share is in the middle: 3 of 6 open.
    expect(ring).toHaveTextContent('50%')

    const owners = screen.getByTestId('tasks-side-owners')
    expect(owners).toHaveTextContent('راشد')
    expect(owners).toHaveTextContent('بلا مسؤول')

    const closed = screen.getByTestId('tasks-side-closed')
    expect(closed).toHaveTextContent('2')
    expect(within(closed).getByTestId('tasks-side-closed-t1')).toHaveTextContent('ريم')
    // Nobody held it: no name is invented for it.
    expect(within(closed).getByTestId('tasks-side-closed-t2').textContent).toBe('وُحّدت العملة')
  })

  it('names the server’s own source keys in words, never their code (TASKS-SOURCE-WORDS-001)', async () => {
    vi.mocked(listTasks).mockResolvedValue(page({ ...BOARD, sources: { alert: 24, delivery_pack: 2, something_new: 1 } }) as never)
    renderWithProviders(<TasksPage />, { locale: 'ar' })

    const ring = await screen.findByTestId('tasks-side-sources')
    expect(ring).toHaveTextContent('من التسليم')
    expect(ring).toHaveTextContent('من النظام')
    expect(ring.textContent).not.toContain('delivery_pack')
    expect(ring.textContent).not.toContain('something_new')
  })

  it('draws nothing when the server sends no board (never a fake zero)', async () => {
    vi.mocked(listTasks).mockResolvedValue(page() as never)
    renderWithProviders(<TasksPage />, { locale: 'en' })

    await screen.findByTestId('task-mix-bar')
    expect(screen.queryByTestId('tasks-side')).toBeNull()
  })

  it('with no open task the ring is not drawn, and closed today still reads its figure', async () => {
    vi.mocked(listTasks).mockResolvedValue(page({ sources: {}, owners: [], closed_today: { n: 0, items: [] } }) as never)
    renderWithProviders(<TasksPage />, { locale: 'en' })

    expect(await screen.findByTestId('tasks-side-closed')).toHaveTextContent('Closed today0')
    expect(screen.queryByTestId('tasks-side-sources')).toBeNull()
    expect(screen.queryByTestId('tasks-side-owners')).toBeNull()
  })
})
