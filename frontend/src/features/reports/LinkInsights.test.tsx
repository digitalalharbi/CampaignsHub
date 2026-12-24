import { describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import { LinkInsightsPanel } from './LinkInsights'

vi.mock('./api', async (orig) => ({
  ...(await (orig() as Promise<Record<string, unknown>>)),
  linkInsights: vi.fn().mockResolvedValue({
    visitors: 3, returning: 1, opens: 9, downloads: 1, denied: 1, bot_opens: 2,
    devices: { phone: 2, tablet: 0, desktop: 1, unknown: 0 },
    hours: Array.from({ length: 24 }, (_, h) => (h === 10 ? 4 : h === 20 ? 2 : 0)),
    weekdays: [3, 1, 0, 0, 2, 0, 0],
    timezone: 'Asia/Riyadh',
    places: [{ country: 'SA', city: 'Riyadh', visitors: 2 }, { country: null, city: null, visitors: 1 }],
    places_available: true,
    events: [
      { action: 'view', at: '2026-12-24T07:10:00Z', visitor: 1, device: 'phone', browser: 'safari', reason: null, place: { country: 'SA', city: 'Riyadh' } },
      { action: 'denied', at: '2026-12-23T17:00:00Z', visitor: null, device: 'desktop', browser: 'edge', reason: 'password' },
    ],
  }),
}))

/*
 * REPORT-LINK-INSIGHTS-001 — a link's views are told as anonymous visitors, device classes, hours and days. The answer carries no
 * address, and the panel has none to draw.
 */
describe('the views panel of a client link', () => {
  it('draws visitors, devices, the peak hour and the day, and the timeline in words', async () => {
    renderWithProviders(<LinkInsightsPanel projectId="p" reportId="r" shareId="s" ar />, { locale: 'ar' })
    const panel = await screen.findByTestId('link-insights')
    expect(screen.getByTestId('link-insights-visitors')).toHaveTextContent('3')
    expect(screen.getByTestId('link-insights-devices')).toHaveTextContent('جوال')
    expect(screen.getByTestId('link-insights-hours')).toHaveTextContent('10:00')
    expect(screen.getByTestId('link-insights-weekdays')).toHaveTextContent('الأحد')
    expect(screen.getByTestId('link-insights-events')).toHaveTextContent('زائر 1')
    expect(screen.getByTestId('link-insights-events')).toHaveTextContent('كلمة مرور خاطئة')
    expect(screen.getByTestId('link-insights-places')).toHaveTextContent('الرياض، السعودية')
    expect(screen.getByTestId('link-insights-places')).toHaveTextContent('غير معروف')
    expect(screen.getByTestId('link-insights-events')).toHaveTextContent('الرياض')
    expect(panel.textContent).not.toMatch(/\d+\.\d+\.\d+\.\d+|IP:/)
  })

  it('leaves the count tiles to the strip above when asked, keeping who returned', async () => {
    renderWithProviders(<LinkInsightsPanel projectId="p" reportId="r" shareId="s" ar withTotals={false} />, { locale: 'ar' })
    await screen.findByTestId('link-insights')
    expect(screen.queryByTestId('link-insights-visitors')).toBeNull()
    expect(screen.getByTestId('link-insights-returning')).toHaveTextContent('1')
  })
})
