import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { BillingPage } from './BillingPage'
import type { PlatformPlan, PlatformRevenue } from './api'
import { renderWithProviders } from '@/test/utils'

vi.mock('./api', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>)
  return {
    ...actual,
    fetchPlans: vi.fn(),
    fetchSubscriptions: vi.fn(),
    fetchRevenue: vi.fn(),
    updatePlan: vi.fn(),
  }
})

import { fetchPlans, fetchRevenue, fetchSubscriptions, updatePlan } from './api'

function plan(over: Partial<PlatformPlan> = {}): PlatformPlan {
  return {
    id: 'p1', code: 'growth', name: 'Growth', name_ar: 'النمو', price_monthly: '300.00',
    price_annual: '3000.00', currency: 'SAR',
    trial_fee: '0.00', trial_days: 0, minimum_commitment_months: 0,
    is_active: true, is_public: true, contact_sales: false,
    features: [], limits: [], subscribers: { active: 2, total: 5 },
    ...over,
  }
}

function revenue(over: Partial<PlatformRevenue> = {}): PlatformRevenue {
  return {
    committed_monthly: [
      { currency: 'SAR', monthly: '600.00', subscriptions: 2 },
      { currency: 'USD', monthly: '80.00', subscriptions: 1 },
    ],
    collection_status: 'not_implemented',
    note: 'Committed subscription value only.',
    ...over,
  }
}

