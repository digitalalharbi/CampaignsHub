import { fireEvent, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { IntegrationAudit } from './IntegrationAudit'
import { renderWithProviders } from '@/test/utils'

vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./api')>()),
  fetchIntegrationAudit: vi.fn().mockResolvedValue({ entries: [], meta: { total: 0, current_page: 1, last_page: 1 } }),
}))

describe('the scoped source audit', () => {
  it('uses the same source health as the map, including store errors rather than only ad authorisations', () => {
    const onOpenSource = vi.fn()
    renderWithProviders(<IntegrationAudit connections={[]} projectId="project-one" onOpen={vi.fn()} onManage={vi.fn()} onReauthorise={vi.fn()} onOpenSource={onOpenSource}
      networkSources={[
        { id: 'store:one', provider: 'salla', name: 'Store A', needsAction: true },
        { id: 'measurement:two', provider: 'ga4', name: 'Site A', needsAction: false },
      ]} />, { locale: 'en' })
    const distribution = screen.getByTestId('audit-distribution')
    expect(within(distribution).getAllByText('1')).toHaveLength(2)
    expect(screen.queryByTestId('audit-attention-empty')).not.toBeInTheDocument()
    const row = screen.getByTestId('audit-source-store:one')
    expect(row).toHaveTextContent('Store A')
    fireEvent.click(within(row).getByRole('button', { name: 'Open the source' }))
    expect(onOpenSource).toHaveBeenCalledWith('store:one')
    expect(screen.queryByTestId('audit-source-measurement:two')).not.toBeInTheDocument()
  })

  it('does not claim that all sources are healthy when a read failed', () => {
    renderWithProviders(<IntegrationAudit connections={[]} projectId="project-one" incomplete networkSources={[]} onOpen={vi.fn()} onManage={vi.fn()} onReauthorise={vi.fn()} />, { locale: 'en' })
    expect(screen.getByTestId('audit-attention-empty')).toHaveTextContent('Some sources could not be checked')
  })
})
