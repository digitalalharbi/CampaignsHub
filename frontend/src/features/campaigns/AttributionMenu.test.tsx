import { describe, expect, it, vi, beforeEach } from 'vitest'
import { fireEvent, screen, within } from '@testing-library/react'
import { renderWithProviders, signInWith } from '@/test/utils'

const mutate = vi.fn()
vi.mock('@/features/reports/AttributionWindowControl', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>)
  return {
    ...actual,
    useAttributionWindow: () => ({
      data: {
        click_days: 7, view_days: 1, report_time: 'impression', timezone: 'Asia/Riyadh', is_default: true, default_click_days: 7, choices: [1, 7, 28],
        platforms: [
          { provider: 'snapchat', window: '7d_click_1d_view', source: 'requested' },
          { provider: 'tiktok', window: 'platform_setting', source: 'platform' },
          { provider: 'google_ads', window: 'conversion_action', source: 'platform' },
        ],
      },
      save: { isPending: false, mutate },
    }),
  }
})

import { AttributionMenu } from './AttributionMenu'

/** CAMPAIGNS-ATTRIBUTION-PILL-001 — the window the totals were measured under, stated and changed from one pill. */
describe('the attribution pill', () => {
  beforeEach(() => { mutate.mockReset() })

  it('states the default window and what each platform does with it, and changes the project window by a button', () => {
    signInWith(['campaigns.view', 'reports.manage'])
    renderWithProviders(<AttributionMenu projectId="p1" ar={false} />, { locale: 'en' })

    expect(screen.getByTestId('ads-manager-attribution-value')).toHaveTextContent('7d click · 1d view')
    expect(screen.getByTestId('ads-manager-attribution-open')).toHaveTextContent('Default')
    expect(screen.queryAllByRole('combobox')).toHaveLength(0)

    fireEvent.click(screen.getByTestId('ads-manager-attribution-open'))
    const platforms = screen.getByTestId('ads-manager-attribution-platforms')
    expect(within(platforms).getAllByRole('listitem')).toHaveLength(3)
    expect(platforms).toHaveTextContent('The account’s own setting')
    expect(platforms).toHaveTextContent('The conversion action’s setting')

    expect(screen.getByTestId('ads-manager-attribution-choice-default')).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByTestId('ads-manager-attribution-choice-28'))
    expect(mutate).toHaveBeenCalledWith(28)
  })

  it('offers no change to a member who cannot manage reports', () => {
    signInWith(['campaigns.view'])
    renderWithProviders(<AttributionMenu projectId="p1" ar={false} />, { locale: 'en' })

    fireEvent.click(screen.getByTestId('ads-manager-attribution-open'))
    expect(screen.getByTestId('ads-manager-attribution-platforms')).toBeInTheDocument()
    expect(screen.queryByTestId('ads-manager-attribution-choice')).toBeNull()
  })
})
