import { describe, expect, it, vi } from 'vitest'
import { screen, fireEvent, waitFor } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import { Building2, Megaphone } from 'lucide-react'
import { CommandPalette } from './CommandPalette'
import { normalise, pushRecent, rank, readRecent, recentItems, RECENT_KEY, RECENT_MAX, useCommandPalette, type PaletteItem } from './commandPalette'
import type { NavGroup } from '@/layouts/SidebarNav'

vi.mock('@/features/projects/api', () => ({
  listClientWorkspaces: vi.fn().mockResolvedValue([{ id: 'c1', name: 'نادي الاتفاق', mode: 'agency', status: 'active' }]),
  listProjects: vi.fn().mockResolvedValue([{ id: 'p1', client_workspace_id: 'c1', client_name: 'نادي الاتفاق', name: 'تذاكر المباريات', status: 'active' }]),
}))
vi.mock('@/features/campaigns/api', () => ({ listCampaigns: vi.fn().mockResolvedValue({ campaigns: [] }) }))

const groups: NavGroup[] = [
  { key: 'c', ar: 'العملاء', en: 'Clients', icon: Building2, leaves: [{ to: '/agency/clients', ar: 'العملاء', en: 'Clients', icon: Building2 }] },
  { key: 'm', ar: 'الحملات', en: 'Campaigns', icon: Megaphone, leaves: [{ to: '/agency/campaigns', ar: 'الحملات', en: 'Campaigns', icon: Megaphone }, { to: '/agency/secret', ar: 'سري', en: 'Secret', icon: Megaphone, cap: 'x' }] },
]

const item = (id: string, label: string, hint?: string): PaletteItem => ({ id, group: 'pages', label, hint, run: () => undefined })

describe('palette ranking', () => {
  it('reads Arabic loosely — alef, ya, ta-marbuta and tashkeel do not matter', () => {
    expect(normalise('الإعلانات')).toBe(normalise('الاعلانات'))
    expect(normalise('مدرسة')).toBe(normalise('مدرسه'))
  })
  it('keeps every word, ranks the label before the hint, and an empty query keeps the order', () => {
    const items = [item('a', 'التقارير', 'النتائج'), item('b', 'النتائج المالية'), item('c', 'المهام')]
    expect(rank(items, '').map((i) => i.id)).toEqual(['a', 'b', 'c'])
    expect(rank(items, 'نتائج').map((i) => i.id)).toEqual(['b', 'a'])
    expect(rank(items, 'نتائج مهام')).toEqual([])
  })
})

describe('CommandPalette', () => {
  it('opens on the store, lists only what the person may open, finds a client and closes on Escape', async () => {
    useCommandPalette.setState({ open: true })
    renderWithProviders(<CommandPalette groups={groups} allow={(l) => l.cap === undefined} />)
    expect(await screen.findByTestId('palette-item-p-/agency/clients')).toBeInTheDocument()
    expect(screen.queryByTestId('palette-item-p-/agency/secret')).not.toBeInTheDocument()

    fireEvent.change(screen.getByTestId('palette-input'), { target: { value: 'اتفاق' } })
    await waitFor(() => expect(screen.getByTestId('palette-item-c-c1')).toBeInTheDocument())
    expect(screen.getByTestId('palette-item-j-p1')).toBeInTheDocument()

    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByTestId('palette')).not.toBeInTheDocument())
  })
})

describe('recent jumps (NAV-PALETTE-RECENT-001)', () => {
  it('keeps the latest few, newest first, without repeats, and survives blocked storage', () => {
    window.localStorage.removeItem(RECENT_KEY)
    for (const id of ['a', 'b', 'c', 'd', 'e', 'f', 'c']) pushRecent(id)
    expect(readRecent()).toEqual(['c', 'f', 'e', 'd', 'b'])
    expect(readRecent().length).toBeLessThanOrEqual(RECENT_MAX)
    window.localStorage.setItem(RECENT_KEY, '{not json')
    expect(readRecent()).toEqual([])
  })
  it('draws only what is still offered, never an action, as its own group', () => {
    const items = [item('p-/x', 'الحملات'), { ...item('a-new', 'حملة جديدة'), group: 'actions' as const }]
    const out = recentItems(items, ['p-/gone', 'a-new', 'p-/x'])
    expect(out.map((i) => [i.id, i.group])).toEqual([['r-p-/x', 'recent']])
  })
  it('lists the last page opened first while the box is empty', async () => {
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(['p-/agency/campaigns']))
    useCommandPalette.setState({ open: true })
    renderWithProviders(<CommandPalette groups={groups} allow={(l) => l.cap === undefined} />)
    expect(await screen.findByTestId('palette-item-r-p-/agency/campaigns')).toBeInTheDocument()
    window.localStorage.removeItem(RECENT_KEY)
    useCommandPalette.setState({ open: false })
  })
})
