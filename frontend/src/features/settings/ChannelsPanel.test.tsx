import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import type { NotifPrefs } from './api'

const linkMutate = vi.fn()
const withdraw = vi.fn()

vi.mock('./api', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>)
  return {
    ...actual,
    useTestChannel: () => ({ mutateAsync: vi.fn(), isPending: false }),
    useWhatsAppOptIn: () => ({
      start: { mutateAsync: vi.fn() },
      confirm: { mutateAsync: vi.fn() },
      withdraw: { mutate: withdraw },
      link: { mutateAsync: linkMutate, isPending: false },
    }),
  }
})

import { ChannelsPanel } from './ChannelsPanel'

function prefs(whatsapp: NotifPrefs['whatsapp']): NotifPrefs {
  return { channels: { in_app: true, email: true }, whatsapp } as unknown as NotifPrefs
}

describe('ChannelsPanel — WHATSAPP-AGENT-001 «اربط واتساب»', () => {
  it('asks for consent, then shows the code and one button that opens WhatsApp with it', async () => {
    linkMutate.mockResolvedValue({ state: 'code_issued', code: 'K7M2QX9P', url: 'https://wa.me/966500000000?text=%D8%B1%D8%A8%D8%B7%20K7M2QX9P', expires_at: new Date(Date.now() + 600_000).toISOString() })
    renderWithProviders(<ChannelsPanel p={prefs({ provider_configured: true, link_available: true, opted_in: false, opted_out: false, number_hint: null })} setP={() => {}} ar />)

    const button = screen.getByTestId('whatsapp-link')
    expect(button).toBeDisabled()
    fireEvent.click(screen.getByLabelText('أوافق'))
    fireEvent.click(button)

    await waitFor(() => expect(screen.getByTestId('whatsapp-link-code')).toHaveTextContent('K7M2QX9P'))
    expect(linkMutate).toHaveBeenCalledWith({ consent: true })
    const open = screen.getByTestId('whatsapp-link-open')
    expect(open).toHaveAttribute('href', expect.stringMatching(/^https:\/\/wa\.me\/966500000000\?text=/))
    expect(open).toHaveAttribute('target', '_blank')
    expect(screen.queryByTestId('whatsapp-start')).toBeNull()
  })

  it('a linked number shows only its last digits and «فك الربط»', () => {
    renderWithProviders(<ChannelsPanel p={prefs({ provider_configured: true, link_available: true, opted_in: true, opted_out: false, number_hint: '•••••••••4567' })} setP={() => {}} ar />)

    expect(screen.getByTestId('whatsapp-number')).toHaveTextContent('4567')
    fireEvent.click(screen.getByTestId('whatsapp-withdraw'))
    expect(withdraw).toHaveBeenCalled()
    expect(screen.getByTestId('whatsapp-withdraw')).toHaveTextContent('فك الربط')
  })

  it('without Meta the earlier code-by-message form stays', () => {
    renderWithProviders(<ChannelsPanel p={prefs({ provider_configured: true, link_available: false, opted_in: false, opted_out: false, number_hint: null })} setP={() => {}} ar />)

    expect(screen.getByTestId('whatsapp-start')).toBeInTheDocument()
    expect(screen.queryByTestId('whatsapp-link')).toBeNull()
  })
})
