import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { BrandingCenterPage } from './BrandingCenterPage'
import { renderWithProviders, signInWith, signOut } from '@/test/utils'

vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./api')>()),
  getBrandingSettings: vi.fn(),
  saveBrandingSettings: vi.fn(),
}))
vi.mock('./LogoUploader', () => ({
  useLogoState: (endpoint: string) => ({ data: { own: false, effective_source: null, url: endpoint === '/branding/logo' ? 'https://example.test/agency.png' : null, mime: null, bytes: null } }),
  LogoUploader: ({ endpoint, canEdit, testId }: { endpoint: string; canEdit: boolean; testId: string }) => <div data-testid={testId} data-endpoint={endpoint} data-can-edit={canEdit ? 'true' : 'false'} />,
}))
vi.mock('@/features/clients/api', () => ({ listClients: () => Promise.resolve({ data: [{ id: 'c1', name: 'Acme' }, { id: 'c2', name: 'Beta' }] }) }))
vi.mock('@/features/projects/api', () => ({ listProjects: () => Promise.resolve([{ id: 'p1', name: 'Store' }]) }))

import { getBrandingSettings, saveBrandingSettings } from './api'

/** BRANDING-EFFECTIVE-001 — only what a reader meets: one logo per layer, the portal colour, a live preview; chips, no list box. */
describe('BrandingCenterPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getBrandingSettings).mockResolvedValue({ scope: 'tenant', scope_id: null, colors: { primary: '#0EA5E9', accent: '#123456' }, fonts: { heading: 'Plex' }, white_label: true })
    vi.mocked(saveBrandingSettings).mockImplementation(async (i) => ({ scope: i.scope, scope_id: i.scopeId ?? null, colors: i.colors ?? null, fonts: i.fonts ?? null, white_label: i.white_label ?? false }))
  })
  afterEach(() => signOut())

  it('blocks the whole page without branding.view', () => {
    signInWith([])
    renderWithProviders(<BrandingCenterPage />)
    expect(screen.getByTestId('branding-no-permission')).toBeInTheDocument()
  })

  it('the agency layer: one logo said where it appears, the portal colour, a preview in both themes — and nothing no surface reads', async () => {
    signInWith(['branding.view', 'branding.manage'])
    renderWithProviders(<BrandingCenterPage />, { locale: 'ar' })

    expect(screen.getByTestId('branding-logo')).toHaveAttribute('data-endpoint', '/branding/logo')
    expect(screen.getByTestId('branding-logo-where')).toHaveTextContent('روابط العملاء')
    expect(await screen.findByTestId('branding-swatch-0EA5E9')).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByTestId('branding-preview-light')).toBeInTheDocument()
    expect(screen.getByTestId('branding-preview-dark')).toBeInTheDocument()
    // The six-kind grid, the fonts and the white-label switch were read by no surface: not offered.
    expect(screen.queryByText(/أيقونة المتصفّح|ترويسة البريد|العلامة البيضاء|الخطوط/)).toBeNull()
    expect(document.querySelector('select')).toBeNull()
  })

  it('a swatch saves the colour and keeps the stored fonts and white-label preference', async () => {
    signInWith(['branding.view', 'branding.manage'])
    renderWithProviders(<BrandingCenterPage />, { locale: 'ar' })

    fireEvent.click(await screen.findByTestId('branding-swatch-F43F5E'))
    await waitFor(() => expect(saveBrandingSettings).toHaveBeenCalledWith({
      scope: 'tenant', scopeId: null, colors: { primary: '#F43F5E', accent: '#123456' }, fonts: { heading: 'Plex' }, white_label: true,
    }))
  })

  it('a client is picked from chips; its logo is its own layer and it carries a portal colour; a project has no colour', async () => {
    signInWith(['branding.view', 'branding.manage'])
    renderWithProviders(<BrandingCenterPage />, { locale: 'ar' })

    fireEvent.click(screen.getByTestId('branding-scope-client'))
    expect(screen.queryByTestId('branding-logo')).toBeNull()
    fireEvent.click(await screen.findByTestId('branding-target-c1'))
    expect(screen.getByTestId('branding-logo')).toHaveAttribute('data-endpoint', '/app/clients/c1/logo')
    await waitFor(() => expect(getBrandingSettings).toHaveBeenCalledWith({ scope: 'client', scopeId: 'c1' }))
    expect(screen.getByTestId('branding-target-change')).toHaveTextContent('Acme')

    fireEvent.click(screen.getByTestId('branding-scope-project'))
    fireEvent.click(await screen.findByTestId('branding-target-p1'))
    expect(screen.getByTestId('branding-logo')).toHaveAttribute('data-endpoint', '/projects/p1/logo')
    expect(screen.queryByTestId('branding-colour-card')).toBeNull()
  })

  it('without branding.manage the controls read only', async () => {
    signInWith(['branding.view'])
    renderWithProviders(<BrandingCenterPage />, { locale: 'ar' })
    expect(screen.getByTestId('branding-logo')).toHaveAttribute('data-can-edit', 'false')
    expect(await screen.findByTestId('branding-swatch-10B981')).toBeDisabled()
  })
})
