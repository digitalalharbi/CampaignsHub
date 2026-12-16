import { describe, expect, it } from 'vitest'
import { rolePageAllowed } from './accessSections'

/** PM-TWO-JOBS-001 — a project manager opens budgets and campaign performance only (Owner 2026-11-29). */
describe('the project manager’s pages', () => {
  it.each([
    '/agency/dashboard', '/agency/budgets', '/agency/spend-limits', '/agency/campaigns', '/agency/ad-groups', '/agency/ads',
    '/agency/content', '/agency/content/abc', '/agency/analytics', '/agency/analytics?tab=s_creative', '/agency/account/profile',
    // TOOLS-FOR-ALL-001 — Owner 2026-12-03: the planner and the tracking links for every role.
    '/agency/planner', '/agency/short-links',
  ])('opens %s', (to) => {
    expect(rolePageAllowed('project-manager', to)).toBe(true)
  })

  it.each([
    '/agency/clients', '/agency/clients/1', '/agency/requests', '/agency/messages', '/agency/reports', '/agency/delivery',
    '/agency/forms', '/agency/alerts', '/agency/tasks', '/agency/automation', '/agency/integrations',
    '/agency/team', '/agency/settings/workspace', '/agency/billing', '/agency/files', '/agency/launch',
  ])('never opens %s', (to) => {
    expect(rolePageAllowed('project-manager', to)).toBe(false)
  })

  it('leaves a custom role and no role to their permissions', () => {
    expect(rolePageAllowed('my-own-role', '/agency/reports')).toBe(true)
    expect(rolePageAllowed(null, '/agency/settings')).toBe(true)
  })
})

/** ROLE-DEFAULTS-ALL-001 — every ready-made role has a stated list of pages (Owner 2026-11-29). */
describe('every ready-made role’s pages', () => {
  const never = ['/agency/team', '/agency/settings/workspace', '/agency/integrations', '/agency/automation', '/agency/clients', '/agency/requests', '/agency/messages']
  it.each(['finance', 'media-buyer', 'content-specialist', 'analyst', 'reporter', 'viewer', 'marketing-manager', 'projects-head'])('%s never opens the admin pages', (role) => {
    for (const to of never) expect(rolePageAllowed(role, to), `${role} ${to}`).toBe(false)
    expect(rolePageAllowed(role, '/agency/dashboard')).toBe(true)
  })

  it('finance: budgets and invoices, the campaigns to read, no reports', () => {
    expect(rolePageAllowed('finance', '/agency/billing')).toBe(true)
    expect(rolePageAllowed('finance', '/agency/budgets')).toBe(true)
    expect(rolePageAllowed('finance', '/agency/campaigns')).toBe(true)
    expect(rolePageAllowed('finance', '/agency/reports')).toBe(false)
  })

  it('the paid media specialist runs campaigns; the content specialist reads them', () => {
    expect(rolePageAllowed('media-buyer', '/agency/launch')).toBe(true)
    expect(rolePageAllowed('media-buyer', '/agency/billing')).toBe(false)
    expect(rolePageAllowed('content-specialist', '/agency/content')).toBe(true)
    expect(rolePageAllowed('content-specialist', '/agency/budgets')).toBe(false)
    expect(rolePageAllowed('reporter', '/agency/delivery')).toBe(true)
    expect(rolePageAllowed('viewer', '/agency/reports')).toBe(false)
  })
})
