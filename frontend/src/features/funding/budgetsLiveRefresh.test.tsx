import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { useBudgets } from './fundingApi'

vi.mock('@/lib/api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api/client')>()),
  getEnvelope: vi.fn(),
}))

import { getEnvelope } from '@/lib/api/client'

/** BUDGETS-LIVE-REFRESH-001 — a budget finance added from another browser reaches an open budgets page without a reload. */
const wrapper = (qc: QueryClient) => ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, staleTime: 30_000 } } })

describe('budgets board live refresh', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.mocked(getEnvelope).mockReset()
    vi.mocked(getEnvelope).mockResolvedValue({ data: [], meta: { totals: null, can_manage: true, deleted_count: 0 } } as never)
  })
  afterEach(() => { vi.useRealTimers() })

  it('asks again every 30 seconds when the board opts in, so another person\'s change appears', async () => {
    const { unmount } = renderHook(() => useBudgets(false, null, true, '2026-12', true), { wrapper: wrapper(client()) })
    await waitFor(() => expect(getEnvelope).toHaveBeenCalledTimes(1))

    await act(async () => { await vi.advanceTimersByTimeAsync(30_000) })
    await waitFor(() => expect(getEnvelope).toHaveBeenCalledTimes(2))

    await act(async () => { await vi.advanceTimersByTimeAsync(30_000) })
    await waitFor(() => expect(getEnvelope).toHaveBeenCalledTimes(3))
    unmount()
  })

  it('leaves every other reader (the project chooser, the portfolio) on the app default', async () => {
    const { unmount } = renderHook(() => useBudgets(false, null, true, '2026-12'), { wrapper: wrapper(client()) })
    await waitFor(() => expect(getEnvelope).toHaveBeenCalledTimes(1))

    await act(async () => { await vi.advanceTimersByTimeAsync(120_000) })
    expect(getEnvelope).toHaveBeenCalledTimes(1)
    unmount()
  })
})
