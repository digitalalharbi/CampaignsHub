import { describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import { BellRing, ListChecks } from 'lucide-react'
import { AgencyNavBadges, sumBadges } from './navBadges'
import { SidebarNav, type NavGroup } from './SidebarNav'

vi.mock('@/lib/api/client', () => ({ api: { get: vi.fn().mockResolvedValue({ data: { meta: { counts: { open: 7, open_critical: 2 } } } }) } }))
vi.mock('@/features/tasks/api', () => ({ listTasks: vi.fn().mockResolvedValue({ tasks: [], counts: { overdue: 3, open: 9, done: 1 } }) }))

const groups: NavGroup[] = [
  {
    key: 'ops', ar: 'العمليات', en: 'Operations', icon: ListChecks,
    leaves: [
      { to: '/agency/alerts', ar: 'التنبيهات', en: 'Alerts', icon: BellRing },
      { to: '/agency/tasks', ar: 'المهام', en: 'Tasks', icon: ListChecks },
    ],
  },
]

const mount = (collapsed = false) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/agency/dashboard']}>
        <AgencyNavBadges><SidebarNav groups={groups} ar collapsed={collapsed} label="nav" /></AgencyNavBadges>
      </MemoryRouter>
    </QueryClientProvider>,
  )

describe('rail attention badges', () => {
  it('draws the open alerts (red while one is critical) and the late tasks on their entries', async () => {
    mount()
    const alerts = await screen.findByTestId('nav-badge-alerts')
    expect(alerts).toHaveTextContent('7')
    expect(alerts.className).toContain('bg-danger')
    await waitFor(() => expect(screen.getByTestId('nav-badge-tasks')).toHaveTextContent('3'))
    // The badge is a mark, not part of the link's name.
    expect(screen.getByRole('link', { name: 'التنبيهات' })).toBeInTheDocument()
  })

  it("draws the same two counts under the advertiser portal's own addresses", async () => {
    const appGroups: NavGroup[] = [{ ...groups[0], leaves: groups[0].leaves.map((l) => ({ ...l, to: l.to.replace('/agency', '/app') })) }]
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/app/dashboard']}>
          <AgencyNavBadges prefix="/app"><SidebarNav groups={appGroups} ar label="nav" /></AgencyNavBadges>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(await screen.findByTestId('nav-badge-alerts')).toHaveTextContent('7')
    await waitFor(() => expect(screen.getByTestId('nav-badge-tasks')).toHaveTextContent('3'))
  })

  it('sums what is inside a group and keeps the strongest tone', () => {
    const badges = { '/a': { count: 2, tone: 'warn' as const }, '/b': { count: 3, tone: 'danger' as const } }
    expect(sumBadges(['/a', '/b', '/c'], badges)).toEqual({ count: 5, tone: 'danger' })
    expect(sumBadges(['/c'], badges)).toBeNull()
  })
})

describe('attention badges on the phone', () => {
  it('draws a count on the tile in the More sheet and a mark on «More» while something waits', async () => {
    const { MobileTabBar } = await import('./MobileTabBar')
    const { screen: s, fireEvent, waitFor: wf } = await import('@testing-library/react')
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/agency/dashboard']}>
          <AgencyNavBadges>
            <MobileTabBar
              tabs={[{ to: '/agency/dashboard', ar: 'الرئيسية', en: 'Home', icon: BellRing }]}
              moreGroups={[{ key: 'ops', ar: 'العمليات', en: 'Operations', items: [{ to: '/agency/alerts', ar: 'التنبيهات', en: 'Alerts', icon: BellRing }] }]}
            />
          </AgencyNavBadges>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    await wf(() => expect(s.getByTestId('more-toggle-badge')).toBeInTheDocument())
    fireEvent.click(s.getByTestId('mobile-more-toggle'))
    expect(await s.findByTestId('more-badge-alerts')).toHaveTextContent('7')
  })
})
