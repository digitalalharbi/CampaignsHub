import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { BudgetsPage } from './BudgetsPage'
import { AddBudgetDialog } from './AddBudgetDialog'
import { FinancialDisclaimer } from './FinancialDisclaimer'
import { ModeChips, PeriodChoice, PlanEditor, anchorDay, cleanPercent, emptyPlan, evenSplit, planPayload, planState, presetOf, presetRange } from './BudgetOptions'
import { Money, currencyMark, formatMoney } from './money'
import { renderWithProviders, signInWith, signOut } from '@/test/utils'

vi.mock('@/lib/api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api/client')>()),
  getEnvelope: vi.fn(),
  getData: vi.fn(),
  postData: vi.fn(),
  ensureCsrfCookie: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/features/clients/api', () => ({ listClients: vi.fn().mockResolvedValue({ data: [{ id: 'c1', name: 'Club' }], meta: {} }) }))
vi.mock('@/features/projects/api', () => ({ listProjects: vi.fn().mockResolvedValue([{ id: 'p1', client_workspace_id: 'c1', name: 'Launch' }]) }))

import { getData, getEnvelope, postData } from '@/lib/api/client'

const DISCLAIMER = { ar: 'الأرقام هنا للمتابعة التشغيلية فقط.', en: 'Figures here are for operational follow-up only.' }

const base = (over: Record<string, unknown> = {}) => ({
  project_id: 'p1', client_workspace_id: 'c1', project_name: 'Launch', client_name: 'Club', payment_method: 'prepaid', payment_mode: 'direct',
  counts_from: '2026-10-01', period_start: '2026-10-01', period_end: null, period_start_stated: false, voided_at: null, void_reason: null,
  alert_floor: 2000, currency: 'SAR', approved: 10_000, payments: 1, spent: 4_000, remaining: 6_000, used_ratio: 0.4, pace_per_day: null, days_left: null,
  spend_without_rate: 0, complete: true, last_spend_day: '2026-11-12', by_platform: [{ provider: 'snapchat', spent: 3_750, spent_usd: 1_000 }],
  status: 'ok', to_date: null, this_month: null, usd_rate: 3.75, ceiling: null, ceiling_ratio: null, to_invoice: null, planned: false, platform_plan: null,
  plan: null, plan_alerts: 0, ...over,
})
const credit = (over: Record<string, unknown> = {}) => base({ payment_mode: 'credit', approved: 0, remaining: null, used_ratio: null, status: 'credit', spent: 3_750, to_date: 3_750, this_month: 1_200, to_invoice: 2_550, ...over })
const planRow = (over: Record<string, unknown> = {}) => ({ provider: 'snapchat', percent: 60, planned: 6_000, planned_usd: 1_600, spent: 3_750, spent_usd: 1_000, share_used: 0.625, pace_per_day: 100, projected: 9_000, expected_to_date: 3_000, variance: 750, flag: null, unconverted_days: 0, ...over })

function serve(rows: unknown[], detail: Record<string, unknown>) {
  vi.mocked(getEnvelope).mockResolvedValue({ data: rows, meta: { totals: { approved: 10_000, spent: 4_000, remaining: 6_000, needs_attention: 0, credit_count: 1, credit_spent: 3_750, currency: 'SAR' }, can_manage: true, deleted_count: 0 } } as never)
  vi.mocked(getData).mockImplementation(async (url: string) => {
    if (url === '/funding/options') return { clients: [{ id: 'c1', name: 'Club' }], projects: [{ id: 'p1', client_workspace_id: 'c1', name: 'Launch' }] } as never
    if (url.includes('/disclaimer')) return DISCLAIMER as never
    if (url.includes('/months/')) return { month: '2026-11', from: '2026-11-01', to: '2026-11-30', remaining_start: null, added: 0, spent: 0, remaining_end: null, approved_total: 0, by_platform: [], movements: [], spend_without_rate: 0, fixed: false, fixed_at: null } as never

    return { ...detail, history: [], undo_entry_id: null, series: [], months: [], invoice_months: (detail.invoice_months as unknown[]) ?? [] } as never
  })
}


