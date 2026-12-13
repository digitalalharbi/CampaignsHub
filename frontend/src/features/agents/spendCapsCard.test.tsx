import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { SpendCapsCard } from './SpendCapsCard'
import type { SpendCapsState } from './api'
import { renderWithProviders, signInWith, signOut } from '@/test/utils'

vi.mock('./api', () => ({ getSpendCaps: vi.fn(), setSpendCap: vi.fn(), liftSpendCap: vi.fn() }))
import { getSpendCaps, liftSpendCap, setSpendCap } from './api'

const EMPTY: SpendCapsState = { caps: [], scopes: ['project', 'platform', 'account', 'campaign'], kinds: ['daily', 'lifetime'] }
const CAP = { id: 'c1', scope: 'platform' as const, kind: 'daily' as const, provider: 'meta', external_account_id: null, target_external_id: null, amount: '500', currency: 'SAR', used: 450, note: null }

describe('the spend caps card', () => {
  beforeEach(() => { vi.clearAllMocks(); signInWith(['ai.view', 'ai.manage']); vi.mocked(getSpendCaps).mockResolvedValue(EMPTY) })
  afterEach(() => signOut())

  it('lists an active cap with what it uses now', async () => {
    vi.mocked(getSpendCaps).mockResolvedValue({ ...EMPTY, caps: [CAP] })
    renderWithProviders(<SpendCapsCard projectId="proj" ar={false} />, { locale: 'en' })
    const row = await screen.findByTestId('spend-cap-c1')
    expect(row).toHaveTextContent(/450 \/ 500/)
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '90')
  })

  it('will not set a cap without a positive amount, and sends exactly what was chosen', async () => {
    vi.mocked(setSpendCap).mockResolvedValue({ ...EMPTY, caps: [CAP] })
    renderWithProviders(<SpendCapsCard projectId="proj" ar={false} />, { locale: 'en' })
    const save = await screen.findByTestId('cap-save')
    expect(save).toBeDisabled()
    fireEvent.click(screen.getByTestId('cap-scope-platform'))
    fireEvent.click(screen.getByTestId('cap-provider-tiktok'))
    fireEvent.click(screen.getByTestId('cap-kind-lifetime'))
    fireEvent.click(screen.getByTestId('cap-currency-USD'))
    fireEvent.change(screen.getByTestId('cap-amount'), { target: { value: '1200' } })
    expect(save).toBeEnabled()
    fireEvent.click(save)
    await waitFor(() => expect(setSpendCap).toHaveBeenCalledWith('proj', { scope: 'platform', kind: 'lifetime', amount: 1200, currency: 'USD', provider: 'tiktok' }))
    expect(await screen.findByTestId('spend-cap-c1')).toBeInTheDocument()
  })

  it('lifts a cap', async () => {
    vi.mocked(getSpendCaps).mockResolvedValue({ ...EMPTY, caps: [CAP] })
    vi.mocked(liftSpendCap).mockResolvedValue(EMPTY)
    renderWithProviders(<SpendCapsCard projectId="proj" ar={false} />, { locale: 'en' })
    fireEvent.click(await screen.findByTestId('spend-cap-lift-c1'))
    await waitFor(() => expect(liftSpendCap).toHaveBeenCalledWith('proj', 'c1'))
    await waitFor(() => expect(screen.queryByTestId('spend-cap-c1')).not.toBeInTheDocument())
  })

  it('shows the caps but no form or lift to someone who may not manage', async () => {
    signOut(); signInWith(['ai.view'])
    vi.mocked(getSpendCaps).mockResolvedValue({ ...EMPTY, caps: [CAP] })
    renderWithProviders(<SpendCapsCard projectId="proj" ar={false} />, { locale: 'en' })
    expect(await screen.findByTestId('spend-cap-c1')).toBeInTheDocument()
    expect(screen.queryByTestId('spend-caps-form')).not.toBeInTheDocument()
    expect(screen.queryByTestId('spend-cap-lift-c1')).not.toBeInTheDocument()
  })

  it('draws what the approved budget can still carry, and says so plainly when there is nothing to measure against', async () => {
    vi.mocked(getSpendCaps).mockResolvedValue({ ...EMPTY, budget_guard: { state: 'ok', currency: 'SAR', remaining: 1000, safety_reserve: 50, committed: 100, unrecorded: 100, available: 750 } })
    renderWithProviders(<SpendCapsCard projectId="proj" ar={false} />, { locale: 'en' })
    expect(await screen.findByTestId('budget-guard-available')).toHaveTextContent('750')
    expect(screen.getByTestId('budget-guard-reserve')).toHaveTextContent('50')
  })

  it('names a missing budget instead of drawing zeros', async () => {
    vi.mocked(getSpendCaps).mockResolvedValue({ ...EMPTY, budget_guard: { state: 'no_ceiling', reason: 'no_budget' } })
    renderWithProviders(<SpendCapsCard projectId="proj" ar={false} />, { locale: 'en' })
    expect(await screen.findByTestId('budget-guard-none')).toBeInTheDocument()
    expect(screen.queryByTestId('budget-guard-available')).not.toBeInTheDocument()
  })
})
