import { describe, expect, it } from 'vitest'
import { rolePageAllowed } from './accessSections'

/** PM-TWO-JOBS-001 — a project manager opens budgets and campaign performance only (Owner 2026-11-29). */
describe('the project manager’s pages', () => {
  it.each([
    '/agency/dashboard', '/agency/budgets', '/agency/spend-limits', '/agency/campaigns', '/agency/ad-groups', '/agency/ads',
    '/agency/content', '/agency/content/abc', '/agency/analytics', '/agency/analytics?tab=s_creative', '/agency/account/profile',
  ])('opens %s', (to) => {
    expect(rolePageAllowed('project-manager', to)).toBe(true)
  })

  it.each([
    '/agency/clients', '/agency/clients/1', '/agency/requests', '/agency/messages', '/agency/reports', '/agency/delivery',
    '/agency/forms', '/agency/short-links', '/agency/alerts', '/agency/tasks', '/agency/automation', '/agency/integrations',
    '/agency/team', '/agency/settings/workspace', '/agency/billing', '/agency/files', '/agency/launch',
  ])('never opens %s', (to) => {
    expect(rolePageAllowed('project-manager', to)).toBe(false)
  })

  it('leaves every other role to its permissions', () => {
    expect(rolePageAllowed('finance', '/agency/reports')).toBe(true)
    expect(rolePageAllowed(null, '/agency/settings')).toBe(true)
  })
})