async function choose(testid: string, name: string) {
  fireEvent.click(await screen.findByTestId(`${testid}-toggle`))
  fireEvent.click(await screen.findByRole('option', { name }))
}

describe('money: one helper, a short mark beside every figure', () => {
  it('marks SAR ر.س, USD $, EUR €, and any other code as itself', () => {
    expect(currencyMark('SAR')).toBe('ر.س')
    expect(currencyMark('usd')).toBe('$')
    expect(currencyMark('EUR')).toBe('€')
    expect(currencyMark('aed')).toBe('AED')
    expect(formatMoney(1234.4, 'SAR')).toBe('1,234 ر.س')
    expect(formatMoney(-50, 'USD')).toBe('−50 $')
    expect(formatMoney(null)).toBe('—')
  })

  it('renders the number as a left-to-right island with its mark', () => {
    render(<Money n={1500} currency="USD" />)
    expect(screen.getByText('1,500').closest('bdi')).toHaveAttribute('dir', 'ltr')
    expect(screen.getByText('$')).toBeInTheDocument()
  })
})

describe('the financial disclaimer', () => {
  beforeEach(() => { vi.clearAllMocks(); signInWith(['funding.manage']) })
  afterEach(() => signOut())

  it('reads the one text from the server, in the reader language, on one line', async () => {
    vi.mocked(getData).mockResolvedValue(DISCLAIMER as never)
    renderWithProviders(<FinancialDisclaimer />, { locale: 'ar' })
    expect(await screen.findByTestId('financial-disclaimer')).toHaveTextContent(DISCLAIMER.ar)
  })

  it('has no wording of its own: nothing is drawn until the server answered', () => {
    vi.mocked(getData).mockReturnValue(new Promise(() => undefined) as never)
    renderWithProviders(<FinancialDisclaimer />, { locale: 'en' })
    expect(screen.queryByTestId('financial-disclaimer')).toBeNull()
  })
})

