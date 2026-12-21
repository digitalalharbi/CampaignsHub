import { describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import { SectionTabs } from './SectionTabs'
import { SidebarNav } from './SidebarNav'
import { agencyNavGroups } from './agencyNav'

const all = () => true
const current = (root: ParentNode) => [...root.querySelectorAll('a[aria-current="page"]')].map((a) => a.textContent)

describe('NAV-SECTIONS-001 — main categories in the rail, their pages as tabs', () => {
  it('draws one link per category in the open rail and marks the category of the current page', () => {
    renderWithProviders(<SidebarNav groups={agencyNavGroups} ar label="nav" categories />, { locale: 'ar', route: '/agency/requests' })

    // A flyout category (NAV-ANALYTICS-001) keeps its pages in the document inside its own panel: only the rail's own rows are counted here.
    expect([...document.querySelectorAll('nav a')].filter((a) => !a.closest('[role="group"]')).map((a) => a.textContent)).toEqual(agencyNavGroups.map((g) => g.ar))
    expect(current(document.body)).toEqual(['العملاء'])
  })

  it('keeps the campaigns tab current on a level the campaigns page draws itself, without repeating the levels', () => {
    renderWithProviders(<SectionTabs groups={agencyNavGroups} ar allow={all} />, { locale: 'ar', route: '/agency/ads' })

    const tabs = screen.getByTestId('section-tabs')
    expect([...tabs.querySelectorAll('a')].map((a) => a.textContent)).toEqual(['الحملات', 'النماذج', 'روابط التتبع'])
    expect(current(tabs)).toEqual(['الحملات'])
  })

  it('leaves out a page the reader may not open, and draws no bar for a single page', () => {
    renderWithProviders(<SectionTabs groups={agencyNavGroups} ar allow={(l) => l.to !== '/agency/delivery'} />, { locale: 'ar', route: '/agency/reports' })

    expect(screen.queryByTestId('section-tabs')).not.toBeInTheDocument()
  })

  it('draws nothing above the analytics board, which keeps its first screen', () => {
    renderWithProviders(<SectionTabs groups={agencyNavGroups} ar allow={all} />, { locale: 'ar', route: '/agency/analytics' })

    expect(screen.queryByTestId('section-tabs')).not.toBeInTheDocument()
  })

  // OPS-V2-PARALLEL-001 — «العمليات» and «الوكلاء» are two categories; each page shows its own, never the other's.
  it('draws the operations category on the alerts page, and none of the agents’ pages', () => {
    renderWithProviders(<SectionTabs groups={agencyNavGroups} ar allow={all} />, { locale: 'ar', route: '/agency/alerts' })

    const bar = screen.getByTestId('section-tabs')
    expect(bar).toHaveTextContent('التنبيهات')
    expect(bar).toHaveTextContent('المهام')
    expect(bar).not.toHaveTextContent('الأتمتة')
    expect(bar).not.toHaveTextContent('المساعد')
  })

  it('draws the agents category on «إنجاز الوكلاء», with «الوكلاء» as the current page', () => {
    renderWithProviders(<SectionTabs groups={agencyNavGroups} ar allow={all} />, { locale: 'ar', route: '/agency/agents/performance' })

    const bar = screen.getByTestId('section-tabs')
    expect(bar).toHaveTextContent('الأتمتة')
    expect(bar).not.toHaveTextContent('التنبيهات')
    expect(screen.getByRole('link', { current: 'page' })).toHaveTextContent('الوكلاء')
  })
})
