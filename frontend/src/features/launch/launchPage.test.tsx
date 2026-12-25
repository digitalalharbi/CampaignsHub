import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { LaunchPage } from './LaunchPage'
import { renderWithProviders, signInWith, signOut } from '@/test/utils'
import { useProject } from '@/stores/project'

vi.mock('./api', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>)
  return { ...actual, useLaunchOptions: vi.fn(), useLaunchPlans: vi.fn(), useLaunchStrategy: vi.fn(), splitBudget: vi.fn(), savePlan: vi.fn(), publishPlan: vi.fn(), useMetaPages: vi.fn(), useTikTokIdentities: vi.fn(), useTikTokPosts: vi.fn(), uploadLaunchFile: vi.fn() }
})
import { publishPlan, savePlan, splitBudget, uploadLaunchFile, useLaunchOptions, useLaunchPlans, useLaunchStrategy, useMetaPages, useTikTokIdentities, useTikTokPosts } from './api'

const ok = (data: unknown) => ({ data, isPending: false, isLoading: false, isError: false, error: null, refetch: vi.fn() })
const options = (state: 'available' | 'awaiting_credentials' = 'available') => ({
  accounts: [{ id: 'acc1', provider: 'meta', name: 'Razzah Meta', currency: 'SAR', state, launch_permitted: true, objectives: ['OUTCOME_SALES'] }],
  providers: [{ provider: 'meta', objectives: ['OUTCOME_SALES'], optimization_goals: ['OFFSITE_CONVERSIONS'], bid_strategies: [], placement_families: [], ad_set_refusal: null, ad_refusal: null, ad_fields: 'creative', countries_in_ad_set: true, bid_required: false }],
  creatives: { meta: [{ id: 'cr1', name: 'Hero', format: 'video', thumbnail_url: null }] },
  launch_permitted: true,
})
const plan = (over: Record<string, unknown> = {}) => ({
  id: 'pl1', name: 'Ramadan', objective: 'OUTCOME_SALES', status: 'draft', launch: false, unified_campaign_id: null,
  spec: { name: 'Ramadan', objective: 'OUTCOME_SALES', accounts: [{ external_account_id: 'acc1' }], ad_set: null, ad: null, tracking: null, launch: false },
  steps: [{ account_id: 'acc1', provider: 'meta', campaign: { status: 'pending' }, ad_set: null, ad: null, launched: null }],
  published_at: null, created_at: null,
  review: [{ account_id: 'acc1', provider: 'meta', account_name: 'Razzah Meta', currency: 'SAR', problems: [], step: { account_id: 'acc1', provider: 'meta', campaign: { status: 'pending' }, ad_set: null, ad: null, launched: null } }],
  ...over,
})

/** LAUNCH-SNAP-001 — the objective is asked first; the accounts sheet opens after it. */
async function chooseObjective(goal = 'traffic') {
  fireEvent.click(await screen.findByTestId(`launch-objective-${goal}`))
  fireEvent.click(screen.getByTestId('launch-objective-next'))
}

/** LAUNCH-FLOW-001 — every ready account comes ticked; a test that needs one makes sure it is, rather than pressing it off. */
async function tick(id: string) {
  const box = await screen.findByTestId(`launch-account-${id}`) as HTMLInputElement
  if (!box.checked) fireEvent.click(box)
}

/**
 * LAUNCH-FLOW-001 — the guided pass, TikTok's order: accounts → content → audience → budget and duration, each «التالي» opening the
 * next step with its defaults; the last one («مراجعة ونشر») lands on the summary. The name is then set from the summary's «تعديل».
 */
async function build({ creative = 'cr1', budget = '60' }: { creative?: string | null; budget?: string } = {}) {
  await chooseObjective()
  await tick('acc1')
  fireEvent.click(screen.getByTestId('launch-next'))                       // → content
  if (creative) fireEvent.click(await screen.findByTestId(`launch-creative-${creative}`))
  fireEvent.click(screen.getByTestId('launch-next'))                       // → audience (automatic: Saudi Arabia)
  fireEvent.click(screen.getByTestId('launch-next'))                       // → budget and duration
  fireEvent.change(await screen.findByTestId('launch-budget-acc1'), { target: { value: budget } })
  fireEvent.click(screen.getByTestId('launch-next'))                       // → the summary
  fireEvent.click(screen.getByTestId('launch-edit-info'))
  fireEvent.change(screen.getByTestId('launch-name'), { target: { value: 'Ramadan' } })
  fireEvent.click(screen.getByTestId('launch-next'))                       // «تم»
}