describe('the board follows the mode and shows the minimum', () => {
  beforeEach(() => { vi.clearAllMocks(); signInWith(['funding.manage']) })
  afterEach(() => signOut())

  it('a direct row: الميزانية · الإنفاق · المتبقي, a ring and a bar, with the mode chip', async () => {
    serve([base()], base())
    renderWithProviders(<BudgetsPage />, { locale: 'ar' })
    const item = await screen.findByTestId('budget-row-p1')
    expect(within(item).getByTestId('mode-chip-direct')).toHaveTextContent('دفع مقدّم')
    const figs = within(item).getByTestId('row-figures')
    expect(figs).toHaveTextContent('الميزانية')
    expect(figs).toHaveTextContent('الإنفاق')
    expect(figs).toHaveTextContent('المتبقي')
    expect(figs).toHaveTextContent('6,000 ر.س')
    expect(within(item).getByTestId('budget-ring')).toBeInTheDocument()
    expect(within(item).getByTestId('used-percent')).toHaveTextContent('40%')
    expect(await screen.findByTestId('financial-disclaimer')).toHaveTextContent(DISCLAIMER.ar)
  })

  it('BUDGETS-CARDS-001 — a row is a card: what happened → what is required, in the state\'s colour', async () => {
    serve([base({ status: 'low', remaining: 2_500, used_ratio: 0.75, spent: 7_500 })], base())
    renderWithProviders(<BudgetsPage />, { locale: 'ar' })
    const item = await screen.findByTestId('budget-row-p1')
    expect(item).toHaveAttribute('data-need', 'prepare')
    const sentence = within(item).getByTestId('budget-card-sentence')
    expect(within(sentence).getByTestId('row-figures')).toHaveTextContent('الميزانية')
    const required = within(sentence).getByTestId('budget-card-required')
    expect(required).toHaveTextContent('المطلوب')
    expect(required).toHaveTextContent('جهّز ميزانية')
    expect(required).toHaveClass('bg-warning')
    expect(within(required).getByTestId('row-status')).toHaveAttribute('title', expect.stringContaining('حد التنبيه'))
    expect(screen.getByTestId('budgets-list')).toHaveClass('grid')
  })

  it('a credit row: الإنفاق حتى الآن · هذا الشهر (للفوترة), no remaining, and no bar without a ceiling', async () => {
    serve([credit()], credit())
    renderWithProviders(<BudgetsPage />, { locale: 'ar' })
    const item = await screen.findByTestId('budget-row-p1')
    expect(within(item).getByTestId('mode-chip-credit')).toHaveTextContent('بالأجل')
    const figs = within(item).getByTestId('row-figures')
    expect(figs).toHaveTextContent('الإنفاق حتى الآن')
    expect(figs).toHaveTextContent('هذا الشهر (للفوترة)')
    expect(figs).toHaveTextContent('1,200 ر.س')
    expect(figs).not.toHaveTextContent('المتبقي')
    expect(within(item).queryByTestId('used-percent')).toBeNull()
  })

  it('a credit row with a ceiling shows its bar and the ceiling', async () => {
    const r = credit({ ceiling: 5_000, ceiling_ratio: 0.75, used_ratio: 0.75, status: 'credit' })
    serve([r], r)
    renderWithProviders(<BudgetsPage />, { locale: 'ar' })
    const item = await screen.findByTestId('budget-row-p1')
    expect(within(item).getByTestId('used-percent')).toHaveTextContent('75%')
    expect(item).toHaveTextContent('الحد')
  })

  it('a planned row has the planned chip and at most ONE «فرق عن الخطة» chip', async () => {
    const r = base({ planned: true, plan_alerts: 1, platform_plan: [{ provider: 'snapchat', percent: 100, amount: 10_000 }],
      plan: [planRow({ flag: 'near', share_used: 0.93 }), planRow({ provider: 'meta', flag: 'behind' })] })
    serve([r], r)
    renderWithProviders(<BudgetsPage />, { locale: 'ar' })
    const item = await screen.findByTestId('budget-row-p1')
    expect(within(item).getByTestId('mode-chip-planned')).toHaveTextContent('موزّعة على المنصات')
    expect(within(item).getAllByTestId('plan-diff-chip')).toHaveLength(1)
    expect(within(item).getByTestId('plan-diff-chip')).toHaveTextContent('فرق عن الخطة')
  })

  it('the platform tooltip is in USD, and a day with no rate keeps its own currency beside «بدون سعر صرف»', async () => {
    const r = base({ by_platform: [{ provider: 'snapchat', spent: 3_750, spent_usd: 1_000 }, { provider: 'meta', spent: 0, spent_usd: 0, unconverted_days: 1, unconverted: [{ currency: 'EUR', amount: 100 }] }] })
    serve([r], r)
    renderWithProviders(<BudgetsPage />, { locale: 'ar' })
    const item = await screen.findByTestId('budget-row-p1')
    expect(within(item).getByTestId('split-snapchat').getAttribute('title')).toMatch(/1,000 \$/)
    expect(within(item).getByTestId('split-meta').getAttribute('title')).toMatch(/0 \$ \+ 100 € · بدون سعر صرف|100 € · بدون سعر صرف/)
  })
})