describe('BillingPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(fetchPlans).mockResolvedValue({ plans: [plan()] })
    vi.mocked(fetchSubscriptions).mockResolvedValue({ subscriptions: [], meta: { total: 0 } })
    vi.mocked(fetchRevenue).mockResolvedValue(revenue())
  })

  /** A plan with 5 subscribers of whom 2 are active has 2 customers — one number would say 5. */
  it('shows active subscribers against the total, not one blended count', async () => {
    renderWithProviders(<BillingPage />, { route: '/admin/billing', locale: 'en' })

    await waitFor(() => expect(screen.getByTestId('plan-growth')).toBeInTheDocument())
    expect(screen.getByTestId('plan-growth')).toHaveTextContent('2 active of 5')
  })

  /** Deactivating stops new sign-ups; the page must say that rather than leave it to be guessed. */
  /**
   * The console explains what a change reaches — and what it deliberately does not.
   *
   * The price IS editable now (PLAN-PAID-001 puts it under the platform owner's control), and the
   * screen has to say what that means: new subscribers only. That is not reassurance, it is how the
   * system works — a subscription captures `unit_amount` when it is assigned and every renewal reads
   * that column, so the catalogue governs quotes and the subscription governs bills.
   */
  it('explains, in the editor, that a price change reaches new subscribers only', async () => {
    renderWithProviders(<BillingPage />, { route: '/admin/billing', locale: 'en' })

    fireEvent.click(await screen.findByTestId('plan-edit-growth'))
    expect(screen.getByText(/A new price reaches new subscribers only; every existing subscription keeps its own/)).toBeInTheDocument()
    expect(screen.queryByText(/price is not editable here/)).not.toBeInTheDocument()
  })

  /**
   * ADMIN-PLANS-002 — the card READS the plan; its terms change in one window.
   *
   * The card shows the price, the offer, subscribers, every cap and what the plan includes without
   * a single input, so the owner can compare plans side by side; an empty cap reads «unlimited».
   */
  it('shows each plan as a card that reads, and opens its terms in one window', async () => {
    vi.mocked(fetchPlans).mockResolvedValue({ plans: [plan({ limits: { clients: 5 }, features: { reports: true }, trial_days: 30, trial_fee: '9.00' })] })
    renderWithProviders(<BillingPage />, { route: '/admin/billing', locale: 'en' })

    const card = await screen.findByTestId('plan-growth')
    expect(card.querySelector('input:not([role=switch])')).toBeNull()
    expect(screen.getByTestId('plan-caps-growth')).toHaveTextContent('Clients5')
    expect(screen.getByTestId('plan-caps-growth')).toHaveTextContent('Projects∞')
    expect(card).toHaveTextContent('30-day offer at 9 SAR')

    fireEvent.click(screen.getByTestId('plan-edit-growth'))
    expect(screen.getByTestId('plan-editor')).toBeInTheDocument()
    expect(screen.getByTestId('plan-parts-price')).toHaveAttribute('aria-selected', 'true')
  })

  /** Both prices are editable, and an empty annual field withdraws the plan from the yearly term. */
  it('offers the monthly and annual price, and says what is missing instead of greying save', async () => {
    vi.mocked(updatePlan).mockResolvedValue({ plan: { id: 'p1', code: 'growth', name: 'Growth' } } as never)
    renderWithProviders(<BillingPage />, { route: '/admin/billing', locale: 'en' })

    fireEvent.click(await screen.findByTestId('plan-edit-growth'))

    // ADMIN-CONTROL-SAVE-001 applied to plans: «حفظ» is pressable and says why nothing was sent.
    expect(screen.getByTestId('plan-save-growth')).not.toBeDisabled()
    fireEvent.click(screen.getByTestId('plan-save-growth'))
    expect(screen.getByTestId('plan-nochange-growth')).toBeInTheDocument()
    expect(updatePlan).not.toHaveBeenCalled()

    fireEvent.change(screen.getByTestId('plan-price-annual-growth'), { target: { value: '' } })
    fireEvent.click(screen.getByTestId('plan-save-growth'))
    // A change without an explanation is still not sent: a commercial decision nobody wrote a
    // reason for is one nobody can defend later. The page says so.
    expect(screen.getByTestId('plan-reason-growth-missing')).toBeInTheDocument()
    expect(updatePlan).not.toHaveBeenCalled()

    fireEvent.change(screen.getByTestId('plan-reason-growth-text'), { target: { value: 'Withdrawn from the annual term for Q4.' } })
    fireEvent.click(screen.getByTestId('plan-save-growth'))

    // An empty annual field is null, not zero: withdrawn from the term, not sold for nothing.
    /*
      The WHOLE commercial state, not the two fields that changed.

      Prices, the offer, the commitment and the caps are one decision — the discount is what the
      commitment buys — so they travel together, and a `null` cap means unlimited rather than a cap
      of nothing.
    */
    await waitFor(() => expect(updatePlan).toHaveBeenCalledWith('p1', {
      price_monthly: '300.00',
      price_annual: null,
      trial_fee: '0.00',
      trial_days: 0,
      minimum_commitment_months: 0,
      limits: { projects: null, clients: null, connections: null, team_members: null, reports_per_month: null },
      features: { campaign_tracking: false, reports: false, ai_assist: false, white_label: false },
      reason: 'Withdrawn from the annual term for Q4.',
    }))
  })

  /** A ready reason is one press, so the usual change needs no typing. */
  it('takes a ready reason for a plan change', async () => {
    vi.mocked(updatePlan).mockResolvedValue({ plan: plan() })
    renderWithProviders(<BillingPage />, { route: '/admin/billing', locale: 'en' })

    fireEvent.click(await screen.findByTestId('plan-edit-growth'))
    fireEvent.change(screen.getByTestId('plan-price-monthly-growth'), { target: { value: '350.00' } })
    fireEvent.click(screen.getByText('New pricing for new subscribers'))
    fireEvent.click(screen.getByTestId('plan-save-growth'))

    await waitFor(() => expect(updatePlan).toHaveBeenCalled())
    expect(vi.mocked(updatePlan).mock.calls[0][1]).toMatchObject({ price_monthly: '350.00', reason: 'New pricing for new subscribers' })
  })

  /** What a plan INCLUDES is data the owner edits, not a paragraph somebody rewrites. */
  it('turns a plan’s services on and off', async () => {
    vi.mocked(updatePlan).mockResolvedValue({ plan: { id: 'p1', code: 'growth', name: 'Growth' } } as never)
    vi.mocked(fetchPlans).mockResolvedValue({ plans: [plan({ features: { campaign_tracking: true, reports: false } })] })
    renderWithProviders(<BillingPage />, { route: '/admin/billing', locale: 'en' })

    fireEvent.click(await screen.findByTestId('plan-edit-growth'))
    fireEvent.click(screen.getByTestId('plan-parts-services'))
    expect(screen.getByTestId('plan-feature-growth-campaign_tracking')).toBeChecked()
    expect(screen.getByTestId('plan-feature-growth-reports')).not.toBeChecked()

    fireEvent.click(screen.getByTestId('plan-feature-growth-reports'))
    fireEvent.change(screen.getByTestId('plan-reason-growth-text'), { target: { value: 'Reports are included from this month.' } })
    fireEvent.click(screen.getByTestId('plan-save-growth'))

    await waitFor(() => expect(updatePlan).toHaveBeenCalled())
    expect(vi.mocked(updatePlan).mock.calls[0][1].features).toMatchObject({ campaign_tracking: true, reports: true })
  })

  /**
   * Three availability axes, and they are genuinely three questions — LAUNCH-PRICING-001.
   *
   * ACTIVE is «does this plan work at all». PUBLIC is «is it offered at signup» — Enterprise is
   * active and not public, which is how a plan is real and held back. CONTACT SALES is «does it
   * publish a price», which is what stops its 0.00 being read as free.
   *
   * Asserted one by one because collapsing them would be the bug: a single switch would mean
   * withdrawing a plan from signup also stopped it working for everyone already on it.
   */
  it('toggles each of a plan’s three availability axes on its own', async () => {
    // Built from the same factory as every other fixture — a hand-written partial drifted out of
    // shape and nothing caught it, because the typecheck was running against no files at all.
    vi.mocked(updatePlan).mockResolvedValue({ plan: plan({ is_active: false }) })
    renderWithProviders(<BillingPage />, { route: '/admin/billing', locale: 'en' })

    await waitFor(() => expect(screen.getByTestId('plan-growth')).toBeInTheDocument())

    fireEvent.click(screen.getByLabelText('Active'))
    await waitFor(() => expect(updatePlan).toHaveBeenCalledWith('p1', { is_active: false }))

    fireEvent.click(screen.getByLabelText('Offered at signup'))
    await waitFor(() => expect(updatePlan).toHaveBeenCalledWith('p1', { is_public: false }))

    fireEvent.click(screen.getByLabelText('Sold by conversation'))
    await waitFor(() => expect(updatePlan).toHaveBeenCalledWith('p1', { contact_sales: true }))
  })

  /**
   * The offer, the commitment and the caps are editable here — the owner's decision of 2026-08-09.
   *
   * «All prices, limits, the offer and the commitment manageable from /admin» was true of the two
   * prices and of nothing else: the introductory month, the commitment behind it and every cap the
   * backend enforces were seeder literals, so changing one was a deploy.
   */
  it('edits the introductory offer, the commitment and the caps', async () => {
    vi.mocked(updatePlan).mockResolvedValue({ plan: plan() })
    renderWithProviders(<BillingPage />, { route: '/admin/billing', locale: 'en' })

    fireEvent.click(await screen.findByTestId('plan-edit-growth'))
    fireEvent.change(screen.getByTestId('plan-intro-fee-growth'), { target: { value: '9.00' } })
    fireEvent.change(screen.getByTestId('plan-intro-days-growth'), { target: { value: '30' } })
    fireEvent.change(screen.getByTestId('plan-commitment-growth'), { target: { value: '3' } })
    fireEvent.click(screen.getByTestId('plan-parts-caps'))
    fireEvent.change(screen.getByTestId('plan-limit-growth-clients'), { target: { value: '5' } })
    fireEvent.change(screen.getByTestId('plan-reason-growth-text'), { target: { value: 'Launch offer on Growth.' } })
    fireEvent.click(screen.getByTestId('plan-save-growth'))

    await waitFor(() => expect(updatePlan).toHaveBeenCalled())
    const body = vi.mocked(updatePlan).mock.calls[0][1]
    expect(body).toMatchObject({ trial_fee: '9.00', trial_days: 30, minimum_commitment_months: 3 })
    // The cap that was typed is a number; the ones left blank stay unlimited.
    expect(body.limits).toMatchObject({ clients: 5, projects: null })
  })

  /**
   * The assertion this page exists to protect. The figure is a forward commitment, and the ledger it
   * is NOT drawn from belongs to agencies invoicing their own clients. Showing it as revenue would be
   * the most flattering lie the console could tell, so the qualification must be on screen — and
   * ABOVE the number, because a figure that size is read first.
   */
  it('says the figure is committed value and not money collected', async () => {
    renderWithProviders(<BillingPage />, { route: '/admin/billing', locale: 'en' })

    await waitFor(() => expect(screen.getByTestId('billing-tab-revenue')).toBeInTheDocument())
    fireEvent.click(screen.getByTestId('billing-tab-revenue'))

    await waitFor(() => expect(screen.getByTestId('revenue-honesty')).toBeInTheDocument())
    const note = screen.getByTestId('revenue-honesty')
    expect(note).toHaveTextContent('not money collected')
    expect(note).toHaveTextContent('agencies billing their own clients')
  })

  /** Currencies stand side by side. A blended total looks authoritative and means nothing. */
  it('reports each currency separately', async () => {
    renderWithProviders(<BillingPage />, { route: '/admin/billing', locale: 'en' })

    fireEvent.click(await screen.findByTestId('billing-tab-revenue'))

    await waitFor(() => expect(screen.getByTestId('committed-SAR')).toBeInTheDocument())
    expect(screen.getByTestId('committed-SAR')).toHaveTextContent('600 SAR')
    expect(screen.getByTestId('committed-USD')).toHaveTextContent('80 USD')
  })

  /** No active subscriptions means nothing committed — not a zero dressed as a result. */
  it('says nothing is committed rather than showing a zero', async () => {
    vi.mocked(fetchRevenue).mockResolvedValue(revenue({ committed_monthly: [] }))
    renderWithProviders(<BillingPage />, { route: '/admin/billing', locale: 'en' })

    fireEvent.click(await screen.findByTestId('billing-tab-revenue'))

    await waitFor(() =>
      expect(screen.getByText('No active subscriptions, so nothing is committed.')).toBeInTheDocument(),
    )
  })
})
