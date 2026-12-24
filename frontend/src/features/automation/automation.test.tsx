import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { AutomationPage } from './AutomationPage'
import { moreWords } from './ruleIcons'
import type { AutomationRule, Catalog } from './api'
import { renderWithProviders, signInWith, signOut } from '@/test/utils'
import { DialogHost } from '@/components/ui/DialogHost'
import { useProject } from '@/stores/project'

vi.mock('./api', () => ({
  getCatalog: vi.fn(), getSummary: vi.fn(), getTargets: vi.fn(), getMetricSupport: vi.fn(), listRules: vi.fn(), listActions: vi.fn(), listChanges: vi.fn(),
  saveRule: vi.fn(), toggleRule: vi.fn(), deleteRule: vi.fn(), dryRunRule: vi.fn(), runRuleNow: vi.fn(), previewRule: vi.fn(),
}))
import { dryRunRule, getCatalog, getMetricSupport, getSummary, getTargets, listActions, listRules, previewRule, saveRule, toggleRule } from './api'

const catalog: Catalog = {
  metrics: [
    { key: 'spend', ar: 'الإنفاق', en: 'Spend', kind: 'money', needs: ['spend'] }, { key: 'roas', ar: 'العائد', en: 'ROAS', kind: 'ratio', needs: ['revenue', 'spend'] },
    { key: 'cpa', ar: 'تكلفة النتيجة', en: 'Cost per result', kind: 'money', needs: ['spend', 'conversions'] }, { key: 'delivery_status', ar: 'حالة العرض', en: 'Delivery status', kind: 'status', needs: [] },
  ],
  operators: ['gt', 'gte', 'lt', 'lte', 'eq'], windows: [1, 3, 7, 14, 30],
  actions: [{ key: 'notify', ar: 'تنبيه', en: 'Notify', executable: false }, { key: 'pause', ar: 'إيقاف', en: 'Turn off', executable: true }, { key: 'budget_decrease', ar: 'خفض', en: 'Decrease daily budget', executable: true }, { key: 'bid_adjust', ar: 'مزايدة', en: 'Adjust bid', executable: false }],
  frequencies: ['hourly', 'daily'], modes: ['monitor', 'recommend', 'auto'], levels: ['campaign', 'ad_set', 'ad'], objectives: ['sales', 'traffic', 'awareness'],
  providers: {}, autonomy: { pause: false, budget_decrease: false },
}

const rule: AutomationRule = {
  id: 'r1', name: 'Cut losers', enabled: true, mode: 'recommend', level: 'campaign', logic: 'all', scope: { platforms: ['tiktok'] },
  conditions: [{ metric: 'spend', operator: 'gt', value: 500, window_days: 3 }, { metric: 'roas', operator: 'lt', value: 3, window_days: 3 }],
  action: { type: 'pause' }, schedule: { frequency: 'hourly', timezone: 'Asia/Riyadh' }, cooldown_hours: 24, min_spend: null,
  last_run_at: null, next_run_at: null, last_result: null,
}