describe('the drawer', () => {
  beforeEach(() => { vi.clearAllMocks(); signInWith(['funding.manage']) })
  afterEach(() => signOut())

  it('a credit budget lists its months (running marked) and carries the disclaimer', async () => {
    const r = credit({ invoice_months: [
      { month: '2026-10', from: '2026-10-01', to: '2026-10-31', closed: true, spent: 2_550, unconverted_days: 0, last_spend_day: '2026-10-30', by_platform: [] },
      { month: '2026-11', from: '2026-11-01', to: '2026-11-30', closed: false, spent: 1_200, unconverted_days: 0, last_spend_day: '2026-11-12', by_platform: [] },
    ] })
    serve([r], r)
    renderWithProviders(<BudgetsPage />, { locale: 'ar' })
    fireEvent.click(await screen.findByTestId('budget-row-p1'))
    const drawer = await screen.findByTestId('budget-drawer')
    const months = await within(drawer).findByTestId('budget-invoice-months')
    expect(within(months).getByTestId('invoice-month-2026-10')).toHaveTextContent('مكتمل')
    expect(within(months).getByTestId('invoice-month-2026-11')).toHaveTextContent('جارٍ')
    expect(within(months).getByTestId('invoice-month-2026-10')).toHaveTextContent('2,550 ر.س')
    expect(within(drawer).getByTestId('budget-this-month')).toHaveTextContent('1,200 ر.س')
    expect(within(drawer).getByTestId('financial-disclaimer')).toBeInTheDocument()
  })

  it('a planned budget shows one bar per platform with its %, and «أعد التوزيع» is one click', async () => {
    const r = base({ planned: true, plan_alerts: 0, platform_plan: [{ provider: 'snapchat', percent: 100, amount: 10_000 }], plan: [planRow({ flag: 'ahead' })] })
    serve([r], r)
    vi.mocked(postData).mockResolvedValue({ entry_id: 'e1', ...r } as never)
    renderWithProviders(<BudgetsPage />, { locale: 'ar' })
    fireEvent.click(await screen.findByTestId('budget-row-p1'))
    const plan = await screen.findByTestId('budget-plan')
    const bar = within(plan).getByTestId('plan-bar-snapchat')
    expect(bar).toHaveTextContent('63%')
    expect(bar).toHaveTextContent('$')
    expect(within(plan).getByTestId('plan-diff-chip')).toHaveTextContent('فرق عن الخطة')
    expect(plan).not.toHaveTextContent(/projected|pace|المتوقع|الإيقاع/i)
    fireEvent.click(within(plan).getByTestId('budget-reallocate'))
    await waitFor(() => expect(postData).toHaveBeenCalledWith('/funding/projects/p1/reallocate', expect.objectContaining({ reason: expect.any(String) })))
  })
})

