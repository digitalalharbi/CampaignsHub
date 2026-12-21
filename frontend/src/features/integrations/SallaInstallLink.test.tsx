import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { ProjectLinkFlow } from './ProjectLinkFlow'
import { SallaInstallLink, refusalText } from './SallaInstallLink'
import { renderWithProviders, signInWith } from '@/test/utils'

/**
 * SALLA-EASY-LINK-001 (Owner 2026-12-21) — «ربط» on a project ended on Salla's «redirect_uri does not match» page: the app
 * runs in Salla's easy mode, which has no sign-in page to come back from. Held here: a store platform that links from its
 * installed app never leaves for a sign-in; the store is named, linked at once or after the mailed code, and the journey
 * ends on «تم»; every refusal is said in the reader's language.
 */

const calls = vi.hoisted(() => ({
  started: [] as string[],
  found: [] as Array<[string, string]>,
  verified: [] as Array<[string, string, string]>,
  findAnswer: null as unknown,
  verifyRefusal: null as unknown,
}))

vi.mock('@/features/commerce/api', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listStoreProviders: () => Promise.resolve([
    { key: 'salla', label: 'Salla', state: 'disconnected', connection_error: null, token_expires_at: null, stores: [], supports_abandoned_carts: true, connect: 'install', install_url: 'https://apps.salla.test/campaignshub' },
  ]),
  startStoreOAuth: (provider: string) => {
    calls.started.push(provider)
    return Promise.resolve({ authorization_url: 'https://accounts.salla.sa/oauth2/auth' })
  },
  findSallaInstall: (projectId: string, store: string) => {
    calls.found.push([projectId, store])
    return calls.findAnswer instanceof Error || (calls.findAnswer as { isAxiosError?: boolean } | null)?.isAxiosError
      ? Promise.reject(calls.findAnswer)
      : Promise.resolve(calls.findAnswer)
  },
  verifySallaInstall: (projectId: string, verification: string, code: string) => {
    calls.verified.push([projectId, verification, code])
    return calls.verifyRefusal !== null
      ? Promise.reject(calls.verifyRefusal)
      : Promise.resolve({ status: 'linked', connection_id: 'c-salla', account_id: 'a-1', store_name: 'كرم النخيل' })
  },
}))
vi.mock('@/features/measurement/api', async (importOriginal) => ({ ...(await importOriginal<Record<string, unknown>>()), listMeasurementProviders: () => Promise.resolve([]) }))
vi.mock('@/features/projects/api', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listProjects: () => Promise.resolve([{ id: 'p-karam', name: 'Karam Alnakhil', client_workspace_id: 'ws-1' }]),
}))
vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  fetchConnectionHub: () => Promise.resolve({ connections: [], connectable: [] }),
  fetchProjectLink: () => Promise.resolve({
    pending: false,
    project: { id: 'p-karam', name: 'Karam Alnakhil' },
    connection: { id: 'c-salla', provider: 'salla', label: 'Salla', label_ar: 'سلة', status: 'connected', kind: 'commerce', has_parent: false, platform_account: null },
    reporting_currency: 'SAR',
    accounts: [{ id: 'a-1', name: 'كرم النخيل', external_id: '437386354', account_type: 'store', organisation: null, currency: 'SAR', money: { state: 'reporting', rate: 1, rate_date: null }, health: null, last_synced_at: null }],
  }),
}))

const refusal = (status: number, meta: Record<string, unknown>) => ({ isAxiosError: true, response: { status, data: { success: false, message: 'refused', meta } } })

