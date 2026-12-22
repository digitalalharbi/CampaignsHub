import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { SessionEndedDialog } from './SessionEndedDialog'
import { useSessionEnded } from '@/stores/sessionEnded'
import { useUi } from '@/stores/ui'

/** SESSION-ENDED-001 — one calm dialog, one way back, and only once the session has actually ended. */
describe('SessionEndedDialog', () => {
  afterEach(() => act(() => useSessionEnded.getState().clear()))

  it('draws nothing while the session holds', () => {
    render(<SessionEndedDialog />)
    expect(screen.queryByTestId('session-ended')).not.toBeInTheDocument()
  })

  it('says what happened and offers signing in again to the same page', () => {
    act(() => useUi.setState({ locale: 'ar' }))
    render(<SessionEndedDialog />)
    act(() => useSessionEnded.getState().mark())
    expect(screen.getByRole('alertdialog')).toHaveTextContent('انتهت جلستك لحماية حسابك')
    expect(screen.getByText('بياناتك المحفوظة في حسابك كما هي')).toBeInTheDocument()
    const link = screen.getByTestId('session-ended-sign-in')
    expect(link).toHaveTextContent('سجّل الدخول من جديد')
    expect(link.getAttribute('href')).toMatch(/^\/login\?redirect=/)
    // It cannot be dismissed: there is no close button, only the way back.
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})
