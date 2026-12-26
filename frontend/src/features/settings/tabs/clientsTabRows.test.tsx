import { describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import { ClientsTab } from './ClientsTab'

vi.mock('@/features/settings/api', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  useClients: vi.fn(),
  useClientActions: vi.fn(() => ({ create: {}, update: {}, archive: {} })),
}))

import { useClients } from '@/features/settings/api'

/**
 * SETTINGS-CLIENTS-ROW-FILL-001 — read on Production 2026-12-25 23:05 Riyadh: nine clients in two columns left the ninth beside
 * an empty cell. An odd last client takes the whole row, so no row is half empty.
 */
describe('the clients list in settings', () => {
  it('lets an odd last client fill its row and keeps every row inside its column', async () => {
    const rows = ['أ', 'ب', 'ج'].map((n, i) => ({ id: `c${i}`, name: n, mode: 'managed', projects_count: 1 }))
    vi.mocked(useClients).mockReturnValue({ data: rows, isLoading: false, isError: false, error: null } as never)
    renderWithProviders(<ClientsTab />, { locale: 'ar', route: '/agency/settings/workspace?tab=clients' })

    const list = await screen.findByTestId('settings-clients-list')
    expect(list.className).toContain('md:[&>li:last-child:nth-child(odd)]:col-span-2')
    expect(list.className).toContain('[&>li]:min-w-0')
    expect(list.querySelectorAll('li')).toHaveLength(3)
  })
})
