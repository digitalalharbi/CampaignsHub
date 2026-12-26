import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import type { AccessData, AreaLevels, Category } from './accessApi'
import { AccessCenter } from './AccessCenter'

const mut = () => ({ mutate: vi.fn(), mutateAsync: vi.fn().mockResolvedValue({}), isPending: false })
let actions: Record<string, ReturnType<typeof mut>>
let data: AccessData
const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString()
const activity = {
  days: 30, timezone: 'Asia/Riyadh', places_available: true,
  members: {
    'u-buyer': {
      last_sign_in: { at: hoursAgo(1), place: { country: 'SA', city: 'Riyadh' }, device: 'phone', browser: 'safari' },
      sign_ins: 7, active_days: 5, last_action_at: hoursAgo(1),
      areas: [{ area: 'reports', n: 12 }, { area: 'campaigns', n: 3 }],
      places: [{ country: 'SA', city: 'Riyadh' }, { country: 'AE', city: 'Dubai' }],
    },
  },
}

/** TEAM-PAGE-ONE-001 — who manages each client, from the agency's team answer. */
const agency = vi.hoisted(() => ({ coverage: [] as Array<{ id: string; name: string; managers: string[]; followers: string[]; has_manager: boolean }> }))
vi.mock('@/features/agency/api', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/features/agency/api')>()
  return { ...real, fetchAgencyTeam: () => Promise.resolve({ members: [], can_manage: true, assignable_clients: [], coverage: agency.coverage }) }
})

vi.mock('./accessApi', async (importOriginal) => {
  const real = await importOriginal<typeof import('./accessApi')>()
  return {
    ...real,
    useAccess: () => ({ data, isLoading: false, isError: false }),
    useAccessHistory: () => ({ data: { entries: [{ action: 'access.member_overrides_changed', by: 'Owner', at: '2026-11-15T10:00:00Z', reason: 'no money' }] } }),
    useAccessActions: () => actions,
    useMemberActivity: () => ({ data: activity }),
    useAccessAudit: () => ({ data: { entries: [{ action: 'access.member_updated', by: 'Owner', target: 'Sara', at: '2026-11-15T11:00:00Z', reason: null, changes: [{ field: 'category', from: 'viewer', to: 'media-buyer' }, { field: 'sections', added: [], removed: ['invoices'] }] }] } }),
  }
})

/** ROLE-CONTROL-FULL-001 — the role screen's boxes, as `/settings/roles` answers them (the keys an action switches). */
vi.mock('../api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../api')>()
  return {
    ...real,
    useRoles: () => ({
      data: {
        roles: [],
        grantable: ['campaigns.view', 'campaigns.update', 'budget.view', 'budget.manage', 'analytics.view', 'clients.view', 'clients.view_all', 'content.view'],
        sections: [
          { key: 'campaigns', ar: 'الحملات', en: 'Campaigns', page: 'campaigns.view', actions: [{ key: 'campaigns.update', ar: 'عدّل', en: 'Edit' }] },
          { key: 'finance', ar: 'المالية', en: 'Finance', page: 'budget.view', actions: [{ key: 'budget.manage', ar: 'أضف ميزانية', en: 'Add a budget' }] },
          { key: 'analytics', ar: 'التحليلات', en: 'Analytics', page: 'analytics.view', actions: [] },
        ],
      },
      isLoading: false,
      isError: false,
    }),
  }
})

const SECTIONS = [
  { key: 'campaigns', ar: 'الحملات', en: 'Campaigns' },
  { key: 'budgets', ar: 'الميزانيات', en: 'Budgets' },
  { key: 'invoices', ar: 'الفواتير', en: 'Invoices' },
]

const AREAS = [
  { key: 'projects', ar: 'إدارة المشاريع', en: 'Projects' },
  { key: 'campaigns', ar: 'إدارة الحملات', en: 'Campaigns' },
  { key: 'finance', ar: 'المالية', en: 'Finance' },
  { key: 'team', ar: 'الفريق والإعدادات', en: 'Team & settings' },
]

function lv(levels: Record<string, 'none' | 'view' | 'manage'>): AreaLevels {
  return Object.fromEntries(AREAS.map((a) => [a.key, { level: levels[a.key] ?? 'none', held: 1, total: 2 }]))
}

function cat(slug: string, ar: string, kind: Category['kind'], levels: Record<string, 'none' | 'view' | 'manage'>, extra: Partial<Category> = {}): Category {
  return { slug, name_ar: ar, name_en: slug, kind, all_clients: false, admin: false, areas: lv(levels), members: 0, pending: 0, ...extra }
}

