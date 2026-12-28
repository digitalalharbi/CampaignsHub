import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { UsageMetersPage } from './UsageMetersPage'
import { TenantCreditsPanel } from './TenantCreditsPanel'
import { renderWithProviders } from '@/test/utils'
import type { AdminUsageMeter } from './api'

vi.mock('./api', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>)
  return { ...actual, fetchUsageMeters: vi.fn(), updateUsageMeter: vi.fn(), fetchPlans: vi.fn().mockResolvedValue({ plans: [] }), fetchWorkspaceCredits: vi.fn(), adjustWorkspaceCredits: vi.fn() }
})

import { adjustWorkspaceCredits, fetchUsageMeters, fetchWorkspaceCredits, updateUsageMeter } from './api'

const meter = (over: Partial<AdminUsageMeter>): AdminUsageMeter => ({
  code: 'sms_verifications', name: 'SMS verification codes', name_ar: 'رموز التحقق عبر SMS', unit: 'message', funded_by: 'platform',
  unit_cost: null, currency: 'SAR', charges_credits: false, charges: false, included_per_plan: {}, is_active: true, ...over,
})

/** PRICING-USAGE-CREDITS-001 — the own-key meter offers no cost or charging; a platform meter saves cost, charging and allowances. */
describe('UsageMetersPage', () => {
  beforeEach(() => vi.clearAllMocks())

  it('never offers charging on the customer’s own key, and saves a platform meter with its reason', async () => {
    vi.mocked(fetchUsageMeters).mockResolvedValue({ meters: [
      meter({ code: 'ai_tokens_own_key', name: 'AI tokens on your own key', funded_by: 'customer', unit: 'token' }),
      meter({}),
    ] })
    vi.mocked(updateUsageMeter).mockResolvedValue({ meter: meter({ unit_cost: '0.25', charges_credits: true, charges: true }) })
    renderWithProviders(<UsageMetersPage />, { locale: 'en' })

    expect(await screen.findByTestId('admin-meter-ai_tokens_own_key')).toHaveTextContent(/never charged/i)
    expect(screen.queryByTestId('admin-meter-cost-ai_tokens_own_key')).not.toBeInTheDocument()
    expect(screen.queryByTestId('admin-meter-charges-ai_tokens_own_key')).not.toBeInTheDocument()
    expect(screen.getByTestId('admin-meter-state-sms_verifications')).toHaveTextContent('Recorded only')

    fireEvent.change(screen.getByTestId('admin-meter-cost-sms_verifications'), { target: { value: '0.25' } })
    fireEvent.click(screen.getByTestId('admin-meter-charges-sms_verifications'))
    fireEvent.change(screen.getByTestId('admin-meter-included-sms_verifications-team'), { target: { value: '100' } })
    fireEvent.click(screen.getByTestId('admin-meter-save-sms_verifications'))
    expect(screen.getByTestId('admin-meter-reason-sms_verifications-pick-missing')).toBeInTheDocument()
    expect(updateUsageMeter).not.toHaveBeenCalled()
    fireEvent.change(screen.getByTestId('admin-meter-reason-sms_verifications'), { target: { value: 'Twilio KSA rate' } })
    fireEvent.click(screen.getByTestId('admin-meter-save-sms_verifications'))

    await waitFor(() => expect(updateUsageMeter).toHaveBeenCalledWith('sms_verifications', {
      unit_cost: 0.25, charges_credits: true, included_per_plan: { solo: null, team: 100, agency_2026: null }, reason: 'Twilio KSA rate',
    }))
  })

  it('keeps a reason chosen while the last save was still coming back (ADMIN-SAVE-RACE-001)', async () => {
    vi.mocked(fetchUsageMeters).mockResolvedValue({ meters: [meter({})] })
    let answer: (v: { meter: AdminUsageMeter }) => void = () => {}
    vi.mocked(updateUsageMeter).mockImplementationOnce(() => new Promise((r) => { answer = r }))
    renderWithProviders(<UsageMetersPage />, { locale: 'en' })

    fireEvent.change(await screen.findByTestId('admin-meter-included-sms_verifications-team'), { target: { value: '333' } })
    fireEvent.change(screen.getByTestId('admin-meter-reason-sms_verifications'), { target: { value: 'first reason' } })
    fireEvent.click(screen.getByTestId('admin-meter-save-sms_verifications'))
    await waitFor(() => expect(updateUsageMeter).toHaveBeenCalledTimes(1))

    fireEvent.change(screen.getByTestId('admin-meter-reason-sms_verifications'), { target: { value: 'second reason' } })
    answer({ meter: meter({ included_per_plan: { team: 333 } }) })

    // The save's own answer has landed once the list is read again.
    await waitFor(() => expect(fetchUsageMeters).toHaveBeenCalledTimes(2))
    expect(screen.getByTestId('admin-meter-reason-sms_verifications')).toHaveValue('second reason')
  })

  it('adjusts a workspace balance once per form, with a reason', async () => {
    vi.mocked(fetchWorkspaceCredits).mockResolvedValue({ balance: '20.00', currency: 'SAR', meters: [
      { code: 'ai_tokens_own_key', name: 'AI tokens on your own key', name_ar: 'x', used: 1200, included: null, cost: '0.00', credits_charged: '0.00', uncovered: '0.00', funded_by: 'customer' },
    ], transactions: [{ id: 1, kind: 'grant', amount: '20.00', balance_after: '20.00', reason: 'Launch goodwill', actor_id: 1, at: '2026-11-01T10:00:00Z' }] })
    vi.mocked(adjustWorkspaceCredits).mockResolvedValue({ balance: '30.00', transaction_id: 2 })
    renderWithProviders(<TenantCreditsPanel tenantId="t1" ar={false} />, { locale: 'en' })

    expect(await screen.findByTestId('tenant-credits-balance')).toHaveTextContent('20.00 SAR')
    expect(screen.getByTestId('tenant-credits-meter-ai_tokens_own_key')).toHaveTextContent(/customer's key/i)
    fireEvent.change(screen.getByTestId('tenant-credits-amount'), { target: { value: '10' } })
    fireEvent.click(screen.getByTestId('tenant-credits-submit'))
    expect(screen.getByTestId('tenant-credits-reason-pick-missing')).toBeInTheDocument()
    expect(adjustWorkspaceCredits).not.toHaveBeenCalled()
    fireEvent.change(screen.getByTestId('tenant-credits-reason'), { target: { value: 'Support goodwill' } })
    fireEvent.click(screen.getByTestId('tenant-credits-submit'))

    await waitFor(() => expect(adjustWorkspaceCredits).toHaveBeenCalledTimes(1))
    const [tenant, amount, reason, key] = vi.mocked(adjustWorkspaceCredits).mock.calls[0]
    expect([tenant, amount, reason]).toEqual(['t1', 10, 'Support goodwill'])
    expect(key.length).toBeGreaterThanOrEqual(8)
  })
  /**
   * ADMIN-SAVE-RACE-001 — WebKit on CI (`admin-settings-save.spec.ts:107`): +12, then −12 typed before the +12 answer came
   * back. The −12 went out under the +12's key (the key changed only on the answer), so the server replayed +12 and the
   * balance stayed 12; and the late answer wiped the −12 the operator had typed.
   */
  it('sends a second adjustment typed before the first answer under its own key, and keeps it on screen', async () => {
    vi.mocked(fetchWorkspaceCredits).mockResolvedValue({ balance: '0.00', currency: 'SAR', meters: [], transactions: [] })
    let answer!: (v: { balance: string; transaction_id: number }) => void
    vi.mocked(adjustWorkspaceCredits).mockImplementationOnce(() => new Promise((r) => { answer = r }))
    vi.mocked(adjustWorkspaceCredits).mockResolvedValue({ balance: '0.00', transaction_id: 3 })
    renderWithProviders(<TenantCreditsPanel tenantId="t1" ar={false} />, { locale: 'en' })

    fireEvent.change(await screen.findByTestId('tenant-credits-amount'), { target: { value: '12' } })
    fireEvent.change(screen.getByTestId('tenant-credits-reason'), { target: { value: 'Goodwill credit' } })
    fireEvent.click(screen.getByTestId('tenant-credits-submit'))
    await waitFor(() => expect(adjustWorkspaceCredits).toHaveBeenCalledTimes(1))

    fireEvent.change(screen.getByTestId('tenant-credits-amount'), { target: { value: '-12' } })
    fireEvent.change(screen.getByTestId('tenant-credits-reason'), { target: { value: 'Correcting a charge' } })
    answer({ balance: '12.00', transaction_id: 2 })
    // The first answer has landed once the button is pressable again (it is held while a save is in flight).
    await waitFor(() => expect(screen.getByTestId('tenant-credits-submit')).toBeEnabled())
    expect(screen.getByTestId('tenant-credits-amount')).toHaveValue('-12')
    expect(screen.getByTestId('tenant-credits-reason')).toHaveValue('Correcting a charge')

    fireEvent.click(screen.getByTestId('tenant-credits-submit'))
    await waitFor(() => expect(adjustWorkspaceCredits).toHaveBeenCalledTimes(2))
    const [first, second] = vi.mocked(adjustWorkspaceCredits).mock.calls
    expect(second.slice(1, 3)).toEqual([-12, 'Correcting a charge'])
    expect(second[3]).not.toBe(first[3])
  })
})
