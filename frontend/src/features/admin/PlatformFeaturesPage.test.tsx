import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, within, waitFor } from '@testing-library/react'
import { PlatformFeaturesPage } from './PlatformFeaturesPage'
import { renderWithProviders, signOut } from '@/test/utils'
import { DialogHost } from '@/components/ui/DialogHost'

vi.mock('./api', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>)
  return { ...actual, fetchPlatformCapabilities: vi.fn(), setPlatformCapability: vi.fn(), fetchPlanCapabilities: vi.fn(), setPlanCapability: vi.fn() }
})

import { fetchPlanCapabilities, fetchPlatformCapabilities, setPlanCapability, setPlatformCapability } from './api'

const planData = {
  modules: [{ module: 'smart_links', default_entitled: true }, { module: 'influencer_intelligence', label: { ar: 'ذكاء المؤثرين', en: 'Influencer intelligence' }, default_entitled: false }],
  plans: [{ id: 'p1', code: 'growth', name: 'Growth', name_ar: null, is_active: true, workspaces: 3, modules: { influencer_intelligence: false } }],
}

/** SUPERADMIN-FEATURES-001 — a capability turned off for everyone, with a reason; an environment kill switch is not offered. */
describe('PlatformFeaturesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(fetchPlatformCapabilities).mockResolvedValue({ capabilities: [
      { module: 'smart_links', label: { ar: 'الروابط الذكية', en: 'Smart links' }, activation: 'default_on', platform_disabled: false, disabled_by_environment: false },
      { module: 'link_in_bio', activation: 'opt_in', platform_disabled: true, disabled_by_environment: true },
    ] })
    vi.mocked(setPlatformCapability).mockResolvedValue({ capabilities: [] })
    vi.mocked(fetchPlanCapabilities).mockResolvedValue(planData)
    vi.mocked(setPlanCapability).mockResolvedValue(planData)
  })
  afterEach(() => signOut())

  it('turns a capability off for everyone with the reason given', async () => {
    renderWithProviders(<><PlatformFeaturesPage /><DialogHost /></>, { locale: 'en' })

    fireEvent.click(await screen.findByTestId('feature-toggle-smart_links'))
    fireEvent.change(await screen.findByTestId('dialog-input'), { target: { value: 'Incident on the redirect service' } })
    fireEvent.click(screen.getByTestId('dialog-confirm'))

    await waitFor(() => expect(setPlatformCapability).toHaveBeenCalledWith('smart_links', true, 'Incident on the redirect service'))
  })

  it('names each feature in words, keeps its code beside the name, and counts what is on and off (ADMIN-FEATURES-002)', async () => {
    renderWithProviders(<PlatformFeaturesPage />, { locale: 'ar' })

    const row = await screen.findByTestId('feature-smart_links')
    expect(row).toHaveTextContent('الروابط الذكية')
    // ADMIN-PLAN-FEATURES-BOARD-001 — the code is one hover away, never printed under the name.
    expect(row).not.toHaveTextContent('smart_links')
    expect(within(row).getByTitle('smart_links')).toHaveTextContent('الروابط الذكية')
    expect(screen.getByTestId('features-on')).toHaveTextContent('1')
    expect(screen.getByTestId('features-off')).toHaveTextContent('1')
    expect(await screen.findByTestId('plan-modules')).toHaveTextContent('ذكاء المؤثرين')
  })

  it('does not offer to undo an environment kill switch', async () => {
    renderWithProviders(<PlatformFeaturesPage />, { locale: 'en' })

    expect(await screen.findByTestId('feature-toggle-link_in_bio')).toBeDisabled()
    expect(screen.getByTestId('feature-link_in_bio')).toHaveTextContent(/Switched off by the environment/)
  })

  it('includes a module in a plan after saying how many workspaces it reaches, and never offers a switch that changes nothing', async () => {
    renderWithProviders(<><PlatformFeaturesPage /><DialogHost /></>, { locale: 'en' })

    fireEvent.click(await screen.findByTestId('plan-module-growth-influencer_intelligence'))

    expect(await screen.findByTestId('dialog-body')).toHaveTextContent(/Affects 3 workspaces on Growth/)
    fireEvent.change(screen.getByTestId('dialog-input'), { target: { value: 'Growth now includes influencers' } })
    fireEvent.click(screen.getByTestId('dialog-confirm'))
    await waitFor(() => expect(setPlanCapability).toHaveBeenCalledWith('p1', 'influencer_intelligence', true, 'Growth now includes influencers'))
    expect(screen.queryByTestId('plan-module-growth-smart_links')).not.toBeInTheDocument()
    expect(screen.getByTestId('plan-modules')).toHaveTextContent('Everyone has it')
    // Said once as a chip, never repeated in every plan's column.
    expect(within(screen.getByTestId('plan-modules-everyone')).getByTitle('smart_links')).toBeInTheDocument()
    expect(screen.getByTestId('plan-module-growth-influencer_intelligence')).toHaveAccessibleName(/not in Growth — press to add/)
  })
})
