import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { StoresPanel } from './StoresPanel'
import type { StoreProvider, StoreRow } from './api'
import { renderWithProviders, signInWith, signOut } from '@/test/utils'

vi.mock('./api', () => ({
  listStoreProviders: vi.fn(),
  startStoreOAuth: vi.fn(),
  syncStore: vi.fn(),
  assignStore: vi.fn(),
}))

import { assignStore, listStoreProviders, startStoreOAuth, syncStore } from './api'

function store(over: Partial<StoreRow> = {}): StoreRow {
  return {
    id: 's1', external_id: 'store-9', name: 'متجر تجريبي', project_id: 'p1', project_name: 'Project 1', domain: 'demo.salla.sa', currency: 'SAR',
    last_synced_at: null, counts: { products: 12, orders: 3401, abandoned_carts: 7 }, last_run: null,
    ...over,
  }
}

function provider(over: Partial<StoreProvider> = {}): StoreProvider {
  return {
    key: 'salla', label: 'Salla', state: 'disconnected', connection_error: null, token_expires_at: null, stores: [], supports_abandoned_carts: true,
    ...over,
  }
}

/**
 * INTEG-PROJECT-LINK-STORES-GA4-001 — the panel is the project's own stores and nothing else. The older
 * connect step — a «belongs to client» dropdown, a connect button, a project dropdown per store — is gone:
 * a store is linked from the project's journey.
 */
