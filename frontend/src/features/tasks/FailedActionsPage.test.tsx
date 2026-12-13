import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import { useProject } from '@/stores/project'
import { FailedActionsPage } from './FailedActionsPage'

const rules = vi.hoisted(() => vi.fn())
vi.mock('@/features/automation/api', () => ({ listFailedActions: rules }))
vi.mock('@/features/agents/api', () => ({
  listProposals: () => Promise.resolve({ proposals: [
    { id: 'p1', status: 'failed', provider: 'meta', target_external_id: '9', target: { name: 'Sale' }, violations: [], decision_note: 'refused by the platform', executed_at: '2026-12-12T10:00:00Z' },
    { id: 'p2', status: 'executed', provider: 'meta', target_external_id: '8', target: { name: 'Fine' }, violations: [] },
  ] }),
}))

describe('OPS-FAILED-QUEUE-001 — what did not reach the platform', () => {
  beforeEach(() => { useProject.getState().setCurrentProjectId('p1'); rules.mockReset() })

  it('lists stopped requests and stopped rule actions, and nothing that ran', async () => {
    rules.mockResolvedValue({ actions: [{ id: 'a1', status: 'failed', provider: 'tiktok', target: 'Traffic', rule: 'Pause on no sales', note: 'timeout', at: '2026-12-12T11:00:00Z' }] })
    renderWithProviders(<FailedActionsPage />, { locale: 'ar' })

    expect(await screen.findByText('Sale')).toBeTruthy()
    expect(screen.getByText('Traffic')).toBeTruthy()
    expect(screen.queryByText('Fine')).toBeNull()
    expect(screen.getAllByTestId('failed-action')).toHaveLength(2)
  })

  it('never says nothing is stuck when a list could not be read', async () => {
    rules.mockRejectedValue(new Error('down'))
    renderWithProviders(<FailedActionsPage />, { locale: 'ar' })

    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.queryByText('ما فيه شي متعثّر')).toBeNull()
  })
})
