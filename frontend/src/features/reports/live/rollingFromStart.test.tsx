import { afterEach, describe, expect, it, vi } from 'vitest'
import { waitFor } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import { LiveSharedReport } from '../LiveSharedReport'
import { rollingOpening } from './useLivePayload'

vi.mock('../api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api')>()),
  fetchLiveShared: vi.fn(),
}))

import { fetchLiveShared } from '../api'

/*
 * REPORT-ROLLING-FROM-START-001 — Owner 2026-12-01 on the Nasel Riwaq link: «اضبط هذا التقرير تلقائي من 25 اكتوبر يتحدث تلقائي».
 * A rolling link opened on the last 30 days: the platforms, content and tables views read 2 November – 1 December while its share
 * card reads «25 أكتوبر 2026 – يتحدث عند كل فتح». It now opens on its own start through today, on every view.
 */
describe('rollingOpening', () => {
  it('runs from the report’s own start to today', () => {
    expect(rollingOpening('2026-10-25', '2026-12-01')).toEqual({ from: '2026-10-25', to: '2026-12-01' })
  })

  it('leaves the caller’s default when there is no start, a malformed one, or one after today', () => {
    expect(rollingOpening(null, '2026-12-01')).toBeNull()
    expect(rollingOpening(undefined, '2026-12-01')).toBeNull()
    expect(rollingOpening('25/10/2026', '2026-12-01')).toBeNull()
    expect(rollingOpening('2026-12-05', '2026-12-01')).toBeNull()
  })
})

describe('a rolling link with a stated start', () => {
  afterEach(() => vi.clearAllMocks())

  const answer = () => vi.mocked(fetchLiveShared).mockResolvedValue({ status: 500, envelope: {} } as never)

  it('asks for its start through today on the tables view, not the last 30 days', async () => {
    answer()
    const today = new Date().toISOString().slice(0, 10)
    renderWithProviders(<LiveSharedReport token="tok" currency="USD" form="detailed" periodMode="rolling" periodStart="2026-10-25" />, { route: '/r/tok?view=tables' })

    await waitFor(() => expect(fetchLiveShared).toHaveBeenCalled())
    expect(vi.mocked(fetchLiveShared).mock.calls[0][1]).toMatchObject({ from: '2026-10-25', to: today })
  })

  it('keeps the saved dates alone on a fixed link', async () => {
    answer()
    renderWithProviders(<LiveSharedReport token="tok" currency="USD" form="detailed" periodMode="fixed" periodStart="2026-10-25" />, { route: '/r/tok?view=tables' })

    await waitFor(() => expect(fetchLiveShared).toHaveBeenCalled())
    expect(vi.mocked(fetchLiveShared).mock.calls[0][1]).not.toHaveProperty('from')
  })
})