describe('the add dialog stays one step', () => {
  beforeEach(() => { vi.clearAllMocks(); signInWith(['funding.manage']) })
  afterEach(() => signOut())

  it('offers the mode as 3 chips, an amount for direct, and no limit field until «+ حد»', async () => {
    renderWithProviders(<AddBudgetDialog open onClose={() => undefined} />, { locale: 'ar' })
    const chips = await screen.findByTestId('budget-mode')
    expect(within(chips).getByTestId('mode-direct')).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByLabelText(/المبلغ/)).toBeInTheDocument()

    fireEvent.click(within(chips).getByTestId('mode-credit'))
    expect(screen.queryByLabelText(/المبلغ/)).toBeNull()
    expect(screen.queryByLabelText(/^الحد/)).toBeNull()
    fireEvent.click(screen.getByTestId('ceiling-chip'))
    expect(screen.getByLabelText(/^الحد/)).toBeInTheDocument()
    expect(screen.queryByTestId('plan-editor')).toBeNull()

    fireEvent.click(screen.getByTestId('mode-planned'))
    expect(screen.getByTestId('plan-editor')).toBeInTheDocument()
  })

  it('BUDGET-MONTH-FOLLOWS-DATE-001 — a November budget entered in December sends 1–30 November, whichever is picked first', async () => {
    vi.mocked(postData).mockResolvedValue({ payment_id: 'e1', project_id: 'p1' } as never)
    renderWithProviders(<AddBudgetDialog open onClose={() => undefined} />, { locale: 'ar' })
    await choose('budget-client', 'Club')
    await choose('budget-project', 'Launch')
    fireEvent.change(screen.getByLabelText(/المبلغ/), { target: { value: '5815' } })
    fireEvent.change(screen.getByLabelText(/المرجع/), { target: { value: 'تسوية نوفمبر' } })
    // The period first, then the date: the period moves with the date.
    fireEvent.click(screen.getByTestId('period-this_month'))
    fireEvent.change(document.getElementById('budget-date')!, { target: { value: '2026-11-01' } })
    fireEvent.click(screen.getByTestId('budget-submit'))
    await waitFor(() => expect(postData).toHaveBeenCalled())
    const body = vi.mocked(postData).mock.calls[0]![1] as Record<string, unknown>
    expect(body.paid_on).toBe('2026-11-01')
    expect(body.period_start).toBe('2026-11-01')
    expect(body.period_end).toBe('2026-11-30')
  })

  it('sends a credit budget with no amount, the default period, and nothing the user did not ask for', async () => {
    vi.mocked(postData).mockResolvedValue({ payment_id: 'e1', project_id: 'p1' } as never)
    renderWithProviders(<AddBudgetDialog open onClose={() => undefined} />, { locale: 'ar' })
    await choose('budget-client', 'Club')
    await choose('budget-project', 'Launch')
    fireEvent.change(screen.getByLabelText(/المرجع/), { target: { value: 'TR-1' } })
    fireEvent.click(screen.getByTestId('mode-credit'))
    fireEvent.click(screen.getByTestId('budget-submit'))
    await waitFor(() => expect(postData).toHaveBeenCalled())
    const body = vi.mocked(postData).mock.calls[0]![1] as Record<string, unknown>
    expect(body.payment_mode).toBe('credit')
    expect('amount' in body).toBe(false)
    expect(body.period_start).toBeNull()
    expect(body.period_end).toBeNull()
    expect('platform_plan' in body).toBe(false)
  })

  it('BUDGET-PERFORMANCE-OPEN-001 — «على الأداء» asks for no amount, no limit and no split, and sends none', async () => {
    vi.mocked(postData).mockResolvedValue({ payment_id: 'e1', project_id: 'p1' } as never)
    renderWithProviders(<AddBudgetDialog open onClose={() => undefined} />, { locale: 'ar' })
    await choose('budget-client', 'Club')
    await choose('budget-project', 'Launch')
    fireEvent.change(screen.getByLabelText(/المرجع/), { target: { value: 'عقد على الأداء' } })
    const chips = screen.getByTestId('budget-mode')
    fireEvent.click(within(chips).getByTestId('mode-performance'))
    expect(within(chips).getByTestId('mode-performance')).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByText('مفتوحة بلا مبلغ')).toBeInTheDocument()
    expect(screen.queryByLabelText(/المبلغ/)).toBeNull()
    expect(screen.queryByTestId('ceiling-chip')).toBeNull()
    expect(screen.queryByTestId('mode-planned')).toBeNull()
    fireEvent.click(screen.getByTestId('budget-submit'))
    await waitFor(() => expect(postData).toHaveBeenCalled())
    const body = vi.mocked(postData).mock.calls[0]![1] as Record<string, unknown>
    expect(body.payment_mode).toBe('performance')
    expect('amount' in body).toBe(false)
    expect('platform_plan' in body).toBe(false)
  })

  it('BUDGET-ADD-FIXED-001 — «إضافة مبلغ» from a budget whose row carries no client name still submits, by ids', async () => {
    vi.mocked(postData).mockResolvedValue({ payment_id: 'e1', project_id: 'p1' } as never)
    renderWithProviders(
      <AddBudgetDialog open onClose={() => undefined} fixed={{ clientId: 'c1', clientName: '', projectId: 'p1', projectName: 'Launch', remaining: 1_818, periodEnd: null, mode: 'direct' }} />,
      { locale: 'ar' },
    )
    expect(screen.getByTestId('budget-fixed-target')).toHaveTextContent(/^Launch$/)
    fireEvent.change(screen.getByLabelText(/المبلغ/), { target: { value: '80000' } })
    fireEvent.change(screen.getByLabelText(/المرجع/), { target: { value: 'DEC-2026' } })
    expect(screen.getByTestId('budget-submit')).toBeEnabled()
    fireEvent.click(screen.getByTestId('budget-submit'))
    await waitFor(() => expect(postData).toHaveBeenCalled())
    const body = vi.mocked(postData).mock.calls[0]![1] as Record<string, unknown>
    expect(body).toMatchObject({ client_workspace_id: 'c1', project_id: 'p1', amount: 80_000, reference: 'DEC-2026' })
  })

  it('BUDGET-PERIOD-SIMPLE-001 — the period shows its three choices at once; «تاريخ نهاية» opens one date', async () => {
    renderWithProviders(<AddBudgetDialog open onClose={() => undefined} />, { locale: 'ar' })
    expect(await screen.findByTestId('period-open')).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByTestId('period-this_month')).toHaveTextContent('حتى نهاية الشهر')
    expect(screen.queryByLabelText(/تنتهي في/)).toBeNull()
    fireEvent.click(screen.getByTestId('period-custom'))
    expect(screen.getByLabelText(/تنتهي في/)).toBeInTheDocument()
    expect(screen.queryByLabelText(/^من/)).toBeNull()
  })
})

