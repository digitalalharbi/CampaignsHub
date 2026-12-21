import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { ApprovalsPage } from './ApprovalsPage'
import type { Proposal } from './api'
import { renderWithProviders, signInWith, signOut } from '@/test/utils'
import { useProject } from '@/stores/project'

vi.mock('./api', () => ({ listProposals: vi.fn(), decideProposal: vi.fn(), getAutonomy: vi.fn(), setAutonomy: vi.fn(), getMandate: vi.fn(), grantMandate: vi.fn(), revokeMandate: vi.fn(), getSpendCaps: vi.fn(), setSpendCap: vi.fn(), liftSpendCap: vi.fn(), getRebalancePlans: vi.fn() }))
import { decideProposal, getAutonomy, listProposals, setAutonomy } from './api'

const proposal = (over: Partial<Proposal> = {}): Proposal => ({
  id: 'p1', agent: 'campaign', provider: 'meta', external_account_id: 'a1', target_type: 'campaign', target_external_id: 'cmp_1',
  action: 'set_daily_budget', payload: { daily_budget: 110 }, currency: 'USD', reason: 'ROAS is twice the target', status: 'pending',
  violations: [], decided_at: null, decision_note: null, expires_at: null, executed_at: null, created_at: null, ...over,
})

const LIMITS = { max_increase_percent: 20, daily_budget_ceiling: null }

const ladder = (cls: 'pause' | 'budget_decrease', over = {}) => ({
  class: cls, eligible: false, decided: 3, approved: 3, rate: 1, first_decided_at: null, days: 8, failed_recent: 0,
  needs: ['history_days', 'decided_count'], granted: false, ...over,
})
const AUTONOMY = { classes: [ladder('pause'), ladder('budget_decrease')], requirements: { min_days: 30, min_decided: 10, min_approval_rate: 0.9 } }

