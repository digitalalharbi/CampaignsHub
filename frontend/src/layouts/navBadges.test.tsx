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

const advertiserGroups: NavGroup[] = [
  {
    key: 'ops', ar: 'العمليات', en: 'Operations', icon: ListChecks,
    leaves: [
      { to: '/app/alerts', ar: 'التنبيهات', en: 'Alerts', icon: BellRing },
      { to: '/app/tasks', ar: 'المهام', en: 'Tasks', icon: ListChecks },
    ],
  },
]

const mount = (collapsed = false, portal: '/agency' | '/app' = '/agency') =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[`${portal}/dashboard`]}>
        <AgencyNavBadges base={portal}>
          <SidebarNav groups={portal === '/app' ? advertiserGroups : groups} ar collapsed={collapsed} label="nav" />
        </AgencyNavBadges>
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

  it('draws the same two marks on the advertiser rail, under /app (NAV-ATTENTION-APP-001)', async () => {
    mount(false, '/app')
    expect(await screen.findByTestId('nav-badge-alerts')).toHaveTextContent('7')
    await waitFor(() => expect(screen.getByTestId('nav-badge-tasks')).toHaveTextContent('3'))
  })

  it('sums what is inside a group and keeps the strongest tone', () => {
    const badges = { '/a': { count: 2, tone: 'warn' as const }, '/b': { count: 3, tone: 'danger' as const } }
    expect(sumBadges(['/a', '/b', '/c'], badges)).toEqual({ count: 5, tone: 'danger' })
    expect(sumBadges(['/c'], badges)).toBeNull()
  })
})
