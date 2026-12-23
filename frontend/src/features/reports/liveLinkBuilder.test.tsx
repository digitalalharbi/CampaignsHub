import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { LiveLinkBuilder } from './LiveLinkBuilder'
import { renderWithProviders, signInWith, signOut } from '@/test/utils'

vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./api')>()),
  liveBuilderOptions: vi.fn(),
  createLiveLink: vi.fn(),
  reportSectionRegistry: vi.fn(),
}))

import { createLiveLink, liveBuilderOptions, reportSectionRegistry } from './api'

/**
 * REPORT-CREATION-UX-001 — the choices reach the link, and their consequence is visible first.
 *
 * Three settings this builder never sent, each of which the endpoint had accepted since it shipped:
 *
 *   `form`           — «the dashboard» and «the dashboard with every campaign and platform beneath
 *                      it» are two different documents to send a client, and which one they got was
 *                      decided by a default nobody chose;
 *   `hide_revenue`   — spend could be withheld and revenue could not;
 *   `allow_download` — every link was created non-downloadable.
 *
 * A control that does not reach the payload is worse than a missing one: the operator believes they
 * chose. So these tests assert what was SENT, not what was rendered.
 */
const OPTIONS = {
  campaigns: [{ id: 'c-1', name: 'Eid', status: 'active', last_active_on: '2026-08-20', objective: 'sales', accounts: [{ id: 'a-1', name: 'Brand', provider: 'meta' }] }],
  ad_accounts: [{ id: 'a-1', name: 'Brand', provider: 'meta' }],
  providers: ['meta'],
  metrics: [{ key: 'spend', ar: 'الإنفاق', en: 'Spend' }],
}

