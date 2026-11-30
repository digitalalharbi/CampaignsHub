import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { LiveLinkBuilder } from './LiveLinkBuilder'
import { renderWithProviders, signInWith, signOut } from '@/test/utils'

vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./api')>()),
  liveBuilderOptions: vi.fn(),
  createLiveLink: vi.fn(),
  reportSectionRegistry: vi.fn(),
}))

import { createLiveLink, liveBuilderOptions, reportSectionRegistry } from './api'

/**
 * REPORT-OBJECTIVE-DEFAULTS-001 (Owner 2026-11-30) — the objective is chosen first, in plain sight, and a leads link is never created
 * with «no Results»: an empty Results panel on a leads report lets the server read the objective's own result (native form leads).
 */
const OPTIONS = {
  campaigns: [{ id: 'c-1', name: 'Land ــ LeadForm', status: 'active', last_active_on: '2026-11-20', objective: 'leads', accounts: [{ id: 'a-1', name: 'Tamayoz', provider: 'snapchat' }] }],
  ad_accounts: [{ id: 'a-1', name: 'Tamayoz', provider: 'snapchat' }],
  providers: ['snapchat'],
  metrics: [{ key: 'spend', ar: 'الإنفاق', en: 'Spend' }, { key: 'native_leads', ar: 'العملاء المحتملون', en: 'Leads' }],
}

describe('the report objective sets the link up', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    signInWith(['reports.view', 'reports.create'])
    vi.mocked(liveBuilderOptions).mockResolvedValue(OPTIONS as never)
    vi.mocked(reportSectionRegistry).mockResolvedValue({ sections: [], reasons: [] } as never)
    vi.mocked(createLiveLink).mockResolvedValue({ report_id: 'r-1', share_id: 's-1', url: 'https://campaignshub.io/r/tok', token: 'tok' } as never)
  })
  afterEach(() => signOut())

  const sent = () => vi.mocked(createLiveLink).mock.calls.at(-1)?.[1] as Record<string, unknown>

  it('offers the objective before any account is chosen', async () => {
    renderWithProviders(<LiveLinkBuilder projectId="p-1" onClose={() => {}} />, { locale: 'en' })
    await screen.findByTestId('live-link-summary')

    expect(screen.getByTestId('live-builder-objective-field')).toBeInTheDocument()
    expect(screen.getByTestId('live-builder-campaign-objective')).toBeInTheDocument()
  })

  it('creates a leads link on the leads cards and without «no Results»', async () => {
    renderWithProviders(<LiveLinkBuilder projectId="p-1" onClose={() => {}} />, { locale: 'en' })
    await screen.findByTestId('live-link-summary')
    fireEvent.change(screen.getByTestId('live-builder-campaign-objective'), { target: { value: 'leads' } })
    expect(screen.getByTestId('live-builder-objective-note')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('live-builder-account-a-1'))
    fireEvent.change(screen.getByTestId('live-link-name'), { target: { value: 'Tamayoz' } })
    fireEvent.click(screen.getByTestId('live-link-create'))

    await waitFor(() => expect(createLiveLink).toHaveBeenCalled())
    expect(sent().objectives).toEqual(['leads'])
    expect(sent().metrics).toEqual(['spend', 'impressions', 'clicks', 'native_leads'])
    expect(sent()).not.toHaveProperty('results_off')
  })

  it('still sends «no Results» for an objective without a default result', async () => {
    renderWithProviders(<LiveLinkBuilder projectId="p-1" onClose={() => {}} />, { locale: 'en' })
    await screen.findByTestId('live-link-summary')
    fireEvent.change(screen.getByTestId('live-builder-campaign-objective'), { target: { value: 'traffic' } })
    fireEvent.click(screen.getByTestId('live-builder-account-a-1'))
    fireEvent.change(screen.getByTestId('live-link-name'), { target: { value: 'Visits' } })
    fireEvent.click(screen.getByTestId('live-link-create'))

    await waitFor(() => expect(createLiveLink).toHaveBeenCalled())
    expect(sent().results_off).toBe(true)
  })
})
