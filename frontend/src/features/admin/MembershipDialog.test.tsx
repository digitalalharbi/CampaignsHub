import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { MembershipDialog } from './MembershipDialog'
import type { TenantPerson } from './api'
import { renderWithProviders, choiceValues } from '@/test/utils'

vi.mock('./api', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>)
  return { ...actual, actOnMembership: vi.fn() }
})

import { actOnMembership } from './api'

const person = (over: Partial<TenantPerson> = {}): TenantPerson => ({
  user_id: '7', user_uuid: 'u-7', mfa_enabled: false, name: 'Sam', email: 'sam@x.test', portal: 'agency', role: 'member',
  roles: ['media-buyer'], status: 'active', ...over,
})
const roles = [{ slug: 'tenant-owner', name: 'Owner' }, { slug: 'media-buyer', name: 'Media buyer' }]

/** SUPERADMIN-MEMBERS-001 — role and membership in one workspace, always with a reason; the server's refusal is shown as is. */
describe('MembershipDialog', () => {
  beforeEach(() => vi.clearAllMocks())

  it('changes the role with the chosen role and the reason', async () => {
    vi.mocked(actOnMembership).mockResolvedValue({ member: { roles: ['tenant-owner'], status: 'active', member: true } })
    renderWithProviders(<MembershipDialog tenantId="t-1" person={person()} roles={roles} ar={false} onClose={() => {}} />, { locale: 'en' })

    fireEvent.click(screen.getByTestId('membership-submit'))
    expect(screen.getByTestId('membership-reason-pick-missing')).toBeInTheDocument()
    fireEvent.change(screen.getByTestId('membership-role'), { target: { value: 'tenant-owner' } })
    fireEvent.change(screen.getByTestId('membership-reason'), { target: { value: 'Agency asked for it' } })
    // Making someone an owner is a yes of its own, or the button stays off.
    fireEvent.click(screen.getByTestId('membership-submit'))
    expect(screen.getByTestId('membership-blocked')).toHaveTextContent('Confirm making them an owner first.')
    fireEvent.click(screen.getByTestId('membership-confirm-owner'))
    fireEvent.click(screen.getByTestId('membership-submit'))

    await waitFor(() => expect(actOnMembership).toHaveBeenCalledWith('t-1', 'u-7', { action: 'change_role', role: 'tenant-owner', reason: 'Agency asked for it', confirm_owner: true }))
    // ADMIN-CODES-ON-SCREEN-001 — the answer names the role and the state in words, never the slug.
    const result = await screen.findByTestId('membership-result')
    expect(result).toHaveTextContent('Done. Roles: Agency manager · Active')
    expect(result).not.toHaveTextContent('tenant-owner')
  })

  it('names who it is about in words: their role and their membership state, never the codes', () => {
    renderWithProviders(<MembershipDialog tenantId="t-1" person={person({ status: 'suspended' })} roles={roles} ar onClose={() => {}} />)

    const who = screen.getByTestId('membership-who')
    expect(who).toHaveTextContent('sam@x.test')
    expect(who).toHaveTextContent('أخصائي إعلانات ممولة')
    expect(who).toHaveTextContent('العضوية موقوفة')
    expect(who).not.toHaveTextContent('media-buyer')
    expect(who).not.toHaveTextContent('suspended')
  })

  it('asks no extra yes for an ordinary role, and offers no platform role', () => {
    renderWithProviders(<MembershipDialog tenantId="t-1" person={person({ roles: ['tenant-owner'] })} roles={[...roles, { slug: 'platform-admin', name: 'Sneaky' }, { slug: 'super-admin', name: 'Sneakier' }]} ar={false} onClose={() => {}} />, { locale: 'en' })

    expect(screen.queryByTestId('membership-confirm-owner')).not.toBeInTheDocument()
    const options = choiceValues(screen.getByTestId('membership-role'))
    expect(options).toEqual(['tenant-owner', 'media-buyer'])
  })

  it('offers reactivate for a suspended membership, and shows the last-owner refusal', async () => {
    vi.mocked(actOnMembership).mockRejectedValue({ response: { status: 422, data: { message: 'A workspace must keep at least one active owner.', errors: { action: ['A workspace must keep at least one active owner.'] } } } })
    renderWithProviders(<MembershipDialog tenantId="t-1" person={person({ status: 'suspended' })} roles={roles} ar={false} onClose={() => {}} />, { locale: 'en' })

    expect(screen.getByTestId('membership-action-reactivate')).toBeInTheDocument()
    expect(screen.queryByTestId('membership-action-suspend')).not.toBeInTheDocument()

    fireEvent.click(screen.getByTestId('membership-action-remove'))
    fireEvent.change(screen.getByTestId('membership-reason'), { target: { value: 'Left the agency' } })
    fireEvent.click(screen.getByTestId('membership-submit'))

    await waitFor(() => expect(actOnMembership).toHaveBeenCalledWith('t-1', 'u-7', { action: 'remove', role: undefined, reason: 'Left the agency' }))
    expect(await screen.findByTestId('membership-error')).toHaveTextContent(/active owner/i)
  })
})
