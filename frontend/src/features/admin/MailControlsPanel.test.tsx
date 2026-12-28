import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MailControlsPanel } from './MailControlsPanel'
import * as api from './api'

const overview = (over: Partial<Record<api.MailGroup, boolean>> = {}): api.MailControlsOverview => ({
  switches: { alerts: true, digests: true, work: true, client: true, billing: true, platform: true, version: 2, ...over },
  withheld_7d: { alerts: 0, digests: 5, work: 0, client: 0, billing: 0, platform: 0 },
  changes: [],
})

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}><MailControlsPanel /></QueryClientProvider>)
}

describe('MailControlsPanel', () => {
  beforeEach(() => vi.restoreAllMocks())

  it('lists every group, locks account emails and shows what a switch held back', async () => {
    vi.spyOn(api, 'fetchMailControls').mockResolvedValue(overview())
    mount()

    expect(await screen.findByTestId('mail-group-account')).toBeInTheDocument()
    for (const group of api.MAIL_GROUPS) expect(screen.getByTestId(`mail-switch-${group}`)).toBeChecked()
    expect(screen.getByTestId('mail-held-digests')).toBeInTheDocument()
    expect(screen.queryByTestId('mail-controls-save')).toBeNull()
  })

  it('turns every group off in one click and saves with a reason and the version it read', async () => {
    vi.spyOn(api, 'fetchMailControls').mockResolvedValue(overview())
    const save = vi.spyOn(api, 'saveMailControls').mockResolvedValue(overview({ alerts: false, digests: false, work: false, client: false, billing: false, platform: false }))
    mount()

    fireEvent.click(await screen.findByTestId('mail-controls-all-off'))
    for (const group of api.MAIL_GROUPS) expect(screen.getByTestId(`mail-switch-${group}`)).not.toBeChecked()
    fireEvent.click(screen.getByTestId('mail-controls-save'))
    expect(screen.getByTestId('mail-controls-reason-pick-missing')).toBeInTheDocument()

    fireEvent.change(screen.getByTestId('mail-controls-reason'), { target: { value: 'Testing phase' } })
    fireEvent.click(screen.getByTestId('mail-controls-save'))

    await waitFor(() => expect(save).toHaveBeenCalledWith({
      alerts: false, digests: false, work: false, client: false, billing: false, platform: false, reason: 'Testing phase', expected_version: 2,
    }))
  })
})
