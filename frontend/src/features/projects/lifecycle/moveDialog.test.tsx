import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { ProjectLifecycleDialog } from './ProjectLifecycleDialogs'
import { chooseOption, renderWithProviders } from '@/test/utils'
import { useAuth } from '@/stores/auth'

vi.mock('@/features/projects/api', () => ({
  listClientWorkspaces: vi.fn(async () => [{ id: 'stray', name: 'Wim Market' }, { id: 'coffee', name: 'Diwan 1kcoffee' }]),
}))
vi.mock('@/lib/projectLifecycle', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/projectLifecycle')>()),
  getMoveImpact: vi.fn(async () => ({
    project: { id: 'p1', name: 'Wim Market', status: 'active' },
    from_client: { id: 'stray', name: 'Wim Market' },
    to_client: { id: 'coffee', name: 'Diwan 1kcoffee' },
    refusal: null,
    moves: {},
    kept: {},
    from_client_portal_users: 0,
    from_client_left_empty: true,
    ad_platforms_untouched: true,
  })),
  moveProject: vi.fn(async () => ({ id: 'p1', client_workspace_id: 'coffee', from_client_archived: true })),
}))

import { moveProject } from '@/lib/projectLifecycle'

/*
 * SCOPE-PROJECT-REACH-001 (Owner 2026-12-16) — «ويم ماركت» was moved under «ديوان القهوة 1kcoffee» and left a client of the
 * same name with no project; choosing it read «لا مشروع». The move now archives the client it empties, pressed by default.
 */
function open(permissions: string[]) {
  useAuth.setState({ user: { id: 1, name: 'Owner', email: 'o@x.test', permissions, is_platform_admin: false } as never, status: 'authenticated' })
  renderWithProviders(
    <ProjectLifecycleDialog state={{ kind: 'move', project: { id: 'p1', name: 'Wim Market', client_workspace_id: 'stray', status: 'active' } }} ar={false} onClose={() => {}} onDone={() => {}} />,
    { locale: 'en' },
  )
}

describe('the move dialog closes the client it empties', () => {
  beforeEach(() => vi.mocked(moveProject).mockClear())

  it('offers archiving the emptied client, pressed, and sends it with the move', async () => {
    open(['projects.move', 'clients.archive'])
    await waitFor(() => expect(screen.getByTestId('lifecycle-move-target')).toBeInTheDocument())
    await waitFor(() => chooseOption(screen.getByTestId('lifecycle-move-target'), 'coffee'))
    const chip = await screen.findByTestId('lifecycle-move-archive-client')
    expect(chip).toHaveAttribute('aria-pressed', 'true')
    expect(chip).toHaveTextContent('Wim Market')

    fireEvent.change(screen.getByTestId('lifecycle-move-name'), { target: { value: 'Wim Market' } })
    fireEvent.click(screen.getByTestId('lifecycle-move-confirm'))
    await waitFor(() => expect(moveProject).toHaveBeenCalledWith('p1', 'coffee', 'Wim Market', true))
  })

  it('moves without archiving when the choice is released, and never offers it without the permission', async () => {
    open(['projects.move', 'clients.archive'])
    await waitFor(() => chooseOption(screen.getByTestId('lifecycle-move-target'), 'coffee'))
    fireEvent.click(await screen.findByTestId('lifecycle-move-archive-client'))
    fireEvent.change(screen.getByTestId('lifecycle-move-name'), { target: { value: 'Wim Market' } })
    fireEvent.click(screen.getByTestId('lifecycle-move-confirm'))
    await waitFor(() => expect(moveProject).toHaveBeenCalledWith('p1', 'coffee', 'Wim Market', false))
  })

  it('does not offer it to someone who may not archive clients', async () => {
    open(['projects.move'])
    await waitFor(() => chooseOption(screen.getByTestId('lifecycle-move-target'), 'coffee'))
    await screen.findByTestId('lifecycle-move-impact')
    expect(screen.queryByTestId('lifecycle-move-archive-client')).toBeNull()
  })
})
