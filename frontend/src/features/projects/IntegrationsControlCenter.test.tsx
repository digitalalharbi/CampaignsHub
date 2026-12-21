import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { IntegrationsControlCenter } from './IntegrationsControlCenter'
import { renderWithProviders, signInWith } from '@/test/utils'

vi.mock('@/lib/api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api/client')>()),
  getData: vi.fn(),
  postData: vi.fn(),
}))
import { getData, postData } from '@/lib/api/client'

const acct = (over: Record<string, unknown>) => ({
  id: 'a1', provider: 'meta', account_type: 'ad_account', name: 'Main', external_id: '123', parent_name: null,
  currency: 'SAR', health: 'healthy', last_synced_at: new Date(Date.now() - 5 * 60_000).toISOString(), ...over,
})
const platform = (key: string, accounts: unknown[], status = 'connected') => ({
  key, label_ar: key, label_en: key, connector_label: null, status: 'ready', has_credentials: true, capabilities: [],
  connections: [{ id: 'c-' + key, name: key, status, last_health_check_at: null, last_successful_sync_at: null, last_error: null }],
  accounts, discovered_campaigns: 4, linked_campaigns: 2, last_sync: null,
})

function serve(accounts: unknown[], platforms: unknown[]) {
  vi.mocked(getData).mockImplementation((path: string) => {
    if (path.endsWith('/integrations/platforms')) return Promise.resolve({ platforms, accounts, summary: {} } as never)
    if (path.startsWith('/integrations/hub')) {
      return Promise.resolve({ connections: [], connectable: [
        { key: 'meta', label: 'Meta', label_ar: 'ميتا', kind: 'advertising', has_parent: true, auth: 'oauth' },
        { key: 'tiktok', label: 'TikTok', label_ar: 'تيك توك', kind: 'advertising', has_parent: true, auth: 'oauth' },
        { key: 'salla', label: 'Salla', label_ar: 'سلة', kind: 'commerce', has_parent: false, auth: 'oauth' },
      ] } as never)
    }
    return Promise.resolve([] as never)
  })
}

describe('the integrations control centre', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    signInWith(['integrations.connect'])
  })

  it('puts a revoked source first with a relink action, and offers only unlinked platforms as logos', async () => {
    serve(
      [acct({ id: 'a1', health: 'healthy' }), acct({ id: 'a2', name: 'Lost', provider: 'meta', health: 'revoked' })],
      [platform('meta', [{}, {}])],
    )
    const onLink = vi.fn()
    renderWithProviders(<IntegrationsControlCenter projectId="p1" mayLink onLink={onLink} />, { locale: 'en' })

    expect(await screen.findByTestId('integrations-issue')).toHaveTextContent('Lost')
    expect(screen.getByRole('button', { name: 'Relink' })).toBeInTheDocument()
    // Meta is linked, so it is not offered again as a new platform; TikTok and Salla are.
    expect(await screen.findByTestId('integrations-add-tiktok')).toBeInTheDocument()
    expect(screen.getByTestId('integrations-add-salla')).toBeInTheDocument()
    expect(screen.queryByTestId('integrations-add-meta')).toBeNull()

    fireEvent.click(screen.getByTestId('integrations-add-tiktok'))
    expect(onLink).toHaveBeenCalledWith(expect.objectContaining({ key: 'tiktok' }))
  })

  it('says nothing needs the person when every source is healthy, and opens a drawer on click', async () => {
    serve([acct({})], [platform('meta', [{}])])
    renderWithProviders(<IntegrationsControlCenter projectId="p1" mayLink onLink={vi.fn()} />, { locale: 'en' })

    await screen.findByTestId('integrations-source-a1')
    expect(screen.queryByTestId('integrations-issues')).toBeNull()

    fireEvent.click(screen.getByTestId('integration-network-source-a1'))
    expect(await screen.findByTestId('integrations-drawer')).toHaveTextContent('2 linked of 4 discovered')
  })

  it('claims only that a sync was queued, never that it worked', async () => {
    serve([acct({})], [platform('meta', [{}])])
    vi.mocked(postData).mockResolvedValue({ queued: true, will_fetch: true } as never)
    renderWithProviders(<IntegrationsControlCenter projectId="p1" mayLink onLink={vi.fn()} />, { locale: 'en' })

    fireEvent.click(await screen.findByTestId('platform-sync'))
    expect(await screen.findByTestId('integrations-sync-note')).toHaveTextContent('queued')
    expect(screen.getByTestId('integrations-sync-note')).not.toHaveTextContent(/succeeded|synced successfully/i)
  })

  it('filters the linked source list without changing the project network or available operations', async () => {
    serve([acct({}), acct({ id: 'shop', provider: 'salla', account_type: 'store', name: 'Store', health: 'revoked' })], [platform('meta', [{}]), platform('salla', [{}])])
    renderWithProviders(<IntegrationsControlCenter projectId="p1" mayLink onLink={vi.fn()} />, { locale: 'en' })
    const storeRow = await screen.findByTestId('integrations-source-shop')
    expect(storeRow).toHaveAttribute('data-source-row', 'true')
    expect(screen.getByTestId('integrations-source-a1')).toHaveAttribute('data-source-row', 'true')
    expect(screen.getByTestId('integration-network-attention')).toHaveTextContent('1')
    fireEvent.click(screen.getByTestId('project-source-filter-store'))
    expect(screen.queryByTestId('integrations-source-a1')).toBeNull()
    expect(screen.getByTestId('integrations-source-shop')).toBeInTheDocument()
    expect(screen.getByTestId('integration-network-source-a1')).toBeInTheDocument()
    fireEvent.change(screen.getByTestId('project-source-search'), { target: { value: 'absent' } })
    expect(screen.queryByTestId('integrations-source-shop')).toBeNull()
  })

  it('shows no link buttons to someone who may not link', async () => {
    signInWith([])
    serve([acct({})], [platform('meta', [{}])])
    renderWithProviders(<IntegrationsControlCenter projectId="p1" mayLink={false} onLink={vi.fn()} />, { locale: 'en' })

    await screen.findByTestId('integrations-source-a1')
    expect(screen.queryByTestId('integrations-add')).toBeNull()
    expect(screen.queryByTestId('platform-sync')).toBeNull()
  })
})