describe('SallaInstallLink', () => {
  beforeEach(() => {
    signInWith(['integrations.connect', 'integrations.view', 'integrations.manage'])
    calls.started = []
    calls.found = []
    calls.verified = []
    calls.findAnswer = null
    calls.verifyRefusal = null
  })

  it('a store platform that links from its installed app never leaves for a sign-in', async () => {
    calls.findAnswer = { status: 'linked', connection_id: 'c-salla', account_id: 'a-1', store_name: 'كرم النخيل' }
    renderWithProviders(<ProjectLinkFlow projectId="p-karam" onClose={() => {}} onReturn={() => {}} />)

    fireEvent.click(await screen.findByTestId('link-platform-salla'))
    fireEvent.click(screen.getByTestId('link-next'))

    expect(await screen.findByTestId('salla-install-link')).toBeInTheDocument()
    expect(calls.started).toEqual([])
    expect(screen.getByTestId('salla-install-app')).toHaveAttribute('href', 'https://apps.salla.test/campaignshub')
  })

  it('the installer is the reader: the store links at once and the journey ends on «تم»', async () => {
    calls.findAnswer = { status: 'linked', connection_id: 'c-salla', account_id: 'a-1', store_name: 'كرم النخيل' }
    renderWithProviders(<SallaInstallLink projectId="p-karam" projectName="Karam Alnakhil" installUrl={null} onClose={() => {}} onReturn={() => {}} />)

    fireEvent.change(screen.getByTestId('salla-install-store-input'), { target: { value: ' salla.sa/karam ' } })
    fireEvent.click(screen.getByTestId('link-next'))

    await waitFor(() => expect(screen.getByTestId('link-step-done')).toHaveAttribute('aria-current', 'step'))
    expect(calls.found).toEqual([['p-karam', 'salla.sa/karam']])
    expect(screen.queryByTestId('salla-install-app')).toBeNull()
  })

  it('anyone else types the mailed code; a wrong code says how many tries are left', async () => {
    calls.findAnswer = { status: 'code_sent', verification: 'v-1', email: 'ka•••@gmail.com', store_name: 'كرم النخيل', expires_in_minutes: 15 }
    calls.verifyRefusal = refusal(422, { status: 'wrong_code', attempts_left: 4 })
    renderWithProviders(<SallaInstallLink projectId="p-karam" projectName="Karam Alnakhil" installUrl={null} onClose={() => {}} onReturn={() => {}} />, { locale: 'ar' })

    fireEvent.change(screen.getByTestId('salla-install-store-input'), { target: { value: '437386354' } })
    fireEvent.click(screen.getByTestId('link-next'))

    expect(await screen.findByTestId('salla-install-email')).toHaveTextContent('ka•••@gmail.com')
    const next = screen.getByTestId('link-next')
    expect(next).toBeDisabled()

    fireEvent.change(screen.getByTestId('salla-install-code-input'), { target: { value: '12a34 56' } })
    expect(screen.getByTestId('salla-install-code-input')).toHaveValue('123456')
    fireEvent.click(next)

    expect(await screen.findByTestId('salla-install-refused')).toHaveTextContent('باقي 4 محاولات')
    expect(calls.verified).toEqual([['p-karam', 'v-1', '123456']])

    calls.verifyRefusal = null
    fireEvent.click(screen.getByTestId('link-next'))
    await waitFor(() => expect(screen.getByTestId('link-step-done')).toHaveAttribute('aria-current', 'step'))
  })

  it('a store with no install reaching us says how to send it again', async () => {
    calls.findAnswer = refusal(404, { status: 'not_installed' })
    renderWithProviders(<SallaInstallLink projectId="p-karam" projectName="Karam Alnakhil" installUrl={null} onClose={() => {}} onReturn={() => {}} />, { locale: 'ar' })

    fireEvent.change(screen.getByTestId('salla-install-store-input'), { target: { value: 'karam' } })
    fireEvent.click(screen.getByTestId('link-next'))

    expect(await screen.findByTestId('salla-install-refused')).toHaveTextContent('أعد إرسال بيانات الربط')
  })

  it('every refusal is a sentence, never a code', () => {
    for (const status of ['not_installed', 'identity_unknown', 'elsewhere', 'already_here', 'project_elsewhere', 'wrong_code', 'too_many', 'expired', 'wait', 'mail_failed', 'unlisted']) {
      const said = refusalText({ message: 'server words', status: 422, errors: null, meta: { status }, kind: 'http' } as never, true)
      expect(said).not.toContain(status)
      expect(said).not.toBe('server words')
    }
  })
})
