import { afterEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import * as client from '@/lib/api/client'
import { PortalTasks } from './PortalTasks'

describe('the client’s tasks (CLIENT-PORTAL-TASKS-001)', () => {
  afterEach(() => vi.restoreAllMocks())

  it('lists the shared tasks and counts the done ones', async () => {
    vi.spyOn(client, 'getData').mockResolvedValue({ tasks: [
      { id: '1', title: 'Send the logo', done: false, due_date: '2026-12-20', overdue: false },
      { id: '2', title: 'Approve the copy', done: true, due_date: null, overdue: false },
    ] })
    renderWithProviders(<PortalTasks ar={false} />)

    expect(await screen.findByText('Send the logo')).toBeTruthy()
    expect(screen.getByTestId('portal-tasks').textContent).toContain('1/2')
  })

  it('draws nothing when the agency shared none', async () => {
    const get = vi.spyOn(client, 'getData').mockResolvedValue({ tasks: [] })
    renderWithProviders(<PortalTasks ar={false} />)

    await waitFor(() => expect(get).toHaveBeenCalled())
    expect(screen.queryByTestId('portal-tasks')).toBeNull()
  })
})
