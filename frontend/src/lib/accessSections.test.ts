import { describe, expect, it } from 'vitest'
import { agencyFoldedLeaves, agencyNavGroups, agencySettingsGroup } from '@/layouts/agencyNav'
import { pageOpenFor, permissionOfPath, ROLE_PAGES, rolePageAllowed, sectionOfPath, workspaceSectionOfPath } from './accessSections'

/** ACCESS-SECTIONS-001 — every one of the seven sections has a rail entry the member's sections can hide. */
describe('sectionOfPath', () => {
  it('maps the agency rail onto the seven sections and leaves everything else alone', () => {
    // ONE-BUDGET-UI-001 — «حدود الإنفاق» left the rail for the budget's panel; its address (a folded leaf) keeps its section.
    const leaves = [...[...agencyNavGroups, agencySettingsGroup].flatMap((g) => g.leaves), ...agencyFoldedLeaves]
    const mapped = new Set(leaves.map((l) => sectionOfPath(l.to)).filter((s): s is string => s !== null))
    expect([...mapped].sort()).toEqual(['budgets', 'campaigns', 'integrations', 'invoices', 'reports', 'spend_limits', 'team', 'tools'])
    expect(sectionOfPath('/agency/dashboard')).toBeNull()
    expect(sectionOfPath('/agency/campaigns/123')).toBe('campaigns')
    expect(sectionOfPath('/app/spend-limits')).toBe('spend_limits')
    expect(sectionOfPath('/agency/content')).toBeNull()
  })
})

/** NAV-PAGE-PERMISSION-001 — every rail page that refuses without a read permission is offered only to its holders. */
describe('permissionOfPath', () => {
  it('names the read permission of each gated page, in both portals, and none for the home page', () => {
    expect(permissionOfPath('/agency/clients')).toBe('clients.view')
    expect(permissionOfPath('/agency/requests')).toBe('requests.view')
    expect(permissionOfPath('/agency/messages')).toBe('messaging.view')
    expect(permissionOfPath('/agency/ads')).toBe('campaigns.view')
    expect(permissionOfPath('/agency/content')).toBe('content.view')
    expect(permissionOfPath('/agency/files')).toBe('drive.view')
    expect(permissionOfPath('/agency/analytics')).toBe('analytics.view')
    expect(permissionOfPath('/agency/delivery')).toBe('reports.view')
    expect(permissionOfPath('/agency/forms')).toBe('leads.view')
    expect(permissionOfPath('/agency/spend-limits')).toBe('budget.view')
    expect(permissionOfPath('/agency/agents/approvals')).toBe('ai.view')
    expect(permissionOfPath('/agency/automation')).toBe('automations.view')
    expect(permissionOfPath('/app/campaigns/123')).toBe('campaigns.view')
    expect(permissionOfPath('/agency/dashboard')).toBeNull()
    expect(permissionOfPath('/app/launch')).toBe('campaigns.launch')
    expect(permissionOfPath('/agency/portfolio')).toBe('clients.view')
    // NAV-PAGE-PERMISSION-002 — the projects list and the team page; a project's own pages answer to its capability.
    expect(permissionOfPath('/app/projects')).toBe('projects.view')
    expect(permissionOfPath('/app/projects/12/integrations')).toBeNull()
    expect(permissionOfPath('/agency/team')).toBe('settings.manage')
  })

  it('FINANCE-ONLY-NAV-001 / FINANCE-CAMPAIGNS-READ-001 — a finance member is offered budgets, invoices, clients and the campaigns to read, and no reports or content page', () => {
    const finance = ['clients.view', 'clients.view_all', 'budget.view', 'budget.manage', 'billing.view', 'billing.manage', 'funding.view', 'funding.manage', 'campaigns.view', 'analytics.view']
    const leaves = [...agencyNavGroups, agencySettingsGroup].flatMap((g) => g.leaves)
    const offered = leaves.filter((l) => { const p = permissionOfPath(l.to); return p === null || finance.includes(p) }).map((l) => l.to)
    expect(offered).toEqual(expect.arrayContaining(['/agency/billing', '/agency/budgets', '/agency/clients', '/agency/dashboard', '/agency/campaigns']))
    for (const t of ['/agency/content', '/agency/reports']) expect(offered).not.toContain(t)
  })

  it('gives every agency rail page except home, the budget planner and the tracking links a permission', () => {
    const leaves = [...agencyNavGroups, agencySettingsGroup].flatMap((g) => g.leaves)
    const open = leaves.filter((l) => permissionOfPath(l.to) === null).map((l) => l.to)
    // BUDGET-PLANNER-001 / TOOLS-FOR-ALL-001 — every member may open them; the «tools» section switch takes them away.
    expect(open.sort()).toEqual(['/agency/dashboard', '/agency/planner', '/agency/short-links'])
  })

  it('TOOLS-FOR-ALL-001 — every ready-made role reaches the planner and the tracking links, through the «tools» section', () => {
    for (const role of Object.keys(ROLE_PAGES)) {
      expect(rolePageAllowed(role, '/agency/planner')).toBe(true)
      expect(rolePageAllowed(role, '/agency/short-links')).toBe(true)
    }
    expect(sectionOfPath('/agency/planner')).toBe('tools')
    expect(sectionOfPath('/app/short-links')).toBe('tools')
  })
})

describe('an address with a query needs what its page needs (NAV-ANALYTICS-001)', () => {
  it('reads the section and the permission from the path alone, so no analytics view can slip past the gate', () => {
    for (const view of ['objective', 'platforms', 'creative', 'site', 'store']) {
      expect(permissionOfPath(`/agency/analytics?tab=${view}`)).toBe(permissionOfPath('/agency/analytics'))
      expect(sectionOfPath(`/agency/analytics?tab=${view}`)).toBe(sectionOfPath('/agency/analytics'))
    }
  })
})

describe('WORKSPACE-SECTIONS-OFF-001 — sections closed for the whole workspace', () => {
  const owner = { roleSlug: 'tenant-owner', isOwner: true, permissions: null, sections: undefined }

  it('takes invoices and the subscription away from the owner too, and keeps the budgets', () => {
    const view = { ...owner, workspaceOff: ['invoices', 'subscription'] }
    expect(pageOpenFor(view, '/agency/billing')).toBe(false)
    expect(pageOpenFor(view, '/agency/billing/invoices')).toBe(false)
    expect(pageOpenFor(view, '/agency/subscriptions')).toBe(false)
    expect(pageOpenFor(view, '/agency/budgets')).toBe(true)
    expect(pageOpenFor(view, '/agency/campaigns')).toBe(true)
  })

  it('opens everything when nothing is closed', () => {
    expect(pageOpenFor({ ...owner, workspaceOff: [] }, '/agency/subscriptions')).toBe(true)
    expect(workspaceSectionOfPath('/agency/subscriptions')).toBe('subscription')
    expect(workspaceSectionOfPath('/agency/billing')).toBe('invoices')
    expect(workspaceSectionOfPath('/agency/dashboard')).toBeNull()
  })
})
