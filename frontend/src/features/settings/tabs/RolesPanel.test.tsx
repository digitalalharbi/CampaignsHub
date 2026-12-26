import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, within } from '@testing-library/react'
import { RolesPanel } from './RolesPanel'
import type { RolesData } from '../api'
import { renderWithProviders } from '@/test/utils'

const save = vi.fn()
const reset = vi.fn()
let data: RolesData

vi.mock('../api', () => ({
  useRoles: () => ({ data, isLoading: false, isError: false }),
  useRoleActions: () => ({
    save: { mutate: save, isPending: false, isError: false },
    reset: { mutate: reset, isPending: false, isError: false },
  }),
}))

/** TEAM-ROLE-PRESETS-001 — ready-made roles, edited with boxes: which page shows, which action is allowed. */
describe('RolesPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    data = {
      sections: [
        { key: 'campaigns', ar: 'الحملات', en: 'Campaigns', page: 'campaigns.view', actions: [{ key: 'campaigns.launch', ar: 'شغّل', en: 'Launch' }] },
        { key: 'clients', ar: 'العملاء', en: 'Clients', page: 'clients.view', actions: [{ key: 'clients.view_all', ar: 'كل العملاء', en: 'Every client' }] },
      ],
      roles: [
        { slug: 'tenant-owner', name_ar: 'مدير المساحة', name_en: 'Workspace manager', locked: true, permissions: [], members: 1 },
        { slug: 'project-manager', name_ar: 'مدير مشروع', name_en: 'Project manager', locked: false, permissions: ['campaigns.view', 'campaigns.launch', 'clients.view'], members: 2 },
      ],
      grantable: ['campaigns.view', 'campaigns.launch', 'clients.view'],
    }
  })

  it('opens on the project manager with the Owner names on the chips', () => {
    renderWithProviders(<RolesPanel />, { locale: 'ar' })
    expect(screen.getByTestId('role-chip-tenant-owner')).toHaveTextContent('مدير المساحة')
    expect(screen.getByTestId('role-chip-project-manager')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('perm-campaigns.view')).toBeChecked()
  })

  it('shows the workspace manager as locked, with no boxes', () => {
    renderWithProviders(<RolesPanel />, { locale: 'ar' })
    fireEvent.click(screen.getByTestId('role-chip-tenant-owner'))
    expect(screen.getByTestId('role-locked')).toBeInTheDocument()
    expect(screen.queryByTestId('perm-campaigns.view')).not.toBeInTheDocument()
  })

  it('hiding a page takes its actions with it, and the save sends exactly the ticked boxes', () => {
    renderWithProviders(<RolesPanel />, { locale: 'ar' })
    expect(screen.getByTestId('role-save')).toBeDisabled()

    fireEvent.click(screen.getByTestId('perm-campaigns.view'))
    expect(screen.getByTestId('perm-campaigns.launch')).not.toBeChecked()
    expect(screen.getByTestId('perm-campaigns.launch')).toBeDisabled()

    fireEvent.click(screen.getByTestId('role-save'))
    expect(save).toHaveBeenCalledWith({ slug: 'project-manager', permissions: ['clients.view'] }, expect.anything())
  })

  it('never offers a box the reader does not hold', () => {
    renderWithProviders(<RolesPanel />, { locale: 'ar' })
    expect(screen.getByTestId('perm-clients.view_all')).toBeDisabled()
  })

  it('TEAM-SEES-001 — the menu the role draws follows each box as it is ticked', () => {
    renderWithProviders(<RolesPanel />, { locale: 'ar' })
    const campaigns = () => screen.getByTestId('role-group-campaigns')
    const before = Number(campaigns().dataset.open)
    expect(before).toBeGreaterThan(0)
    fireEvent.click(screen.getByTestId('perm-campaigns.view'))
    expect(Number(campaigns().dataset.open)).toBeLessThan(before)
    expect(within(screen.getByTestId('role-sees')).getByTestId('sees-strip')).toBeInTheDocument()
  })

  it('TEAM-ROLES-RAIL-001 — every category of the side menu is a card, and every page of it is named', () => {
    renderWithProviders(<RolesPanel />, { locale: 'ar' })
    for (const g of ['home', 'agents', 'clients', 'analytics', 'campaigns', 'content', 'reports', 'finance', 'operations', 'integrations', 'settings']) {
      expect(screen.queryByTestId(`role-group-${g}`), g).not.toBeNull()
    }
    // The analytics pages share one key: one line opens or shuts them together, and it names them all.
    expect(screen.getByTestId('role-group-analytics')).toHaveTextContent('المتجر')
    expect(screen.getByTestId('role-group-analytics')).toHaveTextContent('الموقع')
    // A project manager holds «العملاء», but its menu never draws that page: the line says so instead of looking open.
    expect(screen.getByTestId('role-line-nowhere-clients.view')).toHaveTextContent('لا تظهر لهذا الدور')
  })

  it('TEAM-ROLES-RAIL-002 — the cards flow in columns at their own height, never a grid row that pads a short card', () => {
    renderWithProviders(<RolesPanel />, { locale: 'ar' })
    const groups = screen.getByTestId('role-groups')
    expect(groups.className).toMatch(/sm:columns-2/)
    expect(groups.className).not.toMatch(/(^|\s)grid(\s|$)/)
  })

  it('TEAM-ROLES-RAIL-001 — a key this screen cannot hand out is shown as the role holds it, and a page no key opens says who gets it', () => {
    renderWithProviders(<RolesPanel fullKeys={['campaigns.view', 'ai.view']} onEditLevels={() => {}} />, { locale: 'ar' })
    expect(screen.getByTestId('role-fixed-ai.view')).toHaveAttribute('data-on', 'true')
    expect(screen.getByTestId('role-fixed-drive.view')).toHaveAttribute('data-on', 'false')
    expect(screen.getByTestId('role-fixed-levels-ai.view')).toHaveTextContent('من المستويات')
    expect(screen.getByTestId('role-group-campaigns')).toHaveTextContent('لكل عضو')
    expect(screen.getByTestId('role-group-home')).toHaveTextContent('للجميع')
  })

  it('controlled from the roles matrix, it shows the picked role and no second row of chips', () => {
    renderWithProviders(<RolesPanel slug="project-manager" onSlug={() => {}} />, { locale: 'ar' })
    expect(screen.getByTestId('roles-panel')).toHaveTextContent('صلاحيات مدير مشروع')
    expect(screen.getByTestId('role-chip-project-manager').closest('[role="tablist"]')).toHaveClass('hidden')
  })
})
