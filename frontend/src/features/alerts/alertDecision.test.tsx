import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { AlertDecisionDrawer } from './AlertDecisionDrawer'
import { renderWithProviders } from '@/test/utils'
import { useAuth } from '@/stores/auth'

vi.mock('./api', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  getAlertDetail: vi.fn(), decideAlert: vi.fn(), assignAlert: vi.fn(), noteAlert: vi.fn(),
}))

import { assignAlert, decideAlert, getAlertDetail } from './api'

const bi = (ar: string, en: string) => ({ ar, en })
const detail = (over: Record<string, unknown> = {}) => ({
  event: { id: 'e1', priority: 'P1', decision_status: 'new', anatomy: { problem: bi('تكلفة النتيجة ارتفعت', 'CPA rose'), numbers: bi('قبل 30 ← الآن 50', ''), impact: bi('تدفع أكثر', ''), action: bi('راجع المحتوى', ''), insufficient_note: null },
    evidence: { metric: 'cpa', window_days: 7, before: 30, now: 50, threshold: 25, threshold_unit: '%', completeness: 'complete', sufficient: true, missing: [] } },
  owner: null, log: [], impact: { state: 'none' }, assignees: [{ id: 7, name: 'Sara' }], action_tags: ['pause_ad', 'other'], ...over,
})

describe('the decision drawer', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useAuth.setState({ hasPermission: () => true } as never)
  })

  it('shows the five fields, then records «done» with an action tag', async () => {
    vi.mocked(getAlertDetail).mockResolvedValue(detail() as never)
    vi.mocked(decideAlert).mockResolvedValue({} as never)
    renderWithProviders(<AlertDecisionDrawer id="e1" locale="ar" onClose={vi.fn()} />, { locale: 'ar' })

    expect(await screen.findByTestId('drawer-field-evidence')).toHaveTextContent('قبل 30')
    for (const f of ['impact', 'action', 'owner']) expect(screen.getByTestId(`drawer-field-${f}`)).toBeInTheDocument()
    expect(screen.getByTestId('drawer-priority')).toHaveTextContent('P1')

    fireEvent.click(screen.getByTestId('drawer-status-done'))
    fireEvent.change(screen.getByTestId('drawer-action-tag'), { target: { value: 'pause_ad' } })
    fireEvent.click(screen.getByTestId('drawer-save'))
    await waitFor(() => expect(decideAlert).toHaveBeenCalledWith('e1', { status: 'done', reason: undefined, action_tag: 'pause_ad' }))
  })

  it('will not save a dismissal without a reason', async () => {
    vi.mocked(getAlertDetail).mockResolvedValue(detail() as never)
    renderWithProviders(<AlertDecisionDrawer id="e1" locale="ar" onClose={vi.fn()} />, { locale: 'ar' })
    fireEvent.click(await screen.findByTestId('drawer-status-dismissed'))
    expect(screen.getByTestId('drawer-save')).toBeDisabled()
    fireEvent.change(screen.getByTestId('drawer-reason'), { target: { value: 'موسم متوقع' } })
    expect(screen.getByTestId('drawer-save')).toBeEnabled()
  })

  it('assigns an owner from the members the server offered', async () => {
    vi.mocked(getAlertDetail).mockResolvedValue(detail() as never)
    vi.mocked(assignAlert).mockResolvedValue({} as never)
    renderWithProviders(<AlertDecisionDrawer id="e1" locale="en" onClose={vi.fn()} />, { locale: 'en' })
    fireEvent.change(await screen.findByTestId('drawer-owner'), { target: { value: '7' } })
    await waitFor(() => expect(assignAlert).toHaveBeenCalledWith('e1', 7))
  })

  it('states an incomplete impact window honestly and shows no recommendation for thin evidence', async () => {
    const d = detail({ impact: { state: 'insufficient_data', reason: 'window_incomplete', days_remaining: 3, before: 100, action_tag: 'pause_ad' } })
    ;(d.event.evidence as { sufficient: boolean }).sufficient = false
    vi.mocked(getAlertDetail).mockResolvedValue(d as never)
    renderWithProviders(<AlertDecisionDrawer id="e1" locale="ar" onClose={vi.fn()} />, { locale: 'ar' })

    const impact = await screen.findByTestId('drawer-impact')
    expect(impact).toHaveAttribute('data-state', 'insufficient_data')
    expect(impact).toHaveTextContent('لم تكتمل فترة القياس بعد')
    expect(screen.getByTestId('drawer-field-thin')).toHaveTextContent('بيانات غير كافية')
    expect(screen.queryByTestId('drawer-field-action')).toBeNull()
  })

  it('shows the measured change once the window has completed', async () => {
    vi.mocked(getAlertDetail).mockResolvedValue(detail({ impact: { state: 'computed', before: 100, after: 35, change_pct: -65, verdict: 'improved', action_tag: 'pause_ad' } }) as never)
    renderWithProviders(<AlertDecisionDrawer id="e1" locale="ar" onClose={vi.fn()} />, { locale: 'ar' })
    const impact = await screen.findByTestId('drawer-impact')
    expect(impact).toHaveTextContent('-65%')
    expect(impact).toHaveTextContent('تحسّن')
  })
})