/** AUTO-RULES-UI-010 — the rules dashboard: what the rules did, the rules, and the builder. */
describe('the automated rules page', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useProject.setState({ currentProjectId: 'proj' })
    signInWith(['campaigns.view', 'campaigns.pause', 'campaigns.budget.change', 'ai.manage'])
    vi.mocked(getCatalog).mockResolvedValue(catalog)
    vi.mocked(getSummary).mockResolvedValue({ days: 7, all: 263, turn_on: 0, turn_off: 3, budget: 260, bid: 0, notified: 0, failed: 1, awaiting_approval: 4, rules_enabled: 5, rules_disabled: 0, rules_idle_30d: 0 })
    vi.mocked(listRules).mockResolvedValue({ rules: [rule] })
    vi.mocked(listActions).mockResolvedValue({ actions: [] })
    vi.mocked(previewRule).mockResolvedValue({ results: [] })
    vi.mocked(getMetricSupport).mockResolvedValue({ days: 30, providers: { tiktok: { has_data: true, reported: ['clicks', 'conversions', 'impressions', 'spend'] } } })
    vi.mocked(getTargets).mockResolvedValue({ accounts: [{ id: 'a1', provider: 'tiktok', name: 'Jood' }], campaigns: [{ id: 'c1', provider: 'tiktok', name: 'Spring', status: 'active', account_id: 'a1', daily_budget: 100, currency: 'SAR' }], ad_sets: [] })
  })
  afterEach(() => signOut())

  it('shows the summary and each rule as a sentence with its last result', async () => {
    renderWithProviders(<AutomationPage />, { locale: 'en' })

    expect(await screen.findByTestId('automation-card-all')).toHaveTextContent('263')
    expect(screen.getByTestId('automation-card-all')).toHaveTextContent('Budget 260')
    expect(await screen.findByTestId('automation-conditions-r1')).toHaveTextContent('If Spend (last 3 days) > 500 AND ROAS (last 3 days) < 3')
    expect(screen.getByTestId('automation-result-r1')).toHaveTextContent("Rule hasn't run yet")
    /* The picked mode says the design's short word; its full words stay its name and title (OPS-V2-RULE-CARD-ROOM-001). */
    const picked = screen.getByTestId('automation-mode-r1-recommend')
    expect(picked).toHaveTextContent('Approval')
    expect(picked).toHaveAttribute('aria-label', 'Recommend for approval')
  })

  /* OPS-V2-AUTOMATION-BOARD-001 — a rule is a card: «إذا» → «إذن» in the change's colour, its last runs, what it executed and what waits. */
  it('draws each rule as a card with its condition, its change and what it did lately', async () => {
    vi.mocked(listRules).mockResolvedValue({ rules: [
      { ...rule, activity: { runs: ['proposed', 'none', 'executed'], executed_7d: 2, waiting: 1 } },
      { ...rule, id: 'r2', name: 'Quiet one', enabled: false, mode: 'monitor', action: { type: 'notify' }, activity: { runs: [], executed_7d: 0, waiting: 0 } },
    ] })
    renderWithProviders(<AutomationPage />, { locale: 'ar' })

    const card = await screen.findByTestId('automation-rule-r1')
    expect(card).toHaveTextContent('> 500')
    expect(card).toHaveTextContent('إيقاف')
    expect(screen.getByTestId('automation-then-r1').className).toContain('bg-danger')
    expect(within(screen.getByTestId('automation-runs-r1')).getAllByTitle('طلبت موافقة')).toHaveLength(1)
    expect(screen.getByTestId('automation-executed-r1')).toHaveTextContent('2')
    expect(screen.getByTestId('automation-waiting-r1')).toHaveTextContent('1')
    // The rule that is off reads grey, has not run, and has nothing waiting.
    expect(screen.getByTestId('automation-then-r2').className).toContain('bg-text-muted')
    expect(screen.getByTestId('automation-result-r2')).toHaveTextContent('لم تُشغَّل بعد')
    expect(screen.queryByTestId('automation-waiting-r2')).toBeNull()
    // The tiles: one rule on of two, one request waiting with the rule that filed it.
    expect(screen.getByTestId('automation-card-on')).toHaveTextContent('1 من 2')
    expect(screen.getByTestId('automation-card-awaiting')).toHaveTextContent('Cut losers')
  })

  it('saves the mode pressed on the card, and asks before a rule may execute on its own', async () => {
    vi.mocked(saveRule).mockResolvedValue({ ...rule, mode: 'monitor' })
    renderWithProviders(<><AutomationPage /><DialogHost /></>, { locale: 'en' })

    fireEvent.click(await screen.findByTestId('automation-mode-r1-monitor'))
    await waitFor(() => expect(saveRule).toHaveBeenCalledWith('proj', expect.objectContaining({ id: 'r1', mode: 'monitor', conditions: rule.conditions }), 'r1'))

    vi.mocked(saveRule).mockClear()
    fireEvent.click(screen.getByTestId('automation-mode-r1-auto'))
    expect(await screen.findByTestId('dialog-confirm')).toHaveTextContent('Turn on auto-execute')
    expect(saveRule).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('dialog-confirm'))
    await waitFor(() => expect(saveRule).toHaveBeenCalledWith('proj', expect.objectContaining({ mode: 'auto' }), 'r1'))
  })

  /* AUTO-RULES-AGENTS-009 — a rule an agent drafted says so until a person reviews it. */
  it('marks an agent\u2019s draft, and only that rule', async () => {
    vi.mocked(listRules).mockResolvedValue({ rules: [rule, { ...rule, id: 'r9', name: 'Drafted', enabled: false, mode: 'monitor', origin: 'agent', drafted_by_agent: 'campaign' }] })
    renderWithProviders(<AutomationPage />, { locale: 'ar' })

    expect(await screen.findByTestId('automation-agent-draft-r9')).toHaveTextContent('مسودة من وكيل')
    expect(screen.queryByTestId('automation-agent-draft-r1')).not.toBeInTheDocument()
  })

  it('turns a rule off and shows a dry run without changing anything', async () => {
    vi.mocked(toggleRule).mockResolvedValue({ ...rule, enabled: false })
    vi.mocked(dryRunRule).mockResolvedValue({ run: {} as never, results: [{ provider: 'tiktok', name: 'Spring', external_id: '9', level: 'campaign', matched: true, status: 'would_pause', metrics: { 'spend@3d': 600, 'roas@3d': 1.5 }, before: null, after: null }] })
    renderWithProviders(<AutomationPage />, { locale: 'en' })

    fireEvent.click(await screen.findByTestId('automation-toggle-r1'))
    await waitFor(() => expect(toggleRule).toHaveBeenCalledWith('proj', 'r1', false))

    fireEvent.click(screen.getByTestId('automation-dry-r1'))
    const row = await screen.findByTestId('automation-dry-row')
    expect(row).toHaveTextContent('Spring')
    expect(row).toHaveTextContent('roas@3d: 1.5')
    expect(row).toHaveTextContent('Would ask: pause')
  })

  /** CONS-I-DRYRUN — the dry run names the indicator in Arabic, writes the value with its mark, and gives the exact reason. */
  it('shows a dry run by the indicators Arabic names with the exact reason for «بيانات غير كافية», never cpa@7d', async () => {
    vi.mocked(dryRunRule).mockResolvedValue({ run: {} as never, results: [
      { provider: 'meta', name: 'Winter', external_id: '1', level: 'campaign', matched: false, status: 'skipped_no_figure', metrics: { 'cpa@7d': null, 'budget_utilization@1d': null }, before: null, after: null,
        readings: [
          { metric: 'cpa', window_days: 7, name_ar: 'تكلفة النتيجة (آخر 7 أيام)', name_en: 'Cost per result (last 7 d)', kind: 'money', value: 0.27, currency: 'USD', text_ar: '0.27 $', reason_code: null, reason_ar: null },
          { metric: 'budget_utilization', window_days: 1, name_ar: 'استهلاك الميزانية اليومية %', name_en: 'Daily budget used %', kind: 'percent', value: null, currency: null, text_ar: 'غير متوفرة', reason_code: 'no_daily_budget', reason_ar: 'المنصة ما زوّدتنا بميزانية يومية لهذي الحملة' },
        ],
        reason: { code: 'no_daily_budget', ar: 'بيانات غير كافية: استهلاك الميزانية اليومية % — المنصة ما زوّدتنا بميزانية يومية لهذي الحملة' } },
    ] })
    renderWithProviders(<AutomationPage />, { locale: 'ar' })

    fireEvent.click(await screen.findByTestId('automation-dry-r1'))
    const row = await screen.findByTestId('automation-dry-row')
    expect(row).toHaveTextContent('تكلفة النتيجة (آخر 7 أيام): 0.27 $')
    expect(row).toHaveTextContent('غير متوفرة')
    expect(row).not.toHaveTextContent('cpa@7d')
    expect(screen.getByTestId('automation-dry-reason')).toHaveTextContent('بيانات غير كافية: استهلاك الميزانية اليومية % — المنصة ما زوّدتنا بميزانية يومية')
  })

  /* AUTO-RULES-CONDITIONS-004 — «only metrics each provider actually supports»: said before the rule is saved. */
  it('names the platforms in scope that never report what a condition needs, and accuses none it has not heard from', async () => {
    renderWithProviders(<AutomationPage />, { locale: 'en' })

    fireEvent.click(await screen.findByTestId(`automation-edit-${rule.id}`))
    const builder = await screen.findByTestId('rule-builder')
    // Condition 0 is Spend (reported); condition 1 is ROAS, which needs revenue — TikTok never sent any.
    await waitFor(() => expect(within(builder).getByTestId('rule-condition-support-1')).toHaveTextContent(/TikTok/))
    expect(within(builder).queryByTestId('rule-condition-support-0')).toBeNull()
  })

  it('describes what was observed and never claims the platform does not support the metric', async () => {
    renderWithProviders(<AutomationPage />, { locale: 'en' })

    fireEvent.click(await screen.findByTestId(`automation-edit-${rule.id}`))
    const builder = await screen.findByTestId('rule-builder')
    const note = await within(builder).findByTestId('rule-condition-support-1')
    expect(note).toHaveTextContent(/last 30 days/)
    expect(note).toHaveTextContent(/missing, delayed, or not accessible/)
    expect(note.textContent).not.toMatch(/unsupported|does not support|never report/i)
  })

  it('says nothing about a platform that has no data yet — that is not known, not unsupported', async () => {
    vi.mocked(getMetricSupport).mockResolvedValue({ days: 30, providers: { tiktok: { has_data: false, reported: [] } } })
    renderWithProviders(<AutomationPage />, { locale: 'en' })

    fireEvent.click(await screen.findByTestId(`automation-edit-${rule.id}`))
    const builder = await screen.findByTestId('rule-builder')
    await within(builder).findByTestId('rule-condition-1')
    expect(within(builder).queryByTestId('rule-condition-support-1')).toBeNull()
  })

  it('opens a ready agent as a filled-in rule in «recommend» mode, and offers only what the catalogue can run (OPS-READY-AGENTS-001)', async () => {
    vi.mocked(saveRule).mockResolvedValue({ ...rule, id: 'r3' })
    renderWithProviders(<AutomationPage />, { locale: 'en' })

    const agent = await screen.findByTestId('automation-agent-high_cpa')
    // «Stop the waste» needs `conversions`, which this catalogue does not offer: it is not shown.
    expect(screen.queryByTestId('automation-agent-waste_stop')).toBeNull()
    fireEvent.click(agent)
    const builder = await screen.findByTestId('rule-builder')
    expect(within(builder).getByTestId('rule-name')).toHaveValue('High cost per result')
    fireEvent.click(within(builder).getByTestId('rule-save'))

    await waitFor(() => expect(saveRule).toHaveBeenCalledWith('proj', expect.objectContaining({
      name: 'High cost per result', mode: 'recommend', action: { type: 'budget_decrease', percent: 20 },
      conditions: [{ metric: 'cpa', operator: 'gt', value: 100, window_days: 7 }, { metric: 'spend', operator: 'gt', value: 200, window_days: 7 }],
    }), undefined))
  })

  it('builds a rule with scope, AND/OR conditions, a budget action and a mode', async () => {
    vi.mocked(saveRule).mockResolvedValue({ ...rule, id: 'r2' })
    renderWithProviders(<AutomationPage />, { locale: 'en' })

    const create = await screen.findByTestId('automation-new')
    await waitFor(() => expect(create).not.toBeDisabled())
    fireEvent.click(create)
    const builder = await screen.findByTestId('rule-builder')
    fireEvent.change(within(builder).getByTestId('rule-name'), { target: { value: 'Budget cut' } })
    fireEvent.click(within(builder).getByTestId('rule-narrow'))
    fireEvent.click(await within(builder).findByText('Jood', { exact: false }))
    fireEvent.click(within(builder).getByTestId('rule-logic-any'))
    fireEvent.click(within(builder).getByTestId('rule-action-budget_decrease'))
    fireEvent.change(within(builder).getByTestId('rule-action-percent'), { target: { value: '20' } })
    fireEvent.click(within(builder).getByTestId('rule-mode-monitor'))
    fireEvent.click(within(builder).getByTestId('rule-save'))

    await waitFor(() => expect(saveRule).toHaveBeenCalledWith('proj', expect.objectContaining({
      name: 'Budget cut', logic: 'any', mode: 'monitor', scope: { account_ids: ['a1'] }, action: { type: 'budget_decrease', percent: 20 },
    }), undefined))
  })

  /* OPS-V2-RULE-BUILDER-001 / OPS-V2-RULE-PREVIEW-001 — «إذا» → «إذن» follow the choices, and «لو شُغّلت الآن» judges the rule before it is saved. */
  it('draws the rule as it is built and judges it beside the form before it is saved', async () => {
    vi.mocked(previewRule).mockResolvedValue({ results: [
      { provider: 'tiktok', name: 'Spring', external_id: '9', level: 'campaign', matched: true, status: 'would_pause', metrics: {}, before: null, after: null },
      { provider: 'tiktok', name: 'Summer', external_id: '8', level: 'campaign', matched: false, status: 'not_matched', metrics: {}, before: null, after: null },
      { provider: 'tiktok', name: 'Autumn', external_id: '7', level: 'campaign', matched: false, status: 'skipped_no_figure', metrics: {}, before: null, after: null },
    ] })
    renderWithProviders(<AutomationPage />, { locale: 'en' })

    fireEvent.click(await screen.findByTestId(`automation-edit-${rule.id}`))
    const builder = await screen.findByTestId('rule-builder')
    expect(within(builder).getByTestId('rule-if')).toHaveTextContent('> 500')
    expect(within(builder).getByTestId('rule-then').className).toContain('bg-danger')

    await waitFor(() => expect(previewRule).toHaveBeenCalledWith('proj', expect.objectContaining({ id: 'r1', conditions: rule.conditions, action: { type: 'pause' } })))
    const stats = await within(builder).findByTestId('rule-preview-stats')
    await waitFor(() => expect(stats).toHaveTextContent('1Match now3Judged1No figure'))
    expect(within(builder).getByTestId('rule-preview-list')).toHaveTextContent('Spring')
    expect(within(builder).getByTestId('rule-preview-list')).not.toHaveTextContent('Summer')

    fireEvent.click(within(builder).getByTestId('rule-action-budget_decrease'))
    expect(within(builder).getByTestId('rule-then').className).toContain('bg-warning')
    expect(within(builder).getByTestId('rule-then')).toHaveTextContent('−10%')
  })

  it('limits a rule to the objectives it judges and saves them in its scope (RULES-OBJECTIVE-SCOPE-001)', async () => {
    vi.mocked(saveRule).mockResolvedValue({ ...rule, id: 'r3' })
    renderWithProviders(<AutomationPage />, { locale: 'en' })

    const create = await screen.findByTestId('automation-new')
    await waitFor(() => expect(create).not.toBeDisabled())
    fireEvent.click(create)
    const builder = await screen.findByTestId('rule-builder')
    fireEvent.change(within(builder).getByTestId('rule-name'), { target: { value: 'Sales only' } })
    const picker = within(builder).getByTestId('rule-objectives')
    fireEvent.click(within(picker).getByText('Sales'))
    fireEvent.click(within(builder).getByTestId('rule-save'))

    await waitFor(() => expect(saveRule).toHaveBeenCalledWith('proj', expect.objectContaining({ name: 'Sales only', scope: { objectives: ['sales'] } }), undefined))
  })

  it('says who is told, keeps one on, and saves the choice in the action (OPS-V2-RULE-NOTIFY-001)', async () => {
    vi.mocked(saveRule).mockResolvedValue({ ...rule, id: 'r4' })
    renderWithProviders(<AutomationPage />, { locale: 'en' })

    const create = await screen.findByTestId('automation-new')
    await waitFor(() => expect(create).not.toBeDisabled())
    fireEvent.click(create)
    const builder = await screen.findByTestId('rule-builder')
    fireEvent.change(within(builder).getByTestId('rule-name'), { target: { value: 'Tell finance' } })
    const me = within(builder).getByTestId('rule-notify-me')
    expect(me).toHaveAttribute('aria-checked', 'true')
    expect(me).toHaveTextContent('You')
    expect(me).toBeDisabled() // the last one on stays on
    fireEvent.click(within(builder).getByTestId('rule-notify-finance'))
    expect(me).not.toBeDisabled()
    fireEvent.click(me)
    expect(within(builder).getByTestId('rule-notify-finance')).toBeDisabled()
    fireEvent.click(within(builder).getByTestId('rule-save'))

    await waitFor(() => expect(saveRule).toHaveBeenCalledWith('proj', expect.objectContaining({ name: 'Tell finance', action: expect.objectContaining({ notify: ['finance'] }) }), undefined))
  })
})

