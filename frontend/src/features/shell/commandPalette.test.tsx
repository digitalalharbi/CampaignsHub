import { describe, expect, it, vi } from 'vitest'
import { screen, fireEvent, waitFor } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import { Building2, Megaphone } from 'lucide-react'
import { CommandPalette } from './CommandPalette'
import { normalise, rank, useCommandPalette, type PaletteItem } from './commandPalette'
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
