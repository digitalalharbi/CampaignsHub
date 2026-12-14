import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { Route, Routes } from 'react-router-dom'
import { PublicNominationPage } from './PublicNominationPage'
import type { PublicNominee } from './api'
import { renderWithProviders } from '@/test/utils'

vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./api')>()),
  fetchPublicNominations: vi.fn(), answerPublicNomination: vi.fn(),
}))

import { answerPublicNomination, fetchPublicNominations } from './api'

const nominee: PublicNominee = { id: 'n1', status: 'proposed', name: 'Layla', handle: '@layla', platform: 'instagram', followers: 120000, why: null, fee: null, currency: null, note: null }

const open = () => renderWithProviders(
  <Routes><Route path="/ok/:code" element={<PublicNominationPage />} /></Routes>,
  { locale: 'en', route: '/ok/abc' },
)

/** INFLUENCER-APPROVAL-LINK-001 — the client's side of the link: one creator, two answers, then what they said. */
describe('PublicNominationPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(fetchPublicNominations).mockResolvedValue({ title: 'Our picks', expires_at: '2026-12-30T00:00:00Z', creators: [nominee] })
  })

  it('approves the creator on screen and then shows the answers', async () => {
    vi.mocked(answerPublicNomination).mockResolvedValue({ ...nominee, status: 'approved' })
    open()

    fireEvent.click(await screen.findByTestId('public-approve'))

    expect(await screen.findByTestId('public-summary')).toHaveTextContent('Layla')
    expect(answerPublicNomination).toHaveBeenCalledWith('abc', 'n1', 'approved', undefined, undefined)
  })

  it('opens a calendar and approves on the chosen day', async () => {
    vi.mocked(answerPublicNomination).mockResolvedValue({ ...nominee, status: 'approved' })
    open()

    fireEvent.click(await screen.findByTestId('public-schedule'))
    expect(screen.getByTestId('confirm-day')).toBeDisabled()
    const day = screen.getByTestId('pick-day').querySelector<HTMLButtonElement>('[data-day]:not(:disabled)')!
    fireEvent.click(day)
    fireEvent.click(screen.getByTestId('confirm-day'))

    await waitFor(() => expect(answerPublicNomination).toHaveBeenCalledWith('abc', 'n1', 'approved', undefined, day.dataset.day))
  })

  it('asks why before a no is sent', async () => {
    vi.mocked(answerPublicNomination).mockResolvedValue({ ...nominee, status: 'rejected' })
    open()

    fireEvent.click(await screen.findByTestId('public-reject'))
    expect(screen.getByTestId('public-confirm-reject')).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Too expensive' }))
    fireEvent.click(screen.getByTestId('public-confirm-reject'))

    await waitFor(() => expect(answerPublicNomination).toHaveBeenCalledWith('abc', 'n1', 'rejected', 'Too expensive', undefined))
  })
})