describe('StoresPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    signInWith(['integrations.view', 'integrations.connect'])
  })
  afterEach(() => signOut())

  it('asks for the one project it is given and never for the whole workspace', async () => {
    vi.mocked(listStoreProviders).mockResolvedValue([provider({ state: 'connected', stores: [store()] })])

    renderWithProviders(<StoresPanel projectId="p1" />, { locale: 'ar' })

    expect(await screen.findByTestId('store-s1')).toHaveTextContent('متجر تجريبي')
    expect(listStoreProviders).toHaveBeenCalledTimes(1)
    expect(listStoreProviders).toHaveBeenCalledWith('p1')
  })

  it('draws nothing at all when the project reads no store: the platform row carries «ربط»', async () => {
    vi.mocked(listStoreProviders).mockResolvedValue([provider(), provider({ key: 'zid', label: 'Zid', state: 'awaiting_credentials' })])

    const { container } = renderWithProviders(<StoresPanel projectId="p1" />, { locale: 'ar' })

    await waitFor(() => expect(listStoreProviders).toHaveBeenCalled())
    await waitFor(() => expect(container.querySelector('.animate-pulse')).toBeNull())
    expect(screen.queryByTestId('stores-panel')).not.toBeInTheDocument()
    expect(container.innerHTML).not.toContain('client_secret')
  })

  it('has no connect step: no client dropdown, no project dropdown, no connect button', async () => {
    vi.mocked(listStoreProviders).mockResolvedValue([provider({ state: 'connected', stores: [store()] })])

    renderWithProviders(<StoresPanel projectId="p1" />, { locale: 'ar' })
    await screen.findByTestId('store-s1')

    expect(screen.queryByTestId('store-client-workspace')).not.toBeInTheDocument()
    expect(screen.queryByTestId('store-project-s1')).not.toBeInTheDocument()
    expect(screen.queryByTestId('connect-store-salla')).not.toBeInTheDocument()
    expect(document.querySelectorAll('select')).toHaveLength(0)
    expect(screen.queryByText('المتجر يخصّ العميل')).not.toBeInTheDocument()
    expect(startStoreOAuth).not.toHaveBeenCalled()
    expect(assignStore).not.toHaveBeenCalled()
  })

  it('shows the store’s figures in Latin digits and its own currency as a chip', async () => {
    vi.mocked(listStoreProviders).mockResolvedValue([provider({ state: 'connected', stores: [store()] })])

    renderWithProviders(<StoresPanel projectId="p1" />, { locale: 'ar' })

    const card = await screen.findByTestId('store-s1')
    expect(card).toHaveAttribute('data-source-row', 'true')
    expect(card).toHaveClass('rounded-xl', 'hover:bg-surface-hover')
    expect(card).toHaveTextContent('3,401')
    expect(card.textContent ?? '').not.toMatch(/[٠-٩]/)
    expect(screen.getByTestId('store-currency-s1')).toHaveTextContent('SAR')
  })

  it('states an unknown currency as unknown and never assumes one', async () => {
    vi.mocked(listStoreProviders).mockResolvedValue([provider({ state: 'connected', stores: [store({ currency: null })] })])

    renderWithProviders(<StoresPanel projectId="p1" />, { locale: 'ar' })

    const chip = await screen.findByTestId('store-currency-s1')
    expect(chip).toHaveTextContent('?')
    expect(chip).not.toHaveTextContent(/SAR|ر\.س/)
    expect(chip).toHaveAttribute('title', 'العملة غير معروفة: المبالغ محجوبة')
  })

  it('says abandoned carts are not offered by Zid rather than showing a zero', async () => {
    vi.mocked(listStoreProviders).mockResolvedValue([
      provider({ key: 'zid', label: 'Zid', state: 'connected', supports_abandoned_carts: false, stores: [store({ id: 'z1', counts: { products: 1, orders: 2, abandoned_carts: 0 } })] }),
    ])

    renderWithProviders(<StoresPanel projectId="p1" />, { locale: 'ar' })

    expect(await screen.findByTestId('carts-unsupported')).toBeInTheDocument()
  })

  it('queues a read of one store', async () => {
    vi.mocked(listStoreProviders).mockResolvedValue([provider({ state: 'connected', stores: [store()] })])
    vi.mocked(syncStore).mockResolvedValue({ queued: 1, window_start: '2026-10-01' })

    renderWithProviders(<StoresPanel projectId="p1" />, { locale: 'ar' })
    fireEvent.click(await screen.findByTestId('store-sync-s1'))

    await waitFor(() => expect(vi.mocked(syncStore).mock.calls[0]?.[0]).toBe('s1'))
  })

  /*
   * STORE-AUTH-REVOKED-001 — Production 2026-12-09, a Zid store: the card printed Zid's raw 401 body in English under a green
   * «متصل», and «زامن» was refused every time.
   */
  it('says a withdrawn authorisation in Arabic, keeps the raw answer behind the details, and offers «إعادة الربط»', async () => {
    const raw = 'Zid no longer accepts this store\'s authorisation, so nothing was fetched. Reconnect the store to resume reading it. (Zid could not return store profile: HTTP 401: {"status":"error","message":{"description":"Unauthenticated"}})'
    const zid = provider({ key: 'zid', label: 'Zid', state: 'error', connection_error: raw, stores: [store({ last_run: { status: 'failed', records: 0, error: raw, finished_at: null } })] })
    vi.mocked(listStoreProviders).mockResolvedValue([zid])
    const onRelink = vi.fn()

    renderWithProviders(<StoresPanel projectId="p1" onRelink={onRelink} />, { locale: 'ar' })

    const note = await screen.findByTestId('store-lost-s1')
    expect(note).toHaveAttribute('data-category', 'authorisation_lost')
    expect(note.querySelector('p')?.textContent).toContain('أعِد الربط')
    expect(note.querySelector('p')?.textContent).not.toMatch(/HTTP|Unauthenticated|Zid/)
    expect(screen.getByTestId('store-lost-s1-raw')).toHaveTextContent('HTTP 401')
    expect(screen.queryByTestId('store-sync-s1')).not.toBeInTheDocument()
    expect(screen.queryByTestId('store-failed')).not.toBeInTheDocument()

    fireEvent.click(screen.getByTestId('store-relink-s1'))
    expect(onRelink).toHaveBeenCalledWith(zid)
    expect(syncStore).not.toHaveBeenCalled()
  })

  it('names an app removed from the store as removed, not as a broken connection', async () => {
    const raw = 'The app was uninstalled from the Zid store Test (app.market.application.uninstall), so its authorisation no longer works. Reconnect the store to resume reading it.'
    vi.mocked(listStoreProviders).mockResolvedValue([provider({ key: 'zid', label: 'Zid', state: 'error', connection_error: raw, stores: [store()] })])

    renderWithProviders(<StoresPanel projectId="p1" onRelink={() => {}} />, { locale: 'ar' })

    const note = await screen.findByTestId('store-lost-s1')
    expect(note).toHaveAttribute('data-category', 'app_uninstalled')
    expect(note.querySelector('p')?.textContent).toContain('حُذف تطبيق كامبينز هب')
  })

  it('says a failed read in Arabic and keeps the platform’s own words one press away', async () => {
    const raw = 'The authorisation reaches a different store than the one bound here, so nothing was fetched. Re-authorise this store, or bind the store the authorisation reaches.'
    vi.mocked(listStoreProviders).mockResolvedValue([
      provider({ key: 'zid', label: 'Zid', state: 'connected', stores: [store({ last_run: { status: 'failed', records: 0, error: raw, finished_at: null } })] }),
    ])

    renderWithProviders(<StoresPanel projectId="p1" />, { locale: 'ar' })

    const note = await screen.findByTestId('store-failed')
    expect(note).toHaveAttribute('data-category', 'other_store')
    expect(note.querySelector('p')?.textContent).toBe('هذا الربط يصل إلى متجر آخر غير هذا المتجر. أعِد الربط واختر هذا المتجر نفسه.')
    expect(screen.getByTestId('store-failed-raw')).toHaveTextContent('different store')
    expect(screen.getByTestId('store-sync-s1')).toBeInTheDocument()
  })

  it('shows why the last read failed, in the store’s own card', async () => {
    vi.mocked(listStoreProviders).mockResolvedValue([
      provider({ state: 'connected', stores: [store({ last_run: { status: 'failed', records: 0, error: 'The store refused the request.', finished_at: null } })] }),
    ])

    renderWithProviders(<StoresPanel projectId="p1" />, { locale: 'en' })

    expect(await screen.findByTestId('store-failed')).toHaveTextContent('The store refused the request.')
  })

  /*
   * STORE-RELINK-SYNC-001 — Production 2026-12-10: Zid reconnected from the card, the connection read «متصل», and both cards
   * still said «توقّفت المنصة عن قبول هذا التفويض. أعِد الربط» from the last failed run, beside a «زامن» button.
   */
  it('does not ask to reconnect a store whose connection was reconnected', async () => {
    const raw = 'Zid no longer accepts this store\'s authorisation, so nothing was fetched. Reconnect the store to resume reading it. (Zid could not return store profile: HTTP 401: Unauthenticated)'
    vi.mocked(listStoreProviders).mockResolvedValue([
      provider({ key: 'zid', label: 'Zid', state: 'connected', stores: [store({ last_run: { status: 'failed', records: 0, error: raw, finished_at: '2026-12-09T23:20:17+00:00' } })] }),
    ])

    renderWithProviders(<StoresPanel projectId="p1" onRelink={() => {}} />, { locale: 'ar' })

    expect(await screen.findByTestId('store-relinked-s1')).toHaveTextContent('أُعيد الربط. اضغط «زامن» لقراءة المتجر الآن.')
    expect(screen.queryByTestId('store-failed')).not.toBeInTheDocument()
    expect(screen.queryByText(/أعِد الربط/)).not.toBeInTheDocument()
    expect(screen.queryByTestId('store-relink-s1')).not.toBeInTheDocument()
    expect(screen.getByTestId('store-sync-s1')).toBeInTheDocument()
  })
})
