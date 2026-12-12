import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import { useAuth } from '@/stores/auth'
import { ExternalToolsPage } from './ExternalToolsPage'
import * as api from './api'

const SERVER = { id: 's1', name: 'Sheets', url: 'https://tools.example.com/mcp', token: '••••abcd', error: null, checked_at: null, tools: [{ name: 'read_rows', description: 'Read rows', read_only: true }] }

describe('external tools (MCP-CLIENT-001)', () => {
  afterEach(() => vi.restoreAllMocks())

  it('shows what a connected tool offers, and connects a new one', async () => {
    useAuth.setState({ hasPermission: () => true })
    vi.spyOn(api, 'listServers').mockResolvedValue([SERVER])
    const connect = vi.spyOn(api, 'connectServer').mockResolvedValue(SERVER)
    renderWithProviders(<ExternalToolsPage />)

    fireEvent.click(await screen.findByRole('button', { name: /Capabilities/ }))
    expect(screen.getByText('read_rows')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Tool name'), { target: { value: ' Drive ' } })
    fireEvent.change(screen.getByLabelText('Tool address'), { target: { value: 'https://d.example.com/mcp' } })
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
    await waitFor(() => expect(connect.mock.calls[0]?.[0]).toEqual({ name: 'Drive', url: 'https://d.example.com/mcp', token: undefined }))
  })

  it('offers no change to someone who may only view, and says why a tool is not answering', async () => {
    useAuth.setState({ hasPermission: (key: string) => key === 'integrations.view' })
    vi.spyOn(api, 'listServers').mockResolvedValue([{ ...SERVER, error: 'unauthorized' }])
    renderWithProviders(<ExternalToolsPage />)

    expect(await screen.findByText('The key was refused')).toBeTruthy()
    expect(screen.queryByTestId('external-tool-form')).toBeNull()
    expect(screen.queryByRole('button', { name: /Refresh|Remove/ })).toBeNull()
  })
})