/** AGENTS-APPROVAL-GATEWAY-001 — the queue only asks; it never claims what the server did not do. */
describe('the approvals queue', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useProject.setState({ currentProjectId: 'proj' })
    signInWith(['campaigns.pause', 'campaigns.budget.change', 'ai.view'])
    vi.mocked(getAutonomy).mockResolvedValue(AUTONOMY)
  })
  afterEach(() => signOut())

  /** CONS-I-APPROVAL — «ميزانية يومية 36 €» was raw: the request leads with the display currency and keeps the platform figure beside it. */
  it('shows a budget request in the display currency after conversion, the platform figure beside it', async () => {
    const eur = proposal({ payload: { daily_budget: 36 }, current_daily_budget: 30, currency: 'EUR', display: { currency: 'USD', daily_budget: 39.6, current_daily_budget: 33, converted: true, source_currency: 'EUR', reason: null } })
    vi.mocked(listProposals).mockResolvedValue({ proposals: [eur], limits: LIMITS })

    renderWithProviders(<ApprovalsPage />, { locale: 'ar' })

    // APPROVALS-DECISION-WORDS-001 — the card says what approving does: the change, its size, from and to.
    expect(await screen.findByTestId('proposal-p1-decision')).toHaveTextContent('رفع الميزانية اليومية 20%: من 33 $ (30 €) إلى 39.6 $ (36 €)')
  })

  // FX-APPLY-001 — a withheld figure is «—» + ⚠ + «بانتظار سعر صرف (EUR)», never the raw «36 €» standing as the budget.
  it('shows the figure as withheld, never the raw platform number, when no rate exists to convert it', async () => {
    const eur = proposal({ payload: { daily_budget: 36 }, currency: 'EUR', display: { currency: 'USD', daily_budget: null, current_daily_budget: null, converted: false, source_currency: 'EUR', reason: 'no_rate' } })
    vi.mocked(listProposals).mockResolvedValue({ proposals: [eur], limits: LIMITS })

    renderWithProviders(<ApprovalsPage />, { locale: 'ar' })

    const row = await screen.findByTestId('proposal-p1')
    expect(row).toHaveTextContent('تعديل الميزانية اليومية إلى — ⚠ بانتظار سعر صرف (EUR)')
    expect(row).not.toHaveTextContent('36 €')
  })

  /** APPROVALS-CARDS-001 (Owner, 2026-12-21) — the request in the alert and rule cards' logic: «لماذا» → «القرار» in the change's colour. */
  it('reads «لماذا» → «القرار», a stop in red and a raise in green, one column kept', async () => {
    const stop = proposal({ id: 's1', action: 'pause', payload: null, reason: 'Spend with no result' })
    const raise = proposal({ id: 'r1', payload: { daily_budget: 120 }, current_daily_budget: 100 })
    vi.mocked(listProposals).mockResolvedValue({ proposals: [stop, raise], limits: LIMITS })

    renderWithProviders(<ApprovalsPage />, { locale: 'ar' })

    const sentence = await screen.findByTestId('proposal-s1-sentence')
    expect(sentence).toHaveTextContent('لماذا')
    expect(sentence).toHaveTextContent('القرار')
    expect(screen.getByTestId('proposal-s1-decision').closest('div')?.className).toMatch(/bg-danger/)
    expect(screen.getByTestId('proposal-r1-decision').closest('div')?.className).toMatch(/bg-success/)
    expect(screen.getByTestId('approvals-list').className).not.toMatch(/grid-cols-2/)
  })

  /** APPROVALS-TARGET-NAMES-001 — the page names the ad group or ad and where it sits, not a platform id; it can be filtered to the waiting ones. */
  it('names the ad or ad group a request is about, with its campaign, and filters to the waiting ones', async () => {
    const ad = proposal({ id: 'ad1', target_type: 'ad', target_external_id: 'ad_9', action: 'pause', payload: null, target: { name: 'Story 18 — Box', status: 'active', campaign: 'Box Winners', ad_set: 'Broad group' } })
    const done = proposal({ id: 'done1', status: 'executed', target_type: 'ad_set', target_external_id: 'set_2', action: 'resume', payload: null, target: { name: 'Retargeting group', status: 'paused', campaign: 'Winners', ad_set: null } })
    vi.mocked(listProposals).mockResolvedValue({ proposals: [done, ad], limits: LIMITS })

    renderWithProviders(<ApprovalsPage />, { locale: 'en' })

    const row = await screen.findByTestId('proposal-ad1')
    expect(row).toHaveTextContent('Story 18 — Box')
    expect(row).toHaveTextContent('Campaign: Box Winners')
    expect(row).toHaveTextContent('Group: Broad group')
    expect(row).not.toHaveTextContent('ad_9')
    expect(screen.getByTestId('proposal-done1')).toHaveTextContent('Retargeting group')

    expect(screen.queryByTestId('approvals-limits')).not.toBeInTheDocument()
  })

  it('pages the full queue without losing decisions and filters by status and name', async () => {
    vi.mocked(listProposals).mockResolvedValue({
      proposals: Array.from({ length: 13 }, (_, i) => proposal({ id: `p${i}`, target: { name: `Campaign ${i}`, status: 'active', campaign: null, ad_set: null }, status: i === 0 ? 'pending' : 'executed' })),
      limits: LIMITS,
    })
    renderWithProviders(<ApprovalsPage />, { locale: 'en' })
    expect(await screen.findByTestId('proposal-p0')).toBeInTheDocument()
    expect(screen.queryByTestId('proposal-p6')).toBeNull()
    fireEvent.click(screen.getByTestId('approvals-next'))
    expect(screen.getByTestId('proposal-p6')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('approvals-filter-pending'))
    expect(screen.getByTestId('proposal-p0-approve')).toBeInTheDocument()
    expect(screen.queryByTestId('proposal-p6')).toBeNull()
    fireEvent.click(screen.getByTestId('approvals-filter-history'))
    fireEvent.change(screen.getByTestId('approvals-search'), { target: { value: 'Campaign 12' } })
    expect(screen.getByTestId('proposal-p12')).toBeInTheDocument()
    expect(screen.queryByTestId('proposal-p12-approve')).toBeNull()
    expect(decideProposal).not.toHaveBeenCalled()
  })

  it('shows the request and its reason, and asks the server to approve', async () => {
    vi.mocked(listProposals).mockResolvedValue({ proposals: [proposal()], limits: LIMITS })
    vi.mocked(decideProposal).mockResolvedValue(proposal({ status: 'blocked', violations: ['execution_not_enabled_for_provider'] }))

    renderWithProviders(<ApprovalsPage />, { locale: 'en' })

    expect(await screen.findByTestId('proposal-p1')).toHaveTextContent('Set the daily budget to 110 $')
    expect(screen.getByTestId('proposal-p1')).toHaveTextContent('ROAS is twice the target')

    fireEvent.click(screen.getByTestId('proposal-p1-approve'))
    await waitFor(() => expect(decideProposal).toHaveBeenCalledWith('proj', 'p1', 'approve'))
  })

  /** APPROVALS-DECISION-WORDS-001 — the rule's name sits under the campaign, its measurements in a closed «التفاصيل», the decision on the card. */
  it('puts the rule under the campaign, its measurements folded, and decides on the card itself', async () => {
    const ruled = proposal({
      target_type: 'ad_set', action: 'pause', payload: null,
      target: { name: 'Sales — KSA', status: 'active', campaign: 'Winter Sales', ad_set: null },
      reason: 'Rule «Pause when spend has no results» (campaign «Winter Sales»): spend@7d = 120; result_count@7d = 0; age_days@7d = 41.88',
    })
    vi.mocked(listProposals).mockResolvedValue({ proposals: [ruled], limits: LIMITS })
    vi.mocked(decideProposal).mockResolvedValue(ruled)

    renderWithProviders(<ApprovalsPage />, { locale: 'ar' })

    expect(await screen.findByTestId('proposal-p1-decision')).toHaveTextContent('إيقاف المجموعة')
    expect(screen.getByTestId('proposal-p1-rule')).toHaveTextContent('Pause when spend has no results')
    const details = screen.getByTestId('proposal-p1-details')
    expect(details).not.toHaveAttribute('open')
    expect(details).toHaveTextContent('عمر الإعلان: 42 يومًا')
    expect(details).not.toHaveTextContent('41.88')
    expect(screen.queryByTestId('proposal-p1-open')).not.toBeInTheDocument()

    fireEvent.click(screen.getByTestId('proposal-p1-reject'))
    await waitFor(() => expect(decideProposal).toHaveBeenCalledWith('proj', 'p1', 'reject'))
  })

  it('says why a blocked request was stopped, in words, and offers no decision on it', async () => {
    vi.mocked(listProposals).mockResolvedValue({
      proposals: [proposal({ status: 'blocked', violations: ['increase_exceeds_cap'] })],
      limits: LIMITS,
    })

    renderWithProviders(<ApprovalsPage />, { locale: 'en' })

    expect(await screen.findByTestId('proposal-p1-violations')).toHaveTextContent('larger than the single-change cap')
    expect(screen.queryByTestId('proposal-p1-approve')).not.toBeInTheDocument()
    expect(screen.getByTestId('proposal-p1')).toHaveTextContent('Blocked')
  })

  /** AGENTS-VERIFY-001 — an executed change says what the platform showed afterwards; nothing is claimed before the read-back. */
  it('says whether the platform confirmed an executed change, and says nothing before it was read back', async () => {
    vi.mocked(listProposals).mockResolvedValue({
      proposals: [
        proposal({ id: 'ok', status: 'executed', verification: 'verified' }),
        proposal({ id: 'bad', status: 'executed', verification: 'mismatch' }),
        proposal({ id: 'wait', status: 'executed', verification: null }),
      ],
      limits: LIMITS,
    })

    renderWithProviders(<ApprovalsPage />, { locale: 'en' })

    expect(await screen.findByTestId('proposal-ok-verification')).toHaveTextContent('Confirmed on the platform')
    expect(screen.getByTestId('proposal-bad-verification')).toHaveTextContent('Platform does not show the change')
    expect(screen.queryByTestId('proposal-wait-verification')).not.toBeInTheDocument()
  })

  it('offers no decision to someone who may not make one', async () => {
    signInWith(['ai.view'])
    vi.mocked(listProposals).mockResolvedValue({ proposals: [proposal()], limits: LIMITS })

    renderWithProviders(<ApprovalsPage />, { locale: 'ar' })

    expect(await screen.findByTestId('proposal-p1')).toBeInTheDocument()
    expect(screen.queryByTestId('proposal-p1-approve')).not.toBeInTheDocument()
  })

  it('says «blocked — nothing was sent» for an unenabled platform instead of «approved»', async () => {
    vi.mocked(listProposals).mockResolvedValue({
      proposals: [proposal({ status: 'blocked', violations: ['execution_not_enabled_for_provider'] })],
      limits: LIMITS,
    })

    renderWithProviders(<ApprovalsPage />, { locale: 'en' })

    expect(await screen.findByTestId('proposal-p1-violations')).toHaveTextContent('nothing was sent to the platform')
  })

  it('shows what the record still lacks, and offers no switch until it qualifies', async () => {
    signInWith(['campaigns.pause', 'campaigns.budget.change', 'ai.view', 'ai.manage'])
    vi.mocked(listProposals).mockResolvedValue({ proposals: [], limits: LIMITS })

    renderWithProviders(<ApprovalsPage />, { locale: 'en' })

    expect(await screen.findByTestId('autonomy-pause')).toHaveTextContent('history too short')
    expect(screen.queryByTestId('autonomy-pause-toggle')).not.toBeInTheDocument()
  })

  it('lets an owner switch on a class that qualifies', async () => {
    signInWith(['campaigns.pause', 'campaigns.budget.change', 'ai.view', 'ai.manage'])
    vi.mocked(listProposals).mockResolvedValue({ proposals: [], limits: LIMITS })
    vi.mocked(getAutonomy).mockResolvedValue({ ...AUTONOMY, classes: [ladder('pause', { eligible: true, needs: [] }), ladder('budget_decrease')] })
    vi.mocked(setAutonomy).mockResolvedValue({ ...AUTONOMY, classes: [ladder('pause', { eligible: true, needs: [], granted: true }), ladder('budget_decrease')] })

    renderWithProviders(<ApprovalsPage />, { locale: 'en' })
    fireEvent.click(await screen.findByTestId('autonomy-pause-toggle'))

    await waitFor(() => expect(setAutonomy).toHaveBeenCalledWith('proj', 'pause', true))
    expect(await screen.findByTestId('autonomy-pause')).toHaveTextContent('On')
  })
})
