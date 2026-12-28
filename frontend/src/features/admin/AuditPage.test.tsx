import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { AuditPage } from './AuditPage'
import { fold } from './consoleWords'
import type { AuditEntry } from './api'
import { renderWithProviders } from '@/test/utils'
import { useUi } from '@/stores/ui'

vi.mock('./api', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>)
  return { ...actual, fetchAudit: vi.fn() }
})

import { fetchAudit } from './api'

let n = 0
function entry(over: Partial<AuditEntry> = {}): AuditEntry {
  n += 1
  return {
    id: `e${n}`, action: 'mcp.tool.called', category: null, tenant_id: 't1', tenant_name: 'SMARTCODE', user_id: 'u1', user_name: 'Platform Admin',
    before: null, after: { tool: 'analytics_store', token_id: 88, read_only: false }, reason: null, created_at: '2026-12-27T19:32:49+00:00',
    ...over,
  }
}

describe('AuditPage (ADMIN-AUDIT-002)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useUi.setState({ locale: 'en' })
  })

  it('says what happened in words, folds a run into one row with its count, and drops ids from the change', async () => {
    vi.mocked(fetchAudit).mockResolvedValue({
      entries: [
        entry({ after: { tool: 'analytics_platforms', token_id: 88, read_only: false } }),
        entry({ after: { tool: 'analytics_store', token_id: 88, read_only: false } }),
        entry({ after: { tool: 'analytics_site', token_id: 88, read_only: false } }),
        entry({ action: 'platform.tenant.status_changed', before: { status: 'active' }, after: { status: 'suspended' }, reason: 'Unpaid.' }),
      ],
      categories: [],
      meta: { total: 4, per_page: 50 },
    })
    renderWithProviders(<AuditPage />)

    const list = await screen.findByTestId('audit-entries')
    expect(within(list).getAllByRole('listitem')).toHaveLength(2)
    expect(list).toHaveTextContent('Connector tool called')
    expect(list).not.toHaveTextContent('mcp.tool.called')
    expect(list).toHaveTextContent('×3')
    expect(list).toHaveTextContent('analytics_platforms, analytics_store, analytics_site')
    expect(list).not.toHaveTextContent('token_id')
    expect(list).not.toHaveTextContent('— →')
    expect(list).toHaveTextContent('Workspace status changed')
    // ADMIN-AUDIT-WORDS-001 — the stored state said in words.
    expect(list).toHaveTextContent('Active → Suspended')
    // A run within one minute shows its time once.
    expect(list).not.toHaveTextContent('22:32 – 2026-12-27 22:32')
    expect(list).toHaveTextContent('Reason: Unpaid.')
  })

  it('offers sign-ins, the connector and visits as filters, and asks the server for the chosen one from page one', async () => {
    vi.mocked(fetchAudit).mockResolvedValue({ entries: [entry()], categories: [], meta: { total: 120, per_page: 50 } })
    renderWithProviders(<AuditPage />)

    await screen.findByTestId('audit-entries')
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() => expect(fetchAudit).toHaveBeenLastCalledWith('', 2))

    for (const key of ['sign_in', 'connector', 'visits']) expect(screen.getByTestId(`audit-category-${key}`)).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('audit-category-connector'))
    await waitFor(() => expect(fetchAudit).toHaveBeenLastCalledWith('connector', 1))
    expect(screen.getByTestId('audit-category-connector')).toHaveAttribute('aria-pressed', 'true')
  })

  it('names the connector a call came through and gives its clock time (ADMIN-AUDIT-003)', async () => {
    vi.mocked(fetchAudit).mockResolvedValue({
      entries: [
        entry({ via: 'ChatGPT', created_at: '2026-12-26T09:15:00+00:00' }),
        entry({ via: 'Claude', created_at: '2026-12-26T09:10:00+00:00' }),
      ],
      categories: [],
      meta: { total: 2, per_page: 50 },
    })
    renderWithProviders(<AuditPage />)

    const list = await screen.findByTestId('audit-entries')
    expect(within(list).getAllByRole('listitem')).toHaveLength(2)
    expect(list).toHaveTextContent('via ChatGPT')
    expect(list).toHaveTextContent('via Claude')
    expect(list).toHaveTextContent('2026-12-26')
  })

  it('never folds a row that carries a reason, nor two people or two workspaces', () => {
    const runs = fold([
      entry({ action: 'user.login' }),
      entry({ action: 'user.login', user_id: 'u2' }),
      entry({ action: 'user.login', user_id: 'u2', tenant_id: 't2' }),
      entry({ action: 'support.request', reason: 'Help.' }),
      entry({ action: 'support.request', reason: 'Help.' }),
    ])
    expect(runs.map((r) => r.count)).toEqual([1, 1, 1, 1, 1])
  })
})