describe('mode, period and split helpers', () => {
  it('the presets are exact ranges; open is the smart default (first spend, no end)', () => {
    const now = new Date(2026, 10, 13)
    expect(presetRange('open', now)).toEqual({ start: '', end: '' })
    expect(presetRange('this_month', now)).toEqual({ start: '2026-11-01', end: '2026-11-30' })
    expect(presetRange('next_month', now)).toEqual({ start: '2026-12-01', end: '2026-12-31' })
    expect(presetRange('from_today', now)).toEqual({ start: '2026-11-13', end: '' })
    expect(presetRange('custom', now)).toBeNull()
    expect(presetOf('2026-11-01', '2026-11-30', now)).toBe('this_month')
    expect(presetOf('2026-11-05', '2026-11-20', now)).toBe('custom')
  })

  it('the split adds up to 100 with each platform once; the payload is percentages', () => {
    expect(planState(emptyPlan()).ok).toBe(false)
    const ok = [{ provider: 'snapchat', value: '60' }, { provider: 'meta', value: '40' }]
    expect(planState(ok)).toEqual({ sum: 100, ok: true })
    expect(planState([{ provider: 'snapchat', value: '60' }, { provider: 'snapchat', value: '40' }]).ok).toBe(false)
    expect(planState([{ provider: 'snapchat', value: '60' }, { provider: 'meta', value: '30' }]).ok).toBe(false)
    expect(planPayload(ok)).toEqual([{ provider: 'snapchat', percent: 60 }, { provider: 'meta', percent: 40 }])
  })

  it('the chips and the split editor are controlled', () => {
    const onMode = vi.fn(); const onPlanned = vi.fn(); const onRows = vi.fn(); const onPreset = vi.fn()
    render(<ModeChips mode="direct" planned={false} onMode={onMode} onPlanned={onPlanned} ar />)
    fireEvent.click(screen.getByTestId('mode-credit')); fireEvent.click(screen.getByTestId('mode-planned'))
    expect(onMode).toHaveBeenCalledWith('credit'); expect(onPlanned).toHaveBeenCalledWith(true)

    render(<PlanEditor rows={[{ provider: 'snapchat', value: '50' }]} onRows={onRows} ar />)
    fireEvent.click(screen.getByTestId('plan-add'))
    expect(onRows).toHaveBeenCalled()
    expect(screen.getByTestId('plan-sum')).toHaveAttribute('data-ok', 'false')

    render(<PeriodChoice preset="open" start="" end="" onPreset={onPreset} onStart={vi.fn()} onEnd={vi.fn()} ar idPrefix="t" />)
    fireEvent.click(screen.getByTestId('period-this_month'))
    expect(onPreset).toHaveBeenCalledWith('this_month', expect.objectContaining({ end: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) }))
  })

  it('BUDGET-MONTH-FOLLOWS-DATE-001 — «حتى نهاية الشهر» is the month of the budget date, not of today', () => {
    const onPreset = vi.fn()
    render(<PeriodChoice preset="open" start="" end="" onPreset={onPreset} onStart={vi.fn()} onEnd={vi.fn()} ar idPrefix="a" anchor="2026-11-01" />)
    fireEvent.click(screen.getByTestId('period-this_month'))
    expect(onPreset).toHaveBeenCalledWith('this_month', { start: '2026-11-01', end: '2026-11-30' })
    // Read as a calendar day, never through UTC: the 1st stays the 1st.
    expect(anchorDay('2026-11-01').getDate()).toBe(1)
    expect(anchorDay('2026-11-01').getMonth()).toBe(10)
  })
})