describe('the rule card counts the conditions it does not draw', () => {
  it('says two in the Arabic dual, never «و2 شروط أخرى»', () => {
    expect(moreWords(1, true)).toBe('وشرط آخر')
    expect(moreWords(2, true)).toBe('وشرطان آخران')
    expect(moreWords(3, true)).toBe('و3 شروط أخرى')
    expect(moreWords(2, false)).toBe('and 2 more conditions')
  })
})

/** OPS-V2-PHONE-001 — on a phone the card keeps «إذا → إذن» on one line and its buttons together. */
describe('the rule card on a narrow screen', () => {
  it('never stacks the sentence and wraps its buttons as one group', async () => {
    vi.clearAllMocks()
    useProject.setState({ currentProjectId: 'proj' })
    signInWith(['campaigns.view', 'campaigns.pause', 'campaigns.budget.change', 'ai.manage'])
    vi.mocked(getCatalog).mockResolvedValue(catalog)
    vi.mocked(getSummary).mockResolvedValue({ days: 7, all: 0, turn_on: 0, turn_off: 0, budget: 0, bid: 0, notified: 0, failed: 0, awaiting_approval: 0, rules_enabled: 1, rules_disabled: 0, rules_idle_30d: 0 })
    vi.mocked(getTargets).mockResolvedValue({ accounts: [], campaigns: [], ad_sets: [] })
    vi.mocked(getMetricSupport).mockResolvedValue({ days: 30, providers: { tiktok: { has_data: true, reported: ['spend'] } } })
    vi.mocked(listRules).mockResolvedValue({ rules: [rule] })
    vi.mocked(listActions).mockResolvedValue({ actions: [] })
    renderWithProviders(<AutomationPage />)

    const sentence = await screen.findByTestId('automation-sentence-r1')
    expect(sentence.className).not.toMatch(/flex-col/)
    const actions = screen.getByTestId('automation-actions-r1')
    for (const id of ['automation-dry-r1', 'automation-run-r1', 'automation-edit-r1', 'automation-delete-r1']) {
      expect(within(actions).getByTestId(id)).toBeInTheDocument()
    }
    signOut()
  })

  /* OPS-V2-RULE-HEAD-ONE-LINE-001 — the Owner chose the design's head on one line (it supersedes the name's own line of
     OPS-V2-RULE-CARD-ROOM-001): the name gives way with «…» and keeps its whole text in its title; «خفض الميزانية اليومية»
     keeps the icons' room. */
  it('keeps the head on one line with the whole name in its title, and the words the icons\u2019 room', async () => {
    vi.clearAllMocks()
    useProject.setState({ currentProjectId: 'proj' })
    signInWith(['campaigns.view', 'campaigns.pause', 'campaigns.budget.change', 'ai.manage'])
    vi.mocked(getCatalog).mockResolvedValue(catalog)
    vi.mocked(getSummary).mockResolvedValue({ days: 7, all: 0, turn_on: 0, turn_off: 0, budget: 0, bid: 0, notified: 0, failed: 0, awaiting_approval: 0, rules_enabled: 1, rules_disabled: 0, rules_idle_30d: 0 })
    vi.mocked(getTargets).mockResolvedValue({ accounts: [], campaigns: [], ad_sets: [] })
    vi.mocked(getMetricSupport).mockResolvedValue({ days: 30, providers: { tiktok: { has_data: true, reported: ['spend'] } } })
    vi.mocked(listRules).mockResolvedValue({ rules: [rule] })
    vi.mocked(listActions).mockResolvedValue({ actions: [] })
    renderWithProviders(<AutomationPage />)

    const nameRow = await screen.findByTestId('automation-name-row-r1')
    expect(within(nameRow).getByTestId('automation-modes-r1')).toBeInTheDocument()
    expect(nameRow.className).not.toMatch(/flex-col/)
    const name = within(nameRow).getByTitle(rule.name)
    expect(name.className).toMatch(/line-clamp-2/)
    expect(screen.getByTestId('automation-rule-r1').className).toMatch(/@container/)
    const then = screen.getByTestId('automation-then-r1')
    expect(then.querySelector('span.hidden')?.className).toMatch(/@lg:flex/)
    expect(then.querySelector('span.hidden')?.className).not.toMatch(/\bsm:flex/)
    signOut()
  })
})
