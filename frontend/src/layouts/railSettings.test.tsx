import { describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import { SidebarNav } from './SidebarNav'
import { agencySettingsGroup } from './agencyNav'
import { appSettingsGroup } from './appNav'

/** RAIL-SETTINGS-001 — «الإعدادات» is an entry of the rail in both portals and opens the settings page itself. */
describe('the settings entry of the rail', () => {
  it.each([['agency', agencySettingsGroup, '/agency/settings'], ['app', appSettingsGroup, '/app/settings']] as const)('opens %s settings first', (_portal, group, path) => {
    renderWithProviders(<SidebarNav groups={[group]} ar categories label="settings" />, { locale: 'ar', route: '/' })
    expect(screen.getByTestId('nav-group-settings').getAttribute('href')).toBe(path)
  })

  it('is current on a page inside the settings', () => {
    renderWithProviders(<SidebarNav groups={[agencySettingsGroup]} ar categories label="settings" />, { locale: 'ar', route: '/agency/settings/permissions' })
    expect(screen.getByTestId('nav-group-settings').getAttribute('aria-current')).toBe('page')
  })

  it('is not drawn for a member who holds none of its pages', () => {
    renderWithProviders(<SidebarNav groups={[agencySettingsGroup]} ar categories label="settings" allow={() => false} />, { locale: 'ar', route: '/' })
    expect(screen.queryByTestId('nav-group-settings')).toBeNull()
  })
})