describe('BUDGET-LOGIC-001 — the board says why a budget is in its class, and filters by class', () => {
  beforeEach(() => { vi.clearAllMocks(); signInWith(['funding.manage']) })
  afterEach(() => signOut())

  it('a row reads its pace: the run-out day at the last 3 days rate, warning when it runs out before the period ends', async () => {
    serve([base({ status: 'low', pace_3d: 500, run_out_date: '2026-11-25', period_end: '2026-11-30', days_left: 6 })], base())
    renderWithProviders(<BudgetsPage />, { locale: 'ar' })
    const pace = within(await screen.findByTestId('budget-row-p1')).getByTestId('row-pace')
    expect(pace).toHaveTextContent('يخلص')
    expect(pace).toHaveTextContent('11/25')
    expect(pace).toHaveTextContent('500 ر.س/يوم')
    expect(pace).toHaveAttribute('data-early', 'true')
    expect(screen.getByTestId('row-status')).toHaveAttribute('title', expect.stringContaining('حد التنبيه'))
  })

  it('no pace, no line: an untouched budget shows nothing invented', async () => {
    serve([base()], base())
    renderWithProviders(<BudgetsPage />, { locale: 'ar' })
    expect(within(await screen.findByTestId('budget-row-p1')).queryByTestId('row-pace')).toBeNull()
  })

  it('the classes carry counts in action order, and one press shows only that class', async () => {
    serve([
      base({ project_id: 'p1', status: 'ok' }),
      base({ project_id: 'p2', status: 'low' }),
      base({ project_id: 'p3', status: 'low' }),
      base({ project_id: 'p4', status: 'over' }),
    ], base())
    renderWithProviders(<BudgetsPage />, { locale: 'ar' })
    const strip = await screen.findByTestId('budget-classes')
    expect([...strip.querySelectorAll('button')].map((b) => b.getAttribute('data-testid'))).toEqual(['budget-class-all', 'budget-class-over', 'budget-class-low', 'budget-class-ok'])
    expect(within(strip).getByTestId('budget-class-low')).toHaveTextContent('2')
    fireEvent.click(within(strip).getByTestId('budget-class-low'))
    await waitFor(() => expect(screen.queryByTestId('budget-row-p1')).toBeNull())
    expect(screen.getByTestId('budget-row-p2')).toBeInTheDocument()
    expect(screen.getByTestId('budget-row-p3')).toBeInTheDocument()
    expect(screen.queryByTestId('budget-row-p4')).toBeNull()
  })
})

