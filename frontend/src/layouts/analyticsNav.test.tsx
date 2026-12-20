import { describe, expect, it } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { agencyNavGroups } from './agencyNav'
import { appNavGroups } from './appNav'
import { carried, leafActive, SidebarNav } from './SidebarNav'
import { ANALYTICS_SECTIONS } from '@/features/analytics/AnalyticsPage'
import { renderWithProviders } from '@/test/utils'

/**
 * NAV-ANALYTICS-001 (Owner, 2026-12-20) — «التحليلات» is a category of its own, directly above «الحملات», in every portal; its six views are the
 * analytics page's own sections and open as a flyout beside the rail; the period and the filters travel with the reader.
 */
const ORDER = ['home', 'agents', 'clients', 'analytics', 'campaigns', 'content', 'reports', 'finance', 'operations', 'integrations']
const VIEWS = ['الملخص', 'لوحة الأداء', 'المنصات', 'المحتوى', 'الموقع', 'المتجر']

describe('the rail’s order and the analytics category', () => {
  it('sits directly above «الحملات» in the agency rail, in the Owner’s order', () => {
    expect(agencyNavGroups.map((g) => g.key)).toEqual(ORDER.filter((k) => k !== 'influencers'))
    expect(agencyNavGroups.map((g) => g.key).indexOf('analytics') + 1).toBe(agencyNavGroups.map((g) => g.key).indexOf('campaigns'))
  })

  it('is in the advertiser rail too, with its entitlement, and is no longer a leaf of «الرئيسية»', () => {
    const keys = appNavGroups.map((g) => g.key)
    expect(keys.indexOf('analytics') + 1).toBe(keys.indexOf('campaigns'))
    const analytics = appNavGroups.find((g) => g.key === 'analytics')!
    expect(analytics.leaves.every((l) => l.ent === 'analytics')).toBe(true)
    for (const groups of [agencyNavGroups, appNavGroups]) {
      expect(groups.find((g) => g.key === 'home')!.leaves.map((l) => l.to.split('/').pop())).toEqual(['dashboard'])
    }
  })

  it('names the six views as the Owner listed them, on addresses of the analytics page only (no copy of a page)', () => {
    for (const [groups, base] of [[agencyNavGroups, '/agency'], [appNavGroups, '/app']] as const) {
      const g = groups.find((x) => x.key === 'analytics')!
      expect(g.leaves.map((l) => l.ar)).toEqual(VIEWS)
      expect(g.leaves.every((l) => l.to.split('?')[0] === `${base}/analytics`)).toBe(true)
      expect(g.flyout).toBe(true)
    }
  })

  it('holds its views to the analytics page’s own sections, so a section can never go without its view', () => {
    const g = agencyNavGroups.find((x) => x.key === 'analytics')!

    expect(g.leaves).toHaveLength(ANALYTICS_SECTIONS.length)
    ANALYTICS_SECTIONS.forEach((section, i) => {
      const leaf = g.leaves[i]
      expect(leaf.ar).toBe(section.ar)
      expect(leaf.to).toBe(i === 0 ? '/agency/analytics' : `/agency/analytics?tab=${section.members[0]}`)
      for (const member of section.members) expect(leaf.also, `${section.id}: ${member}`).toContain(member)
      expect(leaf.also).toContain(`s_${section.id}`)
    })
  })
})

describe('which view is current', () => {
  const g = agencyNavGroups.find((x) => x.key === 'analytics')!
  const current = (search: string) => g.leaves.filter((l) => leafActive(l, g.leaves, '/agency/analytics', search)).map((l) => l.ar)

  it('lights exactly one view, also when the reader is inside a member of a section', () => {
    expect(current('')).toEqual(['الملخص'])
    expect(current('?tab=performance')).toEqual(['الملخص'])
    expect(current('?tab=objective')).toEqual(['لوحة الأداء'])
    expect(current('?tab=budget&from=2026-12-01&to=2026-12-19')).toEqual(['لوحة الأداء'])
    expect(current('?tab=ad_sets')).toEqual(['لوحة الأداء'])
    expect(current('?tab=audience')).toEqual(['المنصات'])
    expect(current('?tab=creative')).toEqual(['المحتوى'])
    expect(current('?tab=site')).toEqual(['الموقع'])
    expect(current('?tab=store')).toEqual(['المتجر'])
  })
})

describe('the period and the filters travel', () => {
  it('keeps what the group asks to keep and never overrides a view’s own parameter', () => {
    const keep = ['from', 'to', 'provider']

    expect(carried('/agency/analytics?tab=store', '?from=2026-12-01&to=2026-12-19&provider=meta&drill=x', keep)).toBe('/agency/analytics?tab=store&from=2026-12-01&to=2026-12-19&provider=meta')
    expect(carried('/agency/analytics', '?from=2026-12-01', keep)).toBe('/agency/analytics?from=2026-12-01')
    expect(carried('/agency/analytics', '', keep)).toBe('/agency/analytics')
    expect(carried('/agency/analytics?tab=site', '?tab=store', ['tab'])).toBe('/agency/analytics?tab=site')
    expect(carried('/agency/clients', '?from=2026-12-01', undefined)).toBe('/agency/clients')
  })
})

describe('the flyout in the open rail', () => {
  const rail = (route: string) => renderWithProviders(<SidebarNav groups={agencyNavGroups} ar label="nav" categories />, { route, locale: 'ar' })

  it('is one row like the other categories, with its six pages in a panel that is out of the layout and closed', () => {
    rail('/agency/clients')
    const trigger = screen.getByTestId('nav-group-analytics')
    const panel = screen.getByTestId('nav-flyout-analytics')

    expect(trigger.textContent).toBe('التحليلات')
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(panel.className).toContain('hidden')
    expect(panel.className).toContain('fixed')
    expect([...panel.querySelectorAll('a')].map((a) => a.textContent)).toEqual(VIEWS)
  })

  it('opens on hover, and pressing the category itself goes to the summary with the period kept', () => {
    rail('/agency/clients?from=2026-12-01&to=2026-12-19')
    const trigger = screen.getByTestId('nav-group-analytics')

    fireEvent.pointerEnter(trigger.parentElement!, { pointerType: 'mouse' })
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(trigger).toHaveAttribute('href', '/agency/analytics?from=2026-12-01&to=2026-12-19')
    const store = [...screen.getByTestId('nav-flyout-analytics').querySelectorAll('a')].find((a) => a.textContent === 'المتجر')!
    expect(store).toHaveAttribute('href', '/agency/analytics?tab=store&from=2026-12-01&to=2026-12-19')

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
  })

  it('opens on a tap on a touch screen instead of leaving the page, and the summary is then one tap further', () => {
    rail('/agency/clients')
    const trigger = screen.getByTestId('nav-group-analytics')

    fireEvent.pointerDown(trigger, { pointerType: 'touch' })
    fireEvent.click(trigger)

    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(document.querySelector('a[aria-current="page"]')?.textContent).toBe('العملاء')
  })

  it('marks the category and the view of the current page', () => {
    rail('/agency/analytics?tab=site')

    expect(screen.getByTestId('nav-group-analytics')).toHaveAttribute('aria-current', 'page')
    const panel = screen.getByTestId('nav-flyout-analytics')
    expect([...panel.querySelectorAll('a[aria-current="page"]')].map((a) => a.textContent)).toEqual(['الموقع'])
  })
})
