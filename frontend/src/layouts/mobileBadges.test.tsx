import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { BellRing, LayoutDashboard } from 'lucide-react'
import { renderWithProviders } from '@/test/utils'
import { AgencyNavBadges } from './navBadges'
import { MobileTabBar } from './MobileTabBar'

vi.mock('@/lib/api/client', () => ({ api: { get: vi.fn().mockResolvedValue({ data: { meta: { counts: { open: 4, open_critical: 0 } } } }) } }))
vi.mock('@/features/tasks/api', () => ({ listTasks: vi.fn().mockResolvedValue({ tasks: [], counts: { overdue: 0 } }) }))

describe('phone More sheet — NAV-ATTENTION-PHONE-001', () => {
  it('sums what waits on «المزيد» and draws the count on the entry that opens it', async () => {
    renderWithProviders(
      <AgencyNavBadges base="/app">
        <MobileTabBar
          tabs={[{ to: '/app/dashboard', ar: 'الرئيسية', en: 'Dashboard', icon: LayoutDashboard }]}
          moreGroups={[{ key: 'ops', ar: 'العمليات', en: 'Operations', items: [{ to: '/app/alerts', ar: 'التنبيهات', en: 'Alerts', icon: BellRing }] }]}
        />
      </AgencyNavBadges>,
      { route: '/app/dashboard' },
    )
    expect(await screen.findByTestId('mobile-more-badge')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('mobile-more-toggle'))
    expect(await screen.findByTestId('mobile-badge-alerts')).toHaveTextContent('4')
  })
})