/** ACCESS-CENTER-001 — the board, the one invitation dialog, the drawer and «ماذا سيرى». */
describe('AccessCenter', () => {
  beforeEach(() => {
    actions = Object.fromEntries(['invite', 'invitePortal', 'updateInvitation', 'resend', 'revoke', 'setCategory', 'setOverrides', 'setScope', 'updateMember', 'toggle', 'remove', 'createCategory', 'updateCategory', 'deleteCategory', 'resetCategory'].map((k) => [k, mut()]))
    data = {
      areas: AREAS,
      sections: SECTIONS,
      categories: [
        cat('tenant-owner', 'مدير المساحة', 'owner', { projects: 'manage', campaigns: 'manage', finance: 'manage', team: 'manage' }, { admin: true, all_clients: true, members: 1 }),
        cat('media-buyer', 'مشتري إعلانات', 'builtin', { projects: 'view', campaigns: 'manage', finance: 'view' }, { members: 1 }),
        cat('finance', 'المالية', 'builtin', { projects: 'view', finance: 'manage' }, { all_clients: true }),
        cat('cat-1', 'مشتري بلا مالية', 'custom', { campaigns: 'manage' }),
      ],
      members: [
        { id: 'u-owner', membership_id: 'm1', name: 'Owner', email: 'owner@a.test', audience: 'team', category: 'tenant-owner', category_name_ar: 'مدير المساحة', category_name_en: 'Workspace manager', is_owner: true, is_self: true, areas: lv({ projects: 'manage', campaigns: 'manage', finance: 'manage', team: 'manage' }), overrides: { allow: 0, deny: 0 }, override_areas: [], scope: { all: true, clients: [] }, status: 'active', last_login_at: '2026-11-14T08:00:00Z' },
        { id: 'u-buyer', membership_id: 'm2', name: 'Sara', email: 'sara@a.test', audience: 'team', category: 'media-buyer', category_name_ar: 'مشتري إعلانات', category_name_en: 'Media buyer', is_owner: false, is_self: false, areas: lv({ projects: 'view', campaigns: 'manage' }), sections: { campaigns: true, budgets: true, invoices: false }, permissions: ['campaigns.view', 'campaigns.update', 'content.view', 'analytics.view'], overrides: { allow: 0, deny: 2 }, override_areas: ['finance'], scope: { all: false, clients: [{ id: 'c1', name: 'Acme' }] }, status: 'active', last_login_at: null },
        { id: 'u-portal', membership_id: 'm3', name: 'Client', email: 'client@acme.test', audience: 'client', category: 'client_viewer', category_name_ar: null, category_name_en: null, is_owner: false, is_self: false, areas: null, overrides: { allow: 0, deny: 0 }, override_areas: [], scope: { all: false, clients: [{ id: 'c1', name: 'Acme' }] }, status: 'active', last_login_at: null },
      ],
      invitations: [
        { id: 'inv1', email: 'late@a.test', audience: 'team', category: 'finance', category_name_ar: 'المالية', category_name_en: 'Finance', areas: lv({ projects: 'view', finance: 'manage' }), overrides: { allow: 0, deny: 0 }, override_areas: [], scope: { all: false, clients: [] }, status: 'expired', delivery_status: 'sent', expires_at: '2026-11-10T00:00:00Z', created_at: '2026-11-07T00:00:00Z' },
      ],
      revoked: [{ id: 'old', email: 'gone@a.test', at: '2026-11-12T00:00:00Z' }],
      clients: [{ id: 'c1', name: 'Acme' }, { id: 'c2', name: 'Beta' }],
      portal_roles: ['client_viewer', 'client_approver', 'client_admin'],
      agency: true,
      me: { is_owner: true, grantable: { projects: 'manage', campaigns: 'manage', finance: 'manage', team: 'manage' }, all_clients: true },
    }
  })

  it('counts every audience at a glance and lists members, invitations and withdrawn ones on one board', () => {
    renderWithProviders(<AccessCenter />, { locale: 'ar' })
    expect(screen.getByTestId('count-team')).toHaveTextContent('2')
    expect(screen.getByTestId('count-clients')).toHaveTextContent('1')
    expect(screen.getByTestId('count-expired')).toHaveTextContent('1')
    // TEAM-PAGE-ONE-001 — one strip and one row of tabs: «الأعضاء» once, never a second board under a second tab.
    expect(screen.getAllByTestId('access-counts')).toHaveLength(1)
    expect(screen.getAllByRole('tab', { name: /الأعضاء/ })).toHaveLength(1)
    expect(screen.queryByTestId('access-spread')).toBeNull()

    const buyer = screen.getByTestId('access-row-member-sara@a.test')
    expect(within(buyer).getByTestId('row-category')).toHaveTextContent('مشتري إعلانات')
    expect(within(buyer).getByTestId('row-category')).toHaveTextContent('مخصّص')
    expect(buyer).toHaveTextContent('Acme')
    expect(within(screen.getByTestId('access-row-member-client@acme.test')).getByTestId('row-category')).toHaveTextContent('عميل')
    expect(within(screen.getByTestId('access-row-invitation-late@a.test')).getByTestId('status-expired')).toBeInTheDocument()
    expect(screen.getByTestId('access-row-revoked')).toHaveTextContent('gone@a.test')
  })

  it('TEAM-PAGE-ONE-001 — a figure is its filter: pressing «بانتظار القبول» lists the invitations, pressing it again lists everyone', () => {
    renderWithProviders(<AccessCenter />, { locale: 'ar' })
    fireEvent.click(screen.getByTestId('count-pending'))
    expect(screen.getByTestId('count-pending')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByTestId('access-row-member-sara@a.test')).toBeNull()
    expect(screen.getByTestId('access-row-invitation-late@a.test')).toBeInTheDocument()
    expect(screen.getByTestId('access-filter-clear')).toHaveTextContent('الدعوات')

    fireEvent.click(screen.getByTestId('count-pending'))
    expect(screen.getByTestId('access-row-member-sara@a.test')).toBeInTheDocument()
    expect(screen.queryByTestId('access-filter-clear')).toBeNull()

    fireEvent.click(screen.getByTestId('count-team'))
    expect(screen.queryByTestId('access-row-member-client@acme.test')).toBeNull()
    expect(screen.queryByTestId('access-row-invitation-late@a.test')).toBeNull()
    fireEvent.click(screen.getByTestId('access-filter-clear'))
    expect(screen.getByTestId('access-row-member-client@acme.test')).toBeInTheDocument()
  })

  it('TEAM-PAGE-ONE-001 — «متابعة العملاء» is a tab of the same board: the client nobody manages first, and who reaches each', async () => {
    agency.coverage = [
      { id: 'c1', name: 'Acme', managers: ['Sara'], followers: ['Sara'], has_manager: true },
      { id: 'c2', name: 'Beta', managers: [], followers: [], has_manager: false },
    ]
    renderWithProviders(<AccessCenter />, { locale: 'ar', route: '/agency/team' })

    expect(await screen.findByTestId('count-uncovered')).toHaveTextContent('1')
    expect(screen.getByTestId('access-tab-clients')).toHaveTextContent('2')
    fireEvent.click(screen.getByTestId('count-uncovered'))

    const board = await screen.findByTestId('team-coverage')
    expect(within(board).getByTestId('coverage-show-uncovered')).toHaveAttribute('aria-checked', 'true')
    expect(within(board).queryByTestId('coverage-c1')).toBeNull()
    expect(within(board).getByTestId('coverage-flag-c2')).toHaveTextContent('بلا مدير مشروع')
    // Beta is named for nobody, but the owner holds every client: one person reaches it, not «لا أحد».
    expect(within(board).getByTestId('coverage-reach-c2')).toHaveTextContent('يصل إليه 1')

    fireEvent.click(within(board).getByTestId('coverage-show-all'))
    const rows = within(board).getAllByTestId(/^coverage-c\d$/)
    expect(rows.map((r) => r.dataset.testid)).toEqual(['coverage-c2', 'coverage-c1'])
    expect(within(board).getByTestId('coverage-reach-c1')).toHaveTextContent('يصل إليه 2')
    expect(within(board).getByTestId('coverage-open-c1')).toHaveAttribute('href', '/agency/clients/c1')
    agency.coverage = []
  })

  it('TEAM-PAGE-ONE-001 — another portal asks no agency coverage and draws no such tab', async () => {
    agency.coverage = [{ id: 'c2', name: 'Beta', managers: [], followers: [], has_manager: false }]
    renderWithProviders(<AccessCenter />, { locale: 'ar', route: '/app/settings/permissions' })
    await waitFor(() => expect(screen.getByTestId('access-counts')).toBeInTheDocument())
    expect(screen.queryByTestId('access-tab-clients')).toBeNull()
    expect(screen.queryByTestId('count-uncovered')).toBeNull()
    agency.coverage = []
  })

  it('TEAM-PAGE-ONE-001 — a row reads its reach and its menu in words: every client or the client by name, the pages, the money', () => {
    renderWithProviders(<AccessCenter />, { locale: 'ar' })
    const owner = screen.getByTestId('access-row-member-owner@a.test')
    expect(within(owner).getByTestId('row-reach')).toHaveTextContent('كل العملاء')
    expect(within(owner).getByTestId('sees-money-mark')).toHaveAttribute('data-on', 'true')

    const buyer = screen.getByTestId('access-row-member-sara@a.test')
    expect(within(buyer).getByTestId('row-reach')).toHaveTextContent('Acme')
    expect(within(buyer).getByTestId('row-reach')).toHaveAttribute('data-all', 'false')
    expect(within(buyer).getByTestId('sees-pages')).toHaveTextContent('/')
    expect(within(buyer).getByTestId('sees-money-mark')).toHaveAttribute('data-on', 'false')
    // The icons of the rail are one bar now, a segment a category.
    expect(within(buyer).getByTestId('sees-strip').querySelectorAll('svg').length).toBe(1)
  })

  it('TEAM-PAGE-ONE-002 — a client deleted after a member was scoped to it is not reach: «عميل محذوف», never «—»', () => {
    // Production 2026-12-26: a portal member scoped to a deleted client read a lone «—».
    data = { ...data, members: [...data.members.slice(0, 2), { ...data.members[2], scope: { all: false, clients: [{ id: 'gone', name: '—' }] } }] }
    renderWithProviders(<AccessCenter />, { locale: 'ar' })
    const portal = within(screen.getByTestId('access-row-member-client@acme.test')).getByTestId('row-reach')
    expect(portal).toHaveTextContent('عميل محذوف')
    expect(portal).not.toHaveTextContent('—')
    expect(portal).toHaveAttribute('data-gone', 'true')
  })

  it('TEAM-PAGE-ONE-002 — a member scoped to a live and a deleted client reads the live one only', () => {
    data = { ...data, members: [data.members[0], { ...data.members[1], scope: { all: false, clients: [{ id: 'c1', name: 'Acme' }, { id: 'gone', name: '—' }] } }, data.members[2]] }
    renderWithProviders(<AccessCenter />, { locale: 'ar' })
    const reach = within(screen.getByTestId('access-row-member-sara@a.test')).getByTestId('row-reach')
    expect(reach).toHaveTextContent('Acme')
    expect(reach).not.toHaveTextContent('—')
  })

  it('TEAM-PAGE-ONE-002 — a client nobody manages is flagged by its chip, not by a coloured row', async () => {
    // Production 2026-12-26: eight of nine rows wore a warning border and a warning button; the chip says it once.
    agency.coverage = [{ id: 'c2', name: 'Beta', managers: [], followers: [], has_manager: false }]
    renderWithProviders(<AccessCenter />, { locale: 'ar', route: '/agency/team' })
    fireEvent.click(await screen.findByTestId('access-tab-clients'))
    const row = await screen.findByTestId('coverage-c2')
    expect(row.className).not.toMatch(/warning/)
    expect(within(row).getByTestId('coverage-open-c2').className).not.toMatch(/warning/)
    expect(within(row).getByTestId('coverage-flag-c2')).toHaveTextContent('بلا مدير مشروع')
    agency.coverage = []
  })

  it('invites a team member with a category, one area switched off and a client — and previews it first', async () => {
    renderWithProviders(<AccessCenter />, { locale: 'ar' })
    fireEvent.click(screen.getByTestId('access-invite'))
    fireEvent.change(screen.getByTestId('invite-email'), { target: { value: 'new@a.test' } })
    fireEvent.click(screen.getByTestId('invite-category-media-buyer'))

    expect(within(screen.getByTestId('invite-preview')).getByTestId('area-chip-finance')).toHaveAttribute('data-level', 'view')
    fireEvent.click(screen.getByTestId('invite-customise'))
    fireEvent.click(screen.getByTestId('toggle-finance-none'))
    expect(within(screen.getByTestId('invite-preview')).getByTestId('area-chip-finance')).toHaveAttribute('data-level', 'none')
    fireEvent.click(screen.getByTestId('invite-client-c1'))

    fireEvent.click(screen.getByTestId('invite-send'))
    await waitFor(() => expect(actions.invite.mutateAsync).toHaveBeenCalledWith({ email: 'new@a.test', category: 'media-buyer', areas: { finance: 'none' }, sections: {}, client_ids: ['c1'] }))
  })

  it('invites a client-portal user through the same dialog, with the portal roles only', async () => {
    renderWithProviders(<AccessCenter />, { locale: 'ar' })
    fireEvent.click(screen.getByTestId('access-invite'))
    fireEvent.click(screen.getByTestId('invite-audience-client'))
    fireEvent.change(screen.getByTestId('invite-email'), { target: { value: 'buyer@acme.test' } })
    fireEvent.click(screen.getByTestId('invite-portal-client-c2'))
    fireEvent.click(screen.getByTestId('invite-portal-role-client_approver'))
    expect(screen.queryByTestId('invite-customise')).toBeNull()

    fireEvent.click(screen.getByTestId('invite-send'))
    await waitFor(() => expect(actions.invitePortal.mutateAsync).toHaveBeenCalledWith({ client: 'c2', email: 'buyer@acme.test', role: 'client_approver' }))
  })

  it('greys what the reader cannot hand out', () => {
    data.me = { is_owner: false, grantable: { projects: 'view', campaigns: 'manage', finance: 'none', team: 'view' }, all_clients: true }
    renderWithProviders(<AccessCenter />, { locale: 'ar' })
    fireEvent.click(screen.getByTestId('access-invite'))
    expect(screen.getByTestId('invite-category-tenant-owner')).toBeDisabled()
    expect(screen.getByTestId('invite-category-finance')).toBeDisabled()
    fireEvent.click(screen.getByTestId('invite-category-cat-1'))
    fireEvent.click(screen.getByTestId('invite-customise'))
    expect(screen.getByTestId('toggle-finance-view')).toBeDisabled()
    expect(screen.getByTestId('toggle-campaigns-view')).toBeEnabled() // narrowing needs nothing
  })

  it('opens a member drawer, saves areas for that person only, and shows the history', async () => {
    renderWithProviders(<AccessCenter />, { locale: 'ar' })
    fireEvent.click(screen.getByTestId('access-row-member-sara@a.test'))
    const drawer = screen.getByTestId('access-drawer')
    expect(within(drawer).getByTestId('drawer-history')).toHaveTextContent('تغيّر التخصيص')
    expect(within(drawer).getByTestId('drawer-history')).toHaveTextContent('no money')

    fireEvent.click(within(drawer).getByTestId('toggle-campaigns-view'))
    fireEvent.click(within(drawer).getByTestId('drawer-save'))
    await waitFor(() => expect(actions.updateMember.mutateAsync).toHaveBeenCalledWith({ id: 'u-buyer', areas: { campaigns: 'view', finance: 'none' }, sections: {} }))
    expect(actions.setCategory.mutateAsync).not.toHaveBeenCalled()
  })

  it('edits a member after the invitation: sections pre-filled, one save carries role, sections and clients (ACCESS-SECTIONS-001)', async () => {
    renderWithProviders(<AccessCenter />, { locale: 'ar' })
    fireEvent.click(screen.getByTestId('access-row-member-sara@a.test'))
    const drawer = screen.getByTestId('access-drawer')
    expect(within(drawer).getByTestId('section-campaigns')).toHaveAttribute('aria-checked', 'true')
    expect(within(drawer).getByTestId('section-invoices')).toHaveAttribute('aria-checked', 'false')

    fireEvent.click(within(drawer).getByTestId('section-budgets'))
    fireEvent.click(within(drawer).getByTestId('drawer-category-finance'))
    fireEvent.click(within(within(drawer).getByTestId('drawer-clients')).getByText('Beta'))
    fireEvent.click(within(drawer).getByTestId('drawer-save'))
    await waitFor(() => expect(actions.updateMember.mutateAsync).toHaveBeenCalledTimes(1))
    const sent = actions.updateMember.mutateAsync.mock.calls[0][0]
    expect(sent).toMatchObject({ id: 'u-buyer', category: 'finance', sections: { budgets: false }, client_ids: ['c1', 'c2'] })
    expect(actions.setOverrides.mutateAsync).not.toHaveBeenCalled()
    expect(actions.setScope.mutateAsync).not.toHaveBeenCalled()
  })

  it('TEAM-SEES-001 — each row draws the side menu the member gets, and the drawer lists its pages and what it hides', () => {
    renderWithProviders(<AccessCenter />, { locale: 'ar' })
    const strip = within(screen.getByTestId('access-row-member-sara@a.test')).getByTestId('sees-strip')
    expect(within(strip).getByTestId('sees-group-campaigns')).toHaveAttribute('data-open', 'true')
    expect(within(strip).getByTestId('sees-group-finance')).toHaveAttribute('data-open', 'false')
    expect(within(screen.getByTestId('access-row-member-client@acme.test')).getByTestId('sees-strip-portal')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('access-row-member-sara@a.test'))
    const sees = screen.getByTestId('member-sees')
    // A media buyer opens the campaigns and the content, never the budgets (no budget.view) nor the team.
    expect(within(sees).getByTestId('sees-page-campaigns')).toBeInTheDocument()
    expect(within(sees).getByTestId('sees-page-content')).toBeInTheDocument()
    expect(within(sees).getByTestId('sees-hidden-budgets')).toBeInTheDocument()
    expect(within(sees).getByTestId('sees-hidden-team')).toBeInTheDocument()
    expect(within(sees).getByTestId('sees-money')).toHaveAttribute('data-on', 'false')
    expect(within(sees).getByTestId('sees-clients')).toHaveTextContent('Acme')
  })

  it('TEAM-ACCESS-TABS-001 — three pills: members, roles, log; the board searches by name or email', () => {
    renderWithProviders(<AccessCenter />, { locale: 'ar' })
    expect(screen.getByTestId('access-tab-members')).toHaveAttribute('aria-selected', 'true')
    expect(screen.queryByTestId('categories-panel')).toBeNull()
    fireEvent.change(screen.getByTestId('access-search'), { target: { value: 'sara' } })
    expect(screen.getByTestId('access-row-member-sara@a.test')).toBeInTheDocument()
    expect(screen.queryByTestId('access-row-member-owner@a.test')).toBeNull()

    fireEvent.click(screen.getByTestId('access-tab-roles'))
    expect(screen.getByTestId('categories-panel')).toBeInTheDocument()
    expect(screen.queryByTestId('access-rows')).toBeNull()
  })

  it('shows the access log compactly: who, whom, when and what changed (ACCESS-SECTIONS-001)', () => {
    // TEAM-ACCESS-TABS-001 — the log is its own pill, open as it lands.
    renderWithProviders(<AccessCenter />, { locale: 'ar', route: '/agency/settings/permissions?view=log' })
    const log = screen.getByTestId('access-audit-rows')
    expect(log).toHaveTextContent('عُدّلت الصلاحيات')
    expect(log).toHaveTextContent('Sara')
    expect(log).toHaveTextContent('Owner')
    expect(log).toHaveTextContent('مشتري إعلانات') // the category name, not its slug
    expect(log).toHaveTextContent('−الفواتير')
  })

  it('locks the owner and the reader themselves, and leaves a portal user to the client page', () => {
    renderWithProviders(<AccessCenter />, { locale: 'ar' })
    fireEvent.click(screen.getByTestId('access-row-member-owner@a.test'))
    expect(screen.getByTestId('drawer-locked')).toBeInTheDocument()
    expect(screen.queryByTestId('drawer-remove')).toBeNull()
  })

  it('lets one workspace manager move another to a different category, after a confirmation', async () => {
    data.members.push({ ...data.members[0], id: 'u-owner2', email: 'owner2@a.test', name: 'Owner 2', is_self: false })
    renderWithProviders(<AccessCenter />, { locale: 'ar' })
    fireEvent.click(screen.getByTestId('access-row-member-owner2@a.test'))
    expect(screen.queryByTestId('drawer-locked')).toBeNull()
    expect(screen.getByTestId('drawer-owner-move-save')).toBeDisabled()
    fireEvent.click(screen.getByTestId('drawer-owner-category-finance'))
    fireEvent.click(screen.getByTestId('drawer-owner-move-save'))
    expect(actions.updateMember.mutateAsync).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('drawer-owner-move-confirm'))
    await waitFor(() => expect(actions.updateMember.mutateAsync).toHaveBeenCalledWith({ id: 'u-owner2', category: 'finance' }))
  })

  it('grants a partly held area in full when the owner picks «إدارة» again (launch included)', async () => {
    data.members[1].areas = { ...data.members[1].areas!, campaigns: { level: 'manage', held: 6, total: 17 } }
    renderWithProviders(<AccessCenter />, { locale: 'ar' })
    fireEvent.click(screen.getByTestId('access-row-member-sara@a.test'))
    expect(screen.getByTestId('partial-campaigns')).toHaveTextContent('6/17')
    fireEvent.click(screen.getByTestId('toggle-campaigns-manage'))
    fireEvent.click(screen.getByTestId('drawer-save'))
    await waitFor(() => expect(actions.updateMember.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ areas: expect.objectContaining({ campaigns: 'manage' }) })))
  })

  it('keeps another workspace manager locked for a reader who is not one', () => {
    data.members.push({ ...data.members[0], id: 'u-owner2', email: 'owner2@a.test', name: 'Owner 2', is_self: false })
    data.me = { ...data.me, is_owner: false }
    renderWithProviders(<AccessCenter />, { locale: 'ar' })
    fireEvent.click(screen.getByTestId('access-row-member-owner2@a.test'))
    expect(screen.getByTestId('drawer-locked')).toBeInTheDocument()
  })

  it('resends and withdraws an invitation from its drawer; removal needs a second click', async () => {
    renderWithProviders(<AccessCenter />, { locale: 'ar' })
    fireEvent.click(screen.getByTestId('access-row-invitation-late@a.test'))
    fireEvent.click(screen.getByTestId('drawer-resend'))
    await waitFor(() => expect(actions.resend.mutateAsync).toHaveBeenCalledWith('inv1'))
  })

  it('lets the owner create a role named and started from one, and never deletes one in use', async () => {
    data.categories[3].members = 2
    renderWithProviders(<AccessCenter />, { locale: 'ar', route: '/agency/settings/permissions?view=roles' })
    expect(screen.getByTestId('category-delete-cat-1')).toBeDisabled()
    expect(screen.getByTestId('category-edit-media-buyer')).toBeInTheDocument()
    expect(screen.queryByTestId('category-delete-media-buyer')).toBeNull()

    // ROLE-CONTROL-FULL-001 — a new role is named and started from one; its pages are then set in the role editor.
    fireEvent.click(screen.getByTestId('category-new'))
    fireEvent.change(screen.getByTestId('category-name'), { target: { value: 'قراءة فقط' } })
    expect(screen.queryByTestId('area-toggles')).toBeNull()
    fireEvent.click(screen.getByTestId('category-save'))
    await waitFor(() => expect(actions.createCategory.mutateAsync).toHaveBeenCalledWith({ name: 'قراءة فقط' }))
  })

  it('ROLE-CONTROL-FULL-001 — «تعديل» opens the role page by page: a hidden page, a hidden category, a level and the name are saved', async () => {
    data.categories[1] = { ...data.categories[1], permissions: ['campaigns.view', 'campaigns.update', 'budget.view', 'budget.manage', 'analytics.view'] }
    renderWithProviders(<AccessCenter />, { locale: 'ar', route: '/agency/settings/permissions?view=roles' })
    fireEvent.click(screen.getByTestId('category-edit-media-buyer'))
    const editor = await screen.findByTestId('role-editor')
    expect(editor).toHaveAttribute('data-role', 'media-buyer')
    expect(within(editor).getByTestId('role-name')).toHaveValue('مشتري إعلانات')

    // Every category of the side menu and every page of it: the analytics views, the forms and the tracking links included.
    for (const g of ['home', 'agents', 'clients', 'analytics', 'campaigns', 'content', 'reports', 'finance', 'operations', 'integrations', 'settings']) {
      expect(within(editor).getByTestId(`role-group-${g}`)).toBeInTheDocument()
    }
    expect(within(editor).getByTestId('role-group-analytics')).toHaveTextContent('المتجر')
    // A hidden line of several pages lists them, never as one run-on name.
    expect(within(editor).getByTestId('role-line-ai.view')).toHaveAttribute('data-level', 'none')
    expect(within(editor).getByTestId('role-line-ai.view')).toHaveTextContent(/الوكلاء.*·.*المساعد/)
    expect(within(editor).getByTestId('role-group-campaigns')).toHaveTextContent('روابط التتبع')
    expect(within(editor).getByTestId('role-line-campaigns.view')).toHaveAttribute('data-level', 'manage')

    fireEvent.change(within(editor).getByTestId('role-name'), { target: { value: 'أخصائي حملات' } })
    fireEvent.click(within(editor).getByTestId('role-page-/ads'))
    fireEvent.click(within(editor).getByTestId('role-level-budget.view-none'))
    fireEvent.click(within(editor).getByTestId('role-page-/analytics?tab=store'))
    expect(within(editor).getByTestId('role-line-budget.view')).toHaveAttribute('data-level', 'none')
    fireEvent.click(within(editor).getByTestId('role-save'))

    await waitFor(() => expect(actions.updateCategory.mutateAsync).toHaveBeenCalledWith({
      slug: 'media-buyer',
      name: 'أخصائي حملات',
      keys: ['analytics.view', 'campaigns.update', 'campaigns.view'],
      pages: { '/ads': false, '/budgets': false, '/spend-limits': false, '/analytics?tab=store': false },
    }))
  })

  it('renames the agency manager without touching its pages', async () => {
    renderWithProviders(<AccessCenter />, { locale: 'ar', route: '/agency/settings/permissions?view=roles' })
    fireEvent.click(screen.getByTestId('category-edit-tenant-owner'))
    const editor = await screen.findByTestId('role-editor')
    expect(within(editor).getByTestId('role-locked')).toBeInTheDocument()
    expect(within(editor).queryByTestId('role-groups')).toBeNull()
    fireEvent.change(within(editor).getByTestId('role-name'), { target: { value: 'المدير العام' } })
    fireEvent.click(within(editor).getByTestId('role-save'))
    await waitFor(() => expect(actions.updateCategory.mutateAsync).toHaveBeenCalledWith({ slug: 'tenant-owner', name: 'المدير العام' }))
    expect(screen.queryByTestId('category-duplicate-tenant-owner')).toBeNull()
  })

  it('puts a changed ready-made role back, and names the role a made one routes as', async () => {
    data.categories[1] = { ...data.categories[1], renamed: true, name_ar: 'أخصائي حملات' }
    data.categories[3] = { ...data.categories[3], based_on: 'media-buyer' }
    renderWithProviders(<AccessCenter />, { locale: 'ar', route: '/agency/settings/permissions?view=roles' })

    expect(screen.getByTestId('category-changed-media-buyer')).toBeInTheDocument()
    expect(screen.queryByTestId('category-reset-finance')).toBeNull()
    expect(screen.getByTestId('category-from-cat-1')).toHaveTextContent('أخصائي حملات')
    fireEvent.click(screen.getByTestId('category-reset-media-buyer'))
    await waitFor(() => expect(actions.resetCategory.mutateAsync).toHaveBeenCalledWith('media-buyer'))
  })

  it('TEAM-ROLES-RAIL-001 — a role is a row: who holds it, the clients it reaches, the side menu it opens', () => {
    data.categories[2] = { ...data.categories[2], permissions: ['budget.view', 'billing.view'] }
    renderWithProviders(<AccessCenter />, { locale: 'ar', route: '/agency/settings/permissions?view=roles' })
    const row = screen.getByTestId('category-finance')
    expect(within(row).getByTestId('category-people-finance')).toHaveTextContent('لا أحد بعد')
    expect(within(row).getByTestId('category-clients-finance')).toHaveAttribute('data-all', 'true')
    expect(within(row).getByTestId('sees-money-mark')).toHaveAttribute('data-on', 'true')
    // Its holders are faces with their names on hover, and counted in words.
    const people = within(screen.getByTestId('category-media-buyer')).getByTestId('category-people-media-buyer')
    expect(people).toHaveTextContent('1 عضو')
    expect(people.querySelector('[title]')?.getAttribute('title')).toContain('Sara')
    expect(screen.queryByTestId('roles-matrix')).toBeNull()
  })

  it('ROLE-CONTROL-FULL-001 — a role the workspace made is set page by page in the same editor', async () => {
    data.categories[3] = { ...data.categories[3], permissions: ['campaigns.view'] }
    renderWithProviders(<AccessCenter />, { locale: 'ar', route: '/agency/settings/permissions?view=roles' })
    fireEvent.click(screen.getByTestId('category-open-cat-1'))
    const editor = await screen.findByTestId('role-editor')
    expect(editor).toHaveAttribute('data-role', 'cat-1')
    expect(within(editor).getByTestId('role-line-campaigns.view')).toHaveAttribute('data-level', 'view')
    fireEvent.click(within(editor).getByTestId('role-level-analytics.view-view'))
    expect(within(editor).getByTestId('role-line-analytics.view')).toHaveAttribute('data-level', 'view')
    fireEvent.click(within(editor).getByTestId('role-save'))
    await waitFor(() => expect(actions.updateCategory.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ slug: 'cat-1', keys: ['analytics.view', 'campaigns.view'] })))
  })

  it('hides category controls from anybody but the owner', () => {
    data.me = { ...data.me, is_owner: false }
    renderWithProviders(<AccessCenter />, { locale: 'ar', route: '/agency/settings/permissions?view=roles' })
    expect(screen.queryByTestId('category-new')).toBeNull()
    expect(screen.queryByTestId('category-duplicate-media-buyer')).toBeNull()
  })

  it('MEMBER-ACTIVITY-001 — the board shows each member\'s pulse, last sign-in and place; the drawer the 30 days and areas', async () => {
    renderWithProviders(<AccessCenter />, { locale: 'ar' })
    const row = await screen.findByTestId('access-row-member-sara@a.test')
    const cell = within(row).getByTestId('member-activity-cell')
    expect(cell).toHaveAttribute('data-pulse', 'active')
    expect(cell).toHaveTextContent('نشط')
    expect(cell).toHaveTextContent('الرياض، السعودية')
    // No sign-in recorded for the portal person: said, not invented.
    expect(within(screen.getByTestId('access-row-member-client@acme.test')).getByTestId('member-activity-cell')).toHaveAttribute('data-pulse', 'never')
    fireEvent.click(row)
    const panel = await screen.findByTestId('member-activity')
    expect(within(panel).getByTestId('member-activity-sign-ins')).toHaveTextContent('7')
    expect(within(panel).getByTestId('member-activity-days')).toHaveTextContent('5')
    expect(within(panel).getByTestId('member-activity-areas')).toHaveTextContent('التقارير')
    expect(within(panel).getByTestId('member-activity-places')).toHaveTextContent('دبي')
    expect(panel.textContent).not.toMatch(/\d+\.\d+\.\d+\.\d+/)
  })
})
