import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import { AlertsPage } from './AlertsPage'
import { renderWithProviders } from '@/test/utils'

vi.mock('./api', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  listAlertEvents: vi.fn(), listAlertRules: vi.fn(),
}))

import { listAlertEvents, listAlertRules } from './api'

/**
 * VIZ-OPS-001 → ALERTS-ONE-PAGE-001 — the alert ledger's shape, drawn once.
 *
 * `open`, `snoozed` and `resolved` are the three statuses an event can be in, so they partition the ledger and the ring over them
 * is a true claim. `open_critical` is NOT a fourth status — the server counts it as «status open AND severity critical», a subset of
 * open counted a second time — so it is its own tile, never a part of the ring. The divided bar that repeated the ring at the
 * foot of the page is gone (Owner, 2026-12-21: no repeated blocks).
 */
const events = (counts: { open: number; snoozed: number; resolved: number; open_critical: number }, total: number) => ({
  events: [], total, limit: 100, counts, project: null,
})

describe('the alert ledger, drawn', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(listAlertRules).mockResolvedValue({ rules: [], total: 0 } as never)
  })

  it('divides the ledger by the three statuses an event can be in, never by critical', async () => {
    vi.mocked(listAlertEvents).mockResolvedValue(events({ open: 5, snoozed: 2, resolved: 3, open_critical: 2 }, 10) as never)
    renderWithProviders(<AlertsPage />, { locale: 'en' })

    const ring = await screen.findByTestId('alerts-ring')
    expect(ring).toHaveTextContent('30%')
    const parts = within(ring).getAllByRole('listitem').map((li) => li.textContent)
    expect(parts).toEqual(['Closed3', 'Open5', 'Snoozed2'])
    expect(ring).not.toHaveTextContent('Critical')
    expect(screen.getByTestId('alert-summary-critical')).toHaveTextContent('2')
  })

  it('draws no ring for an empty ledger rather than an empty circle', async () => {
    vi.mocked(listAlertEvents).mockResolvedValue(events({ open: 0, snoozed: 0, resolved: 0, open_critical: 0 }, 0) as never)
    renderWithProviders(<AlertsPage />, { locale: 'en' })

    await screen.findByTestId('alert-ledger-empty')
    expect(screen.queryByTestId('alerts-ring')).toBeNull()
    expect(screen.queryByTestId('alert-mix-bar')).toBeNull()
  })
})