/** LAUNCH-001 / LAUNCH-STEPS-001 — one page of sections, «نشر» at the foot, and nothing sent before the confirmation. */
describe('the launch page', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    signInWith(['campaigns.view', 'campaigns.create', 'campaigns.launch'])
    useProject.setState({ currentProjectId: 'p1' } as never)
    vi.mocked(useLaunchOptions).mockReturnValue(ok(options()) as never)
    vi.mocked(useLaunchPlans).mockReturnValue(ok([]) as never)
    vi.mocked(useLaunchStrategy).mockReturnValue({ data: undefined, isPending: false } as never)
    vi.mocked(useMetaPages).mockReturnValue(ok({ pages: [] }) as never)
    vi.mocked(useTikTokIdentities).mockReturnValue(ok({ identities: [] }) as never)
    vi.mocked(useTikTokPosts).mockReturnValue(ok({ posts: [] }) as never)
    vi.mocked(savePlan).mockResolvedValue(plan() as never)
  })
  afterEach(() => { signOut(); useProject.setState({ currentProjectId: null } as never) })

  /** LAUNCH-IDENTITY-001 — TikTok's profile first, then a post of that profile as a Spark ad: its own caption, no ad text. */
  it('chooses the TikTok profile, then one of its posts, and saves a Spark ad under that profile', async () => {
    const tt = options()
    tt.accounts = [{ id: 'tt1', provider: 'tiktok', name: 'razzahavenu', currency: 'SAR', state: 'available', launch_permitted: true, objectives: ['WEB_CONVERSIONS'] }] as never
    tt.providers = [{ provider: 'tiktok', objectives: ['WEB_CONVERSIONS'], optimization_goals: ['CLICK'], bid_strategies: [], placement_families: [], ad_set_refusal: null, ad_refusal: null, ad_fields: 'tiktok_ad', countries_in_ad_set: true, bid_required: false }] as never
    tt.creatives = { tiktok: [] } as never
    vi.mocked(useLaunchOptions).mockReturnValue(ok(tt) as never)
    vi.mocked(useTikTokIdentities).mockReturnValue(ok({ identities: [
      { type: 'TT_USER', id: 'id-me', bc: null, name: 'Mohammed Alharbi', avatar: null },
      { type: 'BC_AUTH_TT', id: 'id-bc', bc: '900', name: 'razzahavenu | رزة افينيو', avatar: null },
      { type: 'AUTH_CODE', id: 'id-c1', bc: null, name: 'KHALID', avatar: null },
    ] }) as never)
    vi.mocked(useTikTokPosts).mockReturnValue(ok({ posts: [{ item_id: '7300001', text: 'خواتم رجالية', poster: 'https://p16.tiktokcdn.com/post.jpeg', duration: 20 }] }) as never)
    renderWithProviders(<LaunchPage />, { locale: 'ar', route: '/agency/launch' })
    await chooseObjective()
    await tick('tt1')
    fireEvent.click(screen.getByTestId('launch-sheet-close'))
    fireEvent.click(screen.getByTestId('launch-edit-content'))

    expect(await screen.findByTestId('launch-tiktok-identities')).toHaveTextContent('Mohammed Alharbi')
    expect(useTikTokIdentities).toHaveBeenCalledWith('p1', 'tt1')
    // The account's own profiles lead; a creator who authorised posts waits behind one line until it is opened.
    expect(screen.queryByTestId('launch-tiktok-identity-id-c1')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('launch-tiktok-creators-toggle'))
    expect(screen.getByTestId('launch-tiktok-identity-id-c1')).toHaveTextContent('KHALID')
    fireEvent.click(screen.getByTestId('launch-tiktok-identity-id-bc'))
    // The chosen profile stays as one line with «تغيير»; the list is out of the way of the posts.
    expect(screen.getByTestId('launch-tiktok-identity-chosen')).toHaveTextContent('razzahavenu | رزة افينيو')
    expect(screen.queryByTestId('launch-tiktok-identities')).not.toBeInTheDocument()
    expect(useTikTokPosts).toHaveBeenLastCalledWith('p1', 'tt1', { type: 'BC_AUTH_TT', id: 'id-bc', bc: '900' })
    fireEvent.click(await screen.findByTestId('launch-tiktok-post-7300001'))
    expect(screen.getByTestId('launch-tiktok-spark-note')).toBeInTheDocument()
    expect(screen.queryByTestId('launch-tiktok-text')).not.toBeInTheDocument()
    expect(screen.getAllByTestId('launch-preview')[0]).toHaveTextContent('razzahavenu | رزة افينيو')
    fireEvent.click(screen.getByTestId('launch-tiktok-cta-SHOP_NOW'))
    fireEvent.change(screen.getByTestId('launch-url'), { target: { value: 'https://razzahavenu.com/rings' } })
    expect(screen.getByTestId('launch-section-content')).toHaveAttribute('data-done', 'yes')
    fireEvent.click(screen.getByTestId('launch-sheet-close'))
    fireEvent.click(screen.getByTestId('launch-edit-info'))
    fireEvent.change(screen.getByTestId('launch-name'), { target: { value: 'Rings' } })
    fireEvent.click(screen.getByTestId('launch-obj-tiktok-WEB_CONVERSIONS'))
    fireEvent.click(screen.getByTestId('launch-opt-tiktok-CLICK'))
    fireEvent.click(screen.getByTestId('launch-sheet-close'))
    fireEvent.click(screen.getByTestId('launch-save'))

    await waitFor(() => expect(savePlan).toHaveBeenCalledWith('p1', expect.objectContaining({
      ad: expect.objectContaining({ tiktok: { call_to_action: 'SHOP_NOW', item_id: '7300001', identity: { type: 'BC_AUTH_TT', id: 'id-bc', bc: '900' } } }),
    }), null))
  })

  it('walks the sections once, then «نشر» saves the plan and publishes only through the confirmation', async () => {
    vi.mocked(publishPlan).mockResolvedValue(plan({ status: 'published', unified_campaign_id: 'uc1', steps: [{ account_id: 'acc1', provider: 'meta', campaign: { status: 'done', external_id: '5001' }, ad_set: null, ad: null, launched: null }] }) as never)
    renderWithProviders(<LaunchPage />, { locale: 'ar', route: '/agency/launch' })
    await build()

    // Every section is complete and says what it holds, each with «تعديل».
    const summary = await screen.findByTestId('launch-summary')
    expect(summary).toHaveTextContent('نشر حملتك الإعلانية')
    for (const id of ['goal', 'accounts', 'info', 'content', 'targeting', 'budget', 'schedule']) {
      expect(screen.getByTestId(`launch-section-${id}`)).toHaveAttribute('data-done', 'yes')
      expect(screen.getByTestId(`launch-edit-${id}`)).toHaveTextContent('تعديل')
    }
    expect(screen.getByTestId('launch-section-info')).toHaveTextContent('Ramadan')
    expect(screen.getByTestId('launch-section-targeting')).toHaveTextContent('تلقائي')
    expect(screen.getByTestId('launch-section-budget')).toHaveTextContent('60 ر.س يومية')
    expect(screen.getByTestId('launch-section-schedule')).toHaveTextContent('التشغيل باستمرار')
    expect(screen.getByTestId('launch-progress')).toHaveAttribute('aria-valuenow', '7')
    expect(savePlan).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTestId('launch-publish'))
    await waitFor(() => expect(savePlan).toHaveBeenCalledWith('p1', expect.objectContaining({
      name: 'Ramadan', objectives: { meta: 'OUTCOME_SALES' }, accounts: [{ external_account_id: 'acc1', daily_budget: 60 }],
      ad_set: expect.objectContaining({ name: 'Ramadan ــ Ad Set 1', countries: ['SA'], optimization_goal: { meta: 'OFFSITE_CONVERSIONS' } }),
      ad: expect.objectContaining({ name: 'Ramadan ــ Ad 1', creative_id: { meta: 'cr1' } }),
    }), null))
    // A clean save goes straight to the confirmation; nothing is published before it.
    expect(await screen.findByTestId('launch-confirm-dialog')).toHaveTextContent('ستُشغَّل الحملات فور إنشائها')
    expect(publishPlan).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('launch-confirm'))
    await waitFor(() => expect(publishPlan).toHaveBeenCalledWith('p1', 'pl1', undefined))
    expect(await screen.findByTestId('launch-results')).toHaveTextContent('5001')
    expect(screen.getByTestId('launch-status-published')).toBeInTheDocument()
    expect(screen.getByTestId('launch-open-campaign')).toHaveAttribute('href', '/agency/campaigns/p1/uc1')
    for (const [key, href] of [['campaigns', '/agency/campaigns'], ['analytics', '/agency/analytics'], ['leads', '/agency/leads'], ['forms', '/agency/forms'], ['reports', '/agency/reports']] as const) {
      expect(screen.getByTestId(`launch-follow-${key}`)).toHaveAttribute('href', href)
    }
  })

  /** LAUNCH-FLOW-001 — «التالي» to the budget with every default filled; the budget is a tap on a suggestion, the duration too. */
  it('walks accounts, content, audience and budget with defaults, and takes a suggested budget and a duration in days', async () => {
    renderWithProviders(<LaunchPage />, { locale: 'ar', route: '/agency/launch' })
    await chooseObjective('sales')
    expect((await screen.findByTestId('launch-account-acc1') as HTMLInputElement).checked).toBe(true)
    fireEvent.click(screen.getByTestId('launch-next'))
    expect(await screen.findByTestId('launch-step-content')).toBeInTheDocument()
    fireEvent.click(await screen.findByTestId('launch-creative-cr1'))
    fireEvent.click(screen.getByTestId('launch-next'))
    expect(screen.getByTestId('launch-step-targeting')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('launch-next'))
    expect(screen.getByTestId('launch-step-budget').closest('[role="dialog"]')).toHaveTextContent('الميزانية والمدة · 4/4')
    expect(screen.getByTestId('launch-next')).toBeDisabled()
    fireEvent.click(screen.getByTestId('launch-budget-pick-acc1-150'))
    fireEvent.click(screen.getByTestId('launch-duration-7'))
    expect(screen.getByTestId('launch-next')).toHaveTextContent('مراجعة ونشر')
    fireEvent.click(screen.getByTestId('launch-next'))

    expect(screen.getByTestId('launch-publish')).toBeEnabled()
    fireEvent.click(screen.getByTestId('launch-save'))
    await waitFor(() => expect(savePlan).toHaveBeenCalledWith('p1', expect.objectContaining({
      name: expect.stringMatching(/^\d{1,2}[A-Z][a-z]{2} \d{4} ــ Sales$/),
      objectives: { meta: 'OUTCOME_SALES' }, accounts: [{ external_account_id: 'acc1', daily_budget: 150 }],
      ad_set: expect.objectContaining({ optimization_goal: { meta: 'OFFSITE_CONVERSIONS' }, starts_at: null, ends_at: expect.stringMatching(/T23:59:00\+03:00$/) }),
    }), null))
  })

  /** LAUNCH-UPLOAD-001 — a video dropped on the content step runs on TikTok under the account's own profile, with the ad text. */
  it('takes a dropped video, shows it, and saves it for TikTok under the chosen profile', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:still')
    const tt = options()
    tt.accounts = [{ id: 'tt1', provider: 'tiktok', name: 'razzahavenu', currency: 'SAR', state: 'available', launch_permitted: true, objectives: ['TRAFFIC'] }] as never
    tt.providers = [{ provider: 'tiktok', objectives: ['TRAFFIC'], optimization_goals: ['CLICK'], bid_strategies: [], placement_families: [], ad_set_refusal: null, ad_refusal: null, ad_fields: 'tiktok_ad', countries_in_ad_set: true, bid_required: false }] as never
    tt.creatives = { tiktok: [] } as never
    vi.mocked(useLaunchOptions).mockReturnValue(ok(tt) as never)
    vi.mocked(useTikTokIdentities).mockReturnValue(ok({ identities: [
      { type: 'BC_AUTH_TT', id: 'id-bc', bc: '900', name: 'razzahavenu | رزة افينيو', avatar: null },
      { type: 'AUTH_CODE', id: 'id-c1', bc: null, name: 'KHALID', avatar: null },
    ] }) as never)
    vi.mocked(uploadLaunchFile).mockResolvedValue({ id: 'up1', status: 'ready', kind: 'video', name: 'ring.mp4', size: 10, received: 10, has_poster: false } as never)
    renderWithProviders(<LaunchPage />, { locale: 'ar', route: '/agency/launch' })
    await chooseObjective()
    fireEvent.click(screen.getByTestId('launch-next'))

    // A type the platforms do not take is refused in the page, before anything is sent.
    fireEvent.drop(await screen.findByTestId('launch-upload-drop'), { dataTransfer: { files: [new File(['x'], 'a.gif', { type: 'image/gif' })] } })
    expect(await screen.findByTestId('launch-upload-error')).toHaveTextContent('JPG')
    expect(uploadLaunchFile).not.toHaveBeenCalled()

    fireEvent.drop(screen.getByTestId('launch-upload-drop'), { dataTransfer: { files: [new File(['v'], 'ring.mp4', { type: 'video/mp4' })] } })
    expect(await screen.findByTestId('launch-upload-ready', {}, { timeout: 7000 })).toHaveTextContent('ring.mp4')
    expect(screen.getByTestId('launch-tiktok-upload-note')).toBeInTheDocument()
    // A creator's authorised posts run only as Spark ads: they are not offered for a new video.
    expect(screen.queryByTestId('launch-tiktok-creators')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('launch-tiktok-identity-id-bc'))
    fireEvent.change(screen.getByTestId('launch-tiktok-text'), { target: { value: 'خواتم رجالية' } })
    fireEvent.change(screen.getByTestId('launch-url'), { target: { value: 'https://razzahavenu.com/rings' } })
    expect(screen.getByTestId('launch-section-content')).toHaveAttribute('data-done', 'yes')
    fireEvent.click(screen.getByTestId('launch-sheet-close'))
    fireEvent.click(screen.getByTestId('launch-save'))
    await waitFor(() => expect(savePlan).toHaveBeenCalledWith('p1', expect.objectContaining({
      ad: expect.objectContaining({ upload_id: 'up1', tiktok: expect.objectContaining({ ad_text: 'خواتم رجالية', identity: { type: 'BC_AUTH_TT', id: 'id-bc', bc: '900' } }) }),
    }), null))
  }, 15000)

  it('keeps «نشر» off until every section is complete, and each section reopens its own sheet', async () => {
    renderWithProviders(<LaunchPage />, { locale: 'ar', route: '/agency/launch' })
    await chooseObjective()
    await tick('acc1')
    fireEvent.click(screen.getByTestId('launch-sheet-close'))

    expect(screen.getByTestId('launch-section-accounts')).toHaveAttribute('data-done', 'yes')
    // LAUNCH-FLOW-001 — the details come filled: the name in the Owner's style, the objective and optimisation the goal maps to.
    expect(screen.getByTestId('launch-section-info')).toHaveAttribute('data-done', 'yes')
    expect(screen.getByTestId('launch-section-info')).toHaveTextContent(/\d{1,2}[A-Z][a-z]{2} \d{4} ــ Traffic/)
    expect(screen.getByTestId('launch-section-content')).toHaveAttribute('data-done', 'no')
    expect(screen.getByTestId('launch-publish')).toBeDisabled()
    fireEvent.click(screen.getByTestId('launch-edit-info'))
    expect(await screen.findByTestId('launch-step-info')).toBeInTheDocument()
    // Choices are pressed, never picked from a list.
    expect(within(screen.getByTestId('launch-step-info')).queryAllByRole('combobox')).toHaveLength(0)
  })

  it('offers an account only the content it ran (LAUNCH-CREATIVES-PER-ACCOUNT-001)', async () => {
    const o = options()
    o.creatives = { meta: [
      { id: 'mine', name: 'Razzah ring', format: 'image', thumbnail_url: null, account_id: 'acc1' },
      { id: 'other', name: 'Another client', format: 'image', thumbnail_url: null, account_id: 'acc2' },
      { id: 'old', name: 'Unnamed account', format: 'image', thumbnail_url: null, account_id: null },
    ] } as never
    vi.mocked(useLaunchOptions).mockReturnValue(ok(o) as never)
    renderWithProviders(<LaunchPage />, { locale: 'ar', route: '/agency/launch' })
    await chooseObjective()
    await tick('acc1')
    fireEvent.click(screen.getByTestId('launch-sheet-close'))
    fireEvent.click(screen.getByTestId('launch-edit-content'))

    expect(await screen.findByTestId('launch-creative-mine')).toBeInTheDocument()
    expect(screen.getByTestId('launch-creative-old')).toBeInTheDocument()
    expect(screen.queryByTestId('launch-creative-other')).not.toBeInTheDocument()
  })

  it('sends a custom audience — places, age and gender — and says it on the page', async () => {
    renderWithProviders(<LaunchPage />, { locale: 'en', route: '/agency/launch' })
    await build()
    fireEvent.click(screen.getByTestId('launch-edit-targeting'))
    fireEvent.click(await screen.findByTestId('launch-audience-custom'))
    fireEvent.click(screen.getByTestId('launch-country-AE'))
    fireEvent.click(screen.getByTestId('launch-age-25-34'))
    fireEvent.click(screen.getByTestId('launch-gender-male'))
    fireEvent.click(screen.getByTestId('launch-next'))

    expect(screen.getByTestId('launch-section-targeting')).toHaveTextContent('Saudi Arabia, UAE · 25–34 · Men')
    fireEvent.click(screen.getByTestId('launch-save'))
    await waitFor(() => expect(savePlan).toHaveBeenCalledWith('p1', expect.objectContaining({
      ad_set: expect.objectContaining({ countries: ['SA', 'AE'], age_min: 25, age_max: 34, genders: 'male' }),
    }), null))

    // «Automatic» puts the audience back to Saudi Arabia, every age and gender.
    fireEvent.click(screen.getByTestId('launch-edit-targeting'))
    fireEvent.click(await screen.findByTestId('launch-audience-auto'))
    fireEvent.click(screen.getByTestId('launch-next'))
    expect(screen.getByTestId('launch-section-targeting')).toHaveTextContent('Automatic')
  })

  it('creates the campaign paused when the person chooses so, and the confirmation says no spend starts', async () => {
    renderWithProviders(<LaunchPage />, { locale: 'ar', route: '/agency/launch' })
    await build()
    fireEvent.click(screen.getByTestId('launch-edit-schedule'))
    fireEvent.click(await screen.findByTestId('launch-run-off'))
    fireEvent.click(screen.getByTestId('launch-next'))
    expect(screen.getByTestId('launch-section-schedule')).toHaveTextContent('تُنشأ موقوفة')

    fireEvent.click(screen.getByTestId('launch-publish'))
    expect(await screen.findByTestId('launch-confirm-dialog')).toHaveTextContent('تُنشأ موقوفة')
    await waitFor(() => expect(savePlan).toHaveBeenCalledWith('p1', expect.objectContaining({ launch: false }), null))
  })

  it('keeps an account awaiting credentials unselectable and says so, and blocks publishing on review problems', async () => {
    vi.mocked(useLaunchOptions).mockReturnValue(ok(options('awaiting_credentials')) as never)
    vi.mocked(useLaunchPlans).mockReturnValue(ok([plan({ review: [{ account_id: 'acc1', provider: 'meta', account_name: 'Razzah Meta', currency: 'SAR', problems: ['awaiting_credentials'], step: plan().steps[0] }] })]) as never)
    renderWithProviders(<LaunchPage />, { locale: 'ar', route: '/app/launch' })
    await chooseObjective()

    const box = await screen.findByTestId('launch-account-acc1')
    expect(box).toBeDisabled()
    expect(screen.getByTestId('launch-no-usable')).toBeInTheDocument()
    expect(screen.getByText('المنصة بانتظار بيانات اعتماد التطبيق')).toBeInTheDocument()
    expect(screen.getByTestId('launch-next')).toBeDisabled()

    fireEvent.click(screen.getByText('فتح'))   // the saved draft from history
    await screen.findByTestId('launch-review')
    expect(screen.getByTestId('launch-blocked')).toHaveTextContent('1')
    expect(screen.getByTestId('launch-publish')).toBeDisabled()
  })

  /** LAUNCH-CLAIM-RELEASE-001 — the person never reads the raw «launch_in_progress» code. */
  it('reads a held publish as a sentence, not the server code', async () => {
    vi.mocked(publishPlan).mockRejectedValue({ isAxiosError: true, response: { status: 409, data: { success: false, message: 'launch_in_progress', data: null, errors: null, meta: { request_id: 'r1' } } } } as never)
    renderWithProviders(<LaunchPage />, { locale: 'ar', route: '/agency/launch' })
    await build()
    fireEvent.click(screen.getByTestId('launch-publish'))
    fireEvent.click(await screen.findByTestId('launch-confirm'))

    const error = await screen.findByTestId('launch-publish-error')
    expect(error).toHaveTextContent('محاولة نشر سابقة')
    expect(error).not.toHaveTextContent('launch_in_progress')
  })

  /** LAUNCH-RESUME-001 — the objective dialog opens over the page; a saved draft is reachable from inside it. */
  it('lets a saved draft be continued from the objective dialog without closing it first', async () => {
    vi.mocked(useLaunchPlans).mockReturnValue(ok([plan()]) as never)
    renderWithProviders(<LaunchPage />, { locale: 'ar', route: '/agency/launch' })

    fireEvent.click(await screen.findByTestId('launch-tab-existing'))
    fireEvent.click(await screen.findByTestId('launch-resume-pl1'))
    expect(screen.queryByTestId('launch-objective')).not.toBeInTheDocument()
    expect(await screen.findByTestId('launch-section-info')).toHaveTextContent('Ramadan')
  })

  /** LAUNCH-NEW-001 — after opening a saved draft, a new campaign is one click away and starts from the objective dialog. */
  it('starts a new campaign after a saved draft was opened', async () => {
    vi.mocked(useLaunchPlans).mockReturnValue(ok([plan()]) as never)
    renderWithProviders(<LaunchPage />, { locale: 'ar', route: '/agency/launch' })

    fireEvent.click(await screen.findByTestId('launch-tab-existing'))
    fireEvent.click(await screen.findByTestId('launch-resume-pl1'))
    expect(await screen.findByTestId('launch-section-info')).toHaveTextContent('Ramadan')
    fireEvent.click(screen.getByTestId('launch-new'))
    fireEvent.click(screen.getByTestId('launch-new-blank'))

    expect(await screen.findByTestId('launch-objective')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('launch-objective-next'))
    expect(await screen.findByTestId('launch-account-acc1')).toBeInTheDocument()
    expect(screen.getByTestId('launch-section-info')).not.toHaveTextContent('Ramadan')
  })

  /** LAUNCH-FROM-EXISTING-001 — «إنشاء من حملة موجودة» copies an earlier campaign into a new plan, never into the old one. */
  it('creates a new campaign from an existing one: its settings, a new name, no dates and no plan id', async () => {
    const earlier = plan({ id: 'old1', name: '01Dec 2026 ــ Rings', status: 'published', spec: {
      name: '01Dec 2026 ــ Rings', objective: 'OUTCOME_SALES', objectives: { meta: 'OUTCOME_SALES' }, business_goal: 'sales',
      accounts: [{ external_account_id: 'acc1', daily_budget: 80 }],
      ad_set: { name: '01Dec 2026 ــ Rings ــ Ad Set 1', countries: ['SA', 'AE'], optimization_goal: { meta: 'OFFSITE_CONVERSIONS' }, age_min: 25, age_max: 34, genders: 'male', starts_at: '2026-12-01T09:00:00+03:00', ends_at: '2026-12-10T09:00:00+03:00' },
      ad: { name: '01Dec 2026 ــ Rings ــ Ad 1', creative_id: { meta: 'cr1' } }, tracking: { url: 'https://store.example/rings' }, launch: true,
    } })
    vi.mocked(useLaunchPlans).mockReturnValue(ok([earlier]) as never)
    renderWithProviders(<LaunchPage />, { locale: 'en', route: '/agency/launch?from=existing' })

    // The campaigns page's menu opens the dialog on its second door.
    expect(await screen.findByTestId('launch-tab-existing')).toHaveAttribute('aria-selected', 'true')
    expect(screen.queryByTestId('launch-resume-old1')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('launch-copy-old1'))

    expect(screen.getByTestId('launch-section-info')).toHaveTextContent('01Dec 2026 ــ Rings ــ Copy')
    expect(screen.getByTestId('launch-section-targeting')).toHaveTextContent('Saudi Arabia, UAE · 25–34 · Men')
    expect(screen.getByTestId('launch-section-schedule')).toHaveTextContent('Run continuously')
    fireEvent.click(screen.getByTestId('launch-publish'))
    await waitFor(() => expect(savePlan).toHaveBeenCalledWith('p1', expect.objectContaining({
      name: '01Dec 2026 ــ Rings ــ Copy', accounts: [{ external_account_id: 'acc1', daily_budget: 80 }],
      ad_set: expect.objectContaining({ name: '01Dec 2026 ــ Rings ــ Copy ــ Ad Set 1', starts_at: null, ends_at: null, age_min: 25, genders: 'male' }),
      ad: expect.objectContaining({ name: '01Dec 2026 ــ Rings ــ Copy ــ Ad 1', creative_id: { meta: 'cr1' } }),
    }), null))
  })

  /** META-PAGES-001 — a Meta ad offers the Facebook Pages read from Meta, and the chosen page and text go into the plan. */
  it('lists the Facebook Pages from Meta in the content sheet and saves the chosen page, text and button', async () => {
    const meta = options()
    meta.providers[0].ad_fields = 'meta_ad'
    meta.creatives = { meta: [] }
    vi.mocked(useLaunchOptions).mockReturnValue(ok(meta) as never)
    vi.mocked(useMetaPages).mockReturnValue(ok({ pages: [{ id: '1081', name: 'Karam Alnakhil', category: 'Food', picture_url: null, followers: 12500, link: null }] }) as never)
    renderWithProviders(<LaunchPage />, { locale: 'en', route: '/agency/launch' })
    await chooseObjective()
    await tick('acc1')
    fireEvent.click(screen.getByTestId('launch-sheet-close'))
    fireEvent.click(screen.getByTestId('launch-edit-content'))

    const page = await screen.findByTestId('launch-meta-page-1081')
    expect(page).toHaveTextContent('Karam Alnakhil')
    expect(page).toHaveTextContent('12,500 followers')
    expect(useMetaPages).toHaveBeenCalledWith('p1', 'acc1')
    fireEvent.click(page)
    expect(page).toHaveAttribute('aria-checked', 'true')
    fireEvent.change(screen.getByTestId('launch-meta-message'), { target: { value: 'Fresh dates, delivered.' } })
    fireEvent.click(screen.getByTestId('launch-meta-cta-SHOP_NOW'))
    fireEvent.change(screen.getByTestId('launch-url'), { target: { value: 'https://karam.example/dates' } })
    // The preview reads the page's name, the text and the button as the feed would show them.
    expect(screen.getAllByTestId('launch-preview')[0]).toHaveTextContent('Fresh dates, delivered.')
    expect(screen.getAllByTestId('launch-preview')[0]).toHaveTextContent('Shop now')
    fireEvent.click(screen.getByTestId('launch-sheet-close'))
    fireEvent.click(screen.getByTestId('launch-edit-info'))
    fireEvent.change(screen.getByTestId('launch-name'), { target: { value: 'Ramadan' } })
    fireEvent.click(screen.getByTestId('launch-obj-meta-OUTCOME_SALES'))
    fireEvent.click(screen.getByTestId('launch-opt-meta-OFFSITE_CONVERSIONS'))
    fireEvent.click(screen.getByTestId('launch-sheet-close'))
    fireEvent.click(screen.getByTestId('launch-save'))

    await waitFor(() => expect(savePlan).toHaveBeenCalledWith('p1', expect.objectContaining({ ad: expect.objectContaining({ page_id: { meta: '1081' }, meta: { message: 'Fresh dates, delivered.', call_to_action: 'SHOP_NOW' } }) }), null))
  })

  /** LAUNCH-STEP-ERROR-001 — Meta's refusal reaches the screen in Meta's words, never as the code «provider_refused». */
  it("shows the platform's own refusal text instead of its code", async () => {
    const failed = plan({ status: 'failed', steps: [{ account_id: 'acc1', provider: 'meta', campaign: { status: 'failed', refusal: 'provider_refused', error: "Unsupported post request. Object with ID 'act_9' does not exist" }, ad_set: null, ad: null, launched: null }] })
    vi.mocked(useLaunchPlans).mockReturnValue(ok([failed]) as never)
    renderWithProviders(<LaunchPage />, { locale: 'en', route: '/agency/launch' })

    fireEvent.click(await screen.findByTestId('launch-tab-existing'))
    fireEvent.click(await screen.findByTestId('launch-resume-pl1'))
    const error = await screen.findByTestId('launch-step-error')
    expect(error).toHaveTextContent("The platform refused: Unsupported post request. Object with ID 'act_9' does not exist")
    expect(error).not.toHaveTextContent('provider_refused')
  })

  it('shows a partial launch as partial with the provider error and a retry', async () => {
    const partial = plan({ status: 'partial', unified_campaign_id: 'uc1', steps: [{ account_id: 'acc1', provider: 'meta', campaign: { status: 'done', external_id: '5001' }, ad_set: { status: 'failed', error: '(#100) Bad targeting' }, ad: { status: 'pending' }, launched: null }] })
    vi.mocked(useLaunchPlans).mockReturnValue(ok([partial]) as never)
    renderWithProviders(<LaunchPage />, { locale: 'en', route: '/agency/launch' })
    await chooseObjective()

    fireEvent.click(await screen.findByText('Open'))
    const results = await screen.findByTestId('launch-results')
    expect(results).toHaveTextContent('Bad targeting')
    expect(within(results).getByTestId('launch-status-partial')).toBeInTheDocument()
    expect(screen.getByTestId('launch-retry')).toBeInTheDocument()
  })

  /** LAUNCH-READINESS-001 — each account says which events it was seen to report, and never states what it cannot know. */
  it('shows, per account, which events were reported — and never claims a pixel', async () => {
    const withReadiness = {
      ...options(),
      readiness: { window_days: 30, eligible_events: 50, project: { store_linked: false, ga4_linked: false, live_conversion_destinations: [] } },
    }
    withReadiness.accounts[0] = {
      ...withReadiness.accounts[0],
      readiness: {
        provider: 'meta', tier: 'partial', data: 'synced', pixel: { status: 'unavailable', reason: 'not_readable_from_platform_api' },
        events: {
          page_views: { event: 'PageView', status: 'eligible', observed: 900 },
          add_to_cart: { event: 'AddToCart', status: 'proven', observed: 12 },
          leads: { event: 'Lead', status: 'not_reported', observed: 0 },
          purchases: { event: 'Purchase', status: 'proven', observed: 3 },
        },
      },
    } as never
    vi.mocked(useLaunchOptions).mockReturnValue(ok(withReadiness) as never)
    renderWithProviders(<LaunchPage />, { locale: 'en', route: '/agency/launch' })
    await chooseObjective()

    // The account list stays clean: one item per account and no readiness text in it.
    const list = await screen.findByTestId('launch-accounts')
    expect(within(list).getAllByRole('listitem')).toHaveLength(1)
    expect(within(list).queryByTestId('launch-readiness')).not.toBeInTheDocument()
    expect(list.textContent).not.toMatch(/Purchase|PageView|Not seen|No data/)

    await tick('acc1')
    fireEvent.click(screen.getByTestId('launch-sheet-close'))
    fireEvent.click(screen.getByTestId('launch-edit-content'))
    const table = await screen.findByTestId('launch-readiness')
    expect(within(table).getByTestId('launch-event-acc1-purchases')).toHaveAttribute('data-status', 'proven')
    expect(within(table).getByTestId('launch-event-acc1-page_views')).toHaveAttribute('data-status', 'eligible')
    expect(within(table).getByTestId('launch-event-acc1-leads')).toHaveAttribute('data-status', 'not_reported')
    expect(within(table).getByTestId('launch-event-acc1-leads')).toHaveAccessibleName('Lead: Not seen')
    expect(within(table).getByTestId('launch-readiness-legend')).toHaveTextContent('Eligible')
    expect(table.textContent).not.toMatch(/pixel/i)
  })

  /** LAUNCH-JOURNEY-001 — a proposal is applied only by pressing it, and it lands in the one plan the page saves. */
  it('proposes an objective per account for the chosen goal and applies it only when asked', async () => {
    vi.mocked(useLaunchStrategy).mockReturnValue(ok({
      goal: 'sales',
      accounts: [{
        account_id: 'acc1', provider: 'meta', name: 'Razzah Meta', tier: 'none', objective_kind: 'traffic', stage: 'measurement_first',
        objective: 'OUTCOME_TRAFFIC', objective_refusal: null, optimization_event: null, reasons: ['no_usable_conversion_event'],
        measurement_plan: [{ event: 'Purchase', status: 'not_reported', action: 'check_the_platform_receives_the_purchase_event' }],
        advance: { next: 'bridge', needs: [{ event: 'Purchase', observed: 0, needed: 50 }] },
      }],
    }) as never)
    renderWithProviders(<LaunchPage />, { locale: 'en', route: '/agency/launch' })
    await chooseObjective('sales')

    await tick('acc1')
    fireEvent.click(screen.getByTestId('launch-sheet-close'))
    fireEvent.click(screen.getByTestId('launch-edit-info'))
    const proposal = await screen.findByTestId('launch-proposal-measurement_first')
    expect(proposal).toHaveTextContent('Traffic first')
    expect(proposal).toHaveTextContent('Check that the platform receives the Purchase event')
    // The platform's code is said as its manager says it (Production 2026-12-25 showed «TRAFFIC» bare).
    expect(proposal).toHaveTextContent('Traffic')
    expect(proposal).not.toHaveTextContent('OUTCOME_TRAFFIC')

    fireEvent.click(screen.getByTestId('launch-apply-acc1'))
    expect(screen.getByTestId('launch-apply-acc1')).toHaveTextContent('Applied to the plan')
  })

  /** LAUNCH-SPEND-001 — a plan that RUNS campaigns is published only after the person approves the numbers, and the server's token goes with it. */
  it('asks for the spend approval before a running launch and sends the server token with it', async () => {
    const spend = { launch: true, ack_required: true, lines: [{ account_id: 'acc1', daily_budget: 200, currency: 'SAR' }], daily_by_currency: { SAR: 200 }, ad_set_daily_budget: null, mode: 'manual', ack_token: 'tok-123', limit_checks: [{ limit_id: 'l1', scope: 'project', scope_id: null, currency: 'SAR', period_ends_on: '2026-11-01', days_left: 10, remaining: 1000, daily_commitment: 200, committed_until_period_end: 2000, over_by: 1000, status: 'exceeds', enforcement: 'internal_monitoring' }] }
    vi.mocked(savePlan).mockResolvedValue(plan({ launch: true, spend, spec: { ...plan().spec, launch: true } }) as never)
    vi.mocked(publishPlan).mockResolvedValue(plan({ status: 'published', launch: true, spend }) as never)
    renderWithProviders(<LaunchPage />, { locale: 'en', route: '/agency/launch' })
    await build({ budget: '200' })

    fireEvent.click(screen.getByTestId('launch-publish'))
    const dialog = await screen.findByTestId('launch-confirm-dialog')
    expect(within(dialog).getByTestId('launch-spend')).toHaveTextContent('200 ر.س')
    expect(within(dialog).getByTestId('launch-limit-exceeds')).toHaveTextContent('Exceeds the project spend limit by 1000 ر.س until 2026-11-01')
    expect(within(dialog).getByTestId('launch-limit-checks')).toHaveTextContent('the platform does not stop at them')
    expect(screen.getByTestId('launch-confirm')).toBeDisabled()
    expect(publishPlan).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTestId('launch-spend-ack'))
    fireEvent.click(screen.getByTestId('launch-confirm'))
    await waitFor(() => expect(publishPlan).toHaveBeenCalledWith('p1', 'pl1', 'tok-123'))
  })

  /** LAUNCH-BUDGET-001 — the split is the server's arithmetic, shown per account, and applied only when asked. */
  it('calculates a budget split, shows each account its share and amount, and applies it on request', async () => {
    vi.mocked(splitBudget).mockResolvedValue({
      ok: true, total: 100, currency: 'SAR', violations: [],
      slots: [{ id: 'acc1', share_pct: 100, amount: 100, currency: 'SAR', amount_in_account_currency: 100, account_currency: 'SAR' }],
    } as never)
    renderWithProviders(<LaunchPage />, { locale: 'en', route: '/agency/launch' })
    await chooseObjective()
    await tick('acc1')
    fireEvent.click(screen.getByTestId('launch-sheet-close'))
    fireEvent.click(screen.getByTestId('launch-edit-budget'))

    fireEvent.change(await screen.findByTestId('launch-budget-total'), { target: { value: '100' } })
    fireEvent.click(screen.getByTestId('launch-split-calc'))

    expect(await screen.findByTestId('launch-split-acc1')).toHaveTextContent('100% · 100 ر.س')
    expect(splitBudget).toHaveBeenCalledWith('p1', expect.objectContaining({ total: 100, currency: 'SAR', accounts: [{ external_account_id: 'acc1', share: null }] }))
    expect((screen.getByTestId('launch-budget-acc1') as HTMLInputElement).value).toBe('')
    fireEvent.click(screen.getByTestId('launch-split-apply'))
    expect((screen.getByTestId('launch-budget-acc1') as HTMLInputElement).value).toBe('100')
  })

  /** Absence is not evidence of absence — an account with nothing synced is told to sync, never that an event is missing. */
  it('tells an account with no synced data to sync first, in words that never say an event does not exist', async () => {
    vi.mocked(useLaunchStrategy).mockReturnValue(ok({
      goal: 'sales',
      accounts: [{
        account_id: 'acc1', provider: 'meta', name: 'Razzah Meta', tier: 'none', objective_kind: 'traffic', stage: 'measurement_first',
        objective: 'OUTCOME_TRAFFIC', objective_refusal: null, optimization_event: null, reasons: ['no_synced_data'],
        measurement_plan: [{ event: null, status: 'no_data', action: 'sync_the_account_first' }],
        advance: { next: 'bridge', needs: [{ event: 'Purchase', observed: 0, needed: 50 }] },
      }],
    }) as never)
    renderWithProviders(<LaunchPage />, { locale: 'en', route: '/agency/launch' })
    await chooseObjective('sales')

    await tick('acc1')
    fireEvent.click(screen.getByTestId('launch-sheet-close'))
    fireEvent.click(screen.getByTestId('launch-edit-info'))
    const proposal = await screen.findByTestId('launch-proposal-measurement_first')
    expect(proposal).toHaveTextContent('No synced results yet')
    expect(proposal.textContent).not.toMatch(/does not exist|is missing/i)
  })

  it('asks the objective first, then opens the platforms and accounts (LAUNCH-SNAP-001)', async () => {
    renderWithProviders(<LaunchPage />, { locale: 'en', route: '/agency/launch' })

    expect(await screen.findByTestId('launch-objective')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('launch-objective-leads'))
    expect(screen.getByTestId('launch-objective-info')).toHaveTextContent('Collect interested people')
    fireEvent.click(screen.getByTestId('launch-objective-next'))
    expect(screen.queryByTestId('launch-objective')).not.toBeInTheDocument()

    expect(screen.getByTestId('launch-step-accounts')).toBeInTheDocument()
    expect(screen.getByTestId('launch-section-goal')).toHaveTextContent('Leads')
    // LAUNCH-FLOW-001 — every ready account comes ticked; pressing one takes it off.
    expect(screen.getByTestId('launch-section-accounts')).toHaveTextContent('Razzah Meta')
    expect(screen.getByTestId('launch-section-accounts')).toHaveAttribute('data-done', 'yes')
    expect(screen.getByTestId('launch-step-accounts').closest('[role="dialog"]')).toHaveTextContent('1/4')
    fireEvent.click(screen.getByTestId('launch-account-acc1'))
    expect(screen.getByTestId('launch-section-accounts')).toHaveAttribute('data-done', 'no')
  })
})