describe('FIN-ADD-NEW-CLIENT-001 / FIN-ADD-SIMPLE-001 — the add dialog for finance', () => {
  beforeEach(() => { vi.clearAllMocks(); signInWith(['funding.manage']) })
  afterEach(() => signOut())

  it('lists every client with «إضافة عميل جديد» on top; adding turns the same box into the name, and the project follows', async () => {
    vi.mocked(postData).mockResolvedValue({ payment_id: 'e1', project_id: 'p9' } as never)
    renderWithProviders(<AddBudgetDialog open onClose={() => undefined} />, { locale: 'ar' })
    fireEvent.click(await screen.findByTestId('budget-client-toggle'))
    expect(await screen.findByRole('option', { name: 'Club' })).toBeInTheDocument()
    fireEvent.change(screen.getByTestId('budget-client-search'), { target: { value: 'قطوف وحلا' } })
    fireEvent.click(screen.getByTestId('budget-client-add'))

    expect(screen.getByTestId('budget-client-input')).toHaveValue('قطوف وحلا')
    expect(screen.getByTestId('budget-client-new')).toHaveTextContent('عميل جديد')
    // The project takes the client's name and is new too.
    expect(screen.getByTestId('budget-project-toggle')).toHaveTextContent('قطوف وحلا')
    expect(screen.getByTestId('budget-project-new')).toBeInTheDocument()

    // The reference is required: nothing is sent without it.
    fireEvent.click(screen.getByRole('button', { name: '5,000' }))
    expect(screen.getByTestId('budget-submit')).toBeDisabled()
    fireEvent.change(screen.getByLabelText(/المرجع/), { target: { value: 'INV-77' } })
    fireEvent.click(screen.getByTestId('budget-submit'))
    await waitFor(() => expect(postData).toHaveBeenCalled())
    expect(vi.mocked(postData).mock.calls[0]![1]).toMatchObject({ client_name: 'قطوف وحلا', project_name: 'قطوف وحلا', amount: 5_000, reference: 'INV-77' })
  })

  it('CLIENT-NAME-ONE-001 — a client typed with a project name is that project: one press picks its client, never a new client', async () => {
    vi.mocked(getData).mockImplementation(async (url: string) => {
      if (url === '/funding/options') return { clients: [{ id: 'c1', name: 'ديوان القهوة 1kcoffee' }], projects: [{ id: 'p1', client_workspace_id: 'c1', name: 'ويم ماركت' }] } as never
      if (url.includes('/disclaimer')) return DISCLAIMER as never
      return {} as never
    })
    vi.mocked(postData).mockResolvedValue({ payment_id: 'e1', project_id: 'p1' } as never)
    renderWithProviders(<AddBudgetDialog open onClose={() => undefined} />, { locale: 'ar' })
    fireEvent.click(await screen.findByTestId('budget-client-toggle'))
    fireEvent.change(screen.getByTestId('budget-client-search'), { target: { value: 'ويم ماركت ' } })
    fireEvent.click(screen.getByTestId('budget-client-add'))

    const home = await screen.findByTestId('budget-project-home')
    expect(home).toHaveTextContent('ديوان القهوة 1kcoffee')
    fireEvent.click(screen.getByRole('button', { name: '5,000' }))
    fireEvent.change(screen.getByLabelText(/المرجع/), { target: { value: 'INV-1' } })
    // Nothing is sent as a new client of a project's name.
    expect(screen.getByTestId('budget-submit')).toBeDisabled()

    fireEvent.click(home)
    expect(screen.queryByTestId('budget-project-home')).toBeNull()
    fireEvent.click(screen.getByTestId('budget-submit'))
    await waitFor(() => expect(postData).toHaveBeenCalled())
    expect(vi.mocked(postData).mock.calls[0]![1]).toMatchObject({ client_name: 'ديوان القهوة 1kcoffee', project_name: 'ويم ماركت' })
  })

  it('splits evenly to exactly 100, keeps a share between 0 and 100, and shows each share in riyals', () => {
    expect(planState(evenSplit([{ provider: 'snapchat', value: '' }, { provider: 'meta', value: '' }, { provider: 'tiktok', value: '' }]))).toEqual({ sum: 100, ok: true })
    expect(cleanPercent('150')).toBe('100')
    expect(cleanPercent('33.456')).toBe('33.45')
    expect(cleanPercent('4a0')).toBe('40')
    render(<PlanEditor rows={[{ provider: 'snapchat', value: '60' }, { provider: 'meta', value: '30' }]} onRows={() => undefined} ar total={5_000} />)
    expect(screen.getAllByTestId('plan-row-amount')[0]).toHaveTextContent('3,000')
    expect(screen.getByTestId('plan-sum')).toHaveTextContent('باقي')
    expect(screen.getByTestId('plan-fill')).toBeInTheDocument()
  })
})