describe('building a live client link', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    signInWith(['reports.view', 'reports.create'])
    vi.mocked(liveBuilderOptions).mockResolvedValue(OPTIONS as never)
    vi.mocked(reportSectionRegistry).mockResolvedValue({
      sections: [
        { key: 'kpis', title_ar: 'المؤشرات الرئيسية', title_en: 'Key metrics', breakdown: false, default_client: true, default_internal: true },
        { key: 'budget_pacing', title_ar: 'الميزانية', title_en: 'Budget & pacing', breakdown: false, default_client: true, default_internal: true },
        { key: 'funnel', title_ar: 'مسار التحويل', title_en: 'Funnel', breakdown: false, default_client: true, default_internal: true },
        { key: 'detailed_tables', title_ar: 'الجداول التفصيلية', title_en: 'Detailed tables', breakdown: false, default_client: false, default_internal: true },
      ],
      reasons: [],
    } as never)
    vi.mocked(createLiveLink).mockResolvedValue({
      report_id: 'r-1', share_id: 's-1', url: 'https://campaignshub.io/r/tok', token: 'tok',
    } as never)
  })
  afterEach(() => signOut())

  const build = async () => {
    renderWithProviders(<LiveLinkBuilder projectId="p-1" onClose={() => {}} />, { locale: 'en' })
    await screen.findByTestId('live-link-summary')
    fireEvent.click(screen.getByTestId('live-builder-account-a-1'))
    fireEvent.change(screen.getByTestId("live-link-name"), { target: { value: "Client link" } })
  }

  const sent = () => vi.mocked(createLiveLink).mock.calls.at(-1)?.[1] as Record<string, unknown>

  it('sends the form the operator chose, not a default', async () => {
    await build()

    fireEvent.click(screen.getByTestId('live-link-level-detailed'))
    fireEvent.click(screen.getByTestId('live-link-create'))

    await waitFor(() => expect(createLiveLink).toHaveBeenCalled())
    expect(sent().form).toBe('detailed')
  })

  /** REPORT-DETAIL-LEVEL-001 — three levels, and the middle one is a detailed form, not a relabelled summary. */
  it('sends the detail level, with the form the server renders it as', async () => {
    await build()

    fireEvent.click(screen.getByTestId('live-link-level-standard'))
    fireEvent.click(screen.getByTestId('live-link-create'))

    await waitFor(() => expect(createLiveLink).toHaveBeenCalled())
    expect(sent().detail_level).toBe('standard')
    expect(sent().form).toBe('detailed')
  })

  it('sends the summary level as the executive form', async () => {
    await build()

    fireEvent.click(screen.getByTestId('live-link-level-summary'))
    fireEvent.click(screen.getByTestId('live-link-create'))

    await waitFor(() => expect(createLiveLink).toHaveBeenCalled())
    expect(sent().detail_level).toBe('summary')
    expect(sent().form).toBe('executive_summary')
  })

  /** The smaller promise is the safe default: what is shown too little gets asked about; too much cannot be taken back. */
  it('defaults to the summary rather than to the fuller document', async () => {
    await build()

    fireEvent.click(screen.getByTestId('live-link-create'))

    await waitFor(() => expect(createLiveLink).toHaveBeenCalled())
    expect(sent().form).toBe('executive_summary')
  })

  it('sends revenue and download, which no control used to reach', async () => {
    await build()

    fireEvent.click(screen.getByTestId('live-link-hide-revenue'))
    fireEvent.click(screen.getByTestId('live-link-allow-download'))
    fireEvent.click(screen.getByTestId('live-link-create'))

    await waitFor(() => expect(createLiveLink).toHaveBeenCalled())
    expect(sent().hide_revenue).toBe(true)
    expect(sent().allow_download).toBe(true)
  })

  /**
   * The consequence, before saving.
   *
   * A summary that lists selections tells an operator what they clicked. What they are deciding is
   * what a client will be able to see, and «hide spend» ticked and forgotten is how a client is sent
   * a report with a hole in it.
   */
  it('says what the client will get, including what is withheld', async () => {
    await build()

    fireEvent.click(screen.getByTestId('live-link-level-detailed'))
    // CLIENT-REPORT-FRAMING-001 — a new client link hides spend unless the owner chooses to show it.
    expect(screen.getByTestId('live-link-hide-spend')).toBeChecked()

    const summary = screen.getByTestId('live-link-summary')

    expect(summary).toHaveTextContent('Detailed report')
    expect(summary).toHaveTextContent('without spend')
  })

  /**
   * REPORT-OWNER-CONTROL-001 — every section is a real switch, ON as well as OFF.
   *
   * A section a client report hides by default used to be a disabled row reading «Hidden by the
   * report», which made the Owner's «show the detailed tables» a control that could never be used.
   * Now the full map travels — the level's preset with the Owner's choices over it — and the server
   * stores it as the report's own section settings.
   */
  it('sends the Owner\u2019s full ON/OFF map: a default-off section can be switched ON, a preset-on one OFF', async () => {
    await build()

    fireEvent.click(await screen.findByTestId('live-link-level-detailed'))
    // The detailed preset starts the pacing section ON; the Owner switches it off.
    fireEvent.click(await screen.findByTestId('live-link-section-budget_pacing'))
    // A section the report hides by default is a real switch now, not a disabled row.
    const tables = screen.getByTestId('live-link-section-detailed_tables') as HTMLInputElement
    expect(tables.disabled).toBe(false)
    fireEvent.click(screen.getByTestId('live-link-create'))

    await waitFor(() => expect(createLiveLink).toHaveBeenCalled())
    const map = sent().sections as Record<string, boolean>
    expect(map.budget_pacing).toBe(false)
    expect(map.detailed_tables).toBe(true)
    expect(sent().section_overrides).toBeUndefined()
  })

  /* REPORT-COMPOSITION-CONTROL-001 — the main sections are a level above the components, and only a detailed link has them. */
  it('sends the detailed link\u2019s main sections', async () => {
    await build()

    fireEvent.click(await screen.findByTestId('live-link-level-detailed'))
    fireEvent.click(await screen.findByTestId('live-link-section-view-toggle-content'))
    fireEvent.click(screen.getByTestId('live-link-section-view-toggle-platforms'))
    fireEvent.click(screen.getByTestId('live-link-create'))

    await waitFor(() => expect(createLiveLink).toHaveBeenCalled())
    expect(sent().views).toEqual(['summary', 'dashboard', 'website', 'store', 'tables'])
  })

  /* SITE-AND-STORE-001 — switching the second of the website and the store on asks first; «إظهار الاثنين» keeps both. */
  it('asks before keeping the website beside the store, and keeps both only when asked to', async () => {
    await build()

    fireEvent.click(await screen.findByTestId('live-link-level-detailed'))
    fireEvent.click(await screen.findByTestId('live-link-section-view-toggle-website'))
    expect(screen.queryByTestId('site-store-confirm')).toBeNull()
    fireEvent.click(screen.getByTestId('live-link-section-view-toggle-website'))
    expect(await screen.findByTestId('site-store-confirm')).toBeTruthy()
    fireEvent.click(screen.getByTestId('site-store-both'))
    fireEvent.click(screen.getByTestId('live-link-section-view-toggle-content'))
    fireEvent.click(screen.getByTestId('live-link-create'))

    await waitFor(() => expect(createLiveLink).toHaveBeenCalled())
    expect(sent().views).toContain('website')
    expect(sent().views).toContain('store')
  })

  it('replaces the store with the website when the person chooses «استبدال»', async () => {
    await build()

    fireEvent.click(await screen.findByTestId('live-link-level-detailed'))
    fireEvent.click(await screen.findByTestId('live-link-section-view-toggle-website'))
    fireEvent.click(screen.getByTestId('live-link-section-view-toggle-website'))
    fireEvent.click(await screen.findByTestId('site-store-replace'))
    fireEvent.click(screen.getByTestId('live-link-create'))

    await waitFor(() => expect(createLiveLink).toHaveBeenCalled())
    expect(sent().views).toContain('website')
    expect(sent().views).not.toContain('store')
  })

  it('sends no main sections for a link that has none to choose', async () => {
    await build()

    expect(screen.queryByTestId('live-link-section-view-toggle-tables')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('live-link-create'))
    await waitFor(() => expect(createLiveLink).toHaveBeenCalled())
    expect(sent().views).toBeUndefined()
  })

  it('a section the summary form does not contain stays withheld and is sent as OFF', async () => {
    await build()

    const row = await screen.findByTestId('live-link-section-row-funnel')
    expect(row).toHaveAttribute('data-withheld', 'by-form')
    fireEvent.click(screen.getByTestId('live-link-create'))

    await waitFor(() => expect(createLiveLink).toHaveBeenCalled())
    expect((sent().sections as Record<string, boolean>).funnel).toBe(false)
  })

  /**
   * REPORT-PERIOD-001 — the period is a KIND with data semantics, and only «custom» takes free dates.
   */
  it('sends the period kind, and shows free date fields only for a custom range', async () => {
    await build()

    expect(await screen.findByTestId('live-link-range-button')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('live-link-period-weekly'))
    expect(screen.queryByTestId('live-link-range-button')).not.toBeInTheDocument()
    expect(screen.getByTestId('live-link-period')).toHaveTextContent('previous week')
    fireEvent.click(screen.getByTestId('live-link-create'))

    await waitFor(() => expect(createLiveLink).toHaveBeenCalled())
    expect(sent().period_kind).toBe('weekly')
  })
})
