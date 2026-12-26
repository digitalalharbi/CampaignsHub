import { describe, expect, it } from 'vitest'
import { pageId, pageOpenFor } from '@/lib/accessSections'
import type { RoleSection } from '../api'
import { levelOf, pagesToSave, roleCards, setLevel, setPage, type RoleState } from './roleTree'

const SECTIONS: RoleSection[] = [
  { key: 'campaigns', ar: 'الحملات', en: 'Campaigns', page: 'campaigns.view', actions: [
    { key: 'campaigns.update', ar: 'عدّل', en: 'Edit' }, { key: 'campaigns.launch', ar: 'شغّل', en: 'Launch' },
  ] },
  { key: 'finance', ar: 'المالية', en: 'Finance', page: 'budget.view', actions: [{ key: 'budget.manage', ar: 'أضف ميزانية', en: 'Add a budget' }] },
  { key: 'billing', ar: 'الفواتير', en: 'Invoices', page: 'billing.view', actions: [{ key: 'billing.manage', ar: 'أصدر فاتورة', en: 'Issue' }] },
  { key: 'clients', ar: 'العملاء', en: 'Clients', page: 'clients.view', actions: [{ key: 'clients.view_all', ar: 'كل العملاء', en: 'Every client' }, { key: 'clients.create', ar: 'أضف عميل', en: 'Add' }] },
]
const cards = roleCards(SECTIONS)
const line = (id: string) => cards.flatMap((c) => c.lines).find((l) => l.id === id)!
const all = () => true

describe('ROLE-CONTROL-FULL-001 — a role, page by page', () => {
  it('names a page by its address and its one view, never by its portal or its other filters', () => {
    expect(pageId('/agency/analytics?tab=store&from=2026-12-01')).toBe('/analytics?tab=store')
    expect(pageId('/app/campaigns')).toBe('/campaigns')
  })

  it('puts every page of the side menu on a line, the folded ones under their own category', () => {
    const campaigns = cards.find((c) => c.group.key === 'campaigns')!
    expect(campaigns.lines.map((l) => l.id)).toContain('campaigns.launch')
    // A key that opens a page of its own is that page's line, not an action of another one; the client scope is a switch.
    expect(line('campaigns.view').actions.map((a) => a.key)).toEqual(['campaigns.update'])
    expect(line('clients.view').actions.map((a) => a.key)).toEqual(['clients.create'])
    expect(line('budget.view').pages.map((p) => p.to)).toEqual(['/agency/budgets', '/agency/spend-limits'])
    expect(line('billing.view').actions.map((a) => a.key)).toEqual(['billing.manage'])
    // Every analytics view is named, under its one key.
    expect(line('analytics.view').pages.map((p) => pageId(p.to))).toEqual([
      '/analytics', '/analytics?tab=objective', '/analytics?tab=platforms', '/analytics?tab=creative', '/analytics?tab=site', '/analytics?tab=store',
    ])
    // The improvement chances open with the campaigns' key: a second line of it, shown or hidden only.
    const later = cards.find((c) => c.group.key === 'operations')!.lines.find((l) => l.key === 'campaigns.view')!
    expect(later.primary).toBe(false)
    expect(later.actions).toEqual([])
  })

  it('sets a line hidden, viewed or managed, and keeps a key another shown line still needs', () => {
    let st: RoleState = { keys: new Set(['campaigns.view', 'campaigns.update', 'budget.view', 'budget.manage']), pages: {} }
    expect(levelOf('media-buyer', line('campaigns.view'), st)).toBe('manage')

    st = setLevel('media-buyer', cards, st, line('budget.view'), 'none', all)
    expect(st.keys.has('budget.view')).toBe(false)
    expect(st.keys.has('budget.manage')).toBe(false)
    expect(st.pages['/budgets']).toBe(false)

    const later = cards.find((c) => c.group.key === 'operations')!.lines.find((l) => l.key === 'campaigns.view')!
    st = setLevel('media-buyer', cards, st, later, 'none', all)
    expect(st.keys.has('campaigns.view')).toBe(true)
    expect(levelOf('media-buyer', line('campaigns.view'), st)).toBe('manage')

    st = setLevel('media-buyer', cards, st, line('campaigns.view'), 'view', all)
    expect(st.keys.has('campaigns.update')).toBe(false)
    expect(levelOf('media-buyer', line('campaigns.view'), st)).toBe('view')
  })

  it('hides one page of a line on its own, and the last one hides the line', () => {
    let st: RoleState = { keys: new Set(['campaigns.view']), pages: {} }
    const campaigns = line('campaigns.view')
    st = setPage('media-buyer', cards, st, campaigns, campaigns.pages.find((p) => p.to === '/agency/ads')!, false, all)
    expect(st.pages['/ads']).toBe(false)
    expect(levelOf('media-buyer', campaigns, st)).toBe('view')
    for (const p of campaigns.pages) st = setPage('media-buyer', cards, st, campaigns, p, false, all)
    expect(levelOf('media-buyer', campaigns, st)).toBe('none')
  })

  it('a key the editor may not grant is never switched on', () => {
    const st = setLevel('viewer', cards, { keys: new Set(), pages: {} }, line('billing.view'), 'manage', (k) => k !== 'billing.manage')
    expect(st.keys.has('billing.view')).toBe(true)
    expect(st.keys.has('billing.manage')).toBe(false)
  })

  it('keeps only the decisions that differ from the product\'s own page list', () => {
    // A project manager does not see the clients by default; showing them is a decision, hiding the budgets is another.
    expect(pagesToSave('project-manager', { '/clients': true, '/budgets': false, '/campaigns': true, '/dashboard': false })).toEqual({ '/clients': true, '/budgets': false })
  })

  it('the rail follows the role\'s decisions: a shown page opens past the product\'s list, a hidden one closes', () => {
    const base = { roleSlug: 'project-manager', isOwner: false, permissions: ['clients.view', 'analytics.view'], sections: undefined }
    expect(pageOpenFor(base, '/agency/clients')).toBe(false)
    expect(pageOpenFor({ ...base, pages: { '/clients': true } }, '/agency/clients')).toBe(true)
    expect(pageOpenFor({ ...base, pages: { '/analytics?tab=store': false } }, '/agency/analytics?tab=store')).toBe(false)
    expect(pageOpenFor({ ...base, pages: { '/analytics?tab=store': false } }, '/agency/analytics?tab=site')).toBe(true)
    // The owner is never narrowed.
    expect(pageOpenFor({ ...base, isOwner: true, pages: { '/clients': false } }, '/agency/clients')).toBe(true)
  })
})
