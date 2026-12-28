import { describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import { IntegrationsTab, PermissionsTab, StatusTab } from './PlatformOpsTabs'
import { renderWithProviders } from '@/test/utils'

vi.mock('./MetaDiagnosisPanel', () => ({ MetaDiagnosisPanel: () => null }))
vi.mock('./api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./api')>()
  return {
    ...actual,
    fetchPermissions: vi.fn().mockResolvedValue({
      total: 3, roles: 11, editable: false, note: '',
      groups: [
        { group: 'alerts', permissions: [{ id: '1', key: 'alerts.manage', description: null, granted_by_roles: 4 }, { id: '2', key: 'alerts.view', description: null, granted_by_roles: 0 }] },
        { group: 'leads', permissions: [{ id: '3', key: 'leads.pii.view', description: null, granted_by_roles: 2 }] },
      ],
    }),
    fetchIntegrations: vi.fn().mockResolvedValue({
      note: '', providers: [{ provider: 'meta', tenants: 3, by_status: { connected: 15, revoked: 3 } }],
    }),
    fetchStatus: vi.fn().mockResolvedValue({
      backend: { state: 'running' }, database: { state: 'running' }, redis: { state: 'running' },
      queue_worker: { state: 'stopped' }, scheduler: { state: 'degraded' }, storage: { state: 'running' },
      last_migration: '2026_12_26_200000_add_pages_to_roles', branch: null, commit: null,
    }),
  }
})

/** ADMIN-PERMISSIONS-WORDS-001, ADMIN-SETTINGS-BOARDS-001 — codes said in words, the code one hover away. */
describe('the console read surfaces', () => {
  it('names each permission as a verb and an area, and counts the ones no role grants', async () => {
    renderWithProviders(<PermissionsTab />, { locale: 'ar' })

    expect(await screen.findByTestId('permission-alerts.manage')).toHaveTextContent('إدارة التنبيهات')
    expect(screen.getByTestId('permission-alerts.manage')).toHaveAttribute('title', 'alerts.manage')
    expect(screen.getByTestId('permission-leads.pii.view')).toHaveTextContent('عرض بيانات التواصل')
    expect(screen.getByTestId('permissions-group-alerts')).toHaveTextContent('التنبيهات')
    expect(screen.getByTestId('permissions-unused')).toHaveTextContent('1')
    screen.getByTestId('permissions-filter-unused').click()
    expect(await screen.findByTestId('permission-alerts.view')).toBeInTheDocument()
    expect(screen.queryByTestId('permission-alerts.manage')).not.toBeInTheDocument()
  })

  it('names each provider and each connection state in words', async () => {
    renderWithProviders(<IntegrationsTab />, { locale: 'ar' })

    const meta = await screen.findByTestId('provider-meta')
    expect(meta).toHaveTextContent('ميتا')
    expect(screen.getByTestId('provider-meta-connected')).toHaveTextContent('متصل')
    expect(screen.getByTestId('provider-meta-revoked')).toHaveTextContent('الربط ملغى')
    expect(meta).not.toHaveTextContent('connected')
    expect(screen.getByTestId('integrations-attention')).toHaveTextContent('3')
  })

  it('says each service state in words and the last database update as a date', async () => {
    renderWithProviders(<StatusTab />, { locale: 'ar' })

    expect(await screen.findByTestId('status-queue_worker')).toHaveTextContent('متوقف')
    expect(screen.getByTestId('status-scheduler')).toHaveTextContent('متأخر')
    expect(screen.getByTestId('status-headline')).toHaveAttribute('data-state', 'attention')
    expect(screen.getByTestId('status-facts')).toHaveTextContent('2026')
    expect(screen.getByTestId('status-facts')).not.toHaveTextContent('add_pages_to_roles')
    expect(screen.getByTestId('status-list')).not.toHaveTextContent('running')
  })
})
