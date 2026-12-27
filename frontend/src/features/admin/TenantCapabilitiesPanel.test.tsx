import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { TenantCapabilitiesPanel } from './TenantCapabilitiesPanel'
import type { TenantCapability } from './api'
import { renderWithProviders } from '@/test/utils'

vi.mock('./api', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>)
  return { ...actual, fetchTenantCapabilities: vi.fn(), setTenantCapability: vi.fn() }
})

import { fetchTenantCapabilities, setTenantCapability } from './api'

const cap = (over: Partial<TenantCapability> = {}): TenantCapability => ({
  module: 'smart_links', label: { ar: 'الروابط الذكية', en: 'Smart links' }, entitled: true, enabled: true, reason: null, tenant_switch: null, ...over,
})

/** ADMIN-CONTROL-SAVE-001 — a feature is switched for one workspace by name, in pressed choices, with its reason on the row. */
describe('TenantCapabilitiesPanel', () => {
  beforeEach(() => vi.clearAllMocks())

  it('names each feature, switches it with a ready reason, and says when the reason is missing', async () => {
    vi.mocked(fetchTenantCapabilities).mockResolvedValue({ capabilities: [cap()] })
    vi.mocked(setTenantCapability).mockResolvedValue({ capabilities: [cap({ tenant_switch: false, enabled: false })] })
    renderWithProviders(<TenantCapabilitiesPanel tenantId="t-1" ar={false} />, { locale: 'en' })

    expect(await screen.findByTestId('tenant-feature-smart_links')).toHaveTextContent('Smart links')
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('tenant-feature-smart_links-off'))
    fireEvent.click(screen.getByTestId('feature-save'))
    expect(await screen.findByTestId('feature-reason-missing')).toBeInTheDocument()
    expect(setTenantCapability).not.toHaveBeenCalled()

    fireEvent.click(screen.getAllByTestId('feature-reason-ready')[1])
    fireEvent.click(screen.getByTestId('feature-save'))
    await waitFor(() => expect(setTenantCapability).toHaveBeenCalledWith('t-1', 'smart_links', false, 'Requested by the customer'))
    expect(await screen.findByTestId('tenant-feature-smart_links-off')).toHaveAttribute('aria-checked', 'true')
  })

  it('offers to give a feature outside the plan, saying so on the row', async () => {
    vi.mocked(fetchTenantCapabilities).mockResolvedValue({ capabilities: [cap({ module: 'link_in_bio', label: undefined, entitled: false, enabled: false })] })
    vi.mocked(setTenantCapability).mockResolvedValue({ capabilities: [cap({ module: 'link_in_bio', entitled: true, enabled: true, tenant_switch: true })] })
    renderWithProviders(<TenantCapabilitiesPanel tenantId="t-1" ar={false} />, { locale: 'en' })

    expect(await screen.findByTestId('tenant-feature-link_in_bio')).toHaveTextContent('outside the plan')
    fireEvent.click(screen.getByTestId('tenant-feature-link_in_bio-on'))
    fireEvent.click(screen.getAllByTestId('feature-reason-ready')[0])
    fireEvent.click(screen.getByTestId('feature-save'))
    await waitFor(() => expect(setTenantCapability).toHaveBeenCalledWith('t-1', 'link_in_bio', true, 'Upgrade agreed with the customer'))
  })
})
