import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { MandateCard } from './MandateCard'
import type { MandateState } from './api'
import { renderWithProviders, signInWith, signOut } from '@/test/utils'

vi.mock('./api', () => ({ getMandate: vi.fn(), grantMandate: vi.fn(), revokeMandate: vi.fn() }))
import { getMandate, grantMandate, revokeMandate } from './api'

const exec = (state: 'enabled' | 'not_enabled' | 'no_write_adapter') => ({ provider: 'x', state, can_execute: state === 'enabled' })
const STATE: MandateState = {
  active: null,
  actions: ['pause', 'resume', 'set_daily_budget', 'rename', 'create_ad'],
  max_days: 90,
  execution: { meta: exec('enabled'), snapchat: exec('not_enabled'), linkedin: exec('no_write_adapter') },
}
const ACTIVE = { id: 'm1', actions: ['pause', 'set_daily_budget'], providers: ['meta'], granted_by: 'u1', granted_at: null, expires_at: '2026-12-30T10:00:00+00:00', max_ops_per_day: 50, used_today: 7, max_increase_percent: 20, note: null, continuous: true, continuous_every_days: 3 }

describe('the standing mandate card', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    signInWith(['ai.view', 'ai.manage', 'campaigns.pause', 'campaigns.budget.change'])
    vi.mocked(getMandate).mockResolvedValue(STATE)
  })
  afterEach(() => signOut())

  it('says which platforms will actually run, a mandate never making one executable', async () => {
    renderWithProviders(<MandateCard projectId="proj" ar />, { locale: 'ar' })
    expect(await screen.findByTestId('mandate-platform-meta')).toHaveTextContent('يُنفَّذ')
    expect(screen.getByTestId('mandate-platform-snapchat')).toHaveTextContent('غير مفعّل')
    expect(screen.getByTestId('mandate-platform-linkedin')).toHaveTextContent('بلا ربط كتابة')
  })

  it('offers only the actions the person could approve by hand, as chips', async () => {
    renderWithProviders(<MandateCard projectId="proj" ar={false} />, { locale: 'en' })
    expect(await screen.findByTestId('mandate-action-pause')).toBeInTheDocument()
    expect(screen.getByTestId('mandate-action-set_daily_budget')).toBeInTheDocument()
    // rename needs campaigns.update and create_ad needs campaigns.create — not held, so not offered
    expect(screen.queryByTestId('mandate-action-rename')).not.toBeInTheDocument()
    expect(screen.queryByTestId('mandate-action-create_ad')).not.toBeInTheDocument()
    expect(document.querySelector('select')).toBeNull()
  })

  it('cannot grant with nothing chosen, nor a self-balancing mandate without the daily budget', async () => {
    renderWithProviders(<MandateCard projectId="proj" ar={false} />, { locale: 'en' })
    const grant = await screen.findByTestId('mandate-grant')
    expect(grant).toBeDisabled()
    fireEvent.click(screen.getByTestId('mandate-action-pause'))
    expect(grant).toBeEnabled()
    fireEvent.click(screen.getByTestId('mandate-continuous'))
    expect(grant).toBeDisabled()
    fireEvent.click(screen.getByTestId('mandate-action-set_daily_budget'))
    expect(grant).toBeEnabled()
  })

  it('grants exactly what was chosen and then shows it active with today\'s use', async () => {
    vi.mocked(grantMandate).mockResolvedValue({ ...STATE, active: ACTIVE })
    renderWithProviders(<MandateCard projectId="proj" ar={false} />, { locale: 'en' })
    fireEvent.click(await screen.findByTestId('mandate-action-pause'))
    fireEvent.click(screen.getByTestId('mandate-action-set_daily_budget'))
    fireEvent.click(screen.getByTestId('mandate-provider-meta'))
    fireEvent.click(screen.getByTestId('mandate-days-90'))
    fireEvent.click(screen.getByTestId('mandate-ops-10'))
    fireEvent.click(screen.getByTestId('mandate-raise-30'))
    fireEvent.click(screen.getByTestId('mandate-grant'))
    await waitFor(() => expect(grantMandate).toHaveBeenCalledWith('proj', {
      actions: ['pause', 'set_daily_budget'], providers: ['meta'], days: 90, max_ops_per_day: 10, max_increase_percent: 30, continuous: false, continuous_every_days: 3,
    }))
    expect(await screen.findByTestId('mandate-usage')).toHaveTextContent('Today 7 of 50')
    expect(screen.getByTestId('mandate-usage')).toHaveTextContent('until 2026-12-30')
  })

  it('revokes at once', async () => {
    vi.mocked(getMandate).mockResolvedValue({ ...STATE, active: ACTIVE })
    vi.mocked(revokeMandate).mockResolvedValue(STATE)
    renderWithProviders(<MandateCard projectId="proj" ar={false} />, { locale: 'en' })
    fireEvent.click(await screen.findByTestId('mandate-revoke'))
    await waitFor(() => expect(revokeMandate).toHaveBeenCalledWith('proj'))
    await waitFor(() => expect(screen.queryByTestId('mandate-active')).not.toBeInTheDocument())
  })

  it('shows the state but no form to someone who may not manage it', async () => {
    signOut()
    signInWith(['ai.view'])
    vi.mocked(getMandate).mockResolvedValue({ ...STATE, active: ACTIVE })
    renderWithProviders(<MandateCard projectId="proj" ar={false} />, { locale: 'en' })
    expect(await screen.findByTestId('mandate-active')).toBeInTheDocument()
    expect(screen.queryByTestId('mandate-form')).not.toBeInTheDocument()
    expect(screen.queryByTestId('mandate-revoke')).not.toBeInTheDocument()
  })
})
