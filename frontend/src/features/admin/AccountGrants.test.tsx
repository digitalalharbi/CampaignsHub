import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { AccountGrantsPanel } from './AccountGrants'
import { renderWithProviders } from '@/test/utils'

vi.mock('./api', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>)
  return { ...actual, fetchGrants: vi.fn(), createGrant: vi.fn(), revokeGrant: vi.fn() }
})

import { createGrant, fetchGrants } from './api'

/** ADMIN-CONTROL-SAVE-001 — a grant is chosen by name in pressed choices; «Grant» says what is missing instead of staying grey. */
describe('AccountGrantsPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(fetchGrants).mockResolvedValue({ grants: [], catalogue: { sections: ['analytics', 'roster'], modules: ['paid_media', 'influencer_marketing'], plans: ['agency_2026'] } })
    vi.mocked(createGrant).mockResolvedValue({} as never)
  })

  it('names what can be granted and grants it with a ready reason', async () => {
    renderWithProviders(<AccountGrantsPanel tenantId="t-1" ar={false} />, { locale: 'en' })

    fireEvent.click(await screen.findByTestId('grant-kind-module'))
    expect(screen.getByTestId('grant-value')).toHaveTextContent('Influencer marketing')
    expect(screen.getByTestId('grant-value')).not.toHaveTextContent('influencer_marketing')

    fireEvent.click(screen.getByTestId('grant-submit'))
    expect(await screen.findByTestId('grant-value-missing')).toBeInTheDocument()
    expect(screen.getByTestId('grant-reason-missing')).toBeInTheDocument()
    expect(createGrant).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTestId('grant-value-influencer_marketing'))
    fireEvent.click(screen.getAllByTestId('grant-reason-ready')[2])
    fireEvent.click(screen.getByTestId('grant-submit'))
    await waitFor(() => expect(createGrant).toHaveBeenCalledWith('t-1', { kind: 'module', value: 'influencer_marketing', reason: 'Temporary trial' }))
  })
})
